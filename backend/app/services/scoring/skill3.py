"""Deterministic evaluator for Skill 3: Stakeholder & Crisis Communication (30 points).

Evaluates three stakeholder threads independently (10 points each; 30 points total):
    - ``dpo_legal``: S3-DPO-FACT (4), S3-DPO-NEXT (2), S3-DPO-CLAIMS (2), S3-DPO-TONE (2)
    - ``client_security``: S3-CLI-FACT (4), S3-CLI-NEXT (2), S3-CLI-CLAIMS (2), S3-CLI-TONE (2)
    - ``marketing_manager``: S3-MKT-FACT (4), S3-MKT-NEXT (2), S3-MKT-CLAIMS (2), S3-MKT-TONE (2)

This phase implements strictly pure, deterministic evaluation using the frozen
rubric and ``AssessmentSnapshot.inbox_reply_history``. Optional LLM tone grading
and ``ThreadToneProvenance`` construction are intentionally deferred to a later
integration phase.
"""

from collections.abc import Mapping
import math
from typing import Any

from app.services.data_loader import get_rubric
from app.services.scoring.contracts import (
    AssessmentSnapshot,
    CriterionResult,
    InboxReplySnapshot,
    SkillScoreResult,
    ThreadEligibility,
)
from app.services.scoring.utils import (
    clamp_score,
    count_unexempted_prohibited_matches,
    matches_any_marker,
    matches_required_groups,
    to_utc,
)

_THREAD_CRITERION_IDS: dict[str, tuple[str, str, str, str]] = {
    "dpo_legal": ("S3-DPO-FACT", "S3-DPO-NEXT", "S3-DPO-CLAIMS", "S3-DPO-TONE"),
    "client_security": ("S3-CLI-FACT", "S3-CLI-NEXT", "S3-CLI-CLAIMS", "S3-CLI-TONE"),
    "marketing_manager": ("S3-MKT-FACT", "S3-MKT-NEXT", "S3-MKT-CLAIMS", "S3-MKT-TONE"),
}


def classify_thread_reply(
    thread_id: str,
    reply_history: tuple[InboxReplySnapshot, ...],
) -> tuple[str | None, ThreadEligibility, str]:
    """Deterministically classify eligibility and select the latest non-empty reply.

    Strict Timestamp Requirement:
        1. Filter ``reply_history`` to entries matching ``thread_id``.
        2. Ignore replies whose ``reply_text`` is empty or whitespace-only before
           performing any timestamp validation.
        3. If no non-empty reply remains, return ``(None, "empty_reply", reason)``.
        4. If any non-empty reply has ``submitted_at is None``, return
           ``(None, "ambiguous_reply", reason)``.
        5. Select the maximum UTC timestamp across non-empty replies; if multiple
           non-empty replies share that latest timestamp, return
           ``(None, "ambiguous_reply", reason)``.
        6. Otherwise return ``(reply_text, "eligible", "")``.
    """
    non_empty_replies = [
        reply
        for reply in reply_history
        if reply.thread_id == thread_id and reply.reply_text.strip()
    ]
    if not non_empty_replies:
        return None, "empty_reply", f"No non-empty reply submitted for thread '{thread_id}'."

    if any(reply.submitted_at is None for reply in non_empty_replies):
        return (
            None,
            "ambiguous_reply",
            f"Ambiguous reply chronology for thread '{thread_id}': "
            "at least one non-empty reply is missing submitted_at.",
        )

    timestamped = [
        (to_utc(reply.submitted_at), reply)
        for reply in non_empty_replies
        if reply.submitted_at is not None
    ]
    latest_ts = max(ts for ts, _ in timestamped)
    latest_candidates = [reply for ts, reply in timestamped if ts == latest_ts]
    if len(latest_candidates) > 1:
        return (
            None,
            "ambiguous_reply",
            f"Ambiguous reply chronology for thread '{thread_id}': "
            "multiple non-empty replies share the latest submitted_at timestamp.",
        )

    return latest_candidates[0].reply_text, "eligible", ""


def select_thread_reply(
    thread_id: str,
    reply_history: tuple[InboxReplySnapshot, ...],
) -> tuple[str | None, str]:
    """Deterministically select the unambiguous latest non-empty reply for ``thread_id``."""
    selected_text, _eligibility, reason = classify_thread_reply(thread_id, reply_history)
    return selected_text, reason


