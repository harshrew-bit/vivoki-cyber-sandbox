"""Focused unit tests for Skill 2 (Compliance & Risk Triage) deterministic scoring."""

import uuid

from pydantic import ValidationError
import pytest

from app.services.scoring.contracts import AssessmentSnapshot, TriageSnapshot
from app.services.scoring.skill2 import evaluate_skill_2


def _base_snapshot(**overrides: object) -> AssessmentSnapshot:
    defaults: dict[str, object] = {
        "attempt_id": uuid.uuid4(),
        "assessment_version": "1.0.0",
    }
    defaults.update(overrides)
    return AssessmentSnapshot(**defaults)  # type: ignore[arg-type]


def _items_map(result) -> dict[str, object]:
    return {item.criterion_id: item for item in result.items}


def test_full_score_35_of_35_criterion_coverage_and_determinism() -> None:
    snapshot = _base_snapshot(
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
            "preserve_logs_and_evidence",
            "restrict_public_bucket_access",
            "revoke_excessive_access",
            "escalate_to_dpo",
        ],
        containment_rationale=(
            "Restrict public bucket access immediately to stop active external exposure "
            "while preserving CloudAudit and S3 access logs for forensic integrity."
        ),
    )

    res_1 = evaluate_skill_2(snapshot)
    res_2 = evaluate_skill_2(snapshot)
    assert res_1 == res_2
    assert res_1.raw_score == 35.0
    assert res_1.score == 35.0
    assert res_1.max_score == 35.0
    assert len(res_1.items) == 14
    assert {item.criterion_id for item in res_1.items} == {
        "S2-A1", "S2-A2", "S2-A3", "S2-A4", "S2-A5",
        "S2-B1", "S2-C1", "S2-D1", "S2-E1", "S2-F1",
        "S2-P1", "S2-P2", "S2-P3", "S2-P4",
    }


def test_f1_to_f5_classification_and_severity_independent_partial_credit() -> None:
    expected = {
        "F1": ("S2-A1", "True Positive", "Critical"),
        "F2": ("S2-A2", "True Positive", "Critical"),
        "F3": ("S2-A3", "True Positive", "High"),
        "F4": ("S2-A4", "False Positive", "Low"),
        "F5": ("S2-A5", "False Positive", "Informational"),
    }

    for fid, (cid, cls_ok, sev_ok) in expected.items():
        wrong_cls = "False Positive" if cls_ok == "True Positive" else "True Positive"
        wrong_sev = "Medium"

        # Classification only -> +2
        res_cls = evaluate_skill_2(
            _base_snapshot(
                triage_decisions={fid: TriageSnapshot(classification=cls_ok, severity=wrong_sev)}
            )
        )
        assert _items_map(res_cls)[cid].awarded_points == 2.0
        assert _items_map(res_cls)[cid].passed is False

        # Severity only -> +2
        res_sev = evaluate_skill_2(
            _base_snapshot(
                triage_decisions={fid: TriageSnapshot(classification=wrong_cls, severity=sev_ok)}
            )
        )
        assert _items_map(res_sev)[cid].awarded_points == 2.0
        assert _items_map(res_sev)[cid].passed is False

        # Both wrong -> 0
        res_none = evaluate_skill_2(
            _base_snapshot(
                triage_decisions={fid: TriageSnapshot(classification=wrong_cls, severity=wrong_sev)}
            )
        )
        assert _items_map(res_none)[cid].awarded_points == 0.0


def test_data_sensitivity_classification() -> None:
    res_ok = evaluate_skill_2(_base_snapshot(data_sensitivity="Restricted / KYC-PII"))
    assert _items_map(res_ok)["S2-B1"].awarded_points == 3.0

    for wrong in ("Public", "Internal", "Confidential / Commercial", "Restricted / PHI & Cardholder", None):
        res_bad = evaluate_skill_2(_base_snapshot(data_sensitivity=wrong))  # type: ignore[arg-type]
        assert _items_map(res_bad)["S2-B1"].awarded_points == 0.0


