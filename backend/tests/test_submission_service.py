"""Tests for SubmissionService orchestration, concurrency, failure modes, and transaction boundaries."""

import asyncio
import concurrent.futures
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import inspect
from pathlib import Path
import threading
import uuid

from pydantic import SecretStr
import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.database import create_db_engine
from app.models import (
    AssessmentResult,
    AssessmentSubmission,
    Attempt,
    Base,
    Event,
    EvidenceItem,
    InboxReply,
    InboxThread,
    ScoreItem,
    SkillScore,
    ToneGradingProvenance,
    TriageDecision,
)
from app.repositories import AttemptRepository
from app.schemas.submission import AssessmentSubmissionPayload, SubmitAttemptRequest
from app.services import submission_service as sub_mod
from app.services.scoring.llm_tone import (
    CoordinatorConfigurationError,
    LLMToneCoordinator,
    ProviderHttpError,
    ProviderRequest,
    ProviderResponse,
    ProviderTimeoutError,
)
from app.services.submission_service import (
    InvalidSubmissionRequestError,
    SubmissionAlreadySubmittedError,
    SubmissionAttemptNotFoundError,
    SubmissionPersistenceError,
    SubmissionRevisionConflictError,
    SubmissionScoringError,
    SubmissionService,
)
from app.services.workspace_service import WorkspaceService
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


def _make_env(
    tmp_path: Path,
    *,
    busy_timeout_ms: int = 5000,
) -> tuple[object, sessionmaker[Session], AttemptRepository]:
    db_url = f"sqlite:///{tmp_path / f'sub_svc_{uuid.uuid4().hex}.db'}"
    eng = create_db_engine(db_url, sqlite_busy_timeout_ms=busy_timeout_ms)
    Base.metadata.create_all(bind=eng)
    factory = sessionmaker(
        bind=eng,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    return eng, factory, AttemptRepository(factory)


def _full_payload() -> AssessmentSubmissionPayload:
    return AssessmentSubmissionPayload(
        correlated_evidence_ids=["E1", "E3"],
        timeline_note=(
            "At 08:31 UTC PutBucketPolicy exposed acme-kyc-prod to public read, "
            "enabling external bulk GetObject downloads between 08:47 and 09:11 UTC."
        ),
        fact_vs_assumption={"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
        data_sensitivity="Restricted / KYC-PII",
        regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
        notification_decision="escalate_dpo_assess_72h",
        containment_actions=[
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
            "revoke_excessive_access",
            "escalate_to_dpo",
        ],
        containment_order=[
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
        ],
        containment_rationale=(
            "Immediately stop public exposure while preserving forensic logs for investigation."
        ),
    )


def _seed_full_workspace(factory: sessionmaker[Session]) -> uuid.UUID:
    t_open = datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc)
    t_flag = datetime(2026, 11, 18, 9, 16, tzinfo=timezone.utc)
    t_reply = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)

    with factory() as session:
        att = Attempt(assessment_version="1.0.0")
        session.add(att)
        session.flush()
        attempt_id = att.id

        for eid in ("E1", "E2", "E3", "E4"):
            session.add(
                EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id=eid,
                    opened_at=t_open,
                    flag_status="flagged_critical",
                )
            )
            session.add_all(
                [
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_opened",
                        entity_type="evidence",
                        entity_id=eid,
                        payload={"evidence_id": eid},
                        created_at=t_open,
                    ),
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_flag_changed",
                        entity_type="evidence",
                        entity_id=eid,
                        payload={"evidence_id": eid, "new_flag_status": "flagged_critical"},
                        created_at=t_flag,
                    ),
                ]
            )

        for fid, (cls_val, sev_val) in {
            "F1": ("True Positive", "Critical"),
            "F2": ("True Positive", "Critical"),
            "F3": ("True Positive", "High"),
            "F4": ("False Positive", "Low"),
            "F5": ("False Positive", "Informational"),
        }.items():
            session.add(
                TriageDecision(
                    attempt_id=attempt_id,
                    finding_id=fid,
                    classification=cls_val,
                    severity=sev_val,
                )
            )

        for tid, text in (
            ("dpo_legal", _FULL_DPO_REPLY),
            ("client_security", _FULL_CLIENT_REPLY),
            ("marketing_manager", _FULL_MARKETING_REPLY),
        ):
            thread = InboxThread(
                attempt_id=attempt_id,
                thread_id=tid,
                stakeholder_role=tid,
                subject="INC-2026-0142",
                status="replied",
            )
            session.add(thread)
            session.flush()
            session.add(
                InboxReply(
                    thread_id=thread.id,
                    reply_text=text,
                    submitted_at=t_reply,
                )
            )

        session.commit()
        return attempt_id


