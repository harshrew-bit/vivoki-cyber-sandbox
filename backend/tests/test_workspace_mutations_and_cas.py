"""Tests for all seven atomic workspace mutations and expected_revision CAS."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.database import create_db_engine
from app.models import (
    AssessmentSubmission,
    Attempt,
    Base,
    Event,
    EvidenceItem,
    InboxReply,
    InboxThread,
    TriageDecision,
)
from app.repositories import (
    AttemptAlreadySubmittedError,
    AttemptNotFoundError,
    AttemptRepository,
    RevisionConflictError,
    SnapshotConsistencyError,
)
from app.schemas.submission import AssessmentSubmissionPayload


def _make_session_factory(tmp_path: Path) -> tuple[object, sessionmaker[Session]]:
    db_url = f"sqlite:///{tmp_path / f'ws_{uuid.uuid4().hex}.db'}"
    eng = create_db_engine(db_url)
    Base.metadata.create_all(bind=eng)
    factory = sessionmaker(
        bind=eng,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    return eng, factory


def test_all_seven_workspace_mutations_increment_revision_and_append_events_atomically(
    tmp_path: Path,
) -> None:
    eng, factory = _make_session_factory(tmp_path)
    try:
        with factory() as session:
            attempt = Attempt(assessment_version="1.0.0")
            session.add(attempt)
            session.flush()
            attempt_id = attempt.id
            session.add(
                InboxThread(
                    attempt_id=attempt_id,
                    thread_id="dpo_legal",
                    stakeholder_role="DPO & Legal",
                    subject="INC-2026-0142",
                    status="unread",
                )
            )
            session.commit()

        repo = AttemptRepository(factory)

        # 1. open_evidence (revision 1 -> 2)
        res1 = repo.open_evidence(
            attempt_id,
            expected_revision=1,
            evidence_id="E1",
        )
        assert res1.revision == 2
        assert res1.record.flag_status == "unreviewed"
        assert res1.record.opened_at is not None
        first_opened_at = res1.record.opened_at.replace(tzinfo=timezone.utc)

        # Second open preserves original opened_at while bumping revision (2 -> 3)
        res1b = repo.open_evidence(
            attempt_id,
            expected_revision=2,
            evidence_id="E1",
        )
        assert res1b.revision == 3
        assert res1b.record.opened_at is not None
        assert res1b.record.opened_at.replace(tzinfo=timezone.utc) == first_opened_at

        # 2. set_evidence_flag (3 -> 4)
        res2 = repo.set_evidence_flag(
            attempt_id,
            expected_revision=3,
            evidence_id="E1",
            flag_status="flagged_critical",
        )
        assert res2.revision == 4
        assert res2.record.flag_status == "flagged_critical"

        # 3. update_evidence_notes (4 -> 5)
        res3 = repo.update_evidence_notes(
            attempt_id,
            expected_revision=4,
            evidence_id="E1",
            notes="Public policy introduced at 08:31Z.",
        )
        assert res3.revision == 5
        assert res3.record.notes == "Public policy introduced at 08:31Z."

        # 4. upsert_triage_decision (5 -> 6, then update 6 -> 7)
        res4a = repo.upsert_triage_decision(
            attempt_id,
            expected_revision=5,
            finding_id="F1",
            classification="True Positive",
            severity="High",
            notes="Initial triage",
        )
        assert res4a.revision == 6
        res4b = repo.upsert_triage_decision(
            attempt_id,
            expected_revision=6,
            finding_id="F1",
            classification="True Positive",
            severity="Critical",
            notes="Escalated to Critical",
        )
        assert res4b.revision == 7
        assert res4b.record.severity == "Critical"

        # 5. update_inbox_thread_status (7 -> 8)
        res5 = repo.update_inbox_thread_status(
            attempt_id,
            expected_revision=7,
            thread_id="dpo_legal",
            status="open",
        )
        assert res5.revision == 8
        assert res5.record.status == "open"

        # 6. create_inbox_reply (8 -> 9)
        res6 = repo.create_inbox_reply(
            attempt_id,
            expected_revision=8,
            thread_id="dpo_legal",
            reply_text="Confirmed KYC bucket exposure; escalation initiated.",
        )
        assert res6.revision == 9
        assert res6.record.reply_text.startswith("Confirmed")

        # 7. save_submission_draft (9 -> 10, then full replacement 10 -> 11)
        draft_v1 = AssessmentSubmissionPayload(
            correlated_evidence_ids=["E1"],
            timeline_note="Initial draft",
            fact_vs_assumption={"FVA-1": "fact"},
            data_sensitivity="Restricted / KYC-PII",
            regulatory_policy_ids=["GDPR_ART_33"],
            notification_decision="escalate_dpo_assess_72h",
            containment_actions=["restrict_public_bucket_access"],
            containment_order=["restrict_public_bucket_access"],
            containment_rationale="Stop exposure",
        )
        res7a = repo.save_submission_draft(attempt_id, expected_revision=9, payload=draft_v1)
        assert res7a.revision == 10

        draft_v2 = AssessmentSubmissionPayload(
            correlated_evidence_ids=["E1", "E3"],
            timeline_note="Replaced draft",
            fact_vs_assumption={},
            data_sensitivity=None,
            regulatory_policy_ids=[],
            notification_decision=None,
            containment_actions=[],
            containment_order=[],
            containment_rationale="",
        )
        res7b = repo.save_submission_draft(attempt_id, expected_revision=10, payload=draft_v2)
        assert res7b.revision == 11
        assert res7b.record.data_sensitivity is None
        assert res7b.record.notification_decision is None
        assert res7b.record.containment_actions == []

        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            assert att.revision == 11
            events = session.execute(
                select(Event.event_type).where(Event.attempt_id == attempt_id)
            ).scalars().all()
            assert events == [
                "evidence_opened",
                "evidence_opened",
                "evidence_flag_changed",
                "evidence_notes_updated",
                "triage_updated",
                "triage_updated",
                "inbox_thread_status_updated",
                "inbox_reply_submitted",
                "submission_draft_saved",
                "submission_draft_saved",
            ]
            thread = session.execute(
                select(InboxThread).where(
                    InboxThread.attempt_id == attempt_id,
                    InboxThread.thread_id == "dpo_legal",
                )
            ).scalar_one()
            assert thread.status == "replied"
    finally:
        eng.dispose()


def test_stale_revision_submitted_attempt_and_error_rollback_on_workspace_mutations(
    tmp_path: Path,
) -> None:
    eng, factory = _make_session_factory(tmp_path)
    try:
        with factory() as session:
            attempt = Attempt(assessment_version="1.0.0")
            session.add(attempt)
            session.commit()
            attempt_id = attempt.id

        repo = AttemptRepository(factory)
        repo.open_evidence(attempt_id, expected_revision=1, evidence_id="E1")

        # Stale expected_revision (1 instead of 2) across multiple mutation types leaves zero side effects
        with pytest.raises(RevisionConflictError) as exc_info:
            repo.set_evidence_flag(
                attempt_id,
                expected_revision=1,
                evidence_id="E1",
                flag_status="flagged_critical",
            )
        assert exc_info.value.current_revision == 2

        with pytest.raises(RevisionConflictError):
            repo.upsert_triage_decision(
                attempt_id,
                expected_revision=1,
                finding_id="F1",
                classification="True Positive",
                severity="Critical",
            )

        with factory() as session:
            item = session.execute(
                select(EvidenceItem).where(EvidenceItem.attempt_id == attempt_id)
            ).scalar_one()
            assert item.flag_status == "unreviewed"
            assert session.execute(select(TriageDecision)).scalars().all() == []
            assert session.execute(select(Event)).scalars().all().__len__() == 1
            assert session.get(Attempt, attempt_id).revision == 2  # type: ignore[union-attr]

        # Missing InboxThread fails cleanly and leaves revision untouched
        with pytest.raises(SnapshotConsistencyError):
            repo.create_inbox_reply(
                attempt_id,
                expected_revision=2,
                thread_id="dpo_legal",
                reply_text="No thread exists yet.",
            )
        with factory() as session:
            assert session.get(Attempt, attempt_id).revision == 2  # type: ignore[union-attr]
            assert session.execute(select(InboxReply)).scalars().all() == []

        # Nonexistent attempt raises AttemptNotFoundError
        with pytest.raises(AttemptNotFoundError):
            repo.open_evidence(uuid.uuid4(), expected_revision=1, evidence_id="E1")

        # Submitted attempt rejects all workspace mutations
        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            att.submitted_at = datetime.now(timezone.utc)
            att.status = "submitted"
            session.commit()

        with pytest.raises(AttemptAlreadySubmittedError):
            repo.set_evidence_flag(
                attempt_id,
                expected_revision=2,
                evidence_id="E1",
                flag_status="flagged_critical",
            )
    finally:
        eng.dispose()


def test_repository_exposes_no_unrevisioned_workspace_mutations() -> None:
    mutation_methods = (
        "open_evidence",
        "set_evidence_flag",
        "update_evidence_notes",
        "upsert_triage_decision",
        "create_inbox_reply",
        "update_inbox_thread_status",
        "save_submission_draft",
        "finalize_submission_atomic",
    )
    import inspect

    for name in mutation_methods:
        sig = inspect.signature(getattr(AttemptRepository, name))
        assert "expected_revision" in sig.parameters
        assert sig.parameters["expected_revision"].default is inspect.Parameter.empty

    for ts_method in ("open_evidence", "set_evidence_flag", "create_inbox_reply"):
        sig = inspect.signature(getattr(AttemptRepository, ts_method))
        for forbidden in ("opened_at", "changed_at", "submitted_at"):
            assert forbidden not in sig.parameters


def test_server_timestamps_prevent_ties_and_include_persisted_item_and_reply_state(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from app.repositories import attempt_repository as repo_mod

    eng, factory = _make_session_factory(tmp_path)
    try:
        frozen_now = datetime(2026, 11, 18, 10, 0, 0, tzinfo=timezone.utc)
        monkeypatch.setattr(repo_mod, "utcnow", lambda: frozen_now)

        with factory() as session:
            attempt = Attempt(assessment_version="1.0.0")
            session.add(attempt)
            session.flush()
            attempt_id = attempt.id
            thread = InboxThread(
                attempt_id=attempt_id,
                thread_id="dpo_legal",
                stakeholder_role="DPO & Legal",
                subject="INC-2026-0142",
                status="unread",
            )
            session.add(thread)
            session.commit()

        repo = AttemptRepository(factory)

        # 1. Under a frozen clock, open -> repeat open -> flag advance monotonically by +1us
        res_open1 = repo.open_evidence(attempt_id, expected_revision=1, evidence_id="E1")
        res_open2 = repo.open_evidence(attempt_id, expected_revision=2, evidence_id="E1")
        res_flag = repo.set_evidence_flag(
            attempt_id,
            expected_revision=3,
            evidence_id="E1",
            flag_status="flagged_critical",
        )
        assert res_open1.record.opened_at.replace(tzinfo=timezone.utc) == frozen_now
        assert res_open2.record.opened_at.replace(tzinfo=timezone.utc) == frozen_now

        # 2. Under a frozen clock, multiple inbox replies receive strictly increasing timestamps
        rep1 = repo.create_inbox_reply(
            attempt_id,
            expected_revision=4,
            thread_id="dpo_legal",
            reply_text="First DPO update.",
        )
        rep2 = repo.create_inbox_reply(
            attempt_id,
            expected_revision=5,
            thread_id="dpo_legal",
            reply_text="Second DPO update.",
        )
        assert rep1.record.submitted_at.replace(tzinfo=timezone.utc) == frozen_now
        assert rep2.record.submitted_at.replace(tzinfo=timezone.utc) == (
            frozen_now + timedelta(microseconds=1)
        )

        # 3. Legacy-data safeguard: persisted EvidenceItem.opened_at / InboxReply.submitted_at
        #    with missing/inconsistent Event rows are still included in the max comparison.
        legacy_future = datetime(2026, 11, 18, 12, 0, 0, tzinfo=timezone.utc)
        with factory() as session:
            session.add(
                EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id="E2",
                    opened_at=legacy_future,
                    flag_status="unreviewed",
                )
            )
            client_thread = InboxThread(
                attempt_id=attempt_id,
                thread_id="client_security",
                stakeholder_role="Client Security",
                subject="INC-2026-0142",
                status="replied",
            )
            session.add(client_thread)
            session.flush()
            session.add(
                InboxReply(
                    thread_id=client_thread.id,
                    reply_text="Legacy reply without matching event row.",
                    submitted_at=legacy_future,
                )
            )
            session.commit()

        # Re-open E2 while frozen_now < legacy_future: event uses legacy_future + 1us,
        # original EvidenceItem.opened_at stays legacy_future.
        res_e2_open = repo.open_evidence(
            attempt_id, expected_revision=res_flag.revision + 2, evidence_id="E2"
        )
        res_e2_flag = repo.set_evidence_flag(
            attempt_id,
            expected_revision=res_e2_open.revision,
            evidence_id="E2",
            flag_status="flagged_critical",
        )
        assert res_e2_open.record.opened_at.replace(tzinfo=timezone.utc) == legacy_future

        res_client_rep = repo.create_inbox_reply(
            attempt_id,
            expected_revision=res_e2_flag.revision,
            thread_id="client_security",
            reply_text="New reply strictly after legacy reply.",
        )
        assert res_client_rep.record.submitted_at.replace(tzinfo=timezone.utc) == (
            legacy_future + timedelta(microseconds=1)
        )

        with factory() as session:
            e1_events = session.execute(
                select(Event)
                .where(Event.attempt_id == attempt_id, Event.entity_id == "E1")
                .order_by(Event.created_at)
            ).scalars().all()
            assert [ev.event_type for ev in e1_events] == [
                "evidence_opened",
                "evidence_opened",
                "evidence_flag_changed",
            ]
            assert [ev.created_at.replace(tzinfo=timezone.utc) for ev in e1_events] == [
                frozen_now,
                frozen_now + timedelta(microseconds=1),
                frozen_now + timedelta(microseconds=2),
            ]

            e2_events = session.execute(
                select(Event)
                .where(Event.attempt_id == attempt_id, Event.entity_id == "E2")
                .order_by(Event.created_at)
            ).scalars().all()
            assert [ev.created_at.replace(tzinfo=timezone.utc) for ev in e2_events] == [
                legacy_future + timedelta(microseconds=1),
                legacy_future + timedelta(microseconds=2),
            ]

            dpo_events = session.execute(
                select(Event)
                .where(Event.attempt_id == attempt_id, Event.entity_id == "dpo_legal")
                .order_by(Event.created_at)
            ).scalars().all()
            assert [ev.created_at.replace(tzinfo=timezone.utc) for ev in dpo_events] == [
                frozen_now,
                frozen_now + timedelta(microseconds=1),
            ]

            cli_event = session.execute(
                select(Event).where(
                    Event.attempt_id == attempt_id,
                    Event.entity_id == "client_security",
                )
            ).scalar_one()
            assert cli_event.created_at.replace(tzinfo=timezone.utc) == (
                legacy_future + timedelta(microseconds=1)
            )
    finally:
        eng.dispose()
