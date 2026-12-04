"""Tests for SQLite BEGIN IMMEDIATE lifecycle, locking retries, submission persistence, and rollback."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import threading
import time
import uuid

from pydantic import SecretStr
import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.database import (
    DatabaseLockError,
    create_db_engine,
    is_sqlite_immediate_tx_active,
    read_transaction,
    write_transaction,
)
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
)
from app.repositories import (
    AttemptAlreadySubmittedError,
    AttemptRepository,
    ReconciliationError,
    RevisionConflictError,
)
from app.schemas.submission import AssessmentSubmissionPayload
from app.services.scoring.contracts import ScoringResult
from app.services.scoring.engine import evaluate_deterministic_assessment
from app.services.scoring.llm_tone import (
    LLMToneCoordinator,
    ProviderRequest,
    ProviderResponse,
    evaluate_tone_and_reconcile,
)
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


def _make_file_db(
    tmp_path: Path,
    *,
    busy_timeout_ms: int = 5000,
) -> tuple[str, object, sessionmaker[Session]]:
    db_file = tmp_path / f"tx_{uuid.uuid4().hex}.db"
    db_url = f"sqlite:///{db_file}"
    eng = create_db_engine(db_url, sqlite_busy_timeout_ms=busy_timeout_ms)
    Base.metadata.create_all(bind=eng)
    factory = sessionmaker(
        bind=eng,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    return str(db_file), eng, factory


def test_sqlite_trace_proves_begin_immediate_precedes_select_and_resets_contextvar(
    tmp_path: Path,
) -> None:
    _db_path, eng, factory = _make_file_db(tmp_path)
    try:
        with factory() as session:
            att = Attempt(assessment_version="1.0.0")
            session.add(att)
            session.commit()
            attempt_id = att.id

        traced_sql: list[str] = []

        @event.listens_for(eng, "connect")
        def _attach_trace(dbapi_conn: sqlite3.Connection, _rec: object) -> None:
            dbapi_conn.set_trace_callback(traced_sql.append)

        # Dispose existing pooled connections so the next checkout attaches trace_callback
        eng.dispose()

        traced_sql.clear()
        with read_transaction(factory) as r_sess:
            assert is_sqlite_immediate_tx_active() is False
            r_sess.execute(select(Attempt).where(Attempt.id == attempt_id)).scalar_one()

        read_begins = [sql for sql in traced_sql if sql.strip().upper().startswith("BEGIN")]
        assert "BEGIN" in read_begins
        assert "BEGIN IMMEDIATE" not in read_begins

        traced_sql.clear()
        listener_connections: list[object] = []

        @event.listens_for(Event, "before_insert")
        def _capture_conn(_mapper: object, connection: object, _target: Event) -> None:
            listener_connections.append(connection.connection.dbapi_connection)  # type: ignore[attr-defined]

        try:
            with write_transaction(factory) as w_sess:
                # ContextVar must already be reset once write_transaction yields
                assert is_sqlite_immediate_tx_active() is False
                conn = w_sess.connection()
                body_dbapi_conn = conn.connection.dbapi_connection
                assert conn.in_transaction()

                w_sess.execute(select(Attempt).where(Attempt.id == attempt_id)).scalar_one()
                w_sess.add(
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_opened",
                        entity_type="evidence",
                        entity_id="E1",
                        payload={"evidence_id": "E1"},
                    )
                )
                w_sess.flush()
                assert listener_connections == [body_dbapi_conn]
        finally:
            event.remove(Event, "before_insert", _capture_conn)

        assert is_sqlite_immediate_tx_active() is False

        # Trace must prove BEGIN IMMEDIATE executed BEFORE the attempt SELECT
        immediate_idx = next(
            i for i, sql in enumerate(traced_sql) if sql.strip().upper() == "BEGIN IMMEDIATE"
        )
        select_idx = next(
            i for i, sql in enumerate(traced_sql) if "FROM attempts" in sql
        )
        assert immediate_idx < select_idx
        assert "COMMIT" in traced_sql[-1].upper()
    finally:
        eng.dispose()


def test_sqlite_lock_contention_bounded_retry_exhaustion_and_no_body_replay(
    tmp_path: Path,
) -> None:
    db_path, eng, factory = _make_file_db(tmp_path, busy_timeout_ms=30)
    try:
        with factory() as session:
            att = Attempt(assessment_version="1.0.0")
            session.add(att)
            session.commit()
            attempt_id = att.id

        # 1) Transient lock released before retry budget runs out -> succeeds once
        lock_held = threading.Event()

        def _hold_and_release_soon() -> None:
            blocker = sqlite3.connect(db_path, isolation_level=None)
            try:
                blocker.execute("BEGIN IMMEDIATE")
                lock_held.set()
                time.sleep(0.08)
                blocker.execute("COMMIT")
            finally:
                blocker.close()

        releaser = threading.Thread(target=_hold_and_release_soon)
        releaser.start()
        assert lock_held.wait(timeout=2.0)
        body_calls = 0
        try:
            with write_transaction(
                factory,
                max_lock_retries=4,
                retry_base_delay_seconds=0.04,
                retry_jitter_seconds=0.0,
            ) as session:
                body_calls += 1
                session.add(
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_opened",
                        entity_type="evidence",
                        entity_id="E1",
                        payload={"evidence_id": "E1"},
                    )
                )
        finally:
            releaser.join(timeout=2.0)

        assert body_calls == 1
        assert is_sqlite_immediate_tx_active() is False

        # 2) Exhausted lock retry budget -> raises DatabaseLockError without entering body
        blocker2 = sqlite3.connect(db_path, isolation_level=None)
        blocker2.execute("BEGIN IMMEDIATE")
        body_calls_exhausted = 0
        try:
            with pytest.raises(DatabaseLockError):
                with write_transaction(
                    factory,
                    max_lock_retries=1,
                    retry_base_delay_seconds=0.01,
                    retry_jitter_seconds=0.0,
                ) as _session:
                    body_calls_exhausted += 1
        finally:
            blocker2.execute("ROLLBACK")
            blocker2.close()

        assert body_calls_exhausted == 0
        assert is_sqlite_immediate_tx_active() is False

        # 3) Failure INSIDE transaction body (even OperationalError 'database is locked')
        #    is NEVER retried or replayed and rolls back cleanly.
        body_calls_failure = 0
        with pytest.raises(OperationalError, match="database is locked"):
            with write_transaction(
                factory,
                max_lock_retries=3,
                retry_base_delay_seconds=0.01,
                retry_jitter_seconds=0.0,
            ) as session:
                body_calls_failure += 1
                session.add(
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_opened",
                        entity_type="evidence",
                        entity_id="E2",
                        payload={"evidence_id": "E2"},
                    )
                )
                session.flush()
                raise OperationalError("INSERT", {}, Exception("database is locked"))

        assert body_calls_failure == 1
        assert is_sqlite_immediate_tx_active() is False
        with factory() as session:
            eids = session.execute(
                select(Event.entity_id).where(Event.attempt_id == attempt_id)
            ).scalars().all()
            assert eids == ["E1"]
    finally:
        eng.dispose()


def _seed_gradable_attempt(factory: sessionmaker[Session]) -> uuid.UUID:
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


def test_finalize_submission_atomic_persists_all_records_and_handles_llm_and_races(
    tmp_path: Path,
) -> None:
    _db_path, eng, factory = _make_file_db(tmp_path)
    try:
        attempt_id = _seed_gradable_attempt(factory)
        repo = AttemptRepository(factory)

        class _FakeProvider:
            def invoke(self, _req: ProviderRequest) -> ProviderResponse:
                return ProviderResponse(
                    content_text='{"score": 2, "rationale": "Clear, calm, and well structured."}'
                )

        settings = Settings(
            llm_tone_enabled=True,
            llm_api_key=SecretStr("sk-test-fake"),
            llm_model="gpt-4o-mini",
        )
        coordinator = LLMToneCoordinator.create_isolated(settings, provider_client=_FakeProvider())
        try:
            payload = AssessmentSubmissionPayload(
                correlated_evidence_ids=["E1", "E3"],
                timeline_note="PutBucketPolicy at 08:31 UTC enabled 08:47 UTC GetObject downloads.",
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
                containment_order=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
                containment_rationale="Stop public exposure while preserving forensic logs.",
            )
            rev, snap = repo.load_snapshot_for_submission(
                attempt_id,
                expected_revision=1,
                submission_override=payload,
            )
            baseline = evaluate_deterministic_assessment(snap)
            scoring_result = evaluate_tone_and_reconcile(
                snap,
                baseline,
                coordinator=coordinator,
                settings=settings,
            )
        finally:
            coordinator.shutdown()

        persisted = repo.finalize_submission_atomic(
            attempt_id=attempt_id,
            expected_revision=rev,
            scoring_result=scoring_result,
            submission_payload=payload,
            model_identifier=settings.llm_model,
        )
        assert persisted.status == "submitted"
        assert persisted.revision == 2

        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            assert att.status == "submitted"
            assert att.revision == 2
            assert att.submitted_at is not None

            assert session.execute(select(AssessmentSubmission)).scalars().all().__len__() == 1
            res = session.execute(select(AssessmentResult)).scalar_one()
            assert res.total_score == scoring_result.total_score
            assert res.grading_summary_mode == "hybrid_all_llm"
            assert res.llm_points_awarded == 6.0

            skills = session.execute(select(SkillScore)).scalars().all()
            items = session.execute(select(ScoreItem)).scalars().all()
            provs = session.execute(select(ToneGradingProvenance)).scalars().all()
            submit_events = session.execute(
                select(Event).where(
                    Event.attempt_id == attempt_id,
                    Event.event_type == "attempt_submitted",
                )
            ).scalars().all()

            assert len(skills) == 3
            assert len(items) == 38
            assert len(provs) == 3
            assert all(p.model_identifier == "gpt-4o-mini" for p in provs)
            assert len(submit_events) == 1

        # Duplicate submission fails cleanly
        with pytest.raises(AttemptAlreadySubmittedError):
            repo.finalize_submission_atomic(
                attempt_id=attempt_id,
                expected_revision=2,
                scoring_result=scoring_result,
            )

        # Concurrent submit race on a fresh attempt: 1 succeeds, 1 fails with conflict/submitted
        race_id = _seed_gradable_attempt(factory)
        _, race_snap = repo.load_snapshot_for_submission(race_id)
        race_base = evaluate_deterministic_assessment(race_snap)
        race_result = evaluate_tone_and_reconcile(
            race_snap,
            race_base,
            settings=Settings(llm_tone_enabled=False),
        )

        barrier = threading.Barrier(2)

        def _submit_worker() -> str:
            barrier.wait(timeout=2.0)
            try:
                repo.finalize_submission_atomic(
                    attempt_id=race_id,
                    expected_revision=1,
                    scoring_result=race_result,
                )
                return "ok"
            except (AttemptAlreadySubmittedError, RevisionConflictError):
                return "conflict"

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_submit_worker)
            f2 = pool.submit(_submit_worker)
            outcomes = sorted([f1.result(timeout=5.0), f2.result(timeout=5.0)])

        assert outcomes == ["conflict", "ok"]
        with factory() as session:
            assert (
                session.execute(
                    select(AssessmentResult).where(AssessmentResult.attempt_id == race_id)
                )
                .scalars()
                .all()
                .__len__()
                == 1
            )
    finally:
        eng.dispose()


def test_finalize_submission_rollback_on_mid_transaction_failure_and_reconciliation_guard(
    tmp_path: Path,
) -> None:
    _db_path, eng, factory = _make_file_db(tmp_path)
    try:
        attempt_id = _seed_gradable_attempt(factory)
        repo = AttemptRepository(factory)
        _, snap = repo.load_snapshot_for_submission(attempt_id)
        baseline = evaluate_deterministic_assessment(snap)
        scoring_result: ScoringResult = evaluate_tone_and_reconcile(
            snap,
            baseline,
            settings=Settings(llm_tone_enabled=False),
        )

        # 1. Mismatched attempt_id rejected before opening a write transaction
        with pytest.raises(ReconciliationError, match="attempt_id"):
            repo.finalize_submission_atomic(
                attempt_id=uuid.uuid4(),
                expected_revision=1,
                scoring_result=scoring_result,
            )

        # 2. Simulated failure mid-transaction (after all child inserts, on ToneGradingProvenance flush)
        def _boom(_mapper: object, _conn: object, _target: object) -> None:
            raise RuntimeError("Simulated DB flush error")

        event.listen(ToneGradingProvenance, "before_insert", _boom)
        try:
            with pytest.raises(RuntimeError, match="Simulated DB flush error"):
                repo.finalize_submission_atomic(
                    attempt_id=attempt_id,
                    expected_revision=1,
                    scoring_result=scoring_result,
                )
        finally:
            event.remove(ToneGradingProvenance, "before_insert", _boom)

        # Every single inserted row must be rolled back; Attempt stays in_progress at revision 1
        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            assert att.status == "in_progress"
            assert att.revision == 1
            assert att.submitted_at is None
            assert session.execute(select(AssessmentSubmission)).scalars().all() == []
            assert session.execute(select(AssessmentResult)).scalars().all() == []
            assert session.execute(select(SkillScore)).scalars().all() == []
            assert session.execute(select(ScoreItem)).scalars().all() == []
            assert session.execute(select(ToneGradingProvenance)).scalars().all() == []
            assert (
                session.execute(
                    select(Event).where(
                        Event.attempt_id == attempt_id,
                        Event.event_type == "attempt_submitted",
                    )
                )
                .scalars()
                .all()
                == []
            )
    finally:
        eng.dispose()