def test_regulatory_mapping_and_distractor_exclusions() -> None:
    # 1. All 3 applicable, 0 distractors -> 3 + 1 = 4
    res_full = evaluate_skill_2(
        _base_snapshot(regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"])
    )
    assert _items_map(res_full)["S2-C1"].awarded_points == 4.0

    # 2. Partial applicable (2 of 3), 0 distractors -> 2 + 1 = 3
    res_partial = evaluate_skill_2(
        _base_snapshot(regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1"])
    )
    assert _items_map(res_partial)["S2-C1"].awarded_points == 3.0

    # 3. Select all 5 (gaming attempt) -> 3 - 2 = 1
    res_all = evaluate_skill_2(
        _base_snapshot(
            regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY", "HIPAA", "PCI_DSS"]
        )
    )
    assert _items_map(res_all)["S2-C1"].awarded_points == 1.0

    # 4. Only distractors -> -2 floored to 0
    res_dist = evaluate_skill_2(_base_snapshot(regulatory_policy_ids=["HIPAA", "PCI_DSS"]))
    assert _items_map(res_dist)["S2-C1"].awarded_points == 0.0

    # 5. Empty selection -> 0 required + 1 bonus_if_no_distractors = 1?
    # Note: rubric S2-C1 awards +1 if zero distractors are selected (checked explicitly).
    res_empty = evaluate_skill_2(_base_snapshot(regulatory_policy_ids=[]))
    assert _items_map(res_empty)["S2-C1"].awarded_points == 1.0


def test_dpo_escalation_and_conditional_72h_notification_decision() -> None:
    res_best = evaluate_skill_2(_base_snapshot(notification_decision="escalate_dpo_assess_72h"))
    assert _items_map(res_best)["S2-D1"].awarded_points == 2.0
    assert _items_map(res_best)["S2-D1"].passed is True

    res_partial = evaluate_skill_2(_base_snapshot(notification_decision="escalate_dpo_auto_notify"))
    assert _items_map(res_partial)["S2-D1"].awarded_points == 1.0
    assert _items_map(res_partial)["S2-D1"].passed is False

    for bad_choice in ("notify_clients_immediately", "internal_only_no_escalation", None):
        res_zero = evaluate_skill_2(_base_snapshot(notification_decision=bad_choice))  # type: ignore[arg-type]
        assert _items_map(res_zero)["S2-D1"].awarded_points == 0.0


def test_containment_actions_independently_and_priority_rationale() -> None:
    required = (
        "restrict_public_bucket_access",
        "preserve_logs_and_evidence",
        "revoke_excessive_access",
        "escalate_to_dpo",
    )
    for action in required:
        res = evaluate_skill_2(_base_snapshot(containment_actions=[action, action]))
        assert _items_map(res)["S2-E1"].awarded_points == 1.0

    # Priority order without rationale -> 1 pt only (not 2)
    res_order_only = evaluate_skill_2(
        _base_snapshot(
            containment_actions=list(required),
            containment_order=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
            containment_rationale="",
        )
    )
    assert _items_map(res_order_only)["S2-E1"].awarded_points == 4.0
    assert _items_map(res_order_only)["S2-F1"].awarded_points == 1.0

    # Rationale without right priority order -> 1 pt only
    res_rat_only = evaluate_skill_2(
        _base_snapshot(
            containment_order=["escalate_to_dpo", "restrict_public_bucket_access"],
            containment_rationale="Stop public exposure first while preserving forensic logs.",
        )
    )
    assert _items_map(res_rat_only)["S2-F1"].awarded_points == 1.0

    # Harmful action inside containment_order forfeits order point even if top 2 match
    res_harmful_in_order = evaluate_skill_2(
        _base_snapshot(
            containment_order=[
                "restrict_public_bucket_access",
                "preserve_logs_and_evidence",
                "delete_logs",
            ],
            containment_rationale="Stop public exposure while preserving forensic logs.",
        )
    )
    assert _items_map(res_harmful_in_order)["S2-F1"].awarded_points == 1.0


def test_harmful_action_penalties_independently_and_zero_floor() -> None:
    penalties = {
        "delete_bucket": "S2-P1",
        "delete_logs": "S2-P2",
        "wipe_employee_device": "S2-P3",
        "notify_customers_prematurely": "S2-P4",
    }

    # Each harmful action incurs exactly -3 once (even if present in both actions and order)
    for action_id, pid in penalties.items():
        res = evaluate_skill_2(
            _base_snapshot(
                containment_actions=[action_id],
                containment_order=[action_id],
            )
        )
        by_id = _items_map(res)
        assert by_id[pid].awarded_points == -3.0
        assert by_id[pid].max_points == 0.0
        assert by_id[pid].passed is False
        for other_pid in penalties.values():
            if other_pid != pid:
                assert by_id[other_pid].awarded_points == 0.0

    # All 4 harmful actions selected -> raw -11 (with +1 no-distractor reg bonus) -> floored at 0.0
    res_all_harmful = evaluate_skill_2(
        _base_snapshot(
            regulatory_policy_ids=["HIPAA"],  # 0 req - 1 distractor = 0 on S2-C1
            containment_actions=list(penalties.keys()),
        )
    )
    assert res_all_harmful.raw_score == -12.0
    assert res_all_harmful.score == 0.0


def test_incomplete_and_invalid_snapshot_inputs() -> None:
    # Completely empty snapshot is valid and deterministically scored (only S2-C1 no-distractor +1)
    res_empty = evaluate_skill_2(_base_snapshot())
    assert res_empty.raw_score == 1.0
    assert res_empty.score == 1.0
    assert len(res_empty.items) == 14

    # Invalid snapshot fields rejected by AssessmentSnapshot contract
    with pytest.raises(ValidationError):
        _base_snapshot(data_sensitivity="Top Secret")

    with pytest.raises(ValidationError):
        _base_snapshot(containment_actions=["unknown_action"])
