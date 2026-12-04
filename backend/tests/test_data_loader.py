"""Tests for server-side assessment configuration loading, frozen integrity, and immutability."""

import copy
import json
from pathlib import Path
from types import MappingProxyType

import pytest

from app.services.data_loader import (
    DEFAULT_DATA_DIR,
    AssessmentConfigError,
    clear_data_caches,
    get_answer_key,
    get_rubric,
)


def _write_valid_pair(tmp_path: Path) -> tuple[dict, dict]:
    rubric = json.loads((DEFAULT_DATA_DIR / "rubric.json").read_text(encoding="utf-8"))
    answer_key = json.loads((DEFAULT_DATA_DIR / "answer_key.json").read_text(encoding="utf-8"))
    (tmp_path / "rubric.json").write_text(json.dumps(rubric), encoding="utf-8")
    (tmp_path / "answer_key.json").write_text(json.dumps(answer_key), encoding="utf-8")
    return rubric, answer_key


def _expect_rubric_error(tmp_path: Path, mutated_rubric: dict, match: str) -> None:
    (tmp_path / "rubric.json").write_text(json.dumps(mutated_rubric), encoding="utf-8")
    clear_data_caches()
    with pytest.raises(AssessmentConfigError, match=match):
        get_rubric(tmp_path)


def _expect_answer_key_error(tmp_path: Path, mutated_key: dict, match: str) -> None:
    (tmp_path / "answer_key.json").write_text(json.dumps(mutated_key), encoding="utf-8")
    clear_data_caches()
    with pytest.raises(AssessmentConfigError, match=match):
        get_answer_key(tmp_path)


def test_load_valid_rubric_and_answer_key() -> None:
    clear_data_caches()
    rubric = get_rubric()
    answer_key = get_answer_key()

    assert rubric["assessment_id"] == "cloudvault-inc-2026-0142"
    assert rubric["total_max_points"] == 100
    assert rubric["llm_policy"]["max_points_per_reply"] == 2
    assert rubric["llm_policy"]["max_points_total"] == 6
    assert rubric["skills"]["skill_1"]["max_points"] == 35
    assert rubric["skills"]["skill_2"]["max_points"] == 35
    assert rubric["skills"]["skill_3"]["max_points"] == 30

    assert answer_key["classification"] == "SERVER_SIDE_CONFIDENTIAL_DO_NOT_EXPOSE"
    assert answer_key["skill_1"]["critical_evidence_ids"] == ("E1", "E2", "E3", "E4")
    assert answer_key["skill_2"]["notification_decision"] == "escalate_dpo_assess_72h"


def test_cached_configuration_is_deeply_immutable() -> None:
    rubric = get_rubric()
    answer_key = get_answer_key()

    assert isinstance(rubric, MappingProxyType)
    assert isinstance(rubric["skills"]["skill_1"], MappingProxyType)
    assert isinstance(rubric["skills"]["skill_1"]["criteria"], tuple)
    assert isinstance(answer_key, MappingProxyType)
    assert isinstance(answer_key["skill_1"]["critical_evidence_ids"], tuple)

    with pytest.raises(TypeError):
        rubric["total_max_points"] = 999  # type: ignore[index]
    with pytest.raises(TypeError):
        rubric["skills"]["skill_1"]["criteria"][0]["max_points"] = 99  # type: ignore[index]
    with pytest.raises(AttributeError):
        rubric["skills"]["skill_1"]["criteria"].append({})  # type: ignore[attr-defined]
    with pytest.raises(TypeError):
        answer_key["skill_2"]["findings"]["F1"]["severity"] = "Low"  # type: ignore[index]

    assert get_rubric()["skills"]["skill_1"]["criteria"][0]["max_points"] == 4
    assert get_answer_key()["skill_2"]["findings"]["F1"]["severity"] == "Critical"


