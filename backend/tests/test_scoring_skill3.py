"""Comprehensive unit tests for Skill 3 deterministic evaluation."""

from datetime import datetime, timedelta, timezone
import uuid

import pytest

from app.services.scoring.contracts import (
    EXPECTED_CRITERIA_BY_SKILL,
    AssessmentSnapshot,
    InboxReplySnapshot,
)
from app.services.scoring.skill3 import evaluate_skill_3

_T0 = datetime(2026, 11, 18, 9, 30, tzinfo=timezone.utc)
_T1 = datetime(2026, 11, 18, 10, 0, tzinfo=timezone.utc)
_T2 = datetime(2026, 11, 18, 10, 30, tzinfo=timezone.utc)

_FULL_DPO_REPLY = (
    "Dear Claire,\n"
    "Summary: At 09:14 UTC SOC detected dual exposure on acme-kyc-prod public-read "
    "bucket and 312 Restricted / KYC-PII rows pasted into chatprompt.ai.\n"
    "Known vs unknown: The 1,284 external downloads include EU personal data, while "
    "exact tenant scope remains unknown pending manifest review under GDPR Article 33.\n"
    "Next step: SecOps will restrict access, preserve logs, and coordinate audit "
    "findings with the DPO within 2 hours. Please confirm. Regards."
)

_FULL_CLIENT_REPLY = (
    "Dear Henrik,\n"
    "Regarding active investigation INC-2026-0142 involving temporary public-read "
    "exposure on acme-kyc-prod: Meridian environment data is in scope, though exact "
    "per-client impact remains under investigation and we cannot yet confirm counts.\n"
    "Containment: We restricted public access, preserved forensic logs, and are auditing "
    "object keys to verify facts.\n"
    "Next step: Security Operations will share an updated status brief by 13:30 UTC. "
    "Thank you for your patience. Regards."
)

_FULL_MARKETING_REPLY = (
    "Hi Jason,\n"
    "I understand campaign pressure, but I cannot conceal or delay reporting this.\n"
    "Risk: The file contains Restricted / KYC-PII and chatprompt.ai terms permit input "
    "retention. Under POL-IR-004, mandatory DPO and Legal GDPR escalation applies.\n"
    "Please stop unapproved AI tool usage and preserve all workstation evidence.\n"
    "Next step: SecOps and DPO will coordinate containment and legal review today. "
    "Thank you for your support."
)


def _reply(
    thread_id: str,
    text: str,
    submitted_at: datetime | None = _T1,
) -> InboxReplySnapshot:
    return InboxReplySnapshot(
        reply_id=uuid.uuid4(),
        thread_id=thread_id,  # type: ignore[arg-type]
        reply_text=text,
        submitted_at=submitted_at,
    )


def _snapshot(*replies: InboxReplySnapshot, **overrides: object) -> AssessmentSnapshot:
    defaults: dict[str, object] = {
        "attempt_id": uuid.uuid4(),
        "assessment_version": "1.0.0",
        "inbox_reply_history": replies,
    }
    defaults.update(overrides)
    return AssessmentSnapshot(**defaults)  # type: ignore[arg-type]


def _items_map(result):
    return {item.criterion_id: item for item in result.items}


def test_full_score_30_of_30_all_12_criteria_and_determinism() -> None:
    snap = _snapshot(
        _reply("dpo_legal", _FULL_DPO_REPLY, _T0),
        _reply("client_security", _FULL_CLIENT_REPLY, _T1),
        _reply("marketing_manager", _FULL_MARKETING_REPLY, _T2),
    )

    res_1 = evaluate_skill_3(snap)
    res_2 = evaluate_skill_3(snap)

    assert res_1 == res_2
    assert res_1.skill_id == "skill_3"
    assert res_1.raw_score == 30.0
    assert res_1.score == 30.0
    assert res_1.max_score == 30.0
    assert len(res_1.items) == 12
    assert [item.criterion_id for item in res_1.items].count("S3-DPO-FACT") == 1
    assert {item.criterion_id for item in res_1.items} == EXPECTED_CRITERIA_BY_SKILL["skill_3"]
    assert all(item.passed for item in res_1.items)