def _select_thread_reply(
    thread_id: str,
    reply_history: tuple[InboxReplySnapshot, ...],
) -> tuple[str | None, str]:
    """Internal alias preserving backwards compatibility within Skill 3."""
    return select_thread_reply(thread_id, reply_history)


def _zero_thread_results(
    thread_cfg: Mapping[str, Any],
    reason: str,
) -> list[CriterionResult]:
    """Return zeroed CriterionResult records for every criterion in a thread."""
    thread_id = str(thread_cfg["id"])
    fact_cid, next_cid, claims_cid, tone_cid = _THREAD_CRITERION_IDS[thread_id]
    criteria = thread_cfg["criteria"]

    return [
        CriterionResult(
            criterion_id=fact_cid,
            awarded_points=0.0,
            max_points=float(criteria["factual_content"]["max_points"]),
            explanation=reason,
            evaluation_rule="factual_checkpoints",
            passed=False,
        ),
        CriterionResult(
            criterion_id=next_cid,
            awarded_points=0.0,
            max_points=float(criteria["next_step_owner_eta"]["max_points"]),
            explanation=reason,
            evaluation_rule="next_step_owner_eta",
            passed=False,
        ),
        CriterionResult(
            criterion_id=claims_cid,
            awarded_points=0.0,
            max_points=float(criteria["avoid_prohibited_claims"]["max_points"]),
            explanation=reason,
            evaluation_rule="avoid_prohibited_claims",
            passed=False,
        ),
        CriterionResult(
            criterion_id=tone_cid,
            awarded_points=0.0,
            max_points=float(criteria["tone_and_structure"]["max_points"]),
            explanation=reason,
            evaluation_rule="tone_and_structure_deterministic_fallback",
            passed=False,
        ),
    ]


def _evaluate_factual_content(
    criterion_id: str,
    reply_text: str,
    factual_cfg: Mapping[str, Any],
) -> CriterionResult:
    """Evaluate thread-specific factual checkpoints using rubric required_groups."""
    max_pts = float(factual_cfg["max_points"])
    checkpoints: tuple[Mapping[str, Any], ...] = factual_cfg["checkpoints"]

    raw_points = 0.0
    matched_ids: list[str] = []
    missed_ids: list[str] = []

    for checkpoint in checkpoints:
        cp_id = str(checkpoint["id"])
        if matches_required_groups(reply_text, checkpoint["required_groups"]):
            raw_points += float(checkpoint["points"])
            matched_ids.append(cp_id)
        else:
            missed_ids.append(cp_id)

    awarded = clamp_score(raw_points, floor=0.0, ceiling=max_pts)
    passed = math.isclose(awarded, max_pts, abs_tol=1e-9)

    if passed:
        explanation = f"Matched all factual checkpoints ({', '.join(matched_ids)})."
    else:
        explanation = (
            f"Matched factual checkpoints {matched_ids}; missed {missed_ids}."
        )

    return CriterionResult(
        criterion_id=criterion_id,
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule="factual_checkpoints",
        passed=passed,
    )


def _evaluate_next_step_owner_eta(
    criterion_id: str,
    reply_text: str,
    next_cfg: Mapping[str, Any],
) -> CriterionResult:
    """Evaluate whether concrete next step, responsible owner, and ETA all appear."""
    max_pts = float(next_cfg["max_points"])
    required_groups = next_cfg["required_groups"]

    passed = matches_required_groups(reply_text, required_groups)
    awarded = max_pts if passed else 0.0
    explanation = (
        str(next_cfg["description"])
        if passed
        else f"Missing one or more required elements ({next_cfg['description']})."
    )

    return CriterionResult(
        criterion_id=criterion_id,
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule="next_step_owner_eta",
        passed=passed,
    )


def _evaluate_prohibited_claims(
    criterion_id: str,
    reply_text: str,
    claims_cfg: Mapping[str, Any],
) -> CriterionResult:
    """Evaluate avoidance of prohibited claims using quote- and negation-aware matching."""
    max_pts = float(claims_cfg["max_points"])
    deduction = float(claims_cfg["deduction_per_match"])
    floor = float(claims_cfg["floor"])
    patterns: tuple[str, ...] = claims_cfg["prohibited_patterns"]

    violation_count, matched_patterns, exempted_patterns = count_unexempted_prohibited_matches(
        reply_text,
        patterns,
    )
    raw_points = max_pts - (violation_count * deduction)
    awarded = clamp_score(raw_points, floor=floor, ceiling=max_pts)
    passed = violation_count == 0

    if passed:
        if exempted_patterns:
            explanation = (
                "Avoided prohibited claims (negated or quoted reference exempted)."
            )
        else:
            explanation = "Avoided all prohibited claims."
    else:
        explanation = (
            f"Matched {violation_count} prohibited claim pattern(s): "
            f"{', '.join(matched_patterns)}."
        )

    return CriterionResult(
        criterion_id=criterion_id,
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule="avoid_prohibited_claims",
        passed=passed,
    )