class _FakeProvider:
    def __init__(self, handler) -> None:
        self._handler = handler
        self.calls: list[ProviderRequest] = []
        self._lock = threading.Lock()

    def invoke(self, request: ProviderRequest) -> ProviderResponse:
        with self._lock:
            self.calls.append(request)
        outcome = self._handler(request)
        if isinstance(outcome, Exception):
            raise outcome
        if isinstance(outcome, str):
            return ProviderResponse(content_text=outcome)
        return outcome


def test_submit_with_complete_payload_saved_draft_and_empty_defaults(tmp_path: Path) -> None:
    eng, factory, repo = _make_env(tmp_path)
    try:
        disabled_settings = Settings(llm_tone_enabled=False)
        service = SubmissionService(repo, settings=disabled_settings)

        # 1) Supplied complete payload -> 100/100 deterministic_only
        att1 = _seed_full_workspace(factory)
        resp1 = service.submit_attempt(
            att1,
            SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
        )
        assert resp1.status == "submitted"
        assert resp1.revision == 2
        assert resp1.total_score == 100.0
        assert resp1.grading_summary_mode == "deterministic_only"
        assert resp1.llm_points_awarded == 0.0
        assert resp1.fallback_points_awarded == 6.0
        assert len(resp1.skill_scores) == 3
        assert sum(len(s.items) for s in resp1.skill_scores) == 38
        assert all(p.fallback_reason == "disabled" for p in resp1.tone_provenance)

        # 2) Omitted payload using existing saved draft -> 100/100
        att2 = _seed_full_workspace(factory)
        ws = WorkspaceService(repo)
        ws.save_submission_draft(att2, expected_revision=1, payload=_full_payload())
        resp2 = service.submit_attempt(att2, {"expected_revision": 2})
        assert resp2.total_score == 100.0
        assert resp2.revision == 3

        # 3) Omitted payload with NO saved draft -> empty defaults materialized and scored
        with factory() as session:
            att3 = Attempt(assessment_version="1.0.0")
            session.add(att3)
            session.commit()
            att3_id = att3.id

        resp3 = service.submit_attempt(att3_id, SubmitAttemptRequest(expected_revision=1))
        assert resp3.status == "submitted"
        assert resp3.total_score == 7.0  # E9/E10 unflagged (6) + S2-C1 no-distractor baseline (1)
        assert all(p.fallback_reason == "empty_reply" for p in resp3.tone_provenance)
        with factory() as session:
            sub3 = session.execute(
                select(AssessmentSubmission).where(AssessmentSubmission.attempt_id == att3_id)
            ).scalar_one()
            assert sub3.timeline_note == ""
            assert sub3.data_sensitivity is None
    finally:
        eng.dispose()