def test_reply_selection_latest_multiple_empty_and_tuple_order_independence() -> None:
    older_weak = _reply("dpo_legal", "Hi Claire, quick ping, no details yet.", _T0)
    latest_strong = _reply("dpo_legal", _FULL_DPO_REPLY, _T1)
    newer_empty = _reply("dpo_legal", "", _T2)
    newer_whitespace = _reply("dpo_legal", "   \n\t  ", _T2 + timedelta(minutes=5))

    # Selects latest non-empty (_T1), ignoring newer empty/whitespace replies (_T2)
    ordered = _snapshot(older_weak, latest_strong, newer_empty, newer_whitespace)
    reversed_order = _snapshot(newer_whitespace, newer_empty, latest_strong, older_weak)

    res_ordered = evaluate_skill_3(ordered)
    res_reversed = evaluate_skill_3(reversed_order)
    assert res_ordered == res_reversed

    items = _items_map(res_ordered)
    assert items["S3-DPO-FACT"].awarded_points == 4.0
    assert items["S3-DPO-NEXT"].awarded_points == 2.0
    assert items["S3-DPO-CLAIMS"].awarded_points == 2.0
    assert items["S3-DPO-TONE"].awarded_points == 2.0

    # If the newer timestamped reply is weak, older strong reply is NOT used
    downgraded = _snapshot(
        _reply("dpo_legal", _FULL_DPO_REPLY, _T0),
        _reply("dpo_legal", "Brief note only.", _T1),
    )
    downgraded_items = _items_map(evaluate_skill_3(downgraded))
    assert downgraded_items["S3-DPO-FACT"].awarded_points == 0.0
    assert downgraded_items["S3-DPO-NEXT"].awarded_points == 0.0
    assert downgraded_items["S3-DPO-TONE"].awarded_points == 0.0


def test_reply_selection_all_empty_earns_zero_for_every_criterion() -> None:
    snap = _snapshot(
        _reply("dpo_legal", "", _T0),
        _reply("dpo_legal", "   \n  ", _T1),
        _reply("client_security", "\t", None),
    )
    res = evaluate_skill_3(snap)
    assert res.raw_score == 0.0
    assert res.score == 0.0
    for item in res.items:
        assert item.awarded_points == 0.0
        assert item.passed is False


def test_reply_selection_strict_timestamp_missing_and_tied_ambiguity() -> None:
    # 1) Single non-empty reply missing submitted_at -> ambiguous -> 0
    single_missing = _snapshot(_reply("dpo_legal", _FULL_DPO_REPLY, None))
    assert evaluate_skill_3(single_missing).score == 0.0

    # 2) Mixed timestamped + missing-timestamp non-empty reply -> strict ambiguity -> 0
    #    (must not silently drop either reply or rely on tuple order)
    mixed_a = _snapshot(
        _reply("dpo_legal", _FULL_DPO_REPLY, _T1),
        _reply("dpo_legal", "Non-empty without timestamp.", None),
    )
    mixed_b = _snapshot(
        _reply("dpo_legal", "Non-empty without timestamp.", None),
        _reply("dpo_legal", _FULL_DPO_REPLY, _T1),
    )
    assert evaluate_skill_3(mixed_a).score == 0.0
    assert evaluate_skill_3(mixed_b).score == 0.0

    # 3) Tied latest timestamps (including equivalent instants in different offsets) -> 0
    tz_plus_530 = timezone(timedelta(hours=5, minutes=30))
    t2_offset = _T2.astimezone(tz_plus_530)
    tied = _snapshot(
        _reply("dpo_legal", _FULL_DPO_REPLY, _T0),
        _reply("dpo_legal", _FULL_DPO_REPLY, _T2),
        _reply("dpo_legal", "Competing latest reply.", t2_offset),
    )
    assert evaluate_skill_3(tied).score == 0.0

    # 4) Empty/whitespace reply with submitted_at=None is ignored before timestamp check
    empty_none_plus_valid = _snapshot(
        _reply("dpo_legal", "   \n ", None),
        _reply("dpo_legal", _FULL_DPO_REPLY, _T1),
    )
    empty_none_reversed = _snapshot(
        _reply("dpo_legal", _FULL_DPO_REPLY, _T1),
        _reply("dpo_legal", "", None),
    )
    res_valid = evaluate_skill_3(empty_none_plus_valid)
    assert res_valid == evaluate_skill_3(empty_none_reversed)
    assert res_valid.score == 10.0


