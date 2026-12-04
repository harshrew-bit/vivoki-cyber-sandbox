"""Deterministic evaluator for Skill 1: Threat & Evidence Analysis (35 points).

Evaluates:
    - S1-A1..S1-A4 (16 pts): Critical evidence E1-E4 opened before active critical flag.
    - S1-B1..S1-B3 (7 pts): Root-cause correlation (E1/E3 linkage, causal note, timeline).
    - S1-C1..S1-C2 (6 pts, -3 penalties): Red-herring discrimination (E9, E10).
    - S1-D1..S1-D3 (6 pts): Fact-versus-assumption classifications (FVA-1..FVA-3).
"""

from collections.abc import Mapping
from datetime import datetime
import re
from typing import Any

from app.services.data_loader import get_answer_key, get_rubric
from app.services.scoring.contracts import (
    AssessmentSnapshot,
    CriterionResult,
    EvidenceEventSnapshot,
    EvidenceItemSnapshot,
    SkillScoreResult,
)
from app.services.scoring.utils import (
    clamp_score,
    matches_any_marker,
    matches_required_groups,
    normalize_text,
    to_utc,
)

_REVERSED_TIMELINE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?:08:47|download|getobject|185\.220\.101\.47)[^.!?\n]{0,60}"
        r"\b(?:before|preceded|enabled|caused)\b[^.!?\n]{0,60}"
        r"(?:08:31|policy|putbucketpolicy)"
    ),
    re.compile(
        r"(?:08:31|policy|putbucketpolicy)[^.!?\n]{0,60}"
        r"\b(?:after|followed)\b[^.!?\n]{0,60}"
        r"(?:08:47|download|getobject|185\.220\.101\.47)"
    ),
)


def _derive_opened_before_active_flag(
    evidence_id: str,
    item_by_id: Mapping[str, EvidenceItemSnapshot],
    events_by_evidence: Mapping[str, list[EvidenceEventSnapshot]],
) -> tuple[bool, str]:
    """Derive strictly from persisted state & event timestamps whether evidence was
    opened prior to its currently active ``flagged_critical`` state.
    """
    item = item_by_id.get(evidence_id)
    if item is None:
        return False, "evidence item missing from snapshot"
    if item.flag_status != "flagged_critical":
        return False, f"current flag_status is {item.flag_status}"
    if item.opened_at is None:
        return False, "evidence item has no opened_at timestamp"

    ev_list = events_by_evidence.get(evidence_id, [])
    opened_events = [e for e in ev_list if e.event_type == "evidence_opened"]
    flag_events = [e for e in ev_list if e.event_type == "evidence_flag_changed"]
    if not opened_events or not flag_events:
        return False, "incomplete evidence event history"

    first_opened_at = min(to_utc(e.created_at) for e in opened_events)
    if to_utc(item.opened_at) != first_opened_at:
        return False, "EvidenceItem.opened_at disagrees with earliest evidence_opened event"

    # Sort deterministically by persisted (created_at, str(event_id)).
    # Note: event_id is UUIDv4 and is only a stable sort tie-breaker, never proof of order.
    sorted_flags = sorted(flag_events, key=lambda e: (to_utc(e.created_at), str(e.event_id)))

    grouped_flags: list[tuple[datetime, list[EvidenceEventSnapshot]]] = []
    for ev in sorted_flags:
        ts = to_utc(ev.created_at)
        if not grouped_flags or grouped_flags[-1][0] != ts:
            grouped_flags.append((ts, [ev]))
        else:
            grouped_flags[-1][1].append(ev)

    _latest_ts, latest_group = grouped_flags[-1]
    latest_statuses = {e.new_flag_status for e in latest_group}
    if len(latest_statuses) != 1 or latest_statuses != {"flagged_critical"}:
        return False, "latest flag event state is ambiguous or inconsistent with flagged_critical"

    # Walk backwards across distinct timestamps to find the earliest timestamp
    # of the contiguous active flagged_critical streak.
    active_flag_at = grouped_flags[-1][0]
    for ts, group in reversed(grouped_flags):
        group_statuses = {e.new_flag_status for e in group}
        if group_statuses == {"flagged_critical"}:
            active_flag_at = ts
        else:
            break

    if first_opened_at >= active_flag_at:
        if first_opened_at == active_flag_at:
            return False, "evidence_opened and active critical flag share identical timestamps"
        return False, "evidence was flagged critical before it was opened"

    return True, "opened prior to active critical flag"