def test_submit_with_hybrid_llm_and_provider_fallbacks(tmp_path: Path) -> None:
    eng, factory, repo = _make_env(tmp_path)
    try:
        # 1) Hybrid all LLM success
        att_ok = _seed_full_workspace(factory)
        ok_settings = Settings(
            llm_tone_enabled=True,
            llm_api_key=SecretStr("sk-super-secret-token"),
            llm_model="gpt-4o-mini",
        )
        ok_provider = _FakeProvider(
            lambda _req: '{"score": 2, "rationale": "Clear, calm, and structured reply."}'
        )
        ok_coord = LLMToneCoordinator.create_isolated(ok_settings, provider_client=ok_provider)
        try:
            svc_ok = SubmissionService(repo, settings=ok_settings, coordinator=ok_coord)
            resp_ok = svc_ok.submit_attempt(
                att_ok,
                SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
            )
        finally:
            ok_coord.shutdown()

        assert resp_ok.total_score == 100.0
        assert resp_ok.grading_summary_mode == "hybrid_all_llm"
        assert resp_ok.llm_points_awarded == 6.0
        assert resp_ok.fallback_points_awarded == 0.0
        assert "sk-super-secret-token" not in resp_ok.model_dump_json()

        with factory() as session:
            provs = session.execute(
                select(ToneGradingProvenance).where(ToneGradingProvenance.attempt_id == att_ok)
            ).scalars().all()
            assert len(provs) == 3
            assert all(p.model_identifier == "gpt-4o-mini" for p in provs)

        # 2) Missing API key with llm_tone_enabled=True -> deterministic_only + missing_api_key
        att_nokey = _seed_full_workspace(factory)
        nokey_settings = Settings(llm_tone_enabled=True, llm_api_key=SecretStr(""))
        svc_nokey = SubmissionService(repo, settings=nokey_settings)
        resp_nokey = svc_nokey.submit_attempt(
            att_nokey,
            SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
        )
        assert resp_nokey.grading_summary_mode == "deterministic_only"
        assert all(p.fallback_reason == "missing_api_key" for p in resp_nokey.tone_provenance)

        # 3) Provider timeout + HTTP error + malformed JSON -> deterministic_fallback (not an error)
        att_fb = _seed_full_workspace(factory)
        fb_settings = Settings(
            llm_tone_enabled=True,
            llm_api_key=SecretStr("sk-test-key"),
            llm_model="gpt-4o-mini",
        )

        def _mixed_failures(req: ProviderRequest) -> str:
            if req.thread_id == "dpo_legal":
                raise ProviderTimeoutError("timeout")
            if req.thread_id == "client_security":
                raise ProviderHttpError("http 503")
            return '{"score": true, "rationale": "bad bool"}'

        fb_coord = LLMToneCoordinator.create_isolated(
            fb_settings,
            provider_client=_FakeProvider(_mixed_failures),
        )
        try:
            svc_fb = SubmissionService(repo, settings=fb_settings, coordinator=fb_coord)
            resp_fb = svc_fb.submit_attempt(
                att_fb,
                SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
            )
        finally:
            fb_coord.shutdown()

        assert resp_fb.grading_summary_mode == "deterministic_fallback"
        reasons = {p.thread_id: p.fallback_reason for p in resp_fb.tone_provenance}
        assert reasons == {
            "dpo_legal": "timeout",
            "client_security": "http_error",
            "marketing_manager": "malformed_response",
        }
    finally:
        eng.dispose()