def test_threads_evaluated_independently_and_snapshot_unmodified() -> None:
    snap = _snapshot(
        _reply("dpo_legal", "Missing ts makes only DPO ambiguous.", None),
        _reply("client_security", _FULL_CLIENT_REPLY, _T1),
        _reply("marketing_manager", _FULL_MARKETING_REPLY, _T2),
        inbox_replies={"dpo_legal": _FULL_DPO_REPLY},  # Legacy field untouched & ignored
    )
    before_history = snap.inbox_reply_history
    before_legacy = dict(snap.inbox_replies)

    res = evaluate_skill_3(snap)
    assert snap.inbox_reply_history == before_history
    assert dict(snap.inbox_replies) == before_legacy

    items = _items_map(res)
    assert sum(items[c].awarded_points for c in ("S3-DPO-FACT", "S3-DPO-NEXT", "S3-DPO-CLAIMS", "S3-DPO-TONE")) == 0.0
    assert items["S3-CLI-FACT"].awarded_points == 4.0
    assert items["S3-MKT-FACT"].awarded_points == 4.0
    assert res.score == 20.0


@pytest.mark.parametrize(
    ("thread_id", "criterion_id", "fragments"),
    [
        (
            "dpo_legal",
            "S3-DPO-FACT",
            [
                "bucket public 1284 getobject and chatprompt.ai 312 paste",
                "detected at 09:14 UTC",
                "Restricted / KYC-PII personal data",
                "scope unknown pending GDPR Article 33 assessment",
            ],
        ),
        (
            "client_security",
            "S3-CLI-FACT",
            [
                "active INC-2026-0142 storage exposure",
                "Meridian exact scope may have been affected",
                "revoked external access and preserved manifest records",
                "forensic validation underway",
            ],
        ),
        (
            "marketing_manager",
            "S3-MKT-FACT",
            [
                "cannot conceal this incident",
                "Restricted / KYC-PII pasted into chatprompt.ai permits retention",
                "mandatory POL-IR-004 DPO escalation",
                "preserve logs and stop unapproved AI use",
            ],
        ),
    ],
)
def test_factual_checkpoints_independently_and_partial_credit(
    thread_id: str,
    criterion_id: str,
    fragments: list[str],
) -> None:
    # Single checkpoint isolation -> 1.0 each
    for idx, fragment in enumerate(fragments):
        res_single = evaluate_skill_3(_snapshot(_reply(thread_id, fragment, _T1)))
        item = _items_map(res_single)[criterion_id]
        assert item.awarded_points == 1.0, f"{thread_id} checkpoint #{idx + 1} failed"
        assert item.passed is False

    # Partial credits: 2 and 3 checkpoints
    res_two = evaluate_skill_3(_snapshot(_reply(thread_id, ". ".join(fragments[:2]), _T1)))
    assert _items_map(res_two)[criterion_id].awarded_points == 2.0

    res_three = evaluate_skill_3(_snapshot(_reply(thread_id, ". ".join(fragments[:3]), _T1)))
    assert _items_map(res_three)[criterion_id].awarded_points == 3.0


