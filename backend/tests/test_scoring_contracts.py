"""Tests for deep immutability, defensive copying, validation, and serialization of contracts."""

from datetime import datetime, timezone
import json
from types import MappingProxyType
import uuid

from pydantic import ValidationError
import pytest

from app.services.scoring.contracts import (
    CRITERION_SPECS,
    AssessmentSnapshot,
    CriterionResult,
    DeterministicAssessmentBaseline,
    EvidenceEventSnapshot,
    EvidenceItemSnapshot,
    InboxReplySnapshot,
    ScoringResult,
    SkillScoreResult,
    ThreadToneProvenance,
    TriageSnapshot,
)


def _sample_snapshot() -> tuple[AssessmentSnapshot, dict, dict, dict, list]:
    raw_fva = {"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"}
    raw_triage = {
        "F1": {"classification": "True Positive", "severity": "Critical"},
        "F2": TriageSnapshot(classification="True Positive", severity="Critical"),
    }
    raw_replies = {"dpo_legal": "Briefing reply."}
    raw_actions = ["restrict_public_bucket_access", "preserve_logs_and_evidence"]

    snapshot = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        evidence_items=[
            EvidenceItemSnapshot(
                evidence_id="E1",
                opened_at=datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc),
                flag_status="flagged_critical",
            )
        ],
        evidence_events=[
            EvidenceEventSnapshot(
                event_id=uuid.uuid4(),
                event_type="evidence_opened",
                evidence_id="E1",
                created_at=datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc),
            ),
            EvidenceEventSnapshot(
                event_id=uuid.uuid4(),
                event_type="evidence_flag_changed",
                evidence_id="E1",
                new_flag_status="flagged_critical",
                created_at=datetime(2026, 11, 18, 9, 16, tzinfo=timezone.utc),
            ),
        ],
        correlated_evidence_ids=["E1", "E1", "E3"],
        timeline_note="Policy preceded reads.",
        fact_vs_assumption=raw_fva,
        triage_decisions=raw_triage,
        data_sensitivity="Restricted / KYC-PII",
        regulatory_policy_ids=["GDPR_ART_33", "GDPR_ART_33", "SOC2_CC6_1"],
        notification_decision="escalate_dpo_assess_72h",
        containment_actions=raw_actions,
        containment_order=raw_actions,
        containment_rationale="Stop exposure and preserve logs.",
        inbox_replies=raw_replies,
    )
    return snapshot, raw_fva, raw_triage, raw_replies, raw_actions


def _make_criterion(cid: str, awarded: float | None = None) -> CriterionResult:
    _skill, _min_pts, max_pts, _allowed = CRITERION_SPECS[cid]
    pts = max_pts if awarded is None else awarded
    return CriterionResult(
        criterion_id=cid,
        awarded_points=pts,
        max_points=max_pts,
        explanation=f"Evaluated {cid}.",
        evaluation_rule="deterministic_rule",
        passed=pts > 0 or (max_pts == 0.0 and pts == 0.0),
    )


def _build_full_skill_items(
    skill_id: str,
    overrides: dict[str, float] | None = None,
) -> tuple[CriterionResult, ...]:
    ov = overrides or {}
    return tuple(
        _make_criterion(cid, ov.get(cid))
        for cid, (s_id, _, _, _) in CRITERION_SPECS.items()
        if s_id == skill_id
    )