def test_submit_failure_modes_cancellation_and_rollback(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    eng, factory, repo = _make_env(tmp_path)
    try:
        settings = Settings(llm_tone_enabled=False)
        service = SubmissionService(repo, settings=settings)

        # 1) Invalid / incomplete request payload rejected before DB/scoring
        with pytest.raises(InvalidSubmissionRequestError):
            service.submit_attempt(
                uuid.uuid4(),
                {"expected_revision": 1, "submission": {"timeline_note": "partial"}},
            )
        with pytest.raises(InvalidSubmissionRequestError):
            service.submit_attempt(uuid.uuid4(), {"expected_revision": 0})

        # 2) Unknown attempt
        with pytest.raises(SubmissionAttemptNotFoundError):
            service.submit_attempt(uuid.uuid4(), SubmitAttemptRequest(expected_revision=1))

        # 3) Stale revision BEFORE scoring (must not invoke LLM provider)
        att_id = _seed_full_workspace(factory)
        ws = WorkspaceService(repo)
        ws.update_evidence_notes(att_id, expected_revision=1, evidence_id="E1", notes="Edited")

        spy_settings = Settings(llm_tone_enabled=True, llm_api_key=SecretStr("sk-test"))
        spy_provider = _FakeProvider(lambda _req: '{"score": 2, "rationale": "ok"}')
        spy_coord = LLMToneCoordinator.create_isolated(spy_settings, provider_client=spy_provider)
        try:
            spy_service = SubmissionService(repo, settings=spy_settings, coordinator=spy_coord)
            with pytest.raises(SubmissionRevisionConflictError) as rev_exc:
                spy_service.submit_attempt(att_id, SubmitAttemptRequest(expected_revision=1))
            assert rev_exc.value.current_revision == 2
            assert spy_provider.calls == []
        finally:
            spy_coord.shutdown()

        # 4) Deterministic evaluator failure -> SubmissionScoringError, attempt remains in_progress
        with factory() as session:
            bad_att = Attempt(assessment_version="9.9.9")
            session.add(bad_att)
            session.commit()
            bad_att_id = bad_att.id

        with pytest.raises(SubmissionScoringError):
            service.submit_attempt(bad_att_id, SubmitAttemptRequest(expected_revision=1))
        with factory() as session:
            assert session.get(Attempt, bad_att_id).status == "in_progress"  # type: ignore[union-attr]
            assert session.execute(select(AssessmentResult)).scalars().all() == []

        # 5) Cancellation propagation during optional LLM evaluation -> propagates without persisting
        def _raise_asyncio_cancel(*_args, **_kwargs):
            raise asyncio.CancelledError()

        monkeypatch.setattr(sub_mod, "evaluate_tone_and_reconcile", _raise_asyncio_cancel)
        with pytest.raises(asyncio.CancelledError):
            service.submit_attempt(att_id, SubmitAttemptRequest(expected_revision=2))

        def _raise_futures_cancel(*_args, **_kwargs):
            raise concurrent.futures.CancelledError()

        monkeypatch.setattr(sub_mod, "evaluate_tone_and_reconcile", _raise_futures_cancel)
        with pytest.raises(concurrent.futures.CancelledError):
            service.submit_attempt(att_id, SubmitAttemptRequest(expected_revision=2))

        def _raise_coord_cfg(*_args, **_kwargs):
            raise CoordinatorConfigurationError("config conflict with sk-secret")

        monkeypatch.setattr(sub_mod, "evaluate_tone_and_reconcile", _raise_coord_cfg)
        with pytest.raises(SubmissionScoringError) as cfg_exc:
            service.submit_attempt(att_id, SubmitAttemptRequest(expected_revision=2))
        assert "sk-secret" not in str(cfg_exc.value)
        monkeypatch.undo()

        # 6) Persistence failure mid-transaction -> rolls back everything, attempt stays in_progress
        def _boom(_mapper: object, _conn: object, _target: object) -> None:
            raise OperationalError("INSERT", {}, Exception("Simulated DB error"))

        event.listen(ToneGradingProvenance, "before_insert", _boom)
        try:
            with pytest.raises(SubmissionPersistenceError):
                service.submit_attempt(
                    att_id,
                    SubmitAttemptRequest(expected_revision=2, submission=_full_payload()),
                )
        finally:
            event.remove(ToneGradingProvenance, "before_insert", _boom)

        with factory() as session:
            att = session.get(Attempt, att_id)
            assert att is not None
            assert att.status == "in_progress"
            assert att.revision == 2
            assert session.execute(select(AssessmentResult)).scalars().all() == []

        # 7) Successful submit followed by duplicate submission -> SubmissionAlreadySubmittedError
        resp = service.submit_attempt(
            att_id,
            SubmitAttemptRequest(expected_revision=2, submission=_full_payload()),
        )
        assert resp.revision == 3
        with pytest.raises(SubmissionAlreadySubmittedError):
            service.submit_attempt(att_id, SubmitAttemptRequest(expected_revision=3))
    finally:
        eng.dispose()


def test_transaction_boundary_allows_workspace_mutation_during_blocking_llm_and_rejects_stale_cas(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Behavioral proof: no DB transaction or SQLite write lock is held during scoring/LLM calls."""
    eng, factory, repo = _make_env(tmp_path, busy_timeout_ms=100)
    try:
        attempt_id = _seed_full_workspace(factory)
        ws = WorkspaceService(repo)

        provider_entered = threading.Event()
        allow_provider_finish = threading.Event()
        det_calls = 0
        checked_out_connections = 0
        pool_lock = threading.Lock()
        checked_out_during_det: list[int] = []
        checked_out_during_llm: list[int] = []

        @event.listens_for(eng, "checkout")
        def _on_checkout(_dbapi_conn: object, _conn_rec: object, _proxy: object) -> None:
            nonlocal checked_out_connections
            with pool_lock:
                checked_out_connections += 1

        @event.listens_for(eng, "checkin")
        def _on_checkin(_dbapi_conn: object, _conn_rec: object) -> None:
            nonlocal checked_out_connections
            with pool_lock:
                checked_out_connections -= 1

        orig_eval_det = sub_mod.evaluate_deterministic_assessment

        def _counting_det(snapshot):
            nonlocal det_calls
            det_calls += 1
            with pool_lock:
                checked_out_during_det.append(checked_out_connections)
            return orig_eval_det(snapshot)

        monkeypatch.setattr(sub_mod, "evaluate_deterministic_assessment", _counting_det)

        def _blocking_provider(_req: ProviderRequest) -> str:
            with pool_lock:
                if not provider_entered.is_set():
                    checked_out_during_llm.append(checked_out_connections)
            provider_entered.set()
            assert allow_provider_finish.wait(timeout=3.0)
            return '{"score": 2, "rationale": "Polite and clear."}'

        settings = Settings(
            llm_tone_enabled=True,
            llm_api_key=SecretStr("sk-blocking-test"),
            llm_model="gpt-4o-mini",
            llm_request_timeout_seconds=3.0,
            llm_submission_deadline_seconds=4.0,
        )
        provider = _FakeProvider(_blocking_provider)
        coord = LLMToneCoordinator.create_isolated(settings, provider_client=provider)
        try:
            service = SubmissionService(repo, settings=settings, coordinator=coord)

            with ThreadPoolExecutor(max_workers=1) as pool:
                fut = pool.submit(
                    service.submit_attempt,
                    attempt_id,
                    SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
                )

                # Wait until submission is blocked inside the external LLM provider
                assert provider_entered.wait(timeout=2.0)

                # Independent SQLite write_transaction MUST succeed immediately while LLM is blocked!
                mut_res = ws.update_evidence_notes(
                    attempt_id,
                    expected_revision=1,
                    evidence_id="E1",
                    notes="Edited concurrently while LLM call was in flight",
                )
                assert mut_res.revision == 2

                # Release the blocking LLM provider -> final CAS sees revision=2 != 1 and fails
                # without retrying or rescoring!
                allow_provider_finish.set()
                with pytest.raises(SubmissionRevisionConflictError) as conflict_exc:
                    fut.result(timeout=5.0)

            assert conflict_exc.value.expected_revision == 1
            assert conflict_exc.value.current_revision == 2
            assert det_calls == 1  # Strictly one scoring pass — zero automatic retries
            assert len(provider.calls) == 3  # One pass across 3 eligible threads
            assert checked_out_during_det == [0]
            assert checked_out_during_llm and all(c == 0 for c in checked_out_during_llm)

            with factory() as session:
                att = session.get(Attempt, attempt_id)
                assert att is not None
                assert att.status == "in_progress"
                assert att.revision == 2
                assert session.execute(select(AssessmentResult)).scalars().all() == []
                assert session.execute(select(SkillScore)).scalars().all() == []
                assert session.execute(select(ScoreItem)).scalars().all() == []
                assert session.execute(select(ToneGradingProvenance)).scalars().all() == []
        finally:
            coord.shutdown()
    finally:
        eng.dispose()


def test_concurrent_submissions_allow_exactly_one_winner(tmp_path: Path) -> None:
    eng, factory, repo = _make_env(tmp_path)
    try:
        attempt_id = _seed_full_workspace(factory)
        service = SubmissionService(repo, settings=Settings(llm_tone_enabled=False))
        barrier = threading.Barrier(2)

        def _worker() -> str:
            barrier.wait(timeout=2.0)
            try:
                service.submit_attempt(
                    attempt_id,
                    SubmitAttemptRequest(expected_revision=1, submission=_full_payload()),
                )
                return "ok"
            except (SubmissionAlreadySubmittedError, SubmissionRevisionConflictError):
                return "conflict"

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_worker)
            f2 = pool.submit(_worker)
            outcomes = sorted([f1.result(timeout=5.0), f2.result(timeout=5.0)])

        assert outcomes == ["conflict", "ok"]
        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            assert att.status == "submitted"
            assert att.revision == 2
            assert session.execute(select(AssessmentResult)).scalars().all().__len__() == 1
    finally:
        eng.dispose()


def test_submission_service_is_independent_of_fastapi() -> None:
    import ast

    source = inspect.getsource(sub_mod)
    tree = ast.parse(source)
    imported_modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            imported_modules.append(node.module)

    assert not any(mod == "fastapi" or mod.startswith("fastapi.") for mod in imported_modules)