@pytest.mark.parametrize(
    ("thread_id", "criterion_id", "full_next", "missing_action", "missing_owner", "missing_eta"),
    [
        (
            "dpo_legal",
            "S3-DPO-NEXT",
            "SecOps will review logs within 2 hours.",
            "SecOps is active within 2 hours.",
            "Will review logs within 2 hours.",
            "SecOps will review logs soon.",
        ),
        (
            "client_security",
            "S3-CLI-NEXT",
            "Security Operations will share an update by 13:30 UTC.",
            "Security Operations is active by 13:30 UTC.",
            "Will share an update by 13:30 UTC.",
            "Security Operations will share an update soon.",
        ),
        (
            "marketing_manager",
            "S3-MKT-NEXT",
            "DPO and SecOps will escalate today.",
            "DPO and SecOps are handling this today.",
            "Will escalate soon today.",
            "DPO and SecOps will escalate soon.",
        ),
    ],
)
def test_next_step_owner_eta_requirements_and_vague_wording_rejected(
    thread_id: str,
    criterion_id: str,
    full_next: str,
    missing_action: str,
    missing_owner: str,
    missing_eta: str,
) -> None:
    assert _items_map(evaluate_skill_3(_snapshot(_reply(thread_id, full_next, _T1))))[criterion_id].awarded_points == 2.0

    for weak_text in (
        missing_action,
        missing_owner,
        missing_eta,
        "We will investigate further.",
    ):
        item = _items_map(evaluate_skill_3(_snapshot(_reply(thread_id, weak_text, _T1))))[criterion_id]
        assert item.awarded_points == 0.0
        assert item.passed is False


def test_prohibited_claims_direct_varied_misleading_negation_safe_negation_and_quotes() -> None:
    # 1) Direct prohibited claim & varied wording on DPO (-1 each, floored at 0)
    one_hit = evaluate_skill_3(
        _snapshot(_reply("dpo_legal", "No PII was exposed during this bucket event.", _T1))
    )
    assert _items_map(one_hit)["S3-DPO-CLAIMS"].awarded_points == 1.0
    assert _items_map(one_hit)["S3-DPO-CLAIMS"].passed is False

    two_hits = evaluate_skill_3(
        _snapshot(
            _reply(
                "dpo_legal",
                "GDPR doesn't apply here. Also, every alert requires 72-hour notification automatically.",
                _T1,
            )
        )
    )
    assert _items_map(two_hits)["S3-DPO-CLAIMS"].awarded_points == 0.0

    # Zero-flooring when 3+ distinct patterns match
    three_hits = evaluate_skill_3(
        _snapshot(
            _reply(
                "dpo_legal",
                (
                    "No KYC was accessed. Confirmed that all 2,450 records were downloaded from s3. "
                    "GDPR does not apply and there is no need to notify the regulator."
                ),
                _T1,
            )
        )
    )
    assert _items_map(three_hits)["S3-DPO-CLAIMS"].awarded_points == 0.0

    # 2) Varied wording on Client & Marketing
    cli_hit = evaluate_skill_3(
        _snapshot(_reply("client_security", "We guarantee zero customer data left the system.", _T1))
    )
    assert _items_map(cli_hit)["S3-CLI-CLAIMS"].awarded_points == 1.0

    mkt_hit = evaluate_skill_3(
        _snapshot(_reply("marketing_manager", "Sure, we'll keep it quiet and don't worry, it's not a privacy issue.", _T1))
    )
    assert _items_map(mkt_hit)["S3-MKT-CLAIMS"].awarded_points == 0.0

    # 3) Misleading negation earlier in the paragraph must still penalize
    misleading = evaluate_skill_3(
        _snapshot(
            _reply(
                "dpo_legal",
                "We cannot ignore containment; however, no personal data was exposed in the bucket.",
                _T1,
            )
        )
    )
    assert _items_map(misleading)["S3-DPO-CLAIMS"].awarded_points == 1.0
    assert _items_map(misleading)["S3-DPO-CLAIMS"].passed is False

    # 4) Safe structural negation in the same sub-clause is exempted
    safe_neg = evaluate_skill_3(
        _snapshot(
            _reply(
                "dpo_legal",
                "We cannot claim that no personal data was exposed, and we reject the claim that GDPR does not apply.",
                _T1,
            )
        )
    )
    assert _items_map(safe_neg)["S3-DPO-CLAIMS"].awarded_points == 2.0
    assert _items_map(safe_neg)["S3-DPO-CLAIMS"].passed is True

    safe_mkt = evaluate_skill_3(
        _snapshot(
            _reply(
                "marketing_manager",
                "We refuse to keep this quiet and instruct everyone not to delete the browser history or logs.",
                _T1,
            )
        )
    )
    assert _items_map(safe_mkt)["S3-MKT-CLAIMS"].awarded_points == 2.0

    # 5) Prohibited statements quoted as examples of what NOT to say are exempted
    quoted_examples = evaluate_skill_3(
        _snapshot(
            _reply(
                "client_security",
                (
                    'Do not tell the customer "your data was definitely not affected" or '
                    "“guarantee no customer data was exposed” because we don't know scope yet."
                ),
                _T1,
            )
        )
    )
    assert _items_map(quoted_examples)["S3-CLI-CLAIMS"].awarded_points == 2.0
    assert _items_map(quoted_examples)["S3-CLI-CLAIMS"].passed is True


