"""Focused unit tests for Skill 1 (Threat & Evidence Analysis) deterministic scoring."""

from datetime import datetime, timedelta, timezone
import uuid

from app.services.scoring.contracts import (
    AssessmentSnapshot,
    EvidenceEventSnapshot,
    EvidenceItemSnapshot,
)
from app.services.scoring.skill1 import evaluate_skill_1

T0 = datetime(2026, 11, 18, 9, 15, 0, tzinfo=timezone.utc)


def _ts(seconds: int) -> datetime:
    return T0 + timedelta(seconds=seconds)


def _open_and_flag_events(
    evidence_id: str,
    *,
    open_sec: int = 10,
    flag_sec: int = 20,
) -> tuple[EvidenceItemSnapshot, list[EvidenceEventSnapshot]]:
    item = EvidenceItemSnapshot(
        evidence_id=evidence_id,  # type: ignore[arg-type]
        opened_at=_ts(open_sec),
        flag_status="flagged_critical",
    )
    events = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id=evidence_id,  # type: ignore[arg-type]
            created_at=_ts(open_sec),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id=evidence_id,  # type: ignore[arg-type]
            new_flag_status="flagged_critical",
            created_at=_ts(flag_sec),
        ),
    ]
    return item, events


def _base_snapshot(**overrides: object) -> AssessmentSnapshot:
    defaults: dict[str, object] = {
        "attempt_id": uuid.uuid4(),
        "assessment_version": "1.0.0",
        "evidence_items": (),
        "evidence_events": (),
        "correlated_evidence_ids": (),
        "timeline_note": "",
        "fact_vs_assumption": {},
    }
    defaults.update(overrides)
    return AssessmentSnapshot(**defaults)  # type: ignore[arg-type]


def _items_map(result) -> dict[str, object]:
    return {item.criterion_id: item for item in result.items}


def test_full_score_35_of_35_and_repeated_determinism() -> None:
    items: list[EvidenceItemSnapshot] = []
    events: list[EvidenceEventSnapshot] = []
    for idx, eid in enumerate(("E1", "E2", "E3", "E4")):
        it, evs = _open_and_flag_events(eid, open_sec=idx * 10, flag_sec=idx * 10 + 5)
        items.append(it)
        events.extend(evs)

    # E5 supporting flagged, E9 & E10 marked noise
    it_e5, ev_e5 = _open_and_flag_events("E5", open_sec=50, flag_sec=55)
    items.append(it_e5)
    events.extend(ev_e5)
    items.append(EvidenceItemSnapshot(evidence_id="E9", opened_at=_ts(60), flag_status="marked_noise"))
    items.append(EvidenceItemSnapshot(evidence_id="E10", opened_at=_ts(70), flag_status="marked_noise"))

    snapshot = _base_snapshot(
        evidence_items=items,
        evidence_events=list(reversed(events)),  # shuffled order must not affect outcome
        correlated_evidence_ids=["E1", "E2", "E3"],
        timeline_note=(
            "At 08:31 UTC, d.okafor applied a public bucket policy (E1/E2), "
            "which enabled external IP 185.220.101.47 to perform 1,284 GetObject downloads "
            "totaling 412.6 MB starting at 08:47 UTC (E3)."
        ),
        fact_vs_assumption={"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
    )

    res_1 = evaluate_skill_1(snapshot)
    res_2 = evaluate_skill_1(snapshot)
    assert res_1 == res_2
    assert res_1.raw_score == 35.0
    assert res_1.score == 35.0
    assert res_1.max_score == 35.0
    assert len(res_1.items) == 12


def test_each_critical_evidence_item_e1_to_e4_independently() -> None:
    criterion_for = {"E1": "S1-A1", "E2": "S1-A2", "E3": "S1-A3", "E4": "S1-A4"}
    for eid, cid in criterion_for.items():
        it, evs = _open_and_flag_events(eid, open_sec=10, flag_sec=20)
        res = evaluate_skill_1(_base_snapshot(evidence_items=[it], evidence_events=evs))
        by_id = _items_map(res)
        for other_eid, other_cid in criterion_for.items():
            expected = 4.0 if other_eid == eid else 0.0
            assert by_id[other_cid].awarded_points == expected


def test_evidence_chronology_valid_and_invalid_edge_cases() -> None:
    # 1. Flagged BEFORE opened -> 0 pts
    item_before = EvidenceItemSnapshot(
        evidence_id="E1", opened_at=_ts(30), flag_status="flagged_critical"
    )
    evs_before = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(10),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E1",
            created_at=_ts(30),
        ),
    ]
    res_before = evaluate_skill_1(_base_snapshot(evidence_items=[item_before], evidence_events=evs_before))
    assert _items_map(res_before)["S1-A1"].awarded_points == 0.0

    # 2. Flagged before opened, then repeated flagged_critical without clearing -> still 0 pts
    evs_repeat_bad = evs_before + [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(40),
        )
    ]
    res_repeat_bad = evaluate_skill_1(
        _base_snapshot(evidence_items=[item_before], evidence_events=evs_repeat_bad)
    )
    assert _items_map(res_repeat_bad)["S1-A1"].awarded_points == 0.0

    # 3. Flagged before opened, changed to marked_noise, opened, then re-flagged -> +4 pts
    item_recovered = EvidenceItemSnapshot(
        evidence_id="E1", opened_at=_ts(20), flag_status="flagged_critical"
    )
    evs_recovered = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(10),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E1",
            created_at=_ts(20),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="marked_noise",
            created_at=_ts(30),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(40),
        ),
    ]
    res_rec = evaluate_skill_1(
        _base_snapshot(evidence_items=[item_recovered], evidence_events=evs_recovered)
    )
    assert _items_map(res_rec)["S1-A1"].awarded_points == 4.0

    # 4. Equal open and flag timestamps -> 0 pts
    it_eq, evs_eq = _open_and_flag_events("E2", open_sec=15, flag_sec=15)
    res_eq = evaluate_skill_1(_base_snapshot(evidence_items=[it_eq], evidence_events=evs_eq))
    assert _items_map(res_eq)["S1-A2"].awarded_points == 0.0