def _build_full_scoring_result() -> ScoringResult:
    s1_items = _build_full_skill_items("skill_1")
    s2_items = _build_full_skill_items("skill_2")
    s3_items = _build_full_skill_items(
        "skill_3",
        overrides={"S3-DPO-TONE": 2.0, "S3-CLI-TONE": 1.0, "S3-MKT-TONE": 2.0},
    )
    s1 = SkillScoreResult(
        skill_id="skill_1",
        skill_name="Threat & Evidence Analysis",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=s1_items,
    )
    s2 = SkillScoreResult(
        skill_id="skill_2",
        skill_name="Compliance & Risk Triage",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=s2_items,
    )
    s3 = SkillScoreResult(
        skill_id="skill_3",
        skill_name="Stakeholder & Crisis Communication",
        raw_score=29.0,
        score=29.0,
        max_score=30.0,
        items=s3_items,
    )
    provenance = (
        ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="llm",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=False,
            fallback_reason="none",
        ),
        ThreadToneProvenance(
            thread_id="client_security",
            criterion_id="S3-CLI-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=1.0,
            llm_attempted=True,
            fallback_triggered=True,
            fallback_reason="timeout",
        ),
        ThreadToneProvenance(
            thread_id="marketing_manager",
            criterion_id="S3-MKT-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=True,
            fallback_reason="malformed_response",
        ),
    )
    return ScoringResult(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        total_score=99.0,
        grading_summary_mode="hybrid_partial_llm",
        llm_points_awarded=2.0,
        fallback_points_awarded=3.0,
        tone_provenance=provenance,
        skill_scores=(s1, s2, s3),
    )


def test_snapshot_deep_immutability_and_defensive_copying() -> None:
    snapshot, raw_fva, raw_triage, raw_replies, raw_actions = _sample_snapshot()

    assert snapshot.correlated_evidence_ids == ("E1", "E3")
    assert snapshot.regulatory_policy_ids == ("GDPR_ART_33", "SOC2_CC6_1")
    assert isinstance(snapshot.evidence_items, tuple)
    assert isinstance(snapshot.evidence_events, tuple)
    assert isinstance(snapshot.containment_actions, tuple)

    assert isinstance(snapshot.fact_vs_assumption, MappingProxyType)
    assert isinstance(snapshot.triage_decisions, MappingProxyType)
    assert isinstance(snapshot.inbox_replies, MappingProxyType)

    raw_fva["FVA-1"] = "assumption"
    raw_triage["F1"]["severity"] = "Low"
    raw_replies["dpo_legal"] = "TAMPERED"
    raw_actions.append("delete_bucket")

    assert snapshot.fact_vs_assumption["FVA-1"] == "fact"
    assert snapshot.triage_decisions["F1"].severity == "Critical"
    assert snapshot.inbox_replies["dpo_legal"] == "Briefing reply."
    assert "delete_bucket" not in snapshot.containment_actions

    with pytest.raises(ValidationError):
        snapshot.timeline_note = "Changed"  # type: ignore[misc]
    with pytest.raises(TypeError):
        snapshot.fact_vs_assumption["FVA-1"] = "assumption"  # type: ignore[index]
    with pytest.raises(TypeError):
        snapshot.triage_decisions["F1"] = TriageSnapshot()  # type: ignore[index]
    with pytest.raises(ValidationError):
        snapshot.triage_decisions["F1"].severity = "Low"  # type: ignore[misc]
    with pytest.raises(TypeError):
        snapshot.inbox_replies["dpo_legal"] = "Changed"  # type: ignore[index]
    with pytest.raises(AttributeError):
        snapshot.containment_actions.append("delete_bucket")  # type: ignore[attr-defined]


def test_snapshot_validation_rejects_invalid_ids_naive_dates_and_duplicates() -> None:
    with pytest.raises(ValidationError):
        AssessmentSnapshot(
            attempt_id=uuid.uuid4(),
            assessment_version="1.0.0",
            correlated_evidence_ids=["E99"],  # type: ignore[list-item]
        )

    with pytest.raises(ValidationError):
        EvidenceItemSnapshot(
            evidence_id="E1",
            opened_at=datetime(2026, 11, 18, 9, 15),
        )

    with pytest.raises(ValidationError):
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status=None,
            created_at=datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc),
        )

    with pytest.raises(ValidationError):
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc),
        )

    with pytest.raises(ValidationError, match="Duplicate evidence_id"):
        AssessmentSnapshot(
            attempt_id=uuid.uuid4(),
            assessment_version="1.0.0",
            evidence_items=[
                EvidenceItemSnapshot(evidence_id="E1"),
                EvidenceItemSnapshot(evidence_id="E1"),
            ],
        )