def test_missing_and_malformed_config_files_raise_clear_errors(tmp_path: Path) -> None:
    clear_data_caches()
    with pytest.raises(AssessmentConfigError, match="Missing assessment configuration file: rubric.json"):
        get_rubric(tmp_path)

    (tmp_path / "rubric.json").write_text("{not valid json", encoding="utf-8")
    with pytest.raises(AssessmentConfigError, match="Malformed JSON in assessment configuration file: rubric.json"):
        get_rubric(tmp_path)


def test_rubric_nested_integrity_and_negative_cases(tmp_path: Path) -> None:
    rubric, _ = _write_valid_pair(tmp_path)

    # 1. Misassigned criterion ID inside skill_1
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["id"] = "S2-A1"
    _expect_rubric_error(tmp_path, m, "Unexpected or misassigned criterion id")

    # 2. Changed individual criterion max_points while keeping sum = 35
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][4]["max_points"] = 3
    m["skills"]["skill_1"]["criteria"][5]["max_points"] = 2
    _expect_rubric_error(tmp_path, m, "max_points")

    # 3. Changed Skill 3 sub-criterion allocations while keeping thread sum = 10
    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][0]["criteria"]["factual_content"]["max_points"] = 3
    m["skills"]["skill_3"]["threads"][0]["criteria"]["tone_and_structure"]["max_points"] = 3
    _expect_rubric_error(tmp_path, m, "factual_content.max_points must equal 4")

    # 4. Unexpected nested keys (llm_policy, skill, criterion, thread, deterministic_fallback)
    m = copy.deepcopy(rubric)
    m["llm_policy"]["unexpected_flag"] = True
    _expect_rubric_error(tmp_path, m, "Unexpected keys in rubric.llm_policy")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["extra_key"] = "x"
    _expect_rubric_error(tmp_path, m, "Unexpected keys in rubric.skills.skill_1")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["extra_meta"] = 1
    _expect_rubric_error(tmp_path, m, "Unexpected keys in rubric.S1-A1")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][0]["criteria"]["tone_and_structure"]["deterministic_fallback"]["extra"] = 1
    _expect_rubric_error(tmp_path, m, "Unexpected keys in dpo_legal.deterministic_fallback")

    # 5. Missing required nested keys
    m = copy.deepcopy(rubric)
    del m["skills"]["skill_1"]["criteria"][0]["feedback_fail"]
    _expect_rubric_error(tmp_path, m, "Missing required keys in rubric.S1-A1")

    m = copy.deepcopy(rubric)
    del m["skills"]["skill_3"]["threads"][0]["criteria"]["factual_content"]["checkpoints"]
    _expect_rubric_error(tmp_path, m, "Missing required keys in dpo_legal.factual_content")

    # 6. Invalid deterministic rule structures
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["deterministic_rule"]["type"] = "exact_match"
    m["skills"]["skill_1"]["criteria"][0]["deterministic_rule"]["field"] = "x"
    _expect_rubric_error(tmp_path, m, "Unexpected keys in S1-A1.deterministic_rule")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["deterministic_rule"]["type"] = "wrong_type"
    _expect_rubric_error(tmp_path, m, "must use opened_and_flagged rule")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_2"]["criteria"][7]["deterministic_rule"]["scores"]["escalate_dpo_auto_notify"] = 2
    _expect_rubric_error(tmp_path, m, "notification lookup scores mismatch")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][5]["deterministic_rule"]["forbidden_causal_patterns"] = ["[unclosed"]
    _expect_rubric_error(tmp_path, m, "Invalid regex pattern")

    # 7. Invalid penalty and llm_policy values
    m = copy.deepcopy(rubric)
    m["skills"]["skill_2"]["penalties"][0]["penalty"] = -5
    _expect_rubric_error(tmp_path, m, "Invalid penalty configuration")

    m = copy.deepcopy(rubric)
    m["llm_policy"]["max_points_total"] = 12
    _expect_rubric_error(tmp_path, m, "llm_policy caps")


