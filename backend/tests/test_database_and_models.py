"""Tests for database connectivity, ORM models, relationships, and integrity guards."""

from datetime import datetime, timedelta, timezone
import uuid

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import check_database_connection
from app.models import (
    AssessmentResult,
    AssessmentSubmission,
    Attempt,
    Event,
    EvidenceItem,
    InboxReply,
    InboxThread,
    ScoreItem,
    SkillScore,
    ToneGradingProvenance,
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
        skill_name="Threat & Evidence Analysis",
        raw_score=1.0,
        score=1.0,
        max_score=35.0,
    )
    item_ok = ScoreItem(
        skill_score=skill_score,
        criterion_id="S1-A1",
        awarded_points=4.0,
        max_points=4.0,
        passed=True,
        explanation="Opened and flagged E1.",
        evaluation_rule="opened_and_flagged",
    )
    item_penalty = ScoreItem(
        skill_score=skill_score,
        criterion_id="S1-C1",
        awarded_points=-3.0,
        max_points=3.0,
        passed=False,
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


def test_attempt_revision_and_assessment_submission_persistence(db_session: Session) -> None:
    attempt = Attempt(assessment_version="1.0.0")
    db_session.add(attempt)
    db_session.commit()
    db_session.refresh(attempt)

    assert attempt.revision == 1

    # Attempt.revision < 1 rejected by CheckConstraint
    bad_attempt = Attempt(assessment_version="1.0.0", revision=0)
    db_session.add(bad_attempt)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Default submission creation & full field mapping
    sub = AssessmentSubmission(
        attempt_id=attempt.id,
        correlated_evidence_ids=["E1", "E3"],
        timeline_note="08:31 UTC PutBucketPolicy preceded 08:47 UTC reads.",
        fact_vs_assumption={"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
        data_sensitivity="Restricted / KYC-PII",
        regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
        notification_decision="escalate_dpo_assess_72h",
        containment_actions=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
        containment_order=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
        containment_rationale="Stop public exposure while preserving forensic logs.",
    )
    db_session.add(sub)
    db_session.commit()
    db_session.refresh(attempt)

    assert attempt.submission is not None
    assert attempt.submission.id == sub.id
    assert attempt.submission.data_sensitivity == "Restricted / KYC-PII"

    # Unique submission per attempt enforced
    dup_sub = AssessmentSubmission(attempt_id=attempt.id)
    db_session.add(dup_sub)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Orphan submission rejected by FK
    db_session.add(AssessmentSubmission(attempt_id=uuid.uuid4()))
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Invalid literal validation
    with pytest.raises(ValueError, match="Invalid data_sensitivity"):
        AssessmentSubmission(attempt_id=attempt.id, data_sensitivity="Top Secret")  # type: ignore[arg-type]
    with pytest.raises(ValueError, match="Invalid correlated evidence_id"):
        AssessmentSubmission(attempt_id=attempt.id, correlated_evidence_ids=["E99"])


def test_assessment_result_provenance_and_score_bounds(db_session: Session) -> None:
    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    result = AssessmentResult(
        attempt_id=attempt.id,
        assessment_version="1.0.0",
        total_score=96.0,
        grading_summary_mode="hybrid_partial_llm",
        llm_points_awarded=4.0,
        fallback_points_awarded=1.0,
    )
    prov_dpo = ToneGradingProvenance(
        attempt_id=attempt.id,
        thread_id="dpo_legal",
        criterion_id="S3-DPO-TONE",
        evaluation_mode="llm",
        awarded_points=2.0,
        llm_attempted=True,
        fallback_triggered=False,
        fallback_reason="none",
        model_identifier="gpt-4o-mini",
    )
    prov_cli = ToneGradingProvenance(
        attempt_id=attempt.id,
        thread_id="client_security",
        criterion_id="S3-CLI-TONE",
        evaluation_mode="llm",
        awarded_points=2.0,
        llm_attempted=True,
        fallback_triggered=False,
        fallback_reason="none",
        model_identifier="gpt-4o-mini",
    )
    prov_mkt = ToneGradingProvenance(
        attempt_id=attempt.id,
        thread_id="marketing_manager",
        criterion_id="S3-MKT-TONE",
        evaluation_mode="deterministic_fallback",
        awarded_points=1.0,
        llm_attempted=False,
        fallback_triggered=True,
        fallback_reason="internal_error",
    )
    db_session.add_all([result, prov_dpo, prov_cli, prov_mkt])
    db_session.commit()
    db_session.refresh(attempt)

    assert attempt.result is not None
    assert attempt.result.total_score == 96.0
    assert len(attempt.tone_provenance) == 3

    # Duplicate AssessmentResult per attempt rejected
    db_session.add(
        AssessmentResult(
            attempt_id=attempt.id,
            assessment_version="1.0.0",
            total_score=50.0,
            grading_summary_mode="deterministic_only",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Duplicate ToneGradingProvenance per (attempt_id, thread_id) rejected
    db_session.add(
        ToneGradingProvenance(
            attempt_id=attempt.id,
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=0.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="disabled",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Mismatched thread_id <-> criterion_id pair rejected by DB CHECK constraint
    attempt_2 = Attempt()
    db_session.add(attempt_2)
    db_session.commit()
    db_session.add(
        ToneGradingProvenance(
            attempt_id=attempt_2.id,
            thread_id="dpo_legal",
            criterion_id="S3-CLI-TONE",
            evaluation_mode="llm",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=False,
            fallback_reason="none",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Inconsistent provenance flags (internal_error cannot claim llm_attempted=True) rejected
    db_session.add(
        ToneGradingProvenance(
            attempt_id=attempt_2.id,
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=1.0,
            llm_attempted=True,
            fallback_triggered=True,
            fallback_reason="internal_error",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Result out-of-bounds rejected
    db_session.add(
        AssessmentResult(
            attempt_id=attempt_2.id,
            assessment_version="1.0.0",
            total_score=101.0,
            grading_summary_mode="deterministic_only",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # SkillScore negative pre-floor raw_score allowed with 0.0 floored score; invalid criterion bounds rejected
    s2 = SkillScore(
        attempt_id=attempt_2.id,
        skill_id="skill_2",
        skill_name="Compliance & Risk Triage",
        raw_score=-6.0,
        score=0.0,
        max_score=35.0,
    )
    db_session.add(s2)
    db_session.commit()

    # Penalty item S2-P1 allows -3.0
    p1 = ScoreItem(
        skill_score_id=s2.id,
        criterion_id="S2-P1",
        awarded_points=-3.0,
        max_points=0.0,
        passed=False,
        explanation="Deleted bucket.",
        evaluation_rule="harmful_action_penalty",
    )
    db_session.add(p1)
    db_session.commit()

    # Out-of-bounds positive criterion negative score and out-of-bounds penalty rejected
    db_session.add(
        ScoreItem(
            skill_score_id=s2.id,
            criterion_id="S1-A1",
            awarded_points=-1.0,
            max_points=4.0,
            passed=False,
            explanation="Invalid negative.",
            evaluation_rule="opened_and_flagged",
        )
    )
    with pytest.raises(ValueError, match="outside"):
        db_session.flush()
    db_session.rollback()

    db_session.add(
        ScoreItem(
            skill_score_id=s2.id,
            criterion_id="S2-P2",
            awarded_points=-4.0,
            max_points=0.0,
            passed=False,
            explanation="Too negative.",
            evaluation_rule="harmful_action_penalty",
        )
    )
    with pytest.raises(ValueError, match="outside"):
        db_session.flush()
    db_session.rollback()

    # Also verify DB CHECK rejects direct SQL negative score on non-penalty criterion
    with pytest.raises(IntegrityError):
        db_session.execute(
            text(
                "INSERT INTO score_items (id, skill_score_id, criterion_id, awarded_points, max_points, passed, explanation, evaluation_rule, created_at) "
                "VALUES (:id, :ssid, 'S2-B1', -1.0, 3.0, 0, 'bad', 'exact_match', CURRENT_TIMESTAMP)"
            ),
            {"id": uuid.uuid4().hex, "ssid": s2.id.hex},
        )
    db_session.rollback()


def test_submitted_attempt_child_immutability_and_in_progress_cascade_cleanup(db_session: Session) -> None:
    # 1) Verify in-progress attempt cascades cleanly to all new child tables
    draft = Attempt()
    draft.submission = AssessmentSubmission()
    draft.result = AssessmentResult(
        assessment_version="1.0.0",
        total_score=0.0,
        grading_summary_mode="deterministic_only",
    )
    draft.tone_provenance.append(
        ToneGradingProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=0.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="empty_reply",
        )
    )
    db_session.add(draft)
    db_session.commit()

    db_session.delete(draft)
    db_session.commit()
    assert db_session.query(AssessmentSubmission).count() == 0
    assert db_session.query(AssessmentResult).count() == 0
    assert db_session.query(ToneGradingProvenance).count() == 0

    # 2) Verify submitted attempt blocks child mutations/deletions via ORM
    attempt = Attempt()
    sub = AssessmentSubmission(attempt=attempt, timeline_note="Initial draft.")
    ev_item = EvidenceItem(attempt=attempt, evidence_id="E1", flag_status="flagged_critical")
    triage = TriageDecision(attempt=attempt, finding_id="F1", classification="True Positive", severity="Critical")
    thread = InboxThread(attempt=attempt, thread_id="dpo_legal", stakeholder_role="DPO", subject="INC-2026-0142", status="replied")
    reply = InboxReply(thread=thread, reply_text="Briefing submitted.")
    db_session.add_all([attempt, sub, ev_item, triage, thread, reply])
    db_session.commit()

    res = AssessmentResult(
        attempt_id=attempt.id,
        assessment_version="1.0.0",
        total_score=10.0,
        grading_summary_mode="deterministic_only",
    )
    prov = ToneGradingProvenance(
        attempt_id=attempt.id,
        thread_id="dpo_legal",
        criterion_id="S3-DPO-TONE",
        evaluation_mode="deterministic_fallback",
        awarded_points=2.0,
        llm_attempted=False,
        fallback_triggered=True,
        fallback_reason="disabled",
    )
    db_session.add_all([res, prov])
    db_session.flush()

    attempt.submitted_at = datetime.now(timezone.utc)
    attempt.status = "submitted"
    attempt.revision = 2
    db_session.commit()

    # Attempted updates to workspace or result children fail
    sub.timeline_note = "Tampered after submit"
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    res.total_score = 99.0
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    prov.awarded_points = 0.0
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    # Attempted deletion of submitted attempt or child fails
    db_session.delete(attempt)
    with pytest.raises(ValueError, match="submitted attempt|cannot be deleted"):
        db_session.commit()
    db_session.rollback()

    # Inserting a late InboxReply onto a submitted attempt fails
    db_session.add(InboxReply(thread_id=thread.id, reply_text="Late sneaky reply."))
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()


def test_scoring_child_models_insert_protection_for_submitted_attempts(db_session: Session) -> None:
    # 1) Inserts into an in_progress attempt succeed for all four scoring models
    in_progress = Attempt()
    db_session.add(in_progress)
    db_session.commit()

    in_progress_skill = SkillScore(
        attempt_id=in_progress.id,
        skill_id="skill_1",
        skill_name="Threat & Evidence Analysis",
        raw_score=4.0,
        score=4.0,
        max_score=35.0,
    )
    db_session.add(in_progress_skill)
    db_session.flush()

    in_progress_item = ScoreItem(
        skill_score_id=in_progress_skill.id,
        criterion_id="S1-A1",
        awarded_points=4.0,
        max_points=4.0,
        passed=True,
        explanation="Opened and flagged E1.",
        evaluation_rule="opened_and_flagged",
    )
    in_progress_result = AssessmentResult(
        attempt_id=in_progress.id,
        assessment_version="1.0.0",
        total_score=4.0,
        grading_summary_mode="deterministic_only",
    )
    in_progress_provenance = ToneGradingProvenance(
        attempt_id=in_progress.id,
        thread_id="dpo_legal",
        criterion_id="S3-DPO-TONE",
        evaluation_mode="deterministic_fallback",
        awarded_points=2.0,
        llm_attempted=False,
        fallback_triggered=True,
        fallback_reason="disabled",
    )
    db_session.add_all([in_progress_item, in_progress_result, in_progress_provenance])
    db_session.commit()

    assert in_progress_skill.id is not None
    assert in_progress_item.id is not None
    assert in_progress_result.id is not None
    assert in_progress_provenance.id is not None

    # 2) Prepare a submitted attempt with an existing SkillScore and ScoreItem
    submitted = Attempt()
    submitted_skill = SkillScore(
        attempt=submitted,
        skill_id="skill_1",
        skill_name="Threat & Evidence Analysis",
        raw_score=4.0,
        score=4.0,
        max_score=35.0,
    )
    submitted_item = ScoreItem(
        skill_score=submitted_skill,
        criterion_id="S1-A1",
        awarded_points=4.0,
        max_points=4.0,
        passed=True,
        explanation="Opened and flagged E1.",
        evaluation_rule="opened_and_flagged",
    )
    db_session.add_all([submitted, submitted_skill, submitted_item])
    db_session.flush()

    submitted.submitted_at = datetime.now(timezone.utc)
    submitted.status = "submitted"
    db_session.commit()

    # 3) Late inserts into the submitted attempt must fail with ValueError for all four models
    db_session.add(
        AssessmentResult(
            attempt_id=submitted.id,
            assessment_version="1.0.0",
            total_score=10.0,
            grading_summary_mode="deterministic_only",
        )
    )
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    db_session.add(
        ToneGradingProvenance(
            attempt_id=submitted.id,
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=2.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="disabled",
        )
    )
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    db_session.add(
        SkillScore(
            attempt_id=submitted.id,
            skill_id="skill_2",
            skill_name="Compliance & Risk Triage",
            raw_score=0.0,
            score=0.0,
            max_score=35.0,
        )
    )
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    db_session.add(
        ScoreItem(
            skill_score_id=submitted_skill.id,
            criterion_id="S1-A2",
            awarded_points=4.0,
            max_points=4.0,
            passed=True,
            explanation="Late score item.",
            evaluation_rule="opened_and_flagged",
        )
    )
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    # 4) Existing update/delete guards on SkillScore and ScoreItem remain active
    submitted_skill.score = 10.0
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    submitted_item.awarded_points = 0.0
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    db_session.delete(submitted_item)
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()

    db_session.delete(submitted_skill)
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()


def test_event_before_insert_submitted_attempt_protection(db_session: Session) -> None:
    attempt = Attempt()
    db_session.add(attempt)
    db_session.commit()

    # Inserting an Event into an in_progress attempt succeeds
    ev_draft = Event(
        attempt_id=attempt.id,
        event_type="evidence_opened",
        entity_type="evidence",
        entity_id="E1",
        payload={"evidence_id": "E1"},
    )
    db_session.add(ev_draft)
    db_session.flush()

    # Final attempt_submitted event inserted while still in_progress succeeds before transition
    ev_submit = Event(
        attempt_id=attempt.id,
        event_type="attempt_submitted",
        entity_type="attempt",
        entity_id=str(attempt.id),
        payload={"revision": 2},
    )
    db_session.add(ev_submit)
    db_session.flush()

    attempt.submitted_at = datetime.now(timezone.utc)
    attempt.status = "submitted"
    attempt.revision = 2
    db_session.commit()

    # Subsequent ORM Event insert onto the submitted attempt must fail with ValueError
    db_session.add(
        Event(
            attempt_id=attempt.id,
            event_type="evidence_opened",
            entity_type="evidence",
            entity_id="E2",
            payload={"evidence_id": "E2"},
        )
    )
    with pytest.raises(ValueError, match="submitted attempt"):
        db_session.commit()
    db_session.rollback()