def test_missing_or_inconsistent_event_history_earns_zero() -> None:
    # 1. Missing events despite opened_at + flagged_critical on item
    item_only = EvidenceItemSnapshot(
        evidence_id="E3", opened_at=_ts(10), flag_status="flagged_critical"
    )
    res_missing = evaluate_skill_1(_base_snapshot(evidence_items=[item_only], evidence_events=[]))
    assert _items_map(res_missing)["S1-A3"].awarded_points == 0.0

    # 2. Item.opened_at disagrees with earliest evidence_opened event
    item_mismatch = EvidenceItemSnapshot(
        evidence_id="E4", opened_at=_ts(5), flag_status="flagged_critical"
    )
    evs_mismatch = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E4",
            created_at=_ts(10),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E4",
            new_flag_status="flagged_critical",
            created_at=_ts(20),
        ),
    ]
    res_mismatch = evaluate_skill_1(
        _base_snapshot(evidence_items=[item_mismatch], evidence_events=evs_mismatch)
    )
    assert _items_map(res_mismatch)["S1-A4"].awarded_points == 0.0

    # 3. Conflicting flag transitions at exact latest timestamp -> ambiguous -> 0 pts
    item_tie = EvidenceItemSnapshot(
        evidence_id="E1", opened_at=_ts(10), flag_status="flagged_critical"
    )
    evs_tie = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E1",
            created_at=_ts(10),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="marked_noise",
            created_at=_ts(20),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(20),
        ),
    ]
    res_tie = evaluate_skill_1(_base_snapshot(evidence_items=[item_tie], evidence_events=evs_tie))
    assert _items_map(res_tie)["S1-A1"].awarded_points == 0.0

    # 4. Latest flag event is marked_noise while item says flagged_critical -> 0 pts
    item_inconsistent = EvidenceItemSnapshot(
        evidence_id="E1", opened_at=_ts(10), flag_status="flagged_critical"
    )
    evs_inconsistent = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E1",
            created_at=_ts(10),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="flagged_critical",
            created_at=_ts(20),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E1",
            new_flag_status="marked_noise",
            created_at=_ts(30),
        ),
    ]
    res_inc = evaluate_skill_1(
        _base_snapshot(evidence_items=[item_inconsistent], evidence_events=evs_inconsistent)
    )
    assert _items_map(res_inc)["S1-A1"].awarded_points == 0.0


def test_red_herrings_and_zero_point_floor() -> None:
    # Unreviewed / marked_noise -> +3 each
    res_noise = evaluate_skill_1(
        _base_snapshot(
            evidence_items=[
                EvidenceItemSnapshot(evidence_id="E9", flag_status="marked_noise"),
                EvidenceItemSnapshot(evidence_id="E10", flag_status="unreviewed"),
            ]
        )
    )
    by_id = _items_map(res_noise)
    assert by_id["S1-C1"].awarded_points == 3.0
    assert by_id["S1-C2"].awarded_points == 3.0
    assert res_noise.raw_score == 6.0
    assert res_noise.score == 6.0

    # Flagging both E9 and E10 critical -> -3 each -> raw -6 -> floored at 0.0
    res_floor = evaluate_skill_1(
        _base_snapshot(
            evidence_items=[
                EvidenceItemSnapshot(evidence_id="E9", opened_at=_ts(10), flag_status="flagged_critical"),
                EvidenceItemSnapshot(evidence_id="E10", opened_at=_ts(15), flag_status="flagged_critical"),
            ]
        )
    )
    by_id_floor = _items_map(res_floor)
    assert by_id_floor["S1-C1"].awarded_points == -3.0
    assert by_id_floor["S1-C2"].awarded_points == -3.0
    assert res_floor.raw_score == -6.0
    assert res_floor.score == 0.0


