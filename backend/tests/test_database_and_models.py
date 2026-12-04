"""Tests for database connectivity, ORM models, relationships, and integrity guards."""

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import check_database_connection
from app.models import (
    Attempt,
    Event,
    EvidenceItem,
    InboxReply,
    InboxThread,
    ScoreItem,
    SkillScore,
    TriageDecision,
)


def test_database_connection_and_sqlite_fk_pragma(db_session: Session) -> None:
    assert check_database_connection(db_session) is True
    fk_enabled = db_session.execute(text("PRAGMA foreign_keys")).scalar_one()
    assert fk_enabled == 1


def test_attempt_creation_in_progress_updates_and_submission(db_session: Session) -> None:
    attempt = Attempt(assessment_version="1.0.0")
    db_session.add(attempt)
    db_session.commit()
    db_session.refresh(attempt)

    assert attempt.id is not None
    assert isinstance(attempt.id, uuid.UUID)
    assert attempt.status == "in_progress"
    assert attempt.submitted_at is None
    assert attempt.assessment_version == "1.0.0"

    # Normal updates to in-progress attempts remain allowed
    attempt.assessment_version = "1.0.1"
    attempt.started_at = attempt.started_at - timedelta(minutes=5)
    db_session.commit()
    db_session.refresh(attempt)
    assert attempt.assessment_version == "1.0.1"

    with pytest.raises(ValueError, match="Invalid attempt status"):
        Attempt(status="invalid_state")

    # Submitted attempts require submitted_at at DB level
    bad_attempt = Attempt(status="submitted", submitted_at=None)
    db_session.add(bad_attempt)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Valid submission transition: in_progress -> submitted
    attempt.submitted_at = datetime.now(timezone.utc)
    attempt.status = "submitted"
    db_session.commit()
    db_session.refresh(attempt)
    assert attempt.status == "submitted"
    assert attempt.submitted_at is not None


def test_submitted_attempt_field_updates_and_orm_delete_blocked(db_session: Session) -> None:
    attempt = Attempt(assessment_version="1.0.0")
    db_session.add(attempt)
    db_session.commit()

    attempt.submitted_at = datetime.now(timezone.utc)
    attempt.status = "submitted"
    db_session.commit()

    # Reverting submitted -> in_progress is blocked
    with pytest.raises(ValueError, match="immutable"):
        attempt.status = "in_progress"

    # Changing any field on a submitted attempt is blocked at flush/commit
    attempt.assessment_version = "2.0.0"
    with pytest.raises(ValueError, match="immutable"):
        db_session.commit()
    db_session.rollback()

    attempt.submitted_at = datetime.now(timezone.utc) + timedelta(minutes=1)
    with pytest.raises(ValueError, match="immutable"):
        db_session.commit()
    db_session.rollback()

    # Ordinary ORM deletion of a submitted attempt is blocked
    db_session.delete(attempt)
    with pytest.raises(ValueError, match="cannot be deleted"):
        db_session.commit()
    db_session.rollback()


def test_evidence_single_source_of_truth(db_session: Session) -> None:
    # Redundant is_flagged column/attribute must not exist
    assert not hasattr(EvidenceItem, "is_flagged")
    columns = {col["name"] for col in inspect(db_session.bind).get_columns("evidence_items")}
    assert "is_flagged" not in columns
    assert "flag_status" in columns

    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    item = EvidenceItem(attempt_id=attempt.id, evidence_id="E1")
    db_session.add(item)
    db_session.commit()
    assert item.flag_status == "unreviewed"

    for valid_status in ("flagged_critical", "marked_noise", "unreviewed"):
        item.flag_status = valid_status
        db_session.commit()
        assert item.flag_status == valid_status

    with pytest.raises(ValueError, match="Invalid flag_status"):
        item.flag_status = "flagged"


def test_foreign_key_constraints_and_cascade_delete(db_session: Session) -> None:
    # Orphan EvidenceItem referencing nonexistent attempt must fail FK check
    orphan = EvidenceItem(
        attempt_id=uuid.uuid4(),
        evidence_id="E1",
        flag_status="flagged_critical",
    )
    db_session.add(orphan)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Valid parent-child cascade delete for in-progress attempt (including DB cascade on events)
    attempt = Attempt()
    attempt.evidence_items.append(EvidenceItem(evidence_id="E1"))
    attempt.triage_decisions.append(TriageDecision(finding_id="F1"))
    attempt.events.append(
        Event(
            event_type="attempt_started",
            entity_type="attempt",
            entity_id="pending",
            payload={},
        )
    )
    db_session.add(attempt)
    db_session.commit()

    db_session.delete(attempt)
    db_session.commit()

    assert db_session.query(EvidenceItem).count() == 0
    assert db_session.query(TriageDecision).count() == 0
    assert db_session.query(Event).count() == 0


