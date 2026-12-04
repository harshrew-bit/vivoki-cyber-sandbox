"""API tests for submission route, error mapping, coordinator lifespan, and full HTTP E2E flow."""

import ast
from datetime import datetime, timezone
import inspect
from pathlib import Path
import threading
import uuid

from fastapi import Depends
from fastapi.testclient import TestClient
from pydantic import SecretStr
import pytest
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session, sessionmaker

from app import database as db_mod
from app import dependencies as deps_mod
from app.api.routes import submissions as submissions_route_mod
from app.config import Settings
from app.dependencies import (
    get_db,
    get_llm_tone_coordinator,
    get_session_factory,
    get_submission_service,
)
from app.main import create_app
from app.models import (
    AssessmentResult,
    AssessmentSubmission,
    Attempt,
    Event,
    InboxThread,
    ScoreItem,
    SkillScore,
    ToneGradingProvenance,
)
from app.services.scoring.llm_tone import (
    LLMToneCoordinator,
    ProviderRequest,
    ProviderResponse,
    ProviderTimeoutError,
    get_shared_llm_tone_coordinator,
    release_shared_llm_tone_coordinator,
    reset_shared_llm_tone_coordinator_for_tests,
    shutdown_shared_llm_tone_coordinator,
)
from app.services.submission_service import (
    InvalidSubmissionRequestError,
    SubmissionPersistenceError,
    SubmissionScoringError,
    SubmissionUnavailableError,
)
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


@pytest.fixture(autouse=True)
def _clean_shared_coordinator():
    reset_shared_llm_tone_coordinator_for_tests()
    try:
        yield
    finally:
        reset_shared_llm_tone_coordinator_for_tests()


def _seed_attempt_with_threads(db_session: Session, *, version: str = "1.0.0") -> uuid.UUID:
    attempt = Attempt(assessment_version=version)
    db_session.add(attempt)
    db_session.flush()
    for tid, role in (
        ("dpo_legal", "Data Protection Officer & Head of Legal Compliance"),
        ("client_security", "Client Information Security Lead"),
        ("marketing_manager", "VP of Growth & Marketing"),
    ):
        db_session.add(
            InboxThread(
                attempt_id=attempt.id,
                thread_id=tid,
                stakeholder_role=role,
                subject="INC-2026-0142",
                status="unread",
            )
        )
    db_session.commit()
    return attempt.id


def _full_submission_dict() -> dict[str, object]:
    return {
        "correlated_evidence_ids": ["E1", "E3"],
        "timeline_note": (
            "At 08:31 UTC PutBucketPolicy exposed acme-kyc-prod to public read, "
            "enabling external bulk GetObject downloads between 08:47 and 09:11 UTC."
        ),
        "fact_vs_assumption": {"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
        "data_sensitivity": "Restricted / KYC-PII",
        "regulatory_policy_ids": ["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
        "notification_decision": "escalate_dpo_assess_72h",
        "containment_actions": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
            "revoke_excessive_access",
            "escalate_to_dpo",
        ],
        "containment_order": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
        ],
        "containment_rationale": (
            "Immediately stop public exposure while preserving forensic logs for investigation."
        ),
    }


def _make_test_app_client(
    db_engine: Engine,
    *,
    settings: Settings | None = None,
    llm_tone_coordinator: object | None = None,
    raise_server_exceptions: bool = True,
) -> tuple[object, TestClient]:
    testing_session_local = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    app = create_app(
        settings=settings,
        session_factory=testing_session_local,
        llm_tone_coordinator=llm_tone_coordinator,  # type: ignore[arg-type]
    )
    app.dependency_overrides[get_session_factory] = lambda: testing_session_local
    return app, TestClient(app, raise_server_exceptions=raise_server_exceptions)


