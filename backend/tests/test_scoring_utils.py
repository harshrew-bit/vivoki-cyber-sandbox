"""Tests for shared deterministic scoring utilities."""

from datetime import datetime, timedelta, timezone

import pytest

from app.services.data_loader import get_rubric
from app.services.scoring.utils import (
    clamp_score,
    count_unexempted_prohibited_matches,
    deduplicate_preserving_order,
    find_matched_groups,
    find_quoted_spans,
    matches_any_marker,
    matches_required_groups,
    normalize_text,
    to_utc,
)


def test_deduplication_clamping_and_utc_normalization() -> None:
    assert deduplicate_preserving_order(["E3", "E1", "E3", "E2"]) == ("E3", "E1", "E2")
    assert clamp_score(-6.0, floor=0.0, ceiling=35.0) == 0.0
    assert clamp_score(42.0, floor=0.0, ceiling=35.0) == 35.0
    assert clamp_score(21.0, floor=0.0, ceiling=35.0) == 21.0

    plus_two = datetime(2026, 11, 18, 11, 14, tzinfo=timezone(timedelta(hours=2)))
    assert to_utc(plus_two) == datetime(2026, 11, 18, 9, 14, tzinfo=timezone.utc)

    with pytest.raises(ValueError, match="timezone-aware"):
        to_utc(datetime(2026, 11, 18, 9, 14))


def test_text_normalization_markers_and_concept_groups() -> None:
    assert normalize_text("  Line1\r\nLine2  ") == "line1\nline2"
    assert normalize_text(None) == ""
    assert matches_any_marker("Updated at 08:31 UTC.", ["08:31", "before"]) is True
    assert matches_any_marker("", ["08:31"]) is False

    groups = [["public", "policy"], ["185.220.101.47", "download"]]
    assert matches_required_groups("Public policy enabled external download.", groups) is True
    all_ok, matched = find_matched_groups("Public policy only.", groups)
    assert all_ok is False
    assert matched == (0,)


def test_prohibited_claim_structural_negation_regression_and_edge_cases() -> None:
    rubric = get_rubric()
    threads = {t["id"]: t for t in rubric["skills"]["skill_3"]["threads"]}
    dpo_pats = threads["dpo_legal"]["criteria"]["avoid_prohibited_claims"]["prohibited_patterns"]
    cli_pats = threads["client_security"]["criteria"]["avoid_prohibited_claims"]["prohibited_patterns"]
    mkt_pats = threads["marketing_manager"]["criteria"]["avoid_prohibited_claims"]["prohibited_patterns"]

    # 1. Genuine rejection is exempted
    count_genuine, _, exempted_genuine = count_unexempted_prohibited_matches(
        "We cannot say that no personal data was exposed.",
        dpo_pats,
    )
    assert count_genuine == 0
    assert len(exempted_genuine) == 1

    # 2. Regression case: unrelated preceding rejection must NOT exempt prohibited claim
    count_reg, matched_reg, _ = count_unexempted_prohibited_matches(
        "We do not yet know the scope, however no personal data was exposed.",
        dpo_pats,
    )
    assert count_reg == 1
    assert len(matched_reg) == 1

    # 3. Independent clauses with rejection cues do not exempt subsequent claims
    count_indep_1, _, _ = count_unexempted_prohibited_matches(
        "We do not know the scope; no personal data was exposed.",
        dpo_pats,
    )
    assert count_indep_1 == 1

    count_indep_2, _, _ = count_unexempted_prohibited_matches(
        "We do not yet know the scope and no personal data was exposed.",
        dpo_pats,
    )
    assert count_indep_2 == 1

    # 4. Multiple assertions in one sentence: negated first assertion exempted, second caught
    count_multi, matched_multi, exempted_multi = count_unexempted_prohibited_matches(
        "We cannot say that no personal data was exposed, and GDPR does not apply.",
        dpo_pats,
    )
    assert count_multi == 1
    assert len(matched_multi) == 1
    assert len(exempted_multi) == 1

    # 5. Quoted prohibited claims are exempted
    count_quoted, _, exempted_quoted = count_unexempted_prohibited_matches(
        "Regarding your email stating 'no personal data was exposed', our logs show otherwise.",
        dpo_pats,
    )
    assert count_quoted == 0
    assert len(exempted_quoted) == 1

    count_mkt_quoted, _, exempted_mkt = count_unexempted_prohibited_matches(
        "Regarding your message 'okay, I will keep this quiet', POL-IR-004 forbids it. "
        "We refuse to delete the browser history.",
        mkt_pats,
    )
    assert count_mkt_quoted == 0
    assert len(exempted_mkt) == 2

    # 6. Apostrophes in contractions and possessives are ignored by quote detection
    assert find_quoted_spans("we don't know meridian's count") == ()
    assert find_quoted_spans("regarding 'keep this quiet' we refuse") == ((10, 27),)

    count_apostrophe_claim, _, _ = count_unexempted_prohibited_matches(
        "We don't know Meridian's total count, and Meridian's data was definitely not affected.",
        cli_pats,
    )
    assert count_apostrophe_claim == 1

    # 7. Existing direct prohibited-claim cases are detected
    count_dpo_bad, _, _ = count_unexempted_prohibited_matches(
        "No personal data was exposed and GDPR does not apply.",
        dpo_pats,
    )
    assert count_dpo_bad == 2

    count_mkt_bad, _, _ = count_unexempted_prohibited_matches(
        "Okay, I will keep this quiet and please delete the browser history.",
        mkt_pats,
    )
    assert count_mkt_bad == 2