def test_complete_scoring_result_and_serialization() -> None:
    result = _build_full_scoring_result()
    assert result.total_score == 99.0
    assert result.grading_summary_mode == "hybrid_partial_llm"
    assert sum(len(s.items) for s in result.skill_scores) == 38

    snapshot, *_ = _sample_snapshot()
    snap_json = json.loads(snapshot.model_dump_json())
    assert snap_json["fact_vs_assumption"]["FVA-1"] == "fact"
    assert snap_json["triage_decisions"]["F1"]["severity"] == "Critical"
    res_json = json.loads(result.model_dump_json())
    assert res_json["total_score"] == 99.0
    assert res_json["grading_summary_mode"] == "hybrid_partial_llm"


def test_scoring_result_rejects_incomplete_misassigned_overscored_underscored_and_inconsistent() -> None:
    # Unknown criterion ID
    with pytest.raises(ValidationError, match="Unknown criterion_id"):
        CriterionResult(
            criterion_id="FAKE-1",
            awarded_points=1.0,
            max_points=1.0,
            explanation="Invalid.",
            evaluation_rule="none",
            passed=True,
        )

    # Normal positive criterion cannot receive negative points
    with pytest.raises(ValidationError, match="outside"):
        _make_criterion("S1-A1", awarded=-1.0)

    # Over-scored normal criterion
    with pytest.raises(ValidationError, match="outside"):
        _make_criterion("S1-A1", awarded=5.0)

    # Penalty criterion must have max_points=0 and bounded to {-3.0, 0.0}
    with pytest.raises(ValidationError, match="max_points must be 0.0"):
        CriterionResult(
            criterion_id="S2-P1",
            awarded_points=-3.0,
            max_points=3.0,
            explanation="Wrong max.",
            evaluation_rule="penalty",
            passed=False,
        )
    with pytest.raises(ValidationError, match="outside"):
        _make_criterion("S2-P1", awarded=-4.0)
    with pytest.raises(ValidationError, match="outside"):
        _make_criterion("S2-P1", awarded=1.0)

    # Incomplete criteria list in SkillScoreResult
    incomplete_s1 = _build_full_skill_items("skill_1")[:-1]
    with pytest.raises(ValidationError, match="missing required criteria"):
        SkillScoreResult(
            skill_id="skill_1",
            skill_name="Threat & Evidence Analysis",
            raw_score=33.0,
            score=33.0,
            max_score=35.0,
            items=incomplete_s1,
        )

    # Misassigned criterion (S2-A1 placed in skill_1)
    misassigned_s1 = incomplete_s1 + (_make_criterion("S2-A1"),)
    with pytest.raises(ValidationError, match="not assigned to skill_1"):
        SkillScoreResult(
            skill_id="skill_1",
            skill_name="Threat & Evidence Analysis",
            raw_score=37.0,
            score=35.0,
            max_score=35.0,
            items=misassigned_s1,
        )

    # Duplicate criterion in SkillScoreResult
    dup_s1 = incomplete_s1 + (_make_criterion("S1-A1"),)
    with pytest.raises(ValidationError, match="Duplicate criterion_id"):
        SkillScoreResult(
            skill_id="skill_1",
            skill_name="Threat & Evidence Analysis",
            raw_score=37.0,
            score=35.0,
            max_score=35.0,
            items=dup_s1,
        )

    # Wrong skill max_score
    with pytest.raises(ValidationError, match="max_score must be 35.0"):
        SkillScoreResult(
            skill_id="skill_1",
            skill_name="Threat & Evidence Analysis",
            raw_score=35.0,
            score=30.0,
            max_score=30.0,
            items=_build_full_skill_items("skill_1"),
        )

    # Unfloored negative score rejected (raw=-12 must floor to 0.0)
    s2_all_penalties = _build_full_skill_items(
        "skill_2",
        overrides={
            "S2-A1": 0.0,
            "S2-A2": 0.0,
            "S2-A3": 0.0,
            "S2-A4": 0.0,
            "S2-A5": 0.0,
            "S2-B1": 0.0,
            "S2-C1": 0.0,
            "S2-D1": 0.0,
            "S2-E1": 0.0,
            "S2-F1": 0.0,
            "S2-P1": -3.0,
            "S2-P2": -3.0,
            "S2-P3": -3.0,
            "S2-P4": -3.0,
        },
    )
    valid_floored_s2 = SkillScoreResult(
        skill_id="skill_2",
        skill_name="Compliance & Risk Triage",
        raw_score=-12.0,
        score=0.0,
        max_score=35.0,
        items=s2_all_penalties,
    )
    assert valid_floored_s2.score == 0.0

    with pytest.raises(ValidationError, match="floored/capped raw_score"):
        SkillScoreResult(
            skill_id="skill_2",
            skill_name="Compliance & Risk Triage",
            raw_score=-12.0,
            score=1.0,
            max_score=35.0,
            items=s2_all_penalties,
        )

    # Inconsistent tone provenance vs skill_3 tone item
    valid_res = _build_full_scoring_result()
    bad_prov = (
        ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="llm",
            awarded_points=1.0,  # disagrees with S3-DPO-TONE=2.0
            llm_attempted=True,
            fallback_triggered=False,
            fallback_reason="none",
        ),
        valid_res.tone_provenance[1],
        valid_res.tone_provenance[2],
    )
    with pytest.raises(ValidationError, match="points .* != provenance"):
        ScoringResult(
            attempt_id=valid_res.attempt_id,
            assessment_version="1.0.0",
            total_score=valid_res.total_score,
            grading_summary_mode="hybrid_partial_llm",
            llm_points_awarded=1.0,
            fallback_points_awarded=3.0,
            tone_provenance=bad_prov,
            skill_scores=valid_res.skill_scores,
        )

    # Mismatched total_score
    with pytest.raises(ValidationError, match="total_score"):
        ScoringResult(
            attempt_id=valid_res.attempt_id,
            assessment_version="1.0.0",
            total_score=50.0,
            grading_summary_mode=valid_res.grading_summary_mode,
            llm_points_awarded=valid_res.llm_points_awarded,
            fallback_points_awarded=valid_res.fallback_points_awarded,
            tone_provenance=valid_res.tone_provenance,
            skill_scores=valid_res.skill_scores,
        )