def test_full_http_end_to_end_investigation_and_submission_flow(
    client: TestClient,
    db_session: Session,
) -> None:
    attempt_id = _seed_attempt_with_threads(db_session)
    ws = f"/api/attempts/{attempt_id}/workspace"
    rev = 1

    # 1-2. Open and flag critical evidence E1..E4, mark noise on E9..E10
    for eid in ("E1", "E2", "E3", "E4"):
        r_open = client.post(f"{ws}/evidence/{eid}/open", json={"expected_revision": rev})
        assert r_open.status_code == 200
        rev = r_open.json()["revision"]

        r_flag = client.put(
            f"{ws}/evidence/{eid}/flag",
            json={"expected_revision": rev, "flag_status": "flagged_critical"},
        )
        assert r_flag.status_code == 200
        rev = r_flag.json()["revision"]

    for noise_id in ("E9", "E10"):
        r_noise = client.put(
            f"{ws}/evidence/{noise_id}/flag",
            json={"expected_revision": rev, "flag_status": "marked_noise"},
        )
        assert r_noise.status_code == 200
        rev = r_noise.json()["revision"]

    # 3. Triage all 5 findings F1..F5
    for fid, (cls_val, sev_val) in {
        "F1": ("True Positive", "Critical"),
        "F2": ("True Positive", "Critical"),
        "F3": ("True Positive", "High"),
        "F4": ("False Positive", "Low"),
        "F5": ("False Positive", "Informational"),
    }.items():
        r_tri = client.put(
            f"{ws}/triage/{fid}",
            json={"expected_revision": rev, "classification": cls_val, "severity": sev_val},
        )
        assert r_tri.status_code == 200
        rev = r_tri.json()["revision"]

    # 4. Reply to all 3 stakeholder threads
    for tid, text in (
        ("dpo_legal", _FULL_DPO_REPLY),
        ("client_security", _FULL_CLIENT_REPLY),
        ("marketing_manager", _FULL_MARKETING_REPLY),
    ):
        r_rep = client.post(
            f"{ws}/inbox/{tid}/replies",
            json={"expected_revision": rev, "reply_text": text},
        )
        assert r_rep.status_code == 201
        rev = r_rep.json()["revision"]

    # 5. Save complete submission draft
    r_draft = client.put(
        f"{ws}/submission",
        json={"expected_revision": rev, "submission": _full_submission_dict()},
    )
    assert r_draft.status_code == 200
    rev = r_draft.json()["revision"]

    # 6. Submit attempt via HTTP using saved draft (submission omitted)
    r_submit = client.post(
        f"/api/attempts/{attempt_id}/submit",
        json={"expected_revision": rev},
    )
    assert r_submit.status_code == 200
    body = r_submit.json()
    assert body["attempt_id"] == str(attempt_id)
    assert body["status"] == "submitted"
    assert body["revision"] == rev + 1
    assert body["total_score"] == 100.0
    assert body["grading_summary_mode"] == "deterministic_only"
    assert len(body["skill_scores"]) == 3
    assert sum(len(s["items"]) for s in body["skill_scores"]) == 38
    assert len(body["tone_provenance"]) == 3
    assert "answer_key" not in str(body).lower()
    assert "model_identifier" not in str(body).lower()

    # 7. Verify persisted DB state directly
    db_session.expire_all()
    att = db_session.get(Attempt, attempt_id)
    assert att is not None
    assert att.status == "submitted"
    assert att.revision == rev + 1
    assert db_session.execute(select(AssessmentSubmission)).scalars().all().__len__() == 1
    assert db_session.execute(select(AssessmentResult)).scalar_one().total_score == 100.0
    assert db_session.execute(select(SkillScore)).scalars().all().__len__() == 3
    assert db_session.execute(select(ScoreItem)).scalars().all().__len__() == 38
    assert db_session.execute(select(ToneGradingProvenance)).scalars().all().__len__() == 3
    assert (
        db_session.execute(
            select(Event).where(Event.attempt_id == attempt_id, Event.event_type == "attempt_submitted")
        )
        .scalars()
        .all()
        .__len__()
        == 1
    )