def test_unique_evidence_ids_per_attempt(db_session: Session) -> None:
    attempt_1 = Attempt()
    attempt_2 = Attempt()
    db_session.add_all([attempt_1, attempt_2])
    db_session.commit()

    # Same evidence_id allowed across different attempts
    db_session.add_all(
        [
            EvidenceItem(attempt_id=attempt_1.id, evidence_id="E1", flag_status="flagged_critical"),
            EvidenceItem(attempt_id=attempt_2.id, evidence_id="E1", flag_status="unreviewed"),
        ]
    )
    db_session.commit()

    # Duplicate evidence_id within same attempt must fail
    db_session.add(EvidenceItem(attempt_id=attempt_1.id, evidence_id="E1"))
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_unique_triage_findings_per_attempt(db_session: Session) -> None:
    attempt_1 = Attempt()
    attempt_2 = Attempt()
    db_session.add_all([attempt_1, attempt_2])
    db_session.commit()

    db_session.add_all(
        [
            TriageDecision(
                attempt_id=attempt_1.id,
                finding_id="F1",
                classification="True Positive",
                severity="Critical",
            ),
            TriageDecision(
                attempt_id=attempt_2.id,
                finding_id="F1",
                classification="False Positive",
                severity="Low",
            ),
        ]
    )
    db_session.commit()

    db_session.add(
        TriageDecision(
            attempt_id=attempt_1.id,
            finding_id="F1",
            classification="True Positive",
            severity="High",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_event_persistence_and_append_only_update_and_delete_guards(db_session: Session) -> None:
    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    ev_1 = Event(
        attempt_id=attempt.id,
        event_type="attempt_started",
        entity_type="attempt",
        entity_id=str(attempt.id),
        payload={"assessment_version": "1.0.0"},
    )
    ev_2 = Event(
        attempt_id=attempt.id,
        event_type="evidence_opened",
        entity_type="evidence",
        entity_id="E1",
        payload={"evidence_id": "E1"},
    )
    db_session.add_all([ev_1, ev_2])
    db_session.commit()

    stored = (
        db_session.query(Event)
        .filter(Event.attempt_id == attempt.id)
        .order_by(Event.created_at)
        .all()
    )
    assert [e.event_type for e in stored] == ["attempt_started", "evidence_opened"]
    assert stored[1].payload == {"evidence_id": "E1"}

    # Mutating an existing event via ORM must fail
    ev_2.event_type = "tampered"
    with pytest.raises(ValueError, match="append-only"):
        db_session.commit()
    db_session.rollback()

    # Deleting an existing event via ORM must fail
    db_session.delete(ev_2)
    with pytest.raises(ValueError, match="append-only"):
        db_session.commit()
    db_session.rollback()


def test_inbox_reply_relationships(db_session: Session) -> None:
    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    thread = InboxThread(
        attempt_id=attempt.id,
        thread_id="dpo_legal",
        stakeholder_role="Data Protection Officer (DPO) & Head of Legal Compliance",
        subject="URGENT: Initial Privacy & Regulatory Assessment Request — INC-2026-0142",
        status="open",
    )
    reply = InboxReply(
        thread=thread,
        reply_text="Confirmed exposure of kyc_onboarding_export_20261117.csv; DPO assessment underway.",
    )
    db_session.add_all([thread, reply])
    db_session.commit()
    db_session.refresh(reply)

    assert reply.thread.id == thread.id
    assert reply.thread.attempt_id == attempt.id
    assert reply.thread.attempt.id == attempt.id
    assert len(thread.replies) == 1

    with pytest.raises(ValueError, match="must not be empty"):
        InboxReply(thread=thread, reply_text="   ")


def test_score_item_relationships_and_penalties(db_session: Session) -> None:
    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    skill_score = SkillScore(
        attempt_id=attempt.id,
        skill_id="skill_1",
        score=32.0,
        max_score=35.0,
    )
    item_ok = ScoreItem(
        skill_score=skill_score,
        criterion_id="S1-A1",
        awarded_points=4.0,
        max_points=4.0,
        explanation="Opened and flagged E1.",
        evaluation_rule="opened_and_flagged",
    )
    item_penalty = ScoreItem(
        skill_score=skill_score,
        criterion_id="S1-C1",
        awarded_points=-3.0,
        max_points=3.0,
        explanation="Incorrectly flagged E9 red herring.",
        evaluation_rule="red_herring_check",
    )
    db_session.add_all([skill_score, item_ok, item_penalty])
    db_session.commit()
    db_session.refresh(skill_score)

    assert skill_score.attempt.id == attempt.id
    assert len(skill_score.score_items) == 2
    assert {item.criterion_id: item.awarded_points for item in skill_score.score_items} == {
        "S1-A1": 4.0,
        "S1-C1": -3.0,
    }