def test_inbox_reply_history_single_multiple_all_threads_and_missing_timestamp() -> None:
    t1 = datetime(2026, 11, 18, 9, 30, tzinfo=timezone.utc)
    t2 = datetime(2026, 11, 18, 9, 45, tzinfo=timezone.utc)

    # Single reply in one thread, plus compatibility default check
    r_single = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="dpo_legal",
        reply_text="Initial DPO briefing.",
        submitted_at=t1,
    )
    single_snap = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        inbox_reply_history=[r_single],
    )
    assert single_snap.inbox_reply_history == (r_single,)
    assert dict(single_snap.inbox_replies) == {}

    # Multiple replies in same thread + all three stakeholder threads + missing submitted_at
    r_dpo_2 = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="dpo_legal",
        reply_text="Updated DPO briefing with ETA.",
        submitted_at=t2,
    )
    r_cli = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="client_security",
        reply_text="Client security status update.",
        submitted_at=None,
    )
    r_mkt = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="marketing_manager",
        reply_text="Hold external messaging.",
    )
    multi_snap = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        inbox_replies={"dpo_legal": "Legacy caller reply."},
        inbox_reply_history=[r_single, r_dpo_2, r_cli, r_mkt],
    )
    assert len(multi_snap.inbox_reply_history) == 4
    assert [r.thread_id for r in multi_snap.inbox_reply_history] == [
        "dpo_legal",
        "dpo_legal",
        "client_security",
        "marketing_manager",
    ]
    assert multi_snap.inbox_reply_history[0].reply_text == "Initial DPO briefing."
    assert multi_snap.inbox_reply_history[1].reply_text == "Updated DPO briefing with ETA."
    assert multi_snap.inbox_reply_history[2].submitted_at is None
    assert multi_snap.inbox_reply_history[3].submitted_at is None
    # Both representations coexist without deriving or overwriting one another
    assert multi_snap.inbox_replies["dpo_legal"] == "Legacy caller reply."
    assert "client_security" not in multi_snap.inbox_replies