def _evaluate_critical_evidence(
    criterion: Mapping[str, Any],
    item_by_id: Mapping[str, EvidenceItemSnapshot],
    events_by_evidence: Mapping[str, list[EvidenceEventSnapshot]],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    evidence_id = str(rule["evidence_id"])
    max_pts = float(criterion["max_points"])

    passed, reason = _derive_opened_before_active_flag(
        evidence_id, item_by_id, events_by_evidence
    )
    awarded = float(rule["points"]) if passed else 0.0
    explanation = (
        str(criterion["feedback_pass"])
        if passed
        else f"{criterion['feedback_fail']} ({reason})."
    )
    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_correlation_pair(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    item_by_id: Mapping[str, EvidenceItemSnapshot],
    events_by_evidence: Mapping[str, list[EvidenceEventSnapshot]],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    required_ids = tuple(str(eid) for eid in rule["required_ids"])
    max_pts = float(criterion["max_points"])

    unready: list[str] = []
    for eid in required_ids:
        ok, reason = _derive_opened_before_active_flag(eid, item_by_id, events_by_evidence)
        if not ok:
            unready.append(f"{eid}: {reason}")

    correlated_set = set(snapshot.correlated_evidence_ids)
    missing_corr = [eid for eid in required_ids if eid not in correlated_set]

    passed = not unready and not missing_corr
    awarded = float(rule["points"]) if passed else 0.0
    if passed:
        explanation = str(criterion["feedback_pass"])
    else:
        details: list[str] = []
        if unready:
            details.append("unverified flagging chronology for " + "; ".join(unready))
        if missing_corr:
            details.append(f"missing correlated evidence IDs {missing_corr}")
        explanation = f"{criterion['feedback_fail']} ({'; '.join(details)})."

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_causal_explanation(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    note = normalize_text(snapshot.timeline_note)

    groups_ok = matches_required_groups(note, rule["required_groups"])
    forbidden_hit = any(
        re.search(pat, note) is not None for pat in rule["forbidden_causal_patterns"]
    )
    passed = groups_ok and not forbidden_hit
    awarded = float(rule["points"]) if passed else 0.0

    if passed:
        explanation = str(criterion["feedback_pass"])
    elif forbidden_hit:
        explanation = f"{criterion['feedback_fail']} (Note attributes exposure to unrelated alerts)."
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


def _evaluate_temporal_sequence(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    note = normalize_text(snapshot.timeline_note)

    earlier_ok = matches_any_marker(note, rule["earlier_markers"])
    later_ok = matches_any_marker(note, rule["later_markers"])
    reversed_hit = any(pat.search(note) is not None for pat in _REVERSED_TIMELINE_PATTERNS)

    passed = earlier_ok and later_ok and not reversed_hit
    awarded = float(rule["points"]) if passed else 0.0

    if passed:
        explanation = str(criterion["feedback_pass"])
    elif reversed_hit:
        explanation = f"{criterion['feedback_fail']} (Chronological sequence is reversed)."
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


def _evaluate_red_herring(
    criterion: Mapping[str, Any],
    item_by_id: Mapping[str, EvidenceItemSnapshot],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    evidence_id = str(rule["evidence_id"])
    max_pts = float(criterion["max_points"])

    item = item_by_id.get(evidence_id)
    flagged_as_critical = item is not None and item.flag_status == "flagged_critical"

    if flagged_as_critical:
        awarded = float(rule["penalty_if_flagged"])
        passed = False
        explanation = str(criterion["feedback_fail"])
    else:
        awarded = float(rule["points_if_unflagged"])
        passed = True
        explanation = str(criterion["feedback_pass"])

    return CriterionResult(
        criterion_id=str(criterion["id"]),
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule=str(rule["type"]),
        passed=passed,
    )


def _evaluate_fact_vs_assumption(
    criterion: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
    answer_key_s1: Mapping[str, Any],
) -> CriterionResult:
    rule = criterion["deterministic_rule"]
    max_pts = float(criterion["max_points"])
    fva_id = str(rule["field"]).split(".", 1)[1]
    expected = str(answer_key_s1["fact_vs_assumption"][fva_id])
    submitted = snapshot.fact_vs_assumption.get(fva_id)  # type: ignore[arg-type]

    passed = submitted == expected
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


def evaluate_skill_1(snapshot: AssessmentSnapshot) -> SkillScoreResult:
    """Deterministically score Skill 1 (Threat & Evidence Analysis, max 35 pts)."""
    rubric = get_rubric()
    answer_key = get_answer_key()

    skill_cfg = rubric["skills"]["skill_1"]
    answer_key_s1 = answer_key["skill_1"]

    item_by_id: dict[str, EvidenceItemSnapshot] = {
        item.evidence_id: item for item in snapshot.evidence_items
    }
    events_by_evidence: dict[str, list[EvidenceEventSnapshot]] = {}
    for ev in snapshot.evidence_events:
        events_by_evidence.setdefault(ev.evidence_id, []).append(ev)

    results: list[CriterionResult] = []
    for criterion in skill_cfg["criteria"]:
        cid = str(criterion["id"])
        rtype = str(criterion["deterministic_rule"]["type"])

        if rtype == "opened_and_flagged":
            results.append(_evaluate_critical_evidence(criterion, item_by_id, events_by_evidence))
        elif rtype == "subset_opened_flagged_correlated":
            results.append(
                _evaluate_correlation_pair(criterion, snapshot, item_by_id, events_by_evidence)
            )
        elif rtype == "concept_groups_with_exclusions":
            results.append(_evaluate_causal_explanation(criterion, snapshot))
        elif rtype == "temporal_sequence_check":
            results.append(_evaluate_temporal_sequence(criterion, snapshot))
        elif rtype == "red_herring_check":
            results.append(_evaluate_red_herring(criterion, item_by_id))
        elif rtype == "exact_match":
            results.append(_evaluate_fact_vs_assumption(criterion, snapshot, answer_key_s1))
        else:
            raise ValueError(f"Unsupported Skill 1 deterministic rule type {rtype!r} on {cid}")

    raw_score = sum(item.awarded_points for item in results)
    max_score = float(skill_cfg["max_points"])
    floor = float(skill_cfg["score_floor"])
    final_score = clamp_score(raw_score, floor=floor, ceiling=max_score)

    return SkillScoreResult(
        skill_id="skill_1",
        skill_name=str(skill_cfg["name"]),
        raw_score=raw_score,
        score=final_score,
        max_score=max_score,
        items=tuple(results),
    )