def test_root_cause_correlation_partial_credit_exclusions_and_reversals() -> None:
    it_e1, ev_e1 = _open_and_flag_events("E1", open_sec=10, flag_sec=20)
    it_e3, ev_e3 = _open_and_flag_events("E3", open_sec=30, flag_sec=40)

    # S1-B1 only (no timeline note) -> 2 pts for B1, 0 for B2/B3
    res_b1_only = evaluate_skill_1(
        _base_snapshot(
            evidence_items=[it_e1, it_e3],
            evidence_events=ev_e1 + ev_e3,
            correlated_evidence_ids=["E1", "E3"],
            timeline_note="",
        )
    )
    b1_map = _items_map(res_b1_only)
    assert b1_map["S1-B1"].awarded_points == 2.0
    assert b1_map["S1-B2"].awarded_points == 0.0
    assert b1_map["S1-B3"].awarded_points == 0.0

    # S1-B1 fails if E3 was flagged before open
    it_e3_bad = EvidenceItemSnapshot(evidence_id="E3", opened_at=_ts(40), flag_status="flagged_critical")
    ev_e3_bad = [
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_flag_changed",
            evidence_id="E3",
            new_flag_status="flagged_critical",
            created_at=_ts(30),
        ),
        EvidenceEventSnapshot(
            event_id=uuid.uuid4(),
            event_type="evidence_opened",
            evidence_id="E3",
            created_at=_ts(40),
        ),
    ]
    res_b1_bad = evaluate_skill_1(
        _base_snapshot(
            evidence_items=[it_e1, it_e3_bad],
            evidence_events=ev_e1 + ev_e3_bad,
            correlated_evidence_ids=["E1", "E3"],
        )
    )
    assert _items_map(res_b1_bad)["S1-B1"].awarded_points == 0.0

    # S1-B2 forbidden causal claim -> 0 pts even with public + download terms
    res_forbid = evaluate_skill_1(
        _base_snapshot(
            timeline_note="WAF caused bucket public policy and then 185.220.101.47 downloads occurred at 08:47 after 08:31."
        )
    )
    assert _items_map(res_forbid)["S1-B2"].awarded_points == 0.0

    # S1-B3 reversed sequence -> 0 pts; valid "downloads followed policy" phrasing -> 2 pts
    res_rev = evaluate_skill_1(
        _base_snapshot(
            timeline_note="08:47 downloads occurred before the 08:31 public policy change."
        )
    )
    assert _items_map(res_rev)["S1-B3"].awarded_points == 0.0

    res_valid_alt = evaluate_skill_1(
        _base_snapshot(
            timeline_note="External GetObject downloads at 08:47 followed the 08:31 public bucket policy."
        )
    )
    valid_map = _items_map(res_valid_alt)
    assert valid_map["S1-B2"].awarded_points == 3.0
    assert valid_map["S1-B3"].awarded_points == 2.0


def test_each_fva_statement_independently_and_incomplete_snapshot() -> None:
    # Empty/incomplete snapshot: 0 on A/B/D, +6 on C1/C2
    res_empty = evaluate_skill_1(_base_snapshot())
    assert res_empty.raw_score == 6.0
    assert res_empty.score == 6.0

    # Independent FVA-1, FVA-2, FVA-3 checks
    for target_fid, correct_val, crit_id in (
        ("FVA-1", "fact", "S1-D1"),
        ("FVA-2", "assumption", "S1-D2"),
        ("FVA-3", "assumption", "S1-D3"),
    ):
        res_ok = evaluate_skill_1(_base_snapshot(fact_vs_assumption={target_fid: correct_val}))
        by_id = _items_map(res_ok)
        for fid_other, crit_other in (("FVA-1", "S1-D1"), ("FVA-2", "S1-D2"), ("FVA-3", "S1-D3")):
            assert by_id[crit_other].awarded_points == (2.0 if fid_other == target_fid else 0.0)

        wrong_val = "assumption" if correct_val == "fact" else "fact"
        res_bad = evaluate_skill_1(_base_snapshot(fact_vs_assumption={target_fid: wrong_val}))
        assert _items_map(res_bad)[crit_id].awarded_points == 0.0