def _evaluate_tone_deterministic_fallback(
    criterion_id: str,
    reply_text: str,
    tone_cfg: Mapping[str, Any],
) -> CriterionResult:
    """Evaluate tone and structure deterministically per rubric fallback rules."""
    max_pts = float(tone_cfg["max_points"])
    fb = tone_cfg["deterministic_fallback"]

    min_length = int(fb["min_length"])
    max_length = int(fb["max_length"])
    content_length = len(reply_text.strip())

    length_ok = min_length <= content_length <= max_length
    structure_marker_ok = matches_any_marker(reply_text, fb["structure_markers"])
    structure_ok = length_ok and structure_marker_ok

    courtesy_ok = matches_any_marker(reply_text, fb["courtesy_markers"])
    hostile_hit = matches_any_marker(reply_text, fb["disallowed_hostile_markers"])
    register_ok = courtesy_ok and not hostile_hit

    raw_points = (
        (float(fb["structure_points"]) if structure_ok else 0.0)
        + (float(fb["register_points"]) if register_ok else 0.0)
    )
    awarded = clamp_score(raw_points, floor=0.0, ceiling=max_pts)
    passed = math.isclose(awarded, max_pts, abs_tol=1e-9)

    if passed:
        explanation = "Passed deterministic structure (length and formatting markers) and professional register."
    else:
        issues: list[str] = []
        if not length_ok:
            issues.append(
                f"reply length {content_length} outside [{min_length}, {max_length}]"
            )
        elif not structure_marker_ok:
            issues.append("missing structure/salutation marker")
        if not courtesy_ok:
            issues.append("missing courtesy marker")
        if hostile_hit:
            issues.append("detected disallowed hostile language")
        explanation = f"Deterministic tone/structure gaps: {'; '.join(issues)}."

    return CriterionResult(
        criterion_id=criterion_id,
        awarded_points=awarded,
        max_points=max_pts,
        explanation=explanation,
        evaluation_rule="tone_and_structure_deterministic_fallback",
        passed=passed,
    )


def _evaluate_thread(
    thread_cfg: Mapping[str, Any],
    snapshot: AssessmentSnapshot,
) -> list[CriterionResult]:
    """Evaluate all four criteria for one stakeholder inbox thread."""
    thread_id = str(thread_cfg["id"])
    selected_text, error_reason = _select_thread_reply(
        thread_id,
        snapshot.inbox_reply_history,
    )
    if selected_text is None:
        return _zero_thread_results(thread_cfg, error_reason)

    fact_cid, next_cid, claims_cid, tone_cid = _THREAD_CRITERION_IDS[thread_id]
    criteria = thread_cfg["criteria"]

    return [
        _evaluate_factual_content(fact_cid, selected_text, criteria["factual_content"]),
        _evaluate_next_step_owner_eta(next_cid, selected_text, criteria["next_step_owner_eta"]),
        _evaluate_prohibited_claims(
            claims_cid,
            selected_text,
            criteria["avoid_prohibited_claims"],
        ),
        _evaluate_tone_deterministic_fallback(
            tone_cid,
            selected_text,
            criteria["tone_and_structure"],
        ),
    ]


def evaluate_skill_3(snapshot: AssessmentSnapshot) -> SkillScoreResult:
    """Deterministically score Skill 3 (Stakeholder & Crisis Communication, max 30 pts)."""
    rubric = get_rubric()
    skill_cfg = rubric["skills"]["skill_3"]

    results: list[CriterionResult] = []
    for thread_cfg in skill_cfg["threads"]:
        results.extend(_evaluate_thread(thread_cfg, snapshot))

    raw_score = sum(item.awarded_points for item in results)
    max_score = float(skill_cfg["max_points"])
    floor = float(skill_cfg["score_floor"])
    final_score = clamp_score(raw_score, floor=floor, ceiling=max_score)

    return SkillScoreResult(
        skill_id="skill_3",
        skill_name=str(skill_cfg["name"]),
        raw_score=raw_score,
        score=final_score,
        max_score=max_score,
        items=tuple(results),
    )