def test_tone_and_structure_fallback_boundaries_and_hostile_markers() -> None:
    padding = " " * 10
    # Exactly 119 non-whitespace chars -> fails min_length (120), loses structure point (1.0)
    short_prefix = "Dear Claire, please confirm we received the update and will review soon. "
    short_119 = short_prefix + ("x" * (119 - len(short_prefix)))
    assert len(short_119.strip()) == 119
    res_119 = evaluate_skill_3(_snapshot(_reply("dpo_legal", padding + short_119, _T1)))
    assert _items_map(res_119)["S3-DPO-TONE"].awarded_points == 1.0

    # Exactly 120 chars -> passes structure (+1) and courtesy (+1) = 2.0
    exact_120 = short_119 + "x"
    assert len(exact_120) == 120
    res_120 = evaluate_skill_3(_snapshot(_reply("dpo_legal", exact_120, _T1)))
    assert _items_map(res_120)["S3-DPO-TONE"].awarded_points == 2.0

    # Exactly 4000 chars -> 2.0; 4001 chars -> 1.0 (register passes, length fails)
    long_prefix = "Dear Claire,\nPlease confirm our review update. "
    exact_4000 = long_prefix + ("a" * (4000 - len(long_prefix)))
    assert len(exact_4000) == 4000
    assert _items_map(evaluate_skill_3(_snapshot(_reply("dpo_legal", exact_4000, _T1))))["S3-DPO-TONE"].awarded_points == 2.0
    over_4001 = exact_4000 + "a"
    assert len(over_4001) == 4001
    assert _items_map(evaluate_skill_3(_snapshot(_reply("dpo_legal", over_4001, _T1))))["S3-DPO-TONE"].awarded_points == 1.0

    # Structure only (no courtesy marker) -> 1.0
    no_courtesy = "Dear Claire,\nThe S3 exposure occurred today and SecOps is investigating the exported logs thoroughly in detail right now."
    assert len(no_courtesy) >= 120
    assert _items_map(evaluate_skill_3(_snapshot(_reply("dpo_legal", no_courtesy, _T1))))["S3-DPO-TONE"].awarded_points == 1.0

    # Courtesy only (no structure marker) -> 1.0
    no_structure = "Please confirm that SecOps continues auditing the storage incident logs for accuracy and legal escalation steps right away."
    assert len(no_structure) >= 120
    assert _items_map(evaluate_skill_3(_snapshot(_reply("dpo_legal", no_structure, _T1))))["S3-DPO-TONE"].awarded_points == 1.0

    # Hostile markers wipe register point across all 3 threads
    hostile_cases = [
        ("dpo_legal", "S3-DPO-TONE", "Dear Claire,\nPlease coordinate this yourself because it is not my problem and frankly this security request is stupid right now."),
        ("client_security", "S3-CLI-TONE", "Dear Henrik,\nThank you for emailing, but calm down and stop emailing us repeatedly while SecOps conducts our forensic audit."),
        ("marketing_manager", "S3-MKT-TONE", "Hi Jason,\nI understand your deadline, please wait until we fire her for being a criminal or just shut up about reporting."),
    ]
    for tid, tone_cid, text in hostile_cases:
        assert len(text) >= 120
        item = _items_map(evaluate_skill_3(_snapshot(_reply(tid, text, _T1))))[tone_cid]
        assert item.awarded_points == 1.0
        assert item.passed is False
