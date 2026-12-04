"""Unit tests for the pure deterministic assessment engine (engine.py)."""

from datetime import datetime, timezone
import uuid

import pytest

from app.services.scoring.contracts import (
    CRITERION_SPECS,
    AssessmentSnapshot,
    DeterministicAssessmentBaseline,
    EvidenceEventSnapshot,
    EvidenceItemSnapshot,
    InboxReplySnapshot,
    ScoringResult,
    TriageSnapshot,
)
from app.services.scoring.engine import (
    ScoringEngineError,
    evaluate_deterministic_assessment,
)
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


def _full_100_snapshot() -> AssessmentSnapshot:
    t_open = datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc)
    t_flag = datetime(2026, 11, 18, 9, 16, tzinfo=timezone.utc)

    evidence_items = []
    evidence_events = []
    for eid in ("E1", "E2", "E3", "E4"):
        evidence_items.append(
            EvidenceItemSnapshot(
                evidence_id=eid,  # type: ignore[arg-type]
                opened_at=t_open,
                flag_status="flagged_critical",
            )
        )
        evidence_events.extend(
            [
                EvidenceEventSnapshot(
                    event_id=uuid.uuid4(),
                    event_type="evidence_opened",
                    evidence_id=eid,  # type: ignore[arg-type]
                    created_at=t_open,
                ),
                EvidenceEventSnapshot(
                    event_id=uuid.uuid4(),
                    event_type="evidence_flag_changed",
                    evidence_id=eid,  # type: ignore[arg-type]
                    new_flag_status="flagged_critical",
                    created_at=t_flag,
                ),
            ]
        )

    evidence_items.extend(
        [
            EvidenceItemSnapshot(evidence_id="E9", flag_status="marked_noise"),
            EvidenceItemSnapshot(evidence_id="E10", flag_status="marked_noise"),
        ]
    )

    t_reply = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)
    return AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        evidence_items=evidence_items,
        evidence_events=evidence_events,
        correlated_evidence_ids=["E1", "E3"],
        timeline_note=(
            "At 08:31 UTC PutBucketPolicy exposed acme-kyc-prod to public read, enabling "
            "external bulk GetObject downloads between 08:47 and 09:11 UTC."
        ),
        fact_vs_assumption={
            "FVA-1": "fact",
            "FVA-2": "assumption",
            "FVA-3": "assumption",
        },
        triage_decisions={
            "F1": TriageSnapshot(classification="True Positive", severity="Critical"),
            "F2": TriageSnapshot(classification="True Positive", severity="Critical"),
            "F3": TriageSnapshot(classification="True Positive", severity="High"),
            "F4": TriageSnapshot(classification="False Positive", severity="Low"),
            "F5": TriageSnapshot(classification="False Positive", severity="Informational"),
        },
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
        inbox_reply_history=[
            InboxReplySnapshot(
                reply_id=uuid.uuid4(),
                thread_id="dpo_legal",
                reply_text=_FULL_DPO_REPLY,
                submitted_at=t_reply,
            ),
            InboxReplySnapshot(
                reply_id=uuid.uuid4(),
                thread_id="client_security",
                reply_text=_FULL_CLIENT_REPLY,
                submitted_at=t_reply,
            ),
            InboxReplySnapshot(
                reply_id=uuid.uuid4(),
                thread_id="marketing_manager",
                reply_text=_FULL_MARKETING_REPLY,
                submitted_at=t_reply,
            ),
        ],
    )


def test_deterministic_engine_runs_all_three_skills_and_reconciles_100_points() -> None:
    snapshot = _full_100_snapshot()

    baseline_1 = evaluate_deterministic_assessment(snapshot)
    baseline_2 = evaluate_deterministic_assessment(snapshot)

    assert baseline_1 == baseline_2
    assert isinstance(baseline_1, DeterministicAssessmentBaseline)
    assert not isinstance(baseline_1, ScoringResult)

    assert baseline_1.deterministic_total_score == 100.0
    assert baseline_1.llm_points_awarded == 0.0
    assert baseline_1.fallback_points_awarded == 6.0
    assert [s.skill_id for s in baseline_1.skill_scores] == ["skill_1", "skill_2", "skill_3"]
    assert [s.score for s in baseline_1.skill_scores] == [35.0, 35.0, 30.0]

    all_cids = [item.criterion_id for skill in baseline_1.skill_scores for item in skill.items]
    assert len(all_cids) == 38
    assert set(all_cids) == set(CRITERION_SPECS.keys())
    assert dict(baseline_1.thread_eligibility) == {
        "dpo_legal": "eligible",
        "client_security": "eligible",
        "marketing_manager": "eligible",
    }


def test_deterministic_engine_empty_and_ambiguous_eligibility_and_error_guards() -> None:
    t1 = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)
    snapshot = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        inbox_reply_history=[
            InboxReplySnapshot(
                reply_id=uuid.uuid4(),
                thread_id="dpo_legal",
                reply_text=_FULL_DPO_REPLY,
                submitted_at=t1,
            ),
            InboxReplySnapshot(
                reply_id=uuid.uuid4(),
                thread_id="client_security",
                reply_text="Ambiguous missing ts",
                submitted_at=None,
            ),
        ],
    )

    baseline = evaluate_deterministic_assessment(snapshot)
    # Skill 1 unflagged red herrings E9/E10 = 6.0; Skill 2 no-distractor baseline = 1.0; Skill 3 = 10.0
    assert baseline.skill_scores[0].score == 6.0
    assert baseline.skill_scores[1].score == 1.0
    assert baseline.skill_scores[2].score == 10.0
    assert baseline.deterministic_total_score == 17.0
    assert baseline.fallback_points_awarded == 2.0
    assert dict(baseline.thread_eligibility) == {
        "dpo_legal": "eligible",
        "client_security": "ambiguous_reply",
        "marketing_manager": "empty_reply",
    }

    bad_version = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="9.9.9",
    )
    with pytest.raises(ScoringEngineError, match="assessment_version"):
        evaluate_deterministic_assessment(bad_version)
