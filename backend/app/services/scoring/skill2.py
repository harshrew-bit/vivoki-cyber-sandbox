"""Deterministic evaluator for Skill 2: Compliance & Risk Triage (35 points).

Evaluates:
    - S2-A1..S2-A5 (20 pts): Five finding classifications (2 pts) and severities (2 pts).
    - S2-B1 (3 pts): Data sensitivity classification (Restricted / KYC-PII).
    - S2-C1 (4 pts): Regulatory and policy mapping with distractor penalties.
    - S2-D1 (2 pts): DPO escalation and conditional GDPR Article 33 assessment.
    - S2-E1 (4 pts): Safe containment action selection.
    - S2-F1 (2 pts): Containment priority ordering and trade-off rationale.
    - S2-P1..S2-P4 (0 max, -3 each): Harmful-action penalties, with Skill 2 floored at 0.
"""

from collections.abc import Mapping
import math
from typing import Any

from app.services.data_loader import get_answer_key, get_rubric
from app.services.scoring.contracts import (
    AssessmentSnapshot,
    CriterionResult,
    SkillScoreResult,
)
from app.services.scoring.utils import (
    clamp_score,
    matches_required_groups,
    normalize_text,
)


def _evaluate_finding(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    finding_id = str(rule["finding_id"])
    max_pts = float(criterion["max_points"])

    expected = answer_key_s2["findings"][finding_id]
    expected_cls = str(expected["classification"])
    expected_sev = str(expected["severity"])

    decision = snapshot.triage_decisions.get(finding_id)  # type: ignore[arg-type]
    if decision is None:
        return CriterionResult(
            criterion_id=str(criterion["id"]),
            awarded_points=0.0,
            max_points=max_pts,
            explanation=f"{criterion['feedback_fail']} (No triage decision submitted for {finding_id}).",
            evaluation_rule=str(rule["type"]),
            passed=False,
        )

    cls_ok = decision.classification == expected_cls
    sev_ok = decision.severity == expected_sev
    awarded = (
        (float(rule["classification_points"]) if cls_ok else 0.0)
        + (float(rule["severity_points"]) if sev_ok else 0.0)
    )
    passed = cls_ok and sev_ok

    if passed:
        explanation = str(criterion["feedback_pass"])
    elif cls_ok:
        explanation = (
            f"{criterion['feedback_fail']} (Classification '{decision.classification}' correct +2, "
            f"severity '{decision.severity}' incorrect)."
        )
    elif sev_ok:
        explanation = (
            f"{criterion['feedback_fail']} (Severity '{decision.severity}' correct +2, "
            f"classification '{decision.classification}' incorrect)."
        )
    else:
        explanation = str(criterion["feedback_fail"])

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_data_sensitivity(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    expected = str(answer_key_s2["data_sensitivity"])

    passed = snapshot.data_sensitivity == expected
    awarded = float(rule["points"]) if passed else 0.0
    explanation = str(criterion["feedback_pass"] if passed else criterion["feedback_fail"])

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_regulatory_mapping(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    reg_key = answer_key_s2["regulatory_policy_mapping"]

    applicable = tuple(str(x) for x in reg_key["applicable"])
    distractors = tuple(str(x) for x in reg_key["distractors"])
    selected = set(snapshot.regulatory_policy_ids)

    matched_req = [item for item in applicable if item in selected]
    missing_req = [item for item in applicable if item not in selected]
    matched_distractors = [item for item in distractors if item in selected]

    raw = float(len(matched_req) * int(rule["points_per_required"]))
    if not matched_distractors:
        raw += float(rule["bonus_if_no_distractors"])
    else:
        raw += float(len(matched_distractors) * int(rule["penalty_per_distractor"]))

    awarded = clamp_score(raw, floor=float(rule["section_floor"]), ceiling=max_pts)
    passed = math.isclose(awarded, max_pts, abs_tol=1e-9)

    if passed:
        explanation = str(criterion["feedback_pass"])
    else:
        details: list[str] = []
        if missing_req:
            details.append(f"missed {missing_req}")
        if matched_distractors:
            details.append(f"selected unsupported distractors {matched_distractors}")
        explanation = f"{criterion['feedback_fail']} ({'; '.join(details)})."

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_notification_decision(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    expected_optimal = str(answer_key_s2["notification_decision"])
    scores_map: Mapping[str, Any] = rule["scores"]

    choice = snapshot.notification_decision
    if choice is None:
        awarded = 0.0
    else:
        awarded = float(scores_map.get(choice, 0))

    passed = choice == expected_optimal
    if passed:
        explanation = str(criterion["feedback_pass"])
    elif choice == "escalate_dpo_auto_notify":
        explanation = (
            f"{criterion['feedback_fail']} (Partial credit +1 for DPO escalation, "
            "but 72-hour notification is not automatic for every security alert)."
        )
    else:
        explanation = str(criterion["feedback_fail"])

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_containment_actions(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    required = tuple(str(x) for x in answer_key_s2["required_containment_actions"])
    selected = set(snapshot.containment_actions)

    matched = [action for action in required if action in selected]
    missing = [action for action in required if action not in selected]
    awarded = float(len(matched) * int(rule["points_per_item"]))
    passed = len(missing) == 0

    if passed:
        explanation = str(criterion["feedback_pass"])
    else:
        explanation = f"{criterion['feedback_fail']} (Missing actions: {missing})."

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_containment_order_and_rationale(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])

    top_two_expected = {str(x) for x in answer_key_s2["containment_priority_top_two"]}
    harmful_set = {str(x) for x in answer_key_s2["harmful_actions"]}

    order = snapshot.containment_order
    has_harmful_in_order = bool(set(order) & harmful_set)
    order_ok = (
        len(order) >= 2
        and set(order[:2]) == top_two_expected
        and not has_harmful_in_order
    )

    rationale = normalize_text(snapshot.containment_rationale)
    rationale_ok = matches_required_groups(rationale, rule["rationale_groups"])

    awarded = (
        (float(rule["order_points"]) if order_ok else 0.0)
        + (float(rule["rationale_points"]) if rationale_ok else 0.0)
    )
    passed = order_ok and rationale_ok

    if passed:
        explanation = str(criterion["feedback_pass"])
    else:
        gaps: list[str] = []
        if not order_ok:
            gaps.append("top two actions must restrict public access and preserve logs without harmful actions")
        if not rationale_ok:
            gaps.append("rationale must address both stopping exposure and preserving evidence")
        explanation = f"{criterion['feedback_fail']} ({'; '.join(gaps)})."

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_harmful_penalties(
    penalties_cfg: tuple[Mapping[str, Any], ...],
    snapshot: AssessmentSnapshot,
    answer_key_s2: Mapping[str, Any],
) -> list[CriterionResult]:
    chosen_actions = set(snapshot.containment_actions) | set(snapshot.containment_order)
    canonical_harmful = {str(x) for x in answer_key_s2["harmful_actions"]}

    results: list[CriterionResult] = []
    for penalty_cfg in penalties_cfg:
        pid = str(penalty_cfg["id"])
        action_id = str(penalty_cfg["action_id"])
        if action_id not in canonical_harmful:
            raise ValueError(f"Penalty {pid} action {action_id!r} not in canonical harmful_actions.")

        triggered = action_id in chosen_actions
        awarded = float(penalty_cfg["penalty"]) if triggered else 0.0
        explanation = (
            f"Penalty applied ({awarded:+.0f}): {penalty_cfg['description']}"
            if triggered
            else f"Avoided harmful action '{action_id}' (0 penalty)."
        )
        results.append(
            CriterionResult(
                criterion_id=pid,
                awarded_points=awarded,
                max_points=0.0,
                explanation=explanation,
                evaluation_rule="harmful_action_penalty",
                passed=not triggered,
            )
        )
    return results


def evaluate_skill_2(snapshot: AssessmentSnapshot) -> SkillScoreResult:
    """Deterministically score Skill 2 (Compliance & Risk Triage, max 35 pts)."""
    rubric = get_rubric()
    answer_key = get_answer_key()

    skill_cfg = rubric["skills"]["skill_2"]
    answer_key_s2 = answer_key["skill_2"]

    results: list[CriterionResult] = []
    for criterion in skill_cfg["criteria"]:
        cid = str(criterion["id"])
        rtype = str(criterion["deterministic_rule"]["type"])

        if rtype == "finding_match":
            results.append(_evaluate_finding(criterion, snapshot, answer_key_s2))
        elif rtype == "exact_match":
            results.append(_evaluate_data_sensitivity(criterion, snapshot, answer_key_s2))
        elif rtype == "multi_select_with_distractor_penalty":
            results.append(_evaluate_regulatory_mapping(criterion, snapshot, answer_key_s2))
        elif rtype == "lookup_score":
            results.append(_evaluate_notification_decision(criterion, snapshot, answer_key_s2))
        elif rtype == "set_membership_each":
            results.append(_evaluate_containment_actions(criterion, snapshot, answer_key_s2))
        elif rtype == "order_and_rationale":
            results.append(_evaluate_containment_order_and_rationale(criterion, snapshot, answer_key_s2))
        else:
            raise ValueError(f"Unsupported Skill 2 deterministic rule type {rtype!r} on {cid}")

    results.extend(_evaluate_harmful_penalties(skill_cfg["penalties"], snapshot, answer_key_s2))

    raw_score = sum(item.awarded_points for item in results)
    max_score = float(skill_cfg["max_points"])
    floor = float(skill_cfg["score_floor"])
    final_score = clamp_score(raw_score, floor=floor, ceiling=max_score)

    return SkillScoreResult(
        skill_id="skill_2",
        skill_name=str(skill_cfg["name"]),
        raw_score=raw_score,
        score=final_score,
        max_score=max_score,
        items=tuple(results),
    )