def test_answer_key_frozen_integrity_one_value_at_a_time(tmp_path: Path) -> None:
    _, valid_key = _write_valid_pair(tmp_path)

    # 1. Reversed FVA answers (still valid enums, but wrong against frozen spec)
    m = copy.deepcopy(valid_key)
    m["skill_1"]["fact_vs_assumption"]["FVA-1"] = "assumption"
    m["skill_1"]["fact_vs_assumption"]["FVA-2"] = "fact"
    _expect_answer_key_error(tmp_path, m, "fact_vs_assumption does not match frozen answers")

    # 2. Changed F1-F5 classification or severity (still valid enums, but wrong)
    m = copy.deepcopy(valid_key)
    m["skill_2"]["findings"]["F1"]["classification"] = "False Positive"
    _expect_answer_key_error(tmp_path, m, "findings.F1 does not match frozen specification")

    m = copy.deepcopy(valid_key)
    m["skill_2"]["findings"]["F4"]["severity"] = "Critical"
    _expect_answer_key_error(tmp_path, m, "findings.F4 does not match frozen specification")

    # 3. Removed or changed required containment actions / top-two / harmful actions
    m = copy.deepcopy(valid_key)
    m["skill_2"]["required_containment_actions"].pop()
    _expect_answer_key_error(tmp_path, m, "required_containment_actions mismatch")

    m = copy.deepcopy(valid_key)
    m["skill_2"]["containment_priority_top_two"] = ["escalate_to_dpo", "revoke_excessive_access"]
    _expect_answer_key_error(tmp_path, m, "containment_priority_top_two mismatch")

    m = copy.deepcopy(valid_key)
    m["skill_2"]["harmful_actions"] = ["delete_bucket", "delete_logs"]
    _expect_answer_key_error(tmp_path, m, "harmful_actions mismatch")

    # 4. Changed regulatory mapping (even within valid enum set)
    m = copy.deepcopy(valid_key)
    m["skill_2"]["regulatory_policy_mapping"]["applicable"] = ["GDPR_ART_33", "PCI_DSS"]
    _expect_answer_key_error(tmp_path, m, "regulatory_policy_mapping mismatch")

    # 5. Changed data sensitivity or notification decision
    m = copy.deepcopy(valid_key)
    m["skill_2"]["data_sensitivity"] = "Internal"
    _expect_answer_key_error(tmp_path, m, "data_sensitivity mismatch")

    m = copy.deepcopy(valid_key)
    m["skill_2"]["notification_decision"] = "escalate_dpo_auto_notify"
    _expect_answer_key_error(tmp_path, m, "notification_decision mismatch")

    # 6. Changed Skill 1 evidence categorization or root-cause correlation
    m = copy.deepcopy(valid_key)
    m["skill_1"]["critical_evidence_ids"] = ["E1", "E2", "E3", "E5"]
    _expect_answer_key_error(tmp_path, m, "critical_evidence_ids mismatch")

    m = copy.deepcopy(valid_key)
    m["skill_1"]["root_cause_correlation"]["required_correlated_evidence_ids"] = ["E1", "E2"]
    _expect_answer_key_error(tmp_path, m, "root_cause_correlation mismatch")

    # 7. Modified Skill 3 expected facts or prohibited claims
    m = copy.deepcopy(valid_key)
    m["skill_3"]["threads"]["dpo_legal"]["expected_facts"][0] = "Modified fact."
    _expect_answer_key_error(tmp_path, m, "threads.dpo_legal does not match frozen specification")

    m = copy.deepcopy(valid_key)
    m["skill_3"]["threads"]["marketing_manager"]["prohibited_claims"].append("Extra claim")
    _expect_answer_key_error(tmp_path, m, "threads.marketing_manager does not match frozen specification")

    # 8. Unexpected nested key & missing nested key
    m = copy.deepcopy(valid_key)
    m["skill_2"]["findings"]["F1"]["note"] = "unexpected"
    _expect_answer_key_error(tmp_path, m, "Unexpected keys in answer_key.skill_2.findings.F1")

    m = copy.deepcopy(valid_key)
    del m["skill_1"]["root_cause_correlation"]["causal_summary"]
    _expect_answer_key_error(tmp_path, m, "Missing required keys in answer_key.skill_1.root_cause_correlation")