def test_submission_route_empty_defaults_partial_rejection_conflicts_and_llm_fallback(
    client: TestClient,
    db_engine: Engine,
    db_session: Session,
) -> None:
    # 1) Empty/default submission on fresh attempt succeeds
    empty_id = _seed_attempt_with_threads(db_session)
    r_empty = client.post(f"/api/attempts/{empty_id}/submit", json={"expected_revision": 1})
    assert r_empty.status_code == 200
    assert r_empty.json()["total_score"] == 7.0

    # Duplicate submit returns 409 attempt_already_submitted
    r_dup = client.post(f"/api/attempts/{empty_id}/submit", json={"expected_revision": 2})
    assert r_dup.status_code == 409
    assert r_dup.json()["code"] == "attempt_already_submitted"

    # 2) Partial submission payload rejected with 422
    partial_id = _seed_attempt_with_threads(db_session)
    r_partial = client.post(
        f"/api/attempts/{partial_id}/submit",
        json={"expected_revision": 1, "submission": {"timeline_note": "only one field"}},
    )
    assert r_partial.status_code == 422

    # 3) Unknown attempt -> 404
    r_missing = client.post(
        f"/api/attempts/{uuid.uuid4()}/submit",
        json={"expected_revision": 1},
    )
    assert r_missing.status_code == 404
    assert r_missing.json()["code"] == "attempt_not_found"

    # 4) Stale revision -> 409 revision_conflict
    r_open = client.post(
        f"/api/attempts/{partial_id}/workspace/evidence/E1/open",
        json={"expected_revision": 1},
    )
    assert r_open.status_code == 200
    r_stale = client.post(f"/api/attempts/{partial_id}/submit", json={"expected_revision": 1})
    assert r_stale.status_code == 409
    assert r_stale.json()["code"] == "revision_conflict"
    assert r_stale.json()["details"]["current_revision"] == 2

    # 5) Deterministic failure (bad rubric version) -> 500 generic error without internals
    bad_ver_id = _seed_attempt_with_threads(db_session, version="9.9.9")
    r_bad_ver = client.post(f"/api/attempts/{bad_ver_id}/submit", json={"expected_revision": 1})
    assert r_bad_ver.status_code == 500
    assert r_bad_ver.json()["code"] == "internal_error"
    assert "9.9.9" not in r_bad_ver.text
    assert "rubric" not in r_bad_ver.text.lower()

    # 6) LLM fallback via injected failing coordinator -> 200 deterministic_fallback
    fb_id = _seed_attempt_with_threads(db_session)
    fb_settings = Settings(
        llm_tone_enabled=True,
        llm_api_key=SecretStr("sk-super-secret-do-not-expose"),
        llm_model="gpt-4o-mini",
    )

    class _TimeoutProvider:
        def invoke(self, _req: ProviderRequest) -> ProviderResponse:
            raise ProviderTimeoutError("timed out")

    fb_coord = LLMToneCoordinator.create_isolated(fb_settings, provider_client=_TimeoutProvider())
    app, tc = _make_test_app_client(db_engine, settings=fb_settings, llm_tone_coordinator=fb_coord)
    try:
        with tc:
            assert tc.post(
                f"/api/attempts/{fb_id}/workspace/inbox/dpo_legal/replies",
                json={"expected_revision": 1, "reply_text": _FULL_DPO_REPLY},
            ).status_code == 201
            r_fb = tc.post(
                f"/api/attempts/{fb_id}/submit",
                json={"expected_revision": 2, "submission": _full_submission_dict()},
            )
        assert r_fb.status_code == 200
        fb_json = r_fb.json()
        assert fb_json["grading_summary_mode"] == "deterministic_fallback"
        assert "sk-super-secret-do-not-expose" not in r_fb.text
    finally:
        app.dependency_overrides.clear()