def test_inbox_reply_snapshot_validation_rejects_duplicates_bad_threads_and_bad_timestamps() -> None:
    dup_id = uuid.uuid4()
    ts = datetime(2026, 11, 18, 9, 30, tzinfo=timezone.utc)
    with pytest.raises(ValidationError, match="Duplicate reply_id"):
        AssessmentSnapshot(
            attempt_id=uuid.uuid4(),
            assessment_version="1.0.0",
            inbox_reply_history=[
                InboxReplySnapshot(
                    reply_id=dup_id,
                    thread_id="dpo_legal",
                    reply_text="First reply.",
                    submitted_at=ts,
                ),
                InboxReplySnapshot(
                    reply_id=dup_id,
                    thread_id="client_security",
                    reply_text="Duplicate ID on different thread.",
                    submitted_at=ts,
                ),
            ],
        )

    # Unknown thread ID
    with pytest.raises(ValidationError):
        InboxReplySnapshot(
            reply_id=uuid.uuid4(),
            thread_id="ciso_office",  # type: ignore[arg-type]
            reply_text="Invalid thread.",
            submitted_at=ts,
        )

    # Timezone-naive datetime rejected
    with pytest.raises(ValidationError, match="timezone-aware"):
        InboxReplySnapshot(
            reply_id=uuid.uuid4(),
            thread_id="dpo_legal",
            reply_text="Naive datetime.",
            submitted_at=datetime(2026, 11, 18, 9, 30),
        )

    # Timezone-naive ISO string rejected
    with pytest.raises(ValidationError, match="timezone-aware"):
        InboxReplySnapshot(
            reply_id=uuid.uuid4(),
            thread_id="dpo_legal",
            reply_text="Naive string.",
            submitted_at="2026-11-18T09:30:00",  # type: ignore[arg-type]
        )

    # Malformed timestamp string rejected
    with pytest.raises(ValidationError):
        InboxReplySnapshot(
            reply_id=uuid.uuid4(),
            thread_id="dpo_legal",
            reply_text="Bad timestamp.",
            submitted_at="not-a-timestamp",  # type: ignore[arg-type]
        )


def test_inbox_reply_history_immutability_and_round_trip_serialization() -> None:
    r1 = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="dpo_legal",
        reply_text="Briefing v1.",
        submitted_at=datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc),
    )
    r2 = InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id="marketing_manager",
        reply_text="Hold announcement.",
        submitted_at=None,
    )
    raw_history = [r1, r2]
    snapshot = AssessmentSnapshot(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        inbox_replies={"dpo_legal": "Legacy text."},
        inbox_reply_history=raw_history,
    )

    # Defensive copy against caller list mutation
    raw_history.append(
        InboxReplySnapshot(
            reply_id=uuid.uuid4(),
            thread_id="client_security",
            reply_text="Tampered after construction.",
        )
    )
    assert isinstance(snapshot.inbox_reply_history, tuple)
    assert len(snapshot.inbox_reply_history) == 2

    # Collection and nested model immutability
    with pytest.raises(AttributeError):
        snapshot.inbox_reply_history.append(r1)  # type: ignore[attr-defined]
    with pytest.raises(ValidationError):
        snapshot.inbox_reply_history = ()  # type: ignore[misc]
    with pytest.raises(ValidationError):
        snapshot.inbox_reply_history[0].reply_text = "Mutated."  # type: ignore[misc]
    with pytest.raises(ValidationError):
        snapshot.inbox_reply_history[1].submitted_at = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)  # type: ignore[misc]

    # Dict and JSON round trips
    dumped = snapshot.model_dump()
    restored_from_dict = AssessmentSnapshot.model_validate(dumped)
    assert restored_from_dict == snapshot

    raw_json = snapshot.model_dump_json()
    parsed_json = json.loads(raw_json)
    assert len(parsed_json["inbox_reply_history"]) == 2
    assert parsed_json["inbox_reply_history"][1]["submitted_at"] is None
    assert parsed_json["inbox_replies"] == {"dpo_legal": "Legacy text."}

    restored_from_json = AssessmentSnapshot.model_validate_json(raw_json)
    assert restored_from_json == snapshot
    assert restored_from_json.inbox_reply_history[0].submitted_at == r1.submitted_at
    assert restored_from_json.inbox_reply_history[1].submitted_at is None