def test_rubric_scoring_bearing_field_mutations_rejected(tmp_path: Path) -> None:
    """Every mutation preserves types, collection lengths, regex validity, and point totals."""
    rubric, _ = _write_valid_pair(tmp_path)

    # Reproduced case 1: Replace S1-B2 required_groups with unrelated concepts (same group/item lengths)
    m = copy.deepcopy(rubric)
    s1_b2_groups = m["skills"]["skill_1"]["criteria"][5]["deterministic_rule"]["required_groups"]
    s1_b2_groups[0] = ["unrelated" for _ in s1_b2_groups[0]]
    _expect_rubric_error(tmp_path, m, "S1-B2 required_groups does not match")

    # Mutate S1-B2 forbidden_causal_patterns (valid regex, same length)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][5]["deterministic_rule"]["forbidden_causal_patterns"][0] = "other.*regex"
    _expect_rubric_error(tmp_path, m, "S1-B2 forbidden_causal_patterns does not match")

    # Mutate S1-B3 earlier_markers and later_markers (same length)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][6]["deterministic_rule"]["earlier_markers"][0] = "09:99"
    _expect_rubric_error(tmp_path, m, "S1-B3 earlier_markers does not match")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][6]["deterministic_rule"]["later_markers"][0] = "10:99"
    _expect_rubric_error(tmp_path, m, "S1-B3 later_markers does not match")

    # Mutate S2-F1 rationale_groups (same length)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_2"]["criteria"][9]["deterministic_rule"]["rationale_groups"][0][0] = "unrelated_term"
    _expect_rubric_error(tmp_path, m, "S2-F1 rationale_groups does not match")

    # Reproduced case 2: Replace a Skill 3 factual checkpoint's required_groups (same length)
    m = copy.deepcopy(rubric)
    dpo_f1_groups = m["skills"]["skill_3"]["threads"][0]["criteria"]["factual_content"]["checkpoints"][0]["required_groups"]
    dpo_f1_groups[0] = ["unrelated" for _ in dpo_f1_groups[0]]
    _expect_rubric_error(tmp_path, m, "DPO-F1 required_groups does not match")

    # Mutate Skill 3 next_step_owner_eta required_groups (same length)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][1]["criteria"]["next_step_owner_eta"]["required_groups"][0][0] = "unrelated"
    _expect_rubric_error(tmp_path, m, "client_security next_step_owner_eta.required_groups does not match")

    # Mutate Skill 3 prohibited_patterns (valid regex, same length)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][2]["criteria"]["avoid_prohibited_claims"]["prohibited_patterns"][0] = "harmless phrase"
    _expect_rubric_error(tmp_path, m, "marketing_manager prohibited_patterns does not match")

    # Mutate Skill 3 deterministic fallback structure, courtesy, and hostile markers (same lengths)
    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][0]["criteria"]["tone_and_structure"]["deterministic_fallback"]["structure_markers"][0] = "zzz"
    _expect_rubric_error(tmp_path, m, "dpo_legal structure_markers does not match")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][1]["criteria"]["tone_and_structure"]["deterministic_fallback"]["courtesy_markers"][0] = "zzz"
    _expect_rubric_error(tmp_path, m, "client_security courtesy_markers does not match")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_3"]["threads"][2]["criteria"]["tone_and_structure"]["deterministic_fallback"]["disallowed_hostile_markers"][0] = "zzz"
    _expect_rubric_error(tmp_path, m, "marketing_manager disallowed_hostile_markers does not match")

    # Reproduced case 3: Change S1-A1 earn_condition (and lose_condition) to arbitrary text
    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["earn_condition"] = "Arbitrary unrelated condition."
    _expect_rubric_error(tmp_path, m, "S1-A1 earn_condition does not match")

    m = copy.deepcopy(rubric)
    m["skills"]["skill_1"]["criteria"][0]["lose_condition"] = "Arbitrary unrelated lose condition."
    _expect_rubric_error(tmp_path, m, "S1-A1 lose_condition does not match")