def test_error_mapping_covers_all_exception_families_and_hides_raw_secrets(
    db_engine: Engine,
) -> None:
    class _BrokenSubmissionService:
        def __init__(self, exc: Exception) -> None:
            self._exc = exc

        def submit_attempt(self, _attempt_id: uuid.UUID, _body: object) -> object:
            raise self._exc

    cases: list[tuple[Exception, int, str]] = [
        (InvalidSubmissionRequestError("Invalid submission payload."), 400, "invalid_request"),
        (SubmissionScoringError("Secret traceback sk-secret-123"), 500, "internal_error"),
        (SubmissionPersistenceError("sqlite:///secret.db constraint failed"), 500, "internal_error"),
        (SubmissionUnavailableError("Lock timeout sk-secret-456"), 503, "service_unavailable"),
        (RuntimeError("Unhandled explosion sk-secret-789 sqlite:///prod.db"), 500, "internal_error"),
    ]

    for exc, expected_status, expected_code in cases:
        app, tc = _make_test_app_client(db_engine, raise_server_exceptions=False)
        app.dependency_overrides[get_submission_service] = lambda e=exc: _BrokenSubmissionService(e)
        try:
            with tc:
                resp = tc.post(
                    f"/api/attempts/{uuid.uuid4()}/submit",
                    json={"expected_revision": 1},
                )
            assert resp.status_code == expected_status
            payload = resp.json()
            assert set(payload.keys()) == {"code", "message", "details"}
            assert payload["code"] == expected_code
            assert "sk-secret" not in resp.text
            assert "sqlite" not in resp.text.lower()
            assert "traceback" not in resp.text.lower()
        finally:
            app.dependency_overrides.clear()


def test_lifespan_coordinator_reuse_idempotent_shutdown_and_health(
    db_engine: Engine,
) -> None:
    # 1) App imports/starts cleanly without an API key when LLM is disabled; health works
    disabled_app, disabled_tc = _make_test_app_client(
        db_engine,
        settings=Settings(llm_tone_enabled=False, llm_api_key=SecretStr("")),
    )
    try:
        with disabled_tc:
            health = disabled_tc.get("/health")
            assert health.status_code == 200
            assert health.json()["status"] == "ok"
            assert disabled_app.state.llm_tone_coordinator is None
    finally:
        disabled_app.dependency_overrides.clear()

    # 2) App with LLM enabled initializes one shared coordinator reused across requests and shuts down cleanly
    enabled_settings = Settings(
        llm_tone_enabled=True,
        llm_api_key=SecretStr("sk-shared-lifespan-key"),
        llm_model="gpt-4o-mini",
    )
    seen_coordinator_ids: list[int] = []

    app = create_app(settings=enabled_settings)

    @app.get("/_test/coordinator-id")
    def _inspect_coord(coord=Depends(get_llm_tone_coordinator)) -> dict[str, int]:
        assert coord is not None
        seen_coordinator_ids.append(id(coord))
        return {"coord_id": id(coord)}

    with TestClient(app) as tc:
        r1 = tc.get("/_test/coordinator-id")
        r2 = tc.get("/_test/coordinator-id")
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert seen_coordinator_ids[0] == seen_coordinator_ids[1]
        shared_coord = app.state.llm_tone_coordinator
        assert isinstance(shared_coord, LLMToneCoordinator)
        assert shared_coord is get_shared_llm_tone_coordinator(enabled_settings)
        assert shared_coord.is_closed is False

    # After lifespan exits, shared coordinator is closed and idempotent shutdown does not error
    assert shared_coord.is_closed is True
    assert shared_coord.in_flight_slots == 0
    shared_coord.shutdown(wait=True)

    # 3) Injected fake coordinator lifecycle spy has shutdown(wait=True) invoked once
    class _SpyCoordinator:
        def __init__(self) -> None:
            self.is_closed = False
            self.shutdown_calls: list[bool] = []

        def shutdown(self, *, wait: bool = True) -> None:
            self.is_closed = True
            self.shutdown_calls.append(wait)

    spy = _SpyCoordinator()
    fake_app, fake_tc = _make_test_app_client(
        db_engine,
        settings=Settings(llm_tone_enabled=True, llm_api_key=SecretStr("sk-fake")),
        llm_tone_coordinator=spy,
    )
    try:
        with fake_tc:
            assert fake_tc.get("/health").status_code == 200
        assert spy.is_closed is True
        assert spy.shutdown_calls == [True]
    finally:
        fake_app.dependency_overrides.clear()