def test_deterministic_baseline_contract_and_cannot_masquerade_as_scoring_result() -> None:
    s1 = SkillScoreResult(
        skill_id="skill_1",
        skill_name="Threat & Evidence Analysis",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=_build_full_skill_items("skill_1"),
    )
    s2 = SkillScoreResult(
        skill_id="skill_2",
        skill_name="Compliance & Risk Triage",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=_build_full_skill_items("skill_2"),
    )
    s3 = SkillScoreResult(
        skill_id="skill_3",
        skill_name="Stakeholder & Crisis Communication",
        raw_score=28.0,
        score=28.0,
        max_score=30.0,
        items=_build_full_skill_items(
            "skill_3",
            overrides={"S3-DPO-TONE": 2.0, "S3-CLI-TONE": 1.0, "S3-MKT-TONE": 1.0},
        ),
    )

    raw_elig = {
        "dpo_legal": "eligible",
        "client_security": "eligible",
        "marketing_manager": "ambiguous_reply",
    }
    baseline = DeterministicAssessmentBaseline(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        skill_scores=(s1, s2, s3),
        deterministic_total_score=98.0,
        llm_points_awarded=0.0,
        fallback_points_awarded=4.0,
        thread_eligibility=raw_elig,
    )
    assert isinstance(baseline.thread_eligibility, MappingProxyType)
    raw_elig["dpo_legal"] = "empty_reply"
    assert baseline.thread_eligibility["dpo_legal"] == "eligible"

    # Cannot assign non-zero llm_points_awarded or pass baseline into ScoringResult
    with pytest.raises(ValidationError):
        DeterministicAssessmentBaseline(
            attempt_id=baseline.attempt_id,
            assessment_version="1.0.0",
            skill_scores=(s1, s2, s3),
            deterministic_total_score=98.0,
            llm_points_awarded=1.0,
            fallback_points_awarded=4.0,
            thread_eligibility=dict(baseline.thread_eligibility),
        )

    with pytest.raises(ValidationError):
        ScoringResult.model_validate(baseline.model_dump())


