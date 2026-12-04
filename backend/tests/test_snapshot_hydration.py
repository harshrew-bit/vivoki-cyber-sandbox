"""Tests for DB-to-AssessmentSnapshot hydration and complete payload semantics."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import MappingProxyType
import uuid

from pydantic import ValidationError
import pytest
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
    AttemptRepository,
    SnapshotConsistencyError,
    hydrate_assessment_snapshot,
)
from app.schemas.submission import AssessmentSubmissionPayload, SubmitAttemptRequest
from app.services.scoring.engine import evaluate_deterministic_assessment
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


def _make_session_factory(tmp_path: Path) -> tuple[object, sessionmaker[Session]]:
    db_url = f"sqlite:///{tmp_path / f'hyd_{uuid.uuid4().hex}.db'}"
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


def _seed_threads(session: Session, attempt_id: uuid.UUID) -> dict[str, InboxThread]:
    threads = {
        "dpo_legal": InboxThread(
            attempt_id=attempt_id,
            thread_id="dpo_legal",
            stakeholder_role="DPO & Legal",
            subject="INC-2026-0142",
            status="unread",
        ),
        "client_security": InboxThread(
            attempt_id=attempt_id,
            thread_id="client_security",
            stakeholder_role="Client Security Lead",
            subject="INC-2026-0142",
            status="unread",
        ),
        "marketing_manager": InboxThread(
            attempt_id=attempt_id,
            thread_id="marketing_manager",
            stakeholder_role="Marketing Manager",
            subject="INC-2026-0142",
            status="unread",
        ),
    }
    session.add_all(threads.values())
    session.flush()
    return threads


def test_hydrate_fully_populated_attempt_scores_100_and_normalizes_sqlite_datetimes(
    tmp_path: Path,
) -> None:
    eng, factory = _make_session_factory(tmp_path)
    try:
        t_open = datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc)
        t_flag = datetime(2026, 11, 18, 9, 16, tzinfo=timezone.utc)
        t_reply_old = datetime(2026, 11, 18, 9, 45, tzinfo=timezone.utc)
        t_reply_new = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)

        with factory() as session:
            attempt = Attempt(assessment_version="1.0.0")
            session.add(attempt)
            session.flush()
            attempt_id = attempt.id

            for eid in ("E1", "E2", "E3", "E4"):
                session.add(
                    EvidenceItem(
                        attempt_id=attempt_id,
                        evidence_id=eid,
                        opened_at=t_open,
                        flag_status="flagged_critical",
                        notes=f"Verified {eid}",
                    )
                )
                # Deliberately add flag event before open event to verify timestamp sorting
                session.add(
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_flag_changed",
                        entity_type="evidence",
                        entity_id=eid,
                        payload={"evidence_id": eid, "new_flag_status": "flagged_critical"},
                        created_at=t_flag,
                    )
                )
                session.add(
                    Event(
                        attempt_id=attempt_id,
                        event_type="evidence_opened",
                        entity_type="evidence",
                        entity_id=eid,
                        payload={"evidence_id": eid},
                        created_at=t_open,
                    )
                )

            # Non-evidence audit event must be cleanly excluded from evidence_events
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="attempt_started",
                    entity_type="attempt",
                    entity_id=str(attempt_id),
                    payload={},
                    created_at=t_open - timedelta(minutes=5),
                )
            )
            session.add(EvidenceItem(attempt_id=attempt_id, evidence_id="E9", flag_status="marked_noise"))
            session.add(EvidenceItem(attempt_id=attempt_id, evidence_id="E10", flag_status="marked_noise"))

            findings = {
                "F1": ("True Positive", "Critical"),
                "F2": ("True Positive", "Critical"),
                "F3": ("True Positive", "High"),
                "F4": ("False Positive", "Low"),
                "F5": ("False Positive", "Informational"),
            }
            for fid, (cls_val, sev_val) in findings.items():
                session.add(
                    TriageDecision(
                        attempt_id=attempt_id,
                        finding_id=fid,
                        classification=cls_val,
                        severity=sev_val,
                    )
                )

            session.add(
                AssessmentSubmission(
                    attempt_id=attempt_id,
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
                    containment_order=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
                    containment_rationale=(
                        "Immediately stop public exposure while preserving forensic logs for investigation."
                    ),
                )
            )

            threads = _seed_threads(session, attempt_id)
            session.add_all(
                [
                    InboxReply(
                        thread_id=threads["dpo_legal"].id,
                        reply_text="Draft DPO reply",
                        submitted_at=t_reply_old,
                    ),
                    InboxReply(
                        thread_id=threads["dpo_legal"].id,
                        reply_text=_FULL_DPO_REPLY,
                        submitted_at=t_reply_new,
                    ),
                    InboxReply(
                        thread_id=threads["client_security"].id,
                        reply_text=_FULL_CLIENT_REPLY,
                        submitted_at=t_reply_new,
                    ),
                    InboxReply(
                        thread_id=threads["marketing_manager"].id,
                        reply_text=_FULL_MARKETING_REPLY,
                        submitted_at=t_reply_new,
                    ),
                ]
            )
            session.commit()

        repo = AttemptRepository(factory)
        revision, snapshot = repo.load_snapshot_for_submission(attempt_id)

        assert revision == 1
        assert snapshot.inbox_replies == MappingProxyType({})
        assert len(snapshot.inbox_reply_history) == 4
        assert snapshot.evidence_items[0].opened_at == t_open
        assert snapshot.evidence_items[0].opened_at.tzinfo == timezone.utc
        assert [ev.event_type for ev in snapshot.evidence_events[:2]] == [
            "evidence_opened",
            "evidence_opened",
        ]
        # Ordered by (created_at, str(event_id)): all 09:15 open events precede 09:16 flag events
        assert all(ev.event_type == "evidence_opened" for ev in snapshot.evidence_events[:4])
        assert all(ev.event_type == "evidence_flag_changed" for ev in snapshot.evidence_events[4:])

        baseline = evaluate_deterministic_assessment(snapshot)
        assert baseline.deterministic_total_score == 100.0
    finally:
        eng.dispose()


def test_hydrate_missing_submission_defaults_and_complete_override_semantics(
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
        _, default_snap = repo.load_snapshot_for_submission(attempt_id)
        assert default_snap.correlated_evidence_ids == ()
        assert default_snap.timeline_note == ""
        assert dict(default_snap.fact_vs_assumption) == {}
        assert default_snap.data_sensitivity is None
        assert default_snap.regulatory_policy_ids == ()
        assert default_snap.notification_decision is None
        assert default_snap.containment_actions == ()
        assert default_snap.containment_order == ()
        assert default_snap.containment_rationale == ""

        # Seed a draft with values that must NOT leak through when override is supplied
        with factory() as session:
            session.add(
                AssessmentSubmission(
                    attempt_id=attempt_id,
                    correlated_evidence_ids=["E1"],
                    timeline_note="Old draft note",
                    fact_vs_assumption={"FVA-1": "fact"},
                    data_sensitivity="Restricted / KYC-PII",
                    regulatory_policy_ids=["GDPR_ART_33"],
                    notification_decision="escalate_dpo_assess_72h",
                    containment_actions=["restrict_public_bucket_access"],
                    containment_order=["restrict_public_bucket_access"],
                    containment_rationale="Old draft rationale",
                )
            )
            session.commit()

        full_override = AssessmentSubmissionPayload(
            correlated_evidence_ids=[],
            timeline_note="Complete replacement",
            fact_vs_assumption={},
            data_sensitivity=None,
            regulatory_policy_ids=[],
            notification_decision=None,
            containment_actions=[],
            containment_order=[],
            containment_rationale="",
        )
        _, replaced_snap = repo.load_snapshot_for_submission(
            attempt_id,
            submission_override=full_override,
        )
        assert replaced_snap.correlated_evidence_ids == ()
        assert replaced_snap.timeline_note == "Complete replacement"
        assert dict(replaced_snap.fact_vs_assumption) == {}
        assert replaced_snap.data_sensitivity is None
        assert replaced_snap.regulatory_policy_ids == ()
        assert replaced_snap.notification_decision is None
        assert replaced_snap.containment_actions == ()
        assert replaced_snap.containment_order == ()
        assert replaced_snap.containment_rationale == ""

        # Incomplete payload missing required fields is rejected at schema validation
        with pytest.raises(ValidationError):
            SubmitAttemptRequest.model_validate(
                {
                    "expected_revision": 1,
                    "submission": {
                        "timeline_note": "Partial merge attempt",
                    },
                }
            )
    finally:
        eng.dispose()


def test_hydrate_preserves_chronology_gaps_and_tied_inbox_timestamps_but_rejects_corrupt_events(
    tmp_path: Path,
) -> None:
    eng, factory = _make_session_factory(tmp_path)
    try:
        t_same = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)
        with factory() as session:
            attempt = Attempt(assessment_version="1.0.0")
            session.add(attempt)
            session.flush()
            attempt_id = attempt.id

            # Semantic chronology gap: E1 flagged_critical without opened_at or evidence_opened event
            session.add(
                EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id="E1",
                    opened_at=None,
                    flag_status="flagged_critical",
                )
            )
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="evidence_flag_changed",
                    entity_type="evidence",
                    entity_id="E1",
                    payload={"evidence_id": "E1", "new_flag_status": "flagged_critical"},
                    created_at=t_same,
                )
            )
            threads = _seed_threads(session, attempt_id)
            # Tied timestamps on dpo_legal must remain ambiguous for Skill 3
            session.add_all(
                [
                    InboxReply(
                        thread_id=threads["dpo_legal"].id,
                        reply_text=_FULL_DPO_REPLY,
                        submitted_at=t_same,
                    ),
                    InboxReply(
                        thread_id=threads["dpo_legal"].id,
                        reply_text=_FULL_DPO_REPLY + " v2",
                        submitted_at=t_same,
                    ),
                ]
            )
            session.commit()

        repo = AttemptRepository(factory)
        _, snap = repo.load_snapshot_for_submission(attempt_id)
        baseline = evaluate_deterministic_assessment(snap)
        s1_items = {item.criterion_id: item for item in baseline.skill_scores[0].items}
        assert s1_items["S1-A1"].awarded_points == 0.0
        assert baseline.thread_eligibility["dpo_legal"] == "ambiguous_reply"

        # Now inject structurally corrupted evidence_flag_changed event (missing new_flag_status)
        with factory() as session:
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="evidence_flag_changed",
                    entity_type="evidence",
                    entity_id="E2",
                    payload={"evidence_id": "E2"},
                    created_at=t_same,
                )
            )
            session.commit()

        with pytest.raises(SnapshotConsistencyError, match="new_flag_status"):
            repo.load_snapshot_for_submission(attempt_id)

        # Also verify payload.evidence_id vs entity_id disagreement raises SnapshotConsistencyError
        with factory() as session:
            bad_attempt = Attempt(assessment_version="1.0.0")
            session.add(bad_attempt)
            session.flush()
            session.add(
                Event(
                    attempt_id=bad_attempt.id,
                    event_type="evidence_opened",
                    entity_type="evidence",
                    entity_id="E1",
                    payload={"evidence_id": "E2"},
                    created_at=t_same,
                )
            )
            session.commit()
            bad_id = bad_attempt.id

        with pytest.raises(SnapshotConsistencyError, match="disagrees"):
            repo.load_snapshot_for_submission(bad_id)

        # Also verify evidence_opened carrying new_flag_status raises SnapshotConsistencyError
        with factory() as session:
            loaded = repo.get_attempt_for_submission(session, bad_id)
            loaded.events[0]  # ensure loaded
            bad2 = Attempt(assessment_version="1.0.0")
            session.add(bad2)
            session.flush()
            session.add(
                Event(
                    attempt_id=bad2.id,
                    event_type="evidence_opened",
                    entity_type="evidence",
                    entity_id="E1",
                    payload={"evidence_id": "E1", "new_flag_status": "flagged_critical"},
                    created_at=t_same,
                )
            )
            session.commit()
            bad2_id = bad2.id

        with pytest.raises(SnapshotConsistencyError, match="must not specify new_flag_status"):
            repo.load_snapshot_for_submission(bad2_id)
        # Direct unit check of hydrate_assessment_snapshot on detached graph
        with factory() as session:
            att = repo.get_attempt_for_submission(session, attempt_id)
            session.expunge_all()
        with pytest.raises(SnapshotConsistencyError):
            hydrate_assessment_snapshot(att)
    finally:
        eng.dispose()