def test_submission_route_contains_no_scoring_or_orm_logic() -> None:
    source = inspect.getsource(submissions_route_mod)
    tree = ast.parse(source)
    imported_modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            imported_modules.append(node.module)

    forbidden_prefixes = (
        "app.services.scoring",
        "app.services.data_loader",
        "app.models",
        "sqlalchemy",
    )
    assert not any(mod.startswith(forbidden_prefixes) for mod in imported_modules)


def test_lifespan_coordinator_ownership_across_multiple_apps(db_engine: Engine) -> None:
    shared_settings = Settings(
        llm_tone_enabled=True,
        llm_api_key=SecretStr("sk-multi-app-shared"),
        llm_model="gpt-4o-mini",
    )

    app1, tc1 = _make_test_app_client(db_engine, settings=shared_settings)
    app2, tc2 = _make_test_app_client(db_engine, settings=shared_settings)
    disabled_app, disabled_tc = _make_test_app_client(
        db_engine,
        settings=Settings(llm_tone_enabled=False, llm_api_key=SecretStr("")),
    )

    class _InjectedCoordinator:
        def __init__(self) -> None:
            self.is_closed = False
            self.shutdown_calls = 0

        def shutdown(self, *, wait: bool = True) -> None:
            self.is_closed = True
            self.shutdown_calls += 1

    injected = _InjectedCoordinator()
    injected_app, injected_tc = _make_test_app_client(
        db_engine,
        settings=shared_settings,
        llm_tone_coordinator=injected,
    )

    with tc1:
        shared_coord = app1.state.llm_tone_coordinator
        assert isinstance(shared_coord, LLMToneCoordinator)
        assert shared_coord.is_closed is False

        # Second shared app acquires lease on the exact same coordinator (no duplicate)
        with tc2:
            assert app2.state.llm_tone_coordinator is shared_coord

            # LLM-disabled app starting/stopping must NOT close shared coordinator
            with disabled_tc:
                assert disabled_tc.get("/health").status_code == 200
            assert shared_coord.is_closed is False

            # App with injected coordinator starting/stopping closes ONLY injected coordinator
            with injected_tc:
                assert injected_tc.get("/health").status_code == 200
                assert shared_coord.is_closed is False
            assert injected.is_closed is True
            assert injected.shutdown_calls == 1
            assert shared_coord.is_closed is False

        # After tc2 exits while tc1 is still active, shared_coord MUST remain open
        assert shared_coord.is_closed is False
        assert get_shared_llm_tone_coordinator(shared_settings) is shared_coord

    # Once last owner (tc1) exits, shared_coord shuts down cleanly
    assert shared_coord.is_closed is True

    # Repeated release/shutdown calls remain safe & idempotent
    release_shared_llm_tone_coordinator(wait=True)
    release_shared_llm_tone_coordinator(wait=True)
    shutdown_shared_llm_tone_coordinator(wait=True)

    app1.dependency_overrides.clear()
    app2.dependency_overrides.clear()
    disabled_app.dependency_overrides.clear()
    injected_app.dependency_overrides.clear()