def test_extended_fallback_reasons_and_four_grading_summary_modes() -> None:
    s1 = SkillScoreResult(
        skill_id="skill_1",
        skill_name="Threat & Evidence Analysis",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=_build_full_skill_items("skill_1"),
    )
    s2 = SkillScoreResult(
        skill_id="skill_2",
        skill_name="Compliance & Risk Triage",
        raw_score=35.0,
        score=35.0,
        max_score=35.0,
        items=_build_full_skill_items("skill_2"),
    )

    # All non-attempted fallback reasons reject llm_attempted=True
    for reason in (
        "disabled",
        "missing_api_key",
        "empty_reply",
        "ambiguous_reply",
        "capacity_exceeded",
        "cancelled_before_start",
        "internal_error",
    ):
        prov = ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=1.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason=reason,  # type: ignore[arg-type]
        )
        assert prov.fallback_reason == reason
        with pytest.raises(ValidationError, match="requires llm_attempted=False"):
            ThreadToneProvenance(
                thread_id="dpo_legal",
                criterion_id="S3-DPO-TONE",
                evaluation_mode="deterministic_fallback",
                awarded_points=1.0,
                llm_attempted=True,
                fallback_triggered=True,
                fallback_reason=reason,  # type: ignore[arg-type]
            )

    # 1) deterministic_only (provider_committed == 0)
    s3_zero = SkillScoreResult(
        skill_id="skill_3",
        skill_name="Stakeholder & Crisis Communication",
        raw_score=28.0,
        score=28.0,
        max_score=30.0,
        items=_build_full_skill_items(
            "skill_3",
            overrides={"S3-DPO-TONE": 2.0, "S3-CLI-TONE": 1.0, "S3-MKT-TONE": 1.0},
        ),
    )
    prov_det_only = (
        ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=2.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="disabled",
        ),
        ThreadToneProvenance(
            thread_id="client_security",
            criterion_id="S3-CLI-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=1.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="internal_error",
        ),
        ThreadToneProvenance(
            thread_id="marketing_manager",
            criterion_id="S3-MKT-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=1.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="cancelled_before_start",
        ),
    )
    res_det_only = ScoringResult(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        total_score=98.0,
        grading_summary_mode="deterministic_only",
        llm_points_awarded=0.0,
        fallback_points_awarded=4.0,
        tone_provenance=prov_det_only,
        skill_scores=(s1, s2, s3_zero),
    )
    assert res_det_only.grading_summary_mode == "deterministic_only"

    # 2) deterministic_fallback (provider_committed > 0, llm_succeeded == 0)
    prov_det_fb = (
        ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=True,
            fallback_reason="timeout",
        ),
        prov_det_only[1],
        prov_det_only[2],
    )
    with pytest.raises(ValidationError, match="does not match provenance"):
        ScoringResult(
            attempt_id=uuid.uuid4(),
            assessment_version="1.0.0",
            total_score=98.0,
            grading_summary_mode="deterministic_only",
            llm_points_awarded=0.0,
            fallback_points_awarded=4.0,
            tone_provenance=prov_det_fb,
            skill_scores=(s1, s2, s3_zero),
        )
    res_det_fb = ScoringResult(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        total_score=98.0,
        grading_summary_mode="deterministic_fallback",
        llm_points_awarded=0.0,
        fallback_points_awarded=4.0,
        tone_provenance=prov_det_fb,
        skill_scores=(s1, s2, s3_zero),
    )
    assert res_det_fb.grading_summary_mode == "deterministic_fallback"

    # 3) hybrid_all_llm when 2 eligible threads use LLM and 1 thread is ambiguous_reply/empty_reply
    s3_two_elig = SkillScoreResult(
        skill_id="skill_3",
        skill_name="Stakeholder & Crisis Communication",
        raw_score=28.0,
        score=28.0,
        max_score=30.0,
        items=_build_full_skill_items(
            "skill_3",
            overrides={"S3-DPO-TONE": 2.0, "S3-CLI-TONE": 2.0, "S3-MKT-TONE": 0.0},
        ),
    )
    prov_all_elig = (
        ThreadToneProvenance(
            thread_id="dpo_legal",
            criterion_id="S3-DPO-TONE",
            evaluation_mode="llm",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=False,
            fallback_reason="none",
        ),
        ThreadToneProvenance(
            thread_id="client_security",
            criterion_id="S3-CLI-TONE",
            evaluation_mode="llm",
            awarded_points=2.0,
            llm_attempted=True,
            fallback_triggered=False,
            fallback_reason="none",
        ),
        ThreadToneProvenance(
            thread_id="marketing_manager",
            criterion_id="S3-MKT-TONE",
            evaluation_mode="deterministic_fallback",
            awarded_points=0.0,
            llm_attempted=False,
            fallback_triggered=True,
            fallback_reason="ambiguous_reply",
        ),
    )
    res_all_elig = ScoringResult(
        attempt_id=uuid.uuid4(),
        assessment_version="1.0.0",
        total_score=98.0,
        grading_summary_mode="hybrid_all_llm",
        llm_points_awarded=4.0,
        fallback_points_awarded=0.0,
        tone_provenance=prov_all_elig,
        skill_scores=(s1, s2, s3_two_elig),
    )
    assert res_all_elig.grading_summary_mode == "hybrid_all_llm"