def test_repository_dependency_creates_no_unused_request_session_and_uses_test_engine(
    monkeypatch: pytest.MonkeyPatch,
    db_engine: Engine,
    db_session: Session,
) -> None:
    attempt_id = _seed_attempt_with_threads(db_session)

    # 1) Default/production SessionLocal must never be invoked when overridden
    def _forbid_prod_session_local(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("Production SessionLocal must not be called when overridden.")

    monkeypatch.setattr(db_mod, "SessionLocal", _forbid_prod_session_local)
    monkeypatch.setattr(deps_mod, "SessionLocal", _forbid_prod_session_local)

    # 2) Track every session opened by the test session_factory and fail if get_db is called
    opened_sessions: list[Session] = []
    closed_sessions: list[bool] = []

    class _TrackedSession(Session):
        def close(self) -> None:
            closed_sessions.append(True)
            super().close()

    class _TrackedSessionMaker(sessionmaker):  # type: ignore[type-arg]
        def __call__(self, **local_kw: object) -> Session:
            sess = super().__call__(**local_kw)
            opened_sessions.append(sess)
            return sess

    tracked_factory = _TrackedSessionMaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=_TrackedSession,
    )

    def _forbid_get_db() -> object:
        raise AssertionError("get_db() must not be invoked for repository-backed routes.")

    app = create_app(session_factory=tracked_factory)
    app.dependency_overrides[get_session_factory] = lambda: tracked_factory
    app.dependency_overrides[get_db] = _forbid_get_db

    try:
        with TestClient(app) as tc:
            # Workspace mutation opens exactly 1 write session and closes it with no open tx
            r_ws = tc.post(
                f"/api/attempts/{attempt_id}/workspace/evidence/E1/open",
                json={"expected_revision": 1},
            )
            assert r_ws.status_code == 200
            assert len(opened_sessions) == 1
            assert len(closed_sessions) == 1
            assert opened_sessions[0].in_transaction() is False

            # Submission opens 2 independent sessions (1 read, 1 write) and closes both cleanly
            r_sub = tc.post(
                f"/api/attempts/{attempt_id}/submit",
                json={"expected_revision": 2},
            )
            assert r_sub.status_code == 200
            assert len(opened_sessions) == 3
            assert len(closed_sessions) == 3
            assert opened_sessions[1] is not opened_sessions[2]
            assert all(s.in_transaction() is False for s in opened_sessions)
    finally:
        app.dependency_overrides.clear()

    # Confirm persisted state landed in the test db_engine
    db_session.expire_all()
    att = db_session.get(Attempt, attempt_id)
    assert att is not None
    assert att.status == "submitted"
    assert att.revision == 3


def test_lifespan_default_engine_lease_ownership_across_apps(
    monkeypatch: pytest.MonkeyPatch,
    db_engine: Engine,
    tmp_path: Path,
) -> None:
    from app import main as main_mod

    default_url = f"sqlite:///{tmp_path / f'default_shared_{uuid.uuid4().hex}.db'}"
    shared_default_engine = db_mod.create_db_engine(default_url)
    shared_default_session_local = sessionmaker(
        bind=shared_default_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    dispose_calls = 0
    orig_dispose = shared_default_engine.dispose

    def _spy_dispose(*args: object, **kwargs: object) -> None:
        nonlocal dispose_calls
        dispose_calls += 1
        orig_dispose(*args, **kwargs)

    monkeypatch.setattr(shared_default_engine, "dispose", _spy_dispose)
    monkeypatch.setattr(db_mod, "engine", shared_default_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", shared_default_session_local)
    monkeypatch.setattr(main_mod, "SessionLocal", shared_default_session_local)

    injected_factory = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )

    try:
        assert db_mod.get_default_engine_lease_count() == 0

        app1 = create_app()
        app2 = create_app()
        injected_app = create_app(session_factory=injected_factory)

        assert app1.state.db_session_factory is shared_default_session_local
        assert app2.state.db_session_factory is shared_default_session_local
        assert (
            app1.state.db_session_factory.kw["bind"]
            is app2.state.db_session_factory.kw["bind"]
            is shared_default_engine
        )

        with TestClient(app1) as tc1:
            assert db_mod.get_default_engine_lease_count() == 1
            assert dispose_calls == 0

            with TestClient(app2) as tc2:
                assert db_mod.get_default_engine_lease_count() == 2
                assert dispose_calls == 0

                # App with injected session_factory must not touch default engine lease count
                with TestClient(injected_app) as tc_inj:
                    assert db_mod.get_default_engine_lease_count() == 2
                    assert tc_inj.get("/health").status_code == 200
                assert db_mod.get_default_engine_lease_count() == 2
                assert dispose_calls == 0

                assert tc1.get("/health").status_code == 200
                assert tc2.get("/health").status_code == 200

            # Closing app2 while app1 is active must NOT dispose the shared engine
            assert db_mod.get_default_engine_lease_count() == 1
            assert dispose_calls == 0
            assert tc1.get("/health").status_code == 200

        # Closing final owning app (app1) disposes the shared engine exactly once
        assert db_mod.get_default_engine_lease_count() == 0
        assert dispose_calls == 1

        # Repeated release is safe and idempotent
        assert db_mod.release_default_engine_lease() is False
        assert db_mod.release_default_engine_lease() is False
        assert db_mod.get_default_engine_lease_count() == 0
        assert dispose_calls == 1
    finally:
        shared_default_engine.dispose()


def test_default_engine_lease_disposal_is_atomic_with_concurrent_acquire(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    default_url = f"sqlite:///{tmp_path / f'atomic_lease_{uuid.uuid4().hex}.db'}"
    shared_default_engine = db_mod.create_db_engine(default_url)
    orig_dispose = shared_default_engine.dispose

    dispose_entered = threading.Event()
    allow_dispose_finish = threading.Event()
    acquire_started = threading.Event()
    acquire_completed = threading.Event()
    events_log: list[str] = []
    log_lock = threading.Lock()
    dispose_count = 0

    def _instrumented_dispose(*args: object, **kwargs: object) -> None:
        nonlocal dispose_count
        with log_lock:
            dispose_count += 1
            call_num = dispose_count
            events_log.append(f"dispose_{call_num}_start")
        if call_num == 1:
            dispose_entered.set()
            assert allow_dispose_finish.wait(timeout=3.0)
        orig_dispose(*args, **kwargs)
        with log_lock:
            events_log.append(f"dispose_{call_num}_end")

    monkeypatch.setattr(shared_default_engine, "dispose", _instrumented_dispose)
    monkeypatch.setattr(db_mod, "engine", shared_default_engine)

    try:
        assert db_mod.get_default_engine_lease_count() == 0
        assert db_mod.acquire_default_engine_lease() is shared_default_engine
        assert db_mod.get_default_engine_lease_count() == 1

        release_results: list[bool] = []

        def _release_worker() -> None:
            release_results.append(db_mod.release_default_engine_lease())

        def _acquire_worker() -> None:
            acquire_started.set()
            acquired = db_mod.acquire_default_engine_lease()
            assert acquired is shared_default_engine
            with log_lock:
                events_log.append("acquire_done")
            acquire_completed.set()

        t_release = threading.Thread(target=_release_worker)
        t_acquire = threading.Thread(target=_acquire_worker)

        t_release.start()
        assert dispose_entered.wait(timeout=2.0)

        # Start concurrent acquire while release is inside engine.dispose()
        t_acquire.start()
        assert acquire_started.wait(timeout=2.0)
        assert not acquire_completed.wait(timeout=0.05)
        assert t_acquire.is_alive()

        # Unblock disposal -> acquire now completes strictly after dispose_1_end
        allow_dispose_finish.set()
        t_release.join(timeout=3.0)
        t_acquire.join(timeout=3.0)

        assert release_results == [True]
        assert acquire_completed.is_set()
        assert db_mod.get_default_engine_lease_count() == 1
        assert events_log == ["dispose_1_start", "dispose_1_end", "acquire_done"]

        # Acquired engine remains usable for the new lease holder
        with shared_default_engine.connect() as conn:
            assert conn.execute(text("SELECT 1")).scalar_one() == 1

        # Subsequent final release disposes the engine once for this second lease cycle
        assert db_mod.release_default_engine_lease() is True
        assert db_mod.get_default_engine_lease_count() == 0
        assert events_log == [
            "dispose_1_start",
            "dispose_1_end",
            "acquire_done",
            "dispose_2_start",
            "dispose_2_end",
        ]

        # Disposal exception keeps lease count consistent (0) and releases lock cleanly
        def _failing_dispose(*_args: object, **_kwargs: object) -> None:
            raise RuntimeError("simulated dispose failure")

        monkeypatch.setattr(shared_default_engine, "dispose", _failing_dispose)
        db_mod.acquire_default_engine_lease()
        assert db_mod.get_default_engine_lease_count() == 1
        with pytest.raises(RuntimeError, match="simulated dispose failure"):
            db_mod.release_default_engine_lease()
        assert db_mod.get_default_engine_lease_count() == 0
        assert db_mod.release_default_engine_lease() is False

        # Subsequent acquire/release cycle works normally without deadlock
        monkeypatch.setattr(shared_default_engine, "dispose", orig_dispose)
        db_mod.acquire_default_engine_lease()
        assert db_mod.get_default_engine_lease_count() == 1
        assert db_mod.release_default_engine_lease() is True
        assert db_mod.get_default_engine_lease_count() == 0
    finally:
        monkeypatch.setattr(shared_default_engine, "dispose", orig_dispose)
        shared_default_engine.dispose()


def test_http_flag_before_open_cannot_bypass_skill1_and_multi_reply_selects_latest(
    client: TestClient,
    db_session: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.repositories import attempt_repository as repo_mod

    attempt_id = _seed_attempt_with_threads(db_session)
    ws = f"/api/attempts/{attempt_id}/workspace"

    # Freeze clock to verify server monotonicity preserves real sequence & prevents ties
    frozen_now = datetime(2026, 11, 18, 11, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(repo_mod, "utcnow", lambda: frozen_now)

    # 1. Flag E1 critical BEFORE opening E1 -> subsequent open cannot be backdated (422)
    #    and server-timed open strictly follows the flag event, earning 0 pts on S1-A1.
    r_flag_first = client.put(
        f"{ws}/evidence/E1/flag",
        json={"expected_revision": 1, "flag_status": "flagged_critical"},
    )
    assert r_flag_first.status_code == 200
    assert (
        client.post(
            f"{ws}/evidence/E1/open",
            json={"expected_revision": 2, "opened_at": "2020-01-01T00:00:00Z"},
        ).status_code
        == 422
    )
    r_open_late = client.post(
        f"{ws}/evidence/E1/open",
        json={"expected_revision": 2},
    )
    assert r_open_late.status_code == 200
    rev = r_open_late.json()["revision"]

    # Open then flag E2 normally (even under frozen clock, flag gets +1us -> passes S1-A2)
    r_e2_open = client.post(f"{ws}/evidence/E2/open", json={"expected_revision": rev})
    assert r_e2_open.status_code == 200
    r_e2_flag = client.put(
        f"{ws}/evidence/E2/flag",
        json={"expected_revision": r_e2_open.json()["revision"], "flag_status": "flagged_critical"},
    )
    assert r_e2_flag.status_code == 200
    rev = r_e2_flag.json()["revision"]

    # 2. Submit multiple replies to dpo_legal under frozen clock: first weak, second full.
    #    Server monotonicity guarantees strictly increasing timestamps so Skill 3 scores latest.
    r_rep_1 = client.post(
        f"{ws}/inbox/dpo_legal/replies",
        json={"expected_revision": rev, "reply_text": "Initial incomplete note."},
    )
    assert r_rep_1.status_code == 201
    r_rep_2 = client.post(
        f"{ws}/inbox/dpo_legal/replies",
        json={"expected_revision": r_rep_1.json()["revision"], "reply_text": _FULL_DPO_REPLY},
    )
    assert r_rep_2.status_code == 201
    rev = r_rep_2.json()["revision"]

    r_sub = client.post(
        f"/api/attempts/{attempt_id}/submit",
        json={"expected_revision": rev, "submission": _full_submission_dict()},
    )
    assert r_sub.status_code == 200
    body = r_sub.json()

    s1_items = {item["criterion_id"]: item for item in body["skill_scores"][0]["items"]}
    assert s1_items["S1-A1"]["awarded_points"] == 0.0
    assert s1_items["S1-A1"]["passed"] is False
    assert "before it was opened" in s1_items["S1-A1"]["explanation"]
    assert s1_items["S1-A2"]["awarded_points"] == 4.0
    assert s1_items["S1-A2"]["passed"] is True

    s3_items = {item["criterion_id"]: item for item in body["skill_scores"][2]["items"]}
    assert s3_items["S3-DPO-FACT"]["awarded_points"] == 4.0
    assert s3_items["S3-DPO-NEXT"]["awarded_points"] == 2.0
    assert s3_items["S3-DPO-CLAIMS"]["awarded_points"] == 2.0
