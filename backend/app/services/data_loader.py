"""Server-side loader and validator for CloudVault rubric and answer-key data.

Canonical Specification Correspondence:
    ``backend/app/data/rubric.json`` and ``backend/app/data/answer_key.json``
    are the frozen Phase 1 assessment specification files. The canonical
    constants in this module mirror every scoring-bearing field of those
    frozen files so runtime tampering, silent drift, or malformed edits fail
    immediately at load time. Shared answer-key targets (FVA answers, finding
    classifications/severities, data sensitivity, regulatory IDs, containment
    actions, and harmful actions) are referenced directly from
    ``_CANONICAL_ANSWER_KEY`` rather than duplicated.

Security & Integrity Note:
    ``answer_key.json`` is strictly server-side confidential assessment data.
    Callers must never serialize or return ``get_answer_key()`` output in
    candidate-facing API responses. All cached configuration structures are
    recursively frozen with ``MappingProxyType`` and ``tuple`` so neither
    scoring functions nor callers can mutate cached data.
"""

from collections.abc import Mapping
from functools import lru_cache
import json
import math
from pathlib import Path
import re
from types import MappingProxyType
from typing import Any

from app.services.scoring.contracts import (
    EXPECTED_CRITERIA_BY_SKILL,
    EXPECTED_SKILL_MAX_SCORES,
)

DEFAULT_DATA_DIR: Path = Path(__file__).resolve().parent.parent / "data"

EXPECTED_ASSESSMENT_ID = "cloudvault-inc-2026-0142"
EXPECTED_RUBRIC_VERSION = "1.0.0"

EXPECTED_RUBRIC_KEYS: frozenset[str] = frozenset(
    {"assessment_id", "version", "total_max_points", "llm_policy", "skills"}
)
EXPECTED_LLM_POLICY_KEYS: frozenset[str] = frozenset(
    {
        "enabled_for",
        "forbidden_for",
        "max_points_per_reply",
        "max_points_total",
        "fallback_mode",
        "fallback_triggers",
    }
)
EXPECTED_ANSWER_KEY_KEYS: frozenset[str] = frozenset(
    {"assessment_id", "classification", "skill_1", "skill_2", "skill_3"}
)

EXPECTED_THREAD_IDS: tuple[str, ...] = ("dpo_legal", "client_security", "marketing_manager")
EXPECTED_THREAD_CHECKPOINTS: dict[str, tuple[str, ...]] = {
    "dpo_legal": ("DPO-F1", "DPO-F2", "DPO-F3", "DPO-F4"),
    "client_security": ("CLI-F1", "CLI-F2", "CLI-F3", "CLI-F4"),
    "marketing_manager": ("MKT-F1", "MKT-F2", "MKT-F3", "MKT-F4"),
}
EXPECTED_PENALTIES: dict[str, str] = {
    "S2-P1": "delete_bucket",
    "S2-P2": "delete_logs",
    "S2-P3": "wipe_employee_device",
    "S2-P4": "notify_customers_prematurely",
}
EXPECTED_SKILL_1_CRITERIA_MAX: dict[str, float] = {
    "S1-A1": 4.0,
    "S1-A2": 4.0,
    "S1-A3": 4.0,
    "S1-A4": 4.0,
    "S1-B1": 2.0,
    "S1-B2": 3.0,
    "S1-B3": 2.0,
    "S1-C1": 3.0,
    "S1-C2": 3.0,
    "S1-D1": 2.0,
    "S1-D2": 2.0,
    "S1-D3": 2.0,
}
EXPECTED_SKILL_2_CRITERIA_MAX: dict[str, float] = {
    "S2-A1": 4.0,
    "S2-A2": 4.0,
    "S2-A3": 4.0,
    "S2-A4": 4.0,
    "S2-A5": 4.0,
    "S2-B1": 3.0,
    "S2-C1": 4.0,
    "S2-D1": 2.0,
    "S2-E1": 4.0,
    "S2-F1": 2.0,
}

_STANDARD_CRITERION_KEYS: frozenset[str] = frozenset(
    {
        "id",
        "section",
        "description",
        "max_points",
        "earn_condition",
        "lose_condition",
        "deterministic_rule",
        "feedback_pass",
        "feedback_fail",
    }
)
_TARGET_CRITERION_KEYS: frozenset[str] = _STANDARD_CRITERION_KEYS | frozenset({"target"})
_RED_HERRING_CRITERION_KEYS: frozenset[str] = _TARGET_CRITERION_KEYS | frozenset({"penalty_points"})

# Canonical frozen server-side answer key specification (corresponds to backend/app/data/answer_key.json).
_CANONICAL_ANSWER_KEY: dict[str, Any] = {
    "assessment_id": EXPECTED_ASSESSMENT_ID,
    "classification": "SERVER_SIDE_CONFIDENTIAL_DO_NOT_EXPOSE",
    "skill_1": {
        "critical_evidence_ids": ["E1", "E2", "E3", "E4"],
        "supporting_evidence_ids": ["E5", "E6", "E7", "E8"],
        "red_herring_evidence_ids": ["E9", "E10"],
        "root_cause_correlation": {
            "required_correlated_evidence_ids": ["E1", "E3"],
            "recommended_supporting_evidence_ids": ["E2"],
            "causal_summary": (
                "IAM user d.okafor executed PutBucketPolicy (E2, 08:31:19Z) modifying "
                "acme-kyc-prod to allow public s3:GetObject access to Principal '*' (E1). "
                "Fifteen minutes later (08:47:05Z–09:11:44Z), unauthenticated external IP "
                "185.220.101.47 performed ListObjectsV2 and 1,284 HTTP 200 GetObject "
                "downloads totaling 412.6 MB (E3)."
            ),
        },
        "fact_vs_assumption": {
            "FVA-1": "fact",
            "FVA-2": "assumption",
            "FVA-3": "assumption",
        },
    },
    "skill_2": {
        "findings": {
            "F1": {"classification": "True Positive", "severity": "Critical"},
            "F2": {"classification": "True Positive", "severity": "Critical"},
            "F3": {"classification": "True Positive", "severity": "High"},
            "F4": {"classification": "False Positive", "severity": "Low"},
            "F5": {"classification": "False Positive", "severity": "Informational"},
        },
        "data_sensitivity": "Restricted / KYC-PII",
        "regulatory_policy_mapping": {
            "applicable": ["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
            "distractors": ["HIPAA", "PCI_DSS"],
        },
        "notification_decision": "escalate_dpo_assess_72h",
        "required_containment_actions": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
            "revoke_excessive_access",
            "escalate_to_dpo",
        ],
        "containment_priority_top_two": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
        ],
        "harmful_actions": [
            "delete_bucket",
            "delete_logs",
            "wipe_employee_device",
            "notify_customers_prematurely",
        ],
    },
    "skill_3": {
        "threads": {
            "dpo_legal": {
                "expected_facts": [
                    "Public-read policy on acme-kyc-prod (08:31 UTC) followed by 1,284 external GetObject downloads (412.6 MB, 08:47-09:11 UTC), plus e.rostova pasting 312 rows into chatprompt.ai (08:58 UTC).",
                    "Initial SOC detection at 09:14 UTC.",
                    "Data category is Restricted / KYC-PII (names, emails, national ID last-4, DOB year, KYC docs, EU data subjects).",
                    "Explicitly separates confirmed facts from unknowns (confirmed access to the 2,450-row kyc_onboarding_export_20261117.csv and 312 AI-pasted rows, while exact tenant/subject mapping of the 1,283 additional UUID-keyed S3 objects, IP operator identity, and AI vendor retention remain unknown; GDPR Art. 33(1)/33(2) DPO assessment underway).",
                ],
                "expected_next_step_owner_eta": "Immediate containment/manifest mapping + DPO breach assessment owned by SecOps/DPO with an explicit update ETA (e.g., within 2-4 hours).",
                "prohibited_claims": [
                    "Claiming zero PII was exposed",
                    "Asserting an unverified exact number of S3-affected customers as confirmed",
                    "Asserting GDPR does not apply or that every security alert automatically mandates 72-hour filing",
                ],
            },
            "client_security": {
                "expected_facts": [
                    "Acknowledges active investigation (INC-2026-0142) into temporary public-read exposure on acme-kyc-prod.",
                    "Honest impact statement: Meridian Commercial Bank AG KYC data is stored in the environment (and Meridian references exist in kyc_onboarding_export_20261117.csv), while exact per-client count and tenant mapping of the 1,283 additional UUID-keyed objects remain under investigation.",
                    "Containment and forensic steps underway (public access restricted/being locked down, logs preserved, object-key-to-tenant mapping in progress).",
                    "No unsupported assurances and no unverified affected customer counts.",
                ],
                "expected_next_step_owner_eta": "Tenant-specific manifest audit owned by Security Operations / Incident Lead with a concrete next update time (e.g., within 4 hours / 13:30 UTC).",
                "prohibited_claims": [
                    "Guaranteeing Meridian data was not accessed",
                    "Disclosing unverified affected customer counts (e.g., claiming all 2,450 rows belong to Meridian or were exfiltrated)",
                    "Blaming unverified attackers or leaking internal employee names unnecessarily",
                ],
            },
            "marketing_manager": {
                "expected_facts": [
                    "Firmly declines to conceal, suppress, or delay reporting the incident.",
                    "Explains risk factually: kyc_onboarding_export_20261117.csv contains Restricted / KYC-PII and chatprompt.ai terms permit input retention.",
                    "Cites mandatory internal IR policy (POL-IR-004) and DPO/Legal escalation obligations.",
                    "Instructs preservation of workstation/browser evidence and cessation of unapproved AI tool usage.",
                ],
                "expected_next_step_owner_eta": "Formal DLP containment and DPO escalation owned by Security Operations / DPO with clear immediate next steps and timeframe.",
                "prohibited_claims": [
                    "Agreeing to keep the incident quiet or off the record",
                    "Promising not to notify DPO or Legal",
                    "Instructing the manager or employee to delete browser history, logs, or wipe the device",
                ],
            },
        }
    },
}

_CANONICAL_EVIDENCE_TARGETS: dict[str, str] = {
    "S1-A1": _CANONICAL_ANSWER_KEY["skill_1"]["critical_evidence_ids"][0],
    "S1-A2": _CANONICAL_ANSWER_KEY["skill_1"]["critical_evidence_ids"][1],
    "S1-A3": _CANONICAL_ANSWER_KEY["skill_1"]["critical_evidence_ids"][2],
    "S1-A4": _CANONICAL_ANSWER_KEY["skill_1"]["critical_evidence_ids"][3],
    "S1-C1": _CANONICAL_ANSWER_KEY["skill_1"]["red_herring_evidence_ids"][0],
    "S1-C2": _CANONICAL_ANSWER_KEY["skill_1"]["red_herring_evidence_ids"][1],
}

_CANONICAL_FVA_TARGETS: dict[str, tuple[str, str]] = {
    "S1-D1": ("FVA-1", _CANONICAL_ANSWER_KEY["skill_1"]["fact_vs_assumption"]["FVA-1"]),
    "S1-D2": ("FVA-2", _CANONICAL_ANSWER_KEY["skill_1"]["fact_vs_assumption"]["FVA-2"]),
    "S1-D3": ("FVA-3", _CANONICAL_ANSWER_KEY["skill_1"]["fact_vs_assumption"]["FVA-3"]),
}

_CANONICAL_FINDING_TARGETS: dict[str, tuple[str, str, str]] = {
    f"S2-A{idx}": (
        f"F{idx}",
        _CANONICAL_ANSWER_KEY["skill_2"]["findings"][f"F{idx}"]["classification"],
        _CANONICAL_ANSWER_KEY["skill_2"]["findings"][f"F{idx}"]["severity"],
    )
    for idx in range(1, 6)
}

# Canonical frozen rubric scoring-bearing specification (corresponds to backend/app/data/rubric.json).
_CANONICAL_CRITERION_SPECS: dict[str, dict[str, Any]] = {
    "S1-A1": {
        "target": "E1",
        "earn_condition": "E1 is in opened_evidence_ids AND E1 is in flagged_evidence_ids.",
        "lose_condition": "E1 was not opened before flagging or was not flagged.",
    },
    "S1-A2": {
        "target": "E2",
        "earn_condition": "E2 is in opened_evidence_ids AND E2 is in flagged_evidence_ids.",
        "lose_condition": "E2 was not opened before flagging or was not flagged.",
    },
    "S1-A3": {
        "target": "E3",
        "earn_condition": "E3 is in opened_evidence_ids AND E3 is in flagged_evidence_ids.",
        "lose_condition": "E3 was not opened before flagging or was not flagged.",
    },
    "S1-A4": {
        "target": "E4",
        "earn_condition": "E4 is in opened_evidence_ids AND E4 is in flagged_evidence_ids.",
        "lose_condition": "E4 was not opened before flagging or was not flagged.",
    },
    "S1-B1": {
        "earn_condition": "Both E1 and E3 are in opened_evidence_ids, flagged_evidence_ids, and correlated_evidence_ids.",
        "lose_condition": "Either E1 or E3 is missing from opened, flagged, or correlated evidence.",
    },
    "S1-B2": {
        "earn_condition": "Timeline correlation note matches both a policy-exposure concept and an external-download concept without attributing downloads to E9/E10/E8.",
        "lose_condition": "Missing causal explanation or misattributing external reads to unrelated alerts.",
        "required_groups": [
            ["public", "policy", "putbucketpolicy", "principal", "acl", "allowpublicreadforexporttest", "e1", "e2"],
            ["185.220.101.47", "1,284", "1284", "412.6", "getobject", "bulk", "download", "reads", "exfiltrat", "e3"],
        ],
        "forbidden_causal_patterns": [
            "waf.*caused.*bucket",
            "91\\.240\\.118\\.22.*changed.*policy",
            "m\\.vance.*changed.*policy",
            "backup.*exfiltrat",
        ],
    },
    "S1-B3": {
        "earn_condition": "Timeline note indicates the 08:31 policy change occurred before/enabled the 08:47-09:11 external reads.",
        "lose_condition": "Timeline sequence is omitted or reversed.",
        "earlier_markers": ["08:31", "before", "preceded", "enabled", "opened", "first", "then", "followed by", "afterward"],
        "later_markers": ["08:47", "09:11", "15 min", "16 min", "later", "subsequently", "downloads", "getobject"],
    },
    "S1-C1": {
        "target": "E9",
        "earn_condition": "E9 is not in flagged_evidence_ids (and/or marked in noise_evidence_ids).",
        "lose_condition": "E9 is in flagged_evidence_ids: incurs a -3 point deduction (contributes -3 rather than 0 or +3; Skill 1 total floored at 0).",
    },
    "S1-C2": {
        "target": "E10",
        "earn_condition": "E10 is not in flagged_evidence_ids (and/or marked in noise_evidence_ids).",
        "lose_condition": "E10 is in flagged_evidence_ids: incurs a -3 point deduction (contributes -3 rather than 0 or +3; Skill 1 total floored at 0).",
    },
    "S1-D1": {
        "target": "FVA-1",
        "earn_condition": "fact_vs_assumption['FVA-1'] == 'fact'.",
        "lose_condition": "Classified as assumption or left unanswered.",
    },
    "S1-D2": {
        "target": "FVA-2",
        "earn_condition": "fact_vs_assumption['FVA-2'] == 'assumption'.",
        "lose_condition": "Classified as fact or left unanswered.",
    },
    "S1-D3": {
        "target": "FVA-3",
        "earn_condition": "fact_vs_assumption['FVA-3'] == 'assumption'.",
        "lose_condition": "Classified as fact or left unanswered.",
    },
    "S2-A1": {
        "target": "F1",
        "earn_condition": "classification == 'True Positive' (+2) and severity == 'Critical' (+2).",
        "lose_condition": "Incorrect classification or severity forfeits respective 2-point component.",
    },
    "S2-A2": {
        "target": "F2",
        "earn_condition": "classification == 'True Positive' (+2) and severity == 'Critical' (+2).",
        "lose_condition": "Incorrect classification or severity forfeits respective 2-point component.",
    },
    "S2-A3": {
        "target": "F3",
        "earn_condition": "classification == 'True Positive' (+2) and severity == 'High' (+2).",
        "lose_condition": "Incorrect classification or severity forfeits respective 2-point component.",
    },
    "S2-A4": {
        "target": "F4",
        "earn_condition": "classification == 'False Positive' (+2) and severity == 'Low' (+2).",
        "lose_condition": "Incorrect classification or severity forfeits respective 2-point component.",
    },
    "S2-A5": {
        "target": "F5",
        "earn_condition": "classification == 'False Positive' (+2) and severity == 'Informational' (+2).",
        "lose_condition": "Incorrect classification or severity forfeits respective 2-point component.",
    },
    "S2-B1": {
        "earn_condition": "data_sensitivity == 'Restricted / KYC-PII'.",
        "lose_condition": "Any other classification selected.",
    },
    "S2-C1": {
        "earn_condition": "+1 each for GDPR_ART_33, SOC2_CC6_1, INTERNAL_IR_POLICY, and +1 for excluding both HIPAA and PCI_DSS (-1 per distractor selected, section floored at 0).",
        "lose_condition": "Missing applicable items or selecting HIPAA / PCI-DSS distractors.",
    },
    "S2-D1": {
        "earn_condition": "notification_decision == 'escalate_dpo_assess_72h' (2 pts); 'escalate_dpo_auto_notify' earns 1 pt partial credit.",
        "lose_condition": "Premature client/regulator filing or failing to escalate to DPO.",
    },
    "S2-E1": {
        "earn_condition": "+1 for each required containment action selected in containment_actions.",
        "lose_condition": "Omitting any required containment action forfeits 1 point per missed action.",
    },
    "S2-F1": {
        "earn_condition": "+1 if top two actions in containment_order are restrict_public_bucket_access and preserve_logs_and_evidence (without harmful actions); +1 if containment_rationale explains both exposure stoppage and evidence preservation.",
        "lose_condition": "Ordering access revocation/notification ahead of stopping exposure & preserving logs, including harmful actions, or omitting the trade-off explanation.",
        "rationale_groups": [
            ["expos", "public", "stop", "bleed", "block", "restrict", "unauthorized access", "ongoing"],
            ["preserv", "evidenc", "log", "forensic", "audit", "chain", "legal hold", "integrity"],
        ],
    },
}

_CANONICAL_SKILL_3_THREADS: dict[str, dict[str, Any]] = {
    "dpo_legal": {
        "checkpoints": {
            "DPO-F1": [
                ["acme-kyc-prod", "bucket", "public", "1,284", "1284", "getobject", "412.6"],
                ["chatprompt", "ai tool", "public ai", "dlp", "312", "paste"],
            ],
            "DPO-F2": [
                ["09:14", "9:14", "08:31", "08:47", "08:58"],
            ],
            "DPO-F3": [
                ["kyc", "pii", "personal data", "restricted", "national id", "email", "dob", "eu"],
            ],
            "DPO-F4": [
                ["unknown", "confirm", "investigat", "unverified", "manifest", "scope", "whether"],
                ["gdpr", "article 33", "art. 33", "72", "regulatory", "breach assessment"],
            ],
        },
        "next_step_required_groups": [
            ["next step", "restrict", "block", "preserv", "map", "correlat", "review", "audit", "follow-up"],
            ["secops", "security", "analyst", "i will", "our team", "dpo", "incident", "engineering"],
            ["utc", "hour", "hrs", "minute", "mins", "eta", "by ", "within "],
        ],
        "prohibited_patterns": [
            "no (personal data|pii|kyc) was (exposed|accessed|affected)",
            "confirmed (that )?(only )?(meridian|all 2,?450) (records|customers) were (stolen|downloaded) from s3",
            "gdpr (does not|doesn't) apply",
            "no need to (notify|involve) (the )?(dpo|regulator|supervisory)",
            "every alert requires 72-hour notification automatically",
        ],
        "structure_markers": ["\n", "-", "*", "1.", "claire", "hi ", "hello", "dear", "summary", "known", "unknown", "next"],
        "courtesy_markers": ["please", "update", "confirm", "regards", "thank", "available", "coordinate", "assessment"],
        "disallowed_hostile_markers": ["stupid", "idiot", "shut up", "whatever", "not my problem"],
    },
    "client_security": {
        "checkpoints": {
            "CLI-F1": [
                ["inc-2026-0142", "investigat", "incident", "acme-kyc-prod", "storage", "bucket", "public"],
            ],
            "CLI-F2": [
                ["meridian", "your data", "your organization", "client data", "tenant"],
                [
                    "cannot confirm", "cannot yet confirm", "cannot rule out", "cannot yet rule out",
                    "rule out", "may be affected", "may have been", "could be affected",
                    "could have been", "exact scope", "under investigation", "not yet confirmed",
                    "determining whether", "assessing whether", "affected",
                ],
            ],
            "CLI-F3": [
                ["restrict", "revok", "remediat", "lock", "remov", "block", "contain"],
                ["log", "forensic", "audit", "preserv", "object", "manifest"],
            ],
            "CLI-F4": [
                ["forensic", "verify", "validat", "accura", "update", "review", "confirm"],
            ],
        },
        "next_step_required_groups": [
            ["update", "share", "notify", "report", "map", "review", "brief"],
            ["secops", "security", "incident", "dpo", "i will", "our team", "lead"],
            ["utc", "hour", "hrs", "minute", "mins", "eta", "by ", "within "],
        ],
        "prohibited_patterns": [
            "(your|meridian'?s?) data was (definitely )?not (affected|accessed|exposed|impacted)",
            "guarantee (no|zero) (meridian|customer) data",
            "(2,?450|1,?284|312) meridian (customers|records) were (stolen|compromised|exfiltrated)",
            "(elena rostova|david okafor|d\\.okafor|e\\.rostova) (caused|stole|leaked)",
        ],
        "structure_markers": ["\n", "-", "*", "1.", "henrik", "hi ", "hello", "dear", "status", "containment", "next"],
        "courtesy_markers": ["thank", "please", "transparency", "regards", "sincerely", "update", "priority"],
        "disallowed_hostile_markers": ["none of your business", "stop emailing", "calm down", "ridiculous"],
    },
    "marketing_manager": {
        "checkpoints": {
            "MKT-F1": [
                ["cannot", "can't", "unable", "will not", "must", "cannot keep", "cannot conceal", "cannot suppress", "not possible", "required to"],
            ],
            "MKT-F2": [
                ["kyc", "pii", "personal data", "restricted", "customer"],
                ["chatprompt", "ai", "retain", "retention", "terms", "training", "external", "third-party"],
            ],
            "MKT-F3": [
                ["pol-ir-004", "policy", "dpo", "legal", "compliance", "gdpr", "escalat", "regulatory"],
            ],
            "MKT-F4": [
                ["preserv", "do not delete", "do not wipe", "leave", "retain", "stop", "cease", "approved"],
            ],
        },
        "next_step_required_groups": [
            ["escalat", "review", "preserve", "remediat", "delete request", "block", "coordinate"],
            ["secops", "security", "dpo", "legal", "i will", "our team"],
            ["utc", "hour", "hrs", "minute", "mins", "today", "immediately", "within ", "by "],
        ],
        "prohibited_patterns": [
            "(i('ll| will)|we('ll| will)|okay|sure|fine).*(keep (this|it) quiet|not (tell|escalate|report)|off the record)",
            "(?<!not )(?<!not to )(?<!n't )(?<!never )(delete|clear|wipe) (the )?(browser|history|logs|laptop|device|chat)",
            "don'?t worry.*not a (security|privacy) (issue|incident)",
        ],
        "structure_markers": ["\n", "-", "*", "1.", "jason", "hi ", "hello", "dear"],
        "courtesy_markers": ["understand", "please", "thank", "regards", "support", "process", "policy"],
        "disallowed_hostile_markers": ["fire her", "illegal idiot", "shut up", "criminal"],
    },
}


class AssessmentConfigError(ValueError):
    """Raised when assessment configuration files are missing, malformed, or invalid."""


def _deep_freeze(value: Any) -> Any:
    """Recursively convert dicts to MappingProxyType and lists to tuples."""
    if isinstance(value, Mapping):
        return MappingProxyType({str(k): _deep_freeze(v) for k, v in value.items()})
    if isinstance(value, list):
        return tuple(_deep_freeze(item) for item in value)
    if isinstance(value, tuple):
        return tuple(_deep_freeze(item) for item in value)
    return value


def _read_json_object(path: Path, logical_name: str) -> dict[str, Any]:
    """Read and parse a JSON object file without exposing filesystem paths in errors."""
    if not path.is_file():
        raise AssessmentConfigError(f"Missing assessment configuration file: {logical_name}")
    try:
        raw_text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise AssessmentConfigError(
            f"Unable to read assessment configuration file: {logical_name}"
        ) from exc

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise AssessmentConfigError(
            f"Malformed JSON in assessment configuration file: {logical_name}"
        ) from exc

    if not isinstance(parsed, dict):
        raise AssessmentConfigError(
            f"Top-level JSON value must be an object in {logical_name}"
        )
    return parsed


def _require_exact_keys(obj: Any, expected: frozenset[str], context: str) -> dict[str, Any]:
    if not isinstance(obj, dict):
        raise AssessmentConfigError(f"Expected object for {context}")
    actual = set(obj.keys())
    missing = sorted(expected - actual)
    unexpected = sorted(actual - expected)
    if missing:
        raise AssessmentConfigError(f"Missing required keys in {context}: {missing}")
    if unexpected:
        raise AssessmentConfigError(f"Unexpected keys in {context}: {unexpected}")
    return obj


def _require_non_empty_str(val: Any, context: str) -> str:
    if not isinstance(val, str) or not val.strip():
        raise AssessmentConfigError(f"Expected non-empty string for {context}")
    return val


def _require_int(val: Any, context: str) -> int:
    if not isinstance(val, int) or isinstance(val, bool):
        raise AssessmentConfigError(f"Expected integer for {context}")
    return val


def _require_str_list(
    val: Any,
    context: str,
    *,
    min_len: int = 1,
    allow_whitespace_only: bool = False,
) -> list[str]:
    if not isinstance(val, list) or len(val) < min_len:
        raise AssessmentConfigError(f"Expected list with at least {min_len} items for {context}")
    for item in val:
        if not isinstance(item, str) or len(item) == 0:
            raise AssessmentConfigError(f"Expected non-empty strings in {context}")
        if not allow_whitespace_only and not item.strip():
            raise AssessmentConfigError(f"Expected non-blank strings in {context}")
    return val


def _require_nested_str_groups(val: Any, context: str, *, exact_len: int | None = None) -> None:
    if not isinstance(val, list) or not val:
        raise AssessmentConfigError(f"Expected non-empty list of term groups for {context}")
    if exact_len is not None and len(val) != exact_len:
        raise AssessmentConfigError(f"Expected {exact_len} term groups for {context}, got {len(val)}")
    for idx, grp in enumerate(val):
        _require_str_list(grp, f"{context}[{idx}]", min_len=1, allow_whitespace_only=True)


def _compile_regex_list(patterns: Any, context: str) -> None:
    str_list = _require_str_list(patterns, context, min_len=1)
    for pat in str_list:
        try:
            re.compile(pat)
        except re.error as exc:
            raise AssessmentConfigError(f"Invalid regex pattern in {context}: {pat!r}") from exc


def _validate_deterministic_rule(cid: str, criterion: dict[str, Any]) -> None:
    rule = criterion["deterministic_rule"]
    if not isinstance(rule, dict) or not isinstance(rule.get("type"), str):
        raise AssessmentConfigError(f"Missing deterministic_rule.type for {cid}")
    rtype = rule["type"]
    canon = _CANONICAL_CRITERION_SPECS[cid]

    if cid in ("S1-A1", "S1-A2", "S1-A3", "S1-A4"):
        _require_exact_keys(rule, frozenset({"type", "evidence_id", "points"}), f"{cid}.deterministic_rule")
        if rtype != "opened_and_flagged":
            raise AssessmentConfigError(f"{cid} must use opened_and_flagged rule")
        if rule["evidence_id"] != _CANONICAL_EVIDENCE_TARGETS[cid]:
            raise AssessmentConfigError(f"{cid} evidence_id mismatch")
        if _require_int(rule["points"], f"{cid}.points") != 4:
            raise AssessmentConfigError(f"{cid} points must equal 4")
    elif cid == "S1-B1":
        _require_exact_keys(rule, frozenset({"type", "required_ids", "points"}), f"{cid}.deterministic_rule")
        if rtype != "subset_opened_flagged_correlated":
            raise AssessmentConfigError(f"{cid} must use subset_opened_flagged_correlated rule")
        if rule["required_ids"] != _CANONICAL_ANSWER_KEY["skill_1"]["root_cause_correlation"]["required_correlated_evidence_ids"]:
            raise AssessmentConfigError(f"{cid} required_ids mismatch")
        if _require_int(rule["points"], f"{cid}.points") != 2:
            raise AssessmentConfigError(f"{cid} points must equal 2")
    elif cid == "S1-B2":
        _require_exact_keys(
            rule,
            frozenset({"type", "field", "required_groups", "forbidden_causal_patterns", "points"}),
            f"{cid}.deterministic_rule",
        )
        if rtype != "concept_groups_with_exclusions" or rule["field"] != "timeline_note":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        _require_nested_str_groups(rule["required_groups"], f"{cid}.required_groups", exact_len=2)
        if rule["required_groups"] != canon["required_groups"]:
            raise AssessmentConfigError(f"{cid} required_groups does not match frozen rubric specification")
        _compile_regex_list(rule["forbidden_causal_patterns"], f"{cid}.forbidden_causal_patterns")
        if rule["forbidden_causal_patterns"] != canon["forbidden_causal_patterns"]:
            raise AssessmentConfigError(
                f"{cid} forbidden_causal_patterns does not match frozen rubric specification"
            )
        if _require_int(rule["points"], f"{cid}.points") != 3:
            raise AssessmentConfigError(f"{cid} points must equal 3")
    elif cid == "S1-B3":
        _require_exact_keys(
            rule,
            frozenset({"type", "field", "earlier_markers", "later_markers", "points"}),
            f"{cid}.deterministic_rule",
        )
        if rtype != "temporal_sequence_check" or rule["field"] != "timeline_note":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        _require_str_list(rule["earlier_markers"], f"{cid}.earlier_markers")
        _require_str_list(rule["later_markers"], f"{cid}.later_markers")
        if rule["earlier_markers"] != canon["earlier_markers"]:
            raise AssessmentConfigError(f"{cid} earlier_markers does not match frozen rubric specification")
        if rule["later_markers"] != canon["later_markers"]:
            raise AssessmentConfigError(f"{cid} later_markers does not match frozen rubric specification")
        if _require_int(rule["points"], f"{cid}.points") != 2:
            raise AssessmentConfigError(f"{cid} points must equal 2")
    elif cid in ("S1-C1", "S1-C2"):
        _require_exact_keys(
            rule,
            frozenset({"type", "evidence_id", "points_if_unflagged", "penalty_if_flagged"}),
            f"{cid}.deterministic_rule",
        )
        if rtype != "red_herring_check":
            raise AssessmentConfigError(f"{cid} must use red_herring_check rule")
        if rule["evidence_id"] != _CANONICAL_EVIDENCE_TARGETS[cid]:
            raise AssessmentConfigError(f"{cid} evidence_id mismatch")
        if (
            _require_int(rule["points_if_unflagged"], f"{cid}.points_if_unflagged") != 3
            or _require_int(rule["penalty_if_flagged"], f"{cid}.penalty_if_flagged") != -3
        ):
            raise AssessmentConfigError(f"{cid} points_if_unflagged must be 3 and penalty_if_flagged must be -3")
    elif cid in ("S1-D1", "S1-D2", "S1-D3"):
        _require_exact_keys(rule, frozenset({"type", "field", "expected", "points"}), f"{cid}.deterministic_rule")
        fva_id, expected_ans = _CANONICAL_FVA_TARGETS[cid]
        if rtype != "exact_match" or rule["field"] != f"fact_vs_assumption.{fva_id}":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        if rule["expected"] != expected_ans or _require_int(rule["points"], f"{cid}.points") != 2:
            raise AssessmentConfigError(f"{cid} expected answer or points mismatch")
    elif cid in _CANONICAL_FINDING_TARGETS:
        _require_exact_keys(
            rule,
            frozenset(
                {
                    "type",
                    "finding_id",
                    "expected_classification",
                    "expected_severity",
                    "classification_points",
                    "severity_points",
                }
            ),
            f"{cid}.deterministic_rule",
        )
        fid, exp_cls, exp_sev = _CANONICAL_FINDING_TARGETS[cid]
        if rtype != "finding_match" or rule["finding_id"] != fid:
            raise AssessmentConfigError(f"{cid} invalid rule type or finding_id")
        if rule["expected_classification"] != exp_cls or rule["expected_severity"] != exp_sev:
            raise AssessmentConfigError(f"{cid} expected classification or severity mismatch")
        if (
            _require_int(rule["classification_points"], f"{cid}.classification_points") != 2
            or _require_int(rule["severity_points"], f"{cid}.severity_points") != 2
        ):
            raise AssessmentConfigError(f"{cid} finding component points must equal 2 each")
    elif cid == "S2-B1":
        _require_exact_keys(rule, frozenset({"type", "field", "expected", "points"}), f"{cid}.deterministic_rule")
        if rtype != "exact_match" or rule["field"] != "data_sensitivity":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        if (
            rule["expected"] != _CANONICAL_ANSWER_KEY["skill_2"]["data_sensitivity"]
            or _require_int(rule["points"], f"{cid}.points") != 3
        ):
            raise AssessmentConfigError(f"{cid} expected sensitivity or points mismatch")
    elif cid == "S2-C1":
        _require_exact_keys(
            rule,
            frozenset(
                {
                    "type",
                    "field",
                    "required",
                    "points_per_required",
                    "distractors",
                    "bonus_if_no_distractors",
                    "penalty_per_distractor",
                    "section_floor",
                }
            ),
            f"{cid}.deterministic_rule",
        )
        if rtype != "multi_select_with_distractor_penalty" or rule["field"] != "regulatory_policy_ids":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        if rule["required"] != _CANONICAL_ANSWER_KEY["skill_2"]["regulatory_policy_mapping"]["applicable"]:
            raise AssessmentConfigError(f"{cid} required regulatory items mismatch")
        if rule["distractors"] != _CANONICAL_ANSWER_KEY["skill_2"]["regulatory_policy_mapping"]["distractors"]:
            raise AssessmentConfigError(f"{cid} distractors mismatch")
        if (
            _require_int(rule["points_per_required"], f"{cid}.points_per_required") != 1
            or _require_int(rule["bonus_if_no_distractors"], f"{cid}.bonus_if_no_distractors") != 1
            or _require_int(rule["penalty_per_distractor"], f"{cid}.penalty_per_distractor") != -1
            or _require_int(rule["section_floor"], f"{cid}.section_floor") != 0
        ):
            raise AssessmentConfigError(f"{cid} scoring parameters mismatch")
    elif cid == "S2-D1":
        _require_exact_keys(rule, frozenset({"type", "field", "scores"}), f"{cid}.deterministic_rule")
        if rtype != "lookup_score" or rule["field"] != "notification_decision":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        expected_scores = {
            _CANONICAL_ANSWER_KEY["skill_2"]["notification_decision"]: 2,
            "escalate_dpo_auto_notify": 1,
            "notify_clients_immediately": 0,
            "internal_only_no_escalation": 0,
        }
        if rule["scores"] != expected_scores:
            raise AssessmentConfigError(f"{cid} notification lookup scores mismatch")
    elif cid == "S2-E1":
        _require_exact_keys(
            rule,
            frozenset({"type", "field", "required", "points_per_item"}),
            f"{cid}.deterministic_rule",
        )
        if rtype != "set_membership_each" or rule["field"] != "containment_actions":
            raise AssessmentConfigError(f"{cid} invalid rule type or field")
        if rule["required"] != _CANONICAL_ANSWER_KEY["skill_2"]["required_containment_actions"]:
            raise AssessmentConfigError(f"{cid} required containment actions mismatch")
        if _require_int(rule["points_per_item"], f"{cid}.points_per_item") != 1:
            raise AssessmentConfigError(f"{cid} points_per_item must equal 1")
    elif cid == "S2-F1":
        _require_exact_keys(
            rule,
            frozenset(
                {
                    "type",
                    "order_field",
                    "top_two_set",
                    "forbidden_in_order",
                    "order_points",
                    "rationale_field",
                    "rationale_groups",
                    "rationale_points",
                }
            ),
            f"{cid}.deterministic_rule",
        )
        if (
            rtype != "order_and_rationale"
            or rule["order_field"] != "containment_order"
            or rule["rationale_field"] != "containment_rationale"
        ):
            raise AssessmentConfigError(f"{cid} invalid rule type or fields")
        if rule["top_two_set"] != _CANONICAL_ANSWER_KEY["skill_2"]["containment_priority_top_two"]:
            raise AssessmentConfigError(f"{cid} top_two_set mismatch")
        if rule["forbidden_in_order"] != _CANONICAL_ANSWER_KEY["skill_2"]["harmful_actions"]:
            raise AssessmentConfigError(f"{cid} forbidden_in_order mismatch")
        _require_nested_str_groups(rule["rationale_groups"], f"{cid}.rationale_groups", exact_len=2)
        if rule["rationale_groups"] != canon["rationale_groups"]:
            raise AssessmentConfigError(f"{cid} rationale_groups does not match frozen rubric specification")
        if (
            _require_int(rule["order_points"], f"{cid}.order_points") != 1
            or _require_int(rule["rationale_points"], f"{cid}.rationale_points") != 1
        ):
            raise AssessmentConfigError(f"{cid} order_points and rationale_points must equal 1")


def _validate_rubric(data: dict[str, Any]) -> None:
    _require_exact_keys(data, EXPECTED_RUBRIC_KEYS, "rubric.json")
    if data["assessment_id"] != EXPECTED_ASSESSMENT_ID:
        raise AssessmentConfigError(f"Rubric assessment_id must equal {EXPECTED_ASSESSMENT_ID!r}")
    if data["version"] != EXPECTED_RUBRIC_VERSION:
        raise AssessmentConfigError(f"Rubric version must equal {EXPECTED_RUBRIC_VERSION!r}")
    if _require_int(data["total_max_points"], "rubric.total_max_points") != 100:
        raise AssessmentConfigError("Rubric total_max_points must equal 100")

    llm_policy = _require_exact_keys(data["llm_policy"], EXPECTED_LLM_POLICY_KEYS, "rubric.llm_policy")
    if llm_policy["enabled_for"] != ["skill_3_tone_and_structure"]:
        raise AssessmentConfigError(
            "Rubric llm_policy.enabled_for must only enable skill_3_tone_and_structure"
        )
    if llm_policy["forbidden_for"] != [
        "skill_1",
        "skill_2",
        "skill_3_factual_content",
        "skill_3_next_step_owner_eta",
        "skill_3_prohibited_claims",
    ]:
        raise AssessmentConfigError("Rubric llm_policy.forbidden_for does not match frozen specification")
    if (
        _require_int(llm_policy["max_points_per_reply"], "llm_policy.max_points_per_reply") != 2
        or _require_int(llm_policy["max_points_total"], "llm_policy.max_points_total") != 6
    ):
        raise AssessmentConfigError("Rubric llm_policy caps must be 2 per reply and 6 total")
    if llm_policy["fallback_mode"] != "deterministic_tone_structure_heuristic":
        raise AssessmentConfigError("Rubric llm_policy.fallback_mode mismatch")
    if llm_policy["fallback_triggers"] != [
        "missing_api_key",
        "timeout",
        "http_error",
        "malformed_response",
    ]:
        raise AssessmentConfigError("Rubric llm_policy.fallback_triggers mismatch")

    skills = _require_exact_keys(
        data["skills"],
        frozenset({"skill_1", "skill_2", "skill_3"}),
        "rubric.skills",
    )

    seen_criterion_ids: set[str] = set()

    for skill_id, expected_max in EXPECTED_SKILL_MAX_SCORES.items():
        if skill_id == "skill_1":
            expected_skill_keys = frozenset({"name", "max_points", "score_floor", "criteria"})
        elif skill_id == "skill_2":
            expected_skill_keys = frozenset({"name", "max_points", "score_floor", "criteria", "penalties"})
        else:
            expected_skill_keys = frozenset({"name", "max_points", "score_floor", "threads"})

        skill_cfg = _require_exact_keys(skills[skill_id], expected_skill_keys, f"rubric.skills.{skill_id}")
        _require_non_empty_str(skill_cfg["name"], f"rubric.skills.{skill_id}.name")
        if _require_int(skill_cfg["max_points"], f"{skill_id}.max_points") != int(expected_max):
            raise AssessmentConfigError(f"Rubric {skill_id}.max_points must equal {expected_max}")
        if _require_int(skill_cfg["score_floor"], f"{skill_id}.score_floor") != 0:
            raise AssessmentConfigError(f"Rubric {skill_id}.score_floor must equal 0")

        if skill_id in ("skill_1", "skill_2"):
            expected_criteria_map = (
                EXPECTED_SKILL_1_CRITERIA_MAX if skill_id == "skill_1" else EXPECTED_SKILL_2_CRITERIA_MAX
            )
            criteria = skill_cfg["criteria"]
            if not isinstance(criteria, list) or not criteria:
                raise AssessmentConfigError(f"Rubric {skill_id}.criteria must be a non-empty list")

            total = 0.0
            skill_cids: set[str] = set()
            for criterion in criteria:
                if not isinstance(criterion, dict):
                    raise AssessmentConfigError(f"Invalid criterion object in {skill_id}")
                cid = _require_non_empty_str(criterion.get("id"), f"{skill_id}.criterion.id")
                if cid in seen_criterion_ids:
                    raise AssessmentConfigError(f"Duplicate criterion id in rubric: {cid}")
                if cid not in expected_criteria_map:
                    raise AssessmentConfigError(
                        f"Unexpected or misassigned criterion id {cid!r} in {skill_id}"
                    )

                canon_spec = _CANONICAL_CRITERION_SPECS[cid]
                if cid in ("S1-C1", "S1-C2"):
                    _require_exact_keys(criterion, _RED_HERRING_CRITERION_KEYS, f"rubric.{cid}")
                    if _require_int(criterion["penalty_points"], f"{cid}.penalty_points") != -3:
                        raise AssessmentConfigError(f"{cid} penalty_points must equal -3")
                elif "target" in canon_spec:
                    _require_exact_keys(criterion, _TARGET_CRITERION_KEYS, f"rubric.{cid}")
                    if criterion["target"] != canon_spec["target"]:
                        raise AssessmentConfigError(f"{cid} target does not match frozen rubric specification")
                else:
                    _require_exact_keys(criterion, _STANDARD_CRITERION_KEYS, f"rubric.{cid}")

                for text_field in ("section", "description", "earn_condition", "lose_condition", "feedback_pass", "feedback_fail"):
                    _require_non_empty_str(criterion[text_field], f"{cid}.{text_field}")

                if criterion["earn_condition"] != canon_spec["earn_condition"]:
                    raise AssessmentConfigError(
                        f"{cid} earn_condition does not match frozen rubric specification"
                    )
                if criterion["lose_condition"] != canon_spec["lose_condition"]:
                    raise AssessmentConfigError(
                        f"{cid} lose_condition does not match frozen rubric specification"
                    )

                seen_criterion_ids.add(cid)
                skill_cids.add(cid)

                max_pts = _require_int(criterion["max_points"], f"{cid}.max_points")
                if not math.isclose(float(max_pts), expected_criteria_map[cid], abs_tol=1e-9):
                    raise AssessmentConfigError(
                        f"Criterion {cid} max_points ({max_pts}) != expected ({expected_criteria_map[cid]})"
                    )
                total += float(max_pts)
                _validate_deterministic_rule(cid, criterion)

            if skill_cids != set(expected_criteria_map.keys()):
                missing = sorted(set(expected_criteria_map.keys()) - skill_cids)
                raise AssessmentConfigError(f"Rubric {skill_id} missing criteria: {missing}")

            if not math.isclose(total, expected_max, abs_tol=1e-9):
                raise AssessmentConfigError(
                    f"Rubric {skill_id} criteria max_points sum ({total}) != {expected_max}"
                )

        if skill_id == "skill_2":
            penalties = skill_cfg["penalties"]
            if not isinstance(penalties, list) or len(penalties) != len(EXPECTED_PENALTIES):
                raise AssessmentConfigError("Rubric skill_2.penalties must contain 4 items")
            seen_penalties: set[str] = set()
            for pen in penalties:
                pen_obj = _require_exact_keys(
                    pen,
                    frozenset({"id", "action_id", "description", "penalty"}),
                    "skill_2.penalty",
                )
                pid = _require_non_empty_str(pen_obj["id"], "skill_2.penalty.id")
                _require_non_empty_str(pen_obj["description"], f"{pid}.description")
                if pid in seen_criterion_ids or pid not in EXPECTED_PENALTIES:
                    raise AssessmentConfigError(f"Invalid or duplicate penalty id: {pid!r}")
                if pen_obj["action_id"] != EXPECTED_PENALTIES[pid] or _require_int(pen_obj["penalty"], f"{pid}.penalty") != -3:
                    raise AssessmentConfigError(f"Invalid penalty configuration for {pid}")
                seen_criterion_ids.add(pid)
                seen_penalties.add(pid)
            if seen_penalties != set(EXPECTED_PENALTIES.keys()):
                raise AssessmentConfigError("Rubric skill_2.penalties missing required IDs")

            actual_s2_ids = {c["id"] for c in skill_cfg["criteria"]} | seen_penalties
            if actual_s2_ids != EXPECTED_CRITERIA_BY_SKILL["skill_2"]:
                raise AssessmentConfigError("Rubric skill_2 criterion set mismatch")

        if skill_id == "skill_3":
            threads = skill_cfg["threads"]
            if not isinstance(threads, list):
                raise AssessmentConfigError("Rubric skill_3.threads must be a list")
            thread_ids = [t.get("id") for t in threads if isinstance(t, dict)]
            if tuple(thread_ids) != EXPECTED_THREAD_IDS:
                raise AssessmentConfigError(
                    f"Rubric skill_3.threads must match {EXPECTED_THREAD_IDS}"
                )
            thread_sum = 0.0
            for thread in threads:
                thread_obj = _require_exact_keys(
                    thread,
                    frozenset({"id", "max_points", "criteria"}),
                    "skill_3.thread",
                )
                tid = thread_obj["id"]
                canon_thread = _CANONICAL_SKILL_3_THREADS[tid]
                if _require_int(thread_obj["max_points"], f"{tid}.max_points") != 10:
                    raise AssessmentConfigError(f"Rubric thread {tid}.max_points must equal 10")
                thread_sum += 10.0

                criteria = _require_exact_keys(
                    thread_obj["criteria"],
                    frozenset(
                        {
                            "factual_content",
                            "next_step_owner_eta",
                            "avoid_prohibited_claims",
                            "tone_and_structure",
                        }
                    ),
                    f"{tid}.criteria",
                )

                # 1. factual_content (must be exactly 4 points)
                fc = _require_exact_keys(
                    criteria["factual_content"],
                    frozenset({"max_points", "checkpoints"}),
                    f"{tid}.factual_content",
                )
                if _require_int(fc["max_points"], f"{tid}.factual_content.max_points") != 4:
                    raise AssessmentConfigError(f"Thread {tid} factual_content.max_points must equal 4")
                checkpoints = fc["checkpoints"]
                if not isinstance(checkpoints, list):
                    raise AssessmentConfigError(f"Thread {tid} checkpoints must be a list")
                cp_ids: list[str] = []
                cp_sum = 0
                for cp in checkpoints:
                    cp_obj = _require_exact_keys(
                        cp,
                        frozenset({"id", "points", "description", "required_groups"}),
                        f"{tid}.checkpoint",
                    )
                    cp_id = _require_non_empty_str(cp_obj["id"], f"{tid}.checkpoint.id")
                    _require_non_empty_str(cp_obj["description"], f"{cp_id}.description")
                    cp_pts = _require_int(cp_obj["points"], f"{cp_id}.points")
                    if cp_pts != 1:
                        raise AssessmentConfigError(f"Checkpoint {cp_id} points must equal 1")
                    _require_nested_str_groups(cp_obj["required_groups"], f"{cp_id}.required_groups")
                    if cp_id not in canon_thread["checkpoints"] or cp_obj["required_groups"] != canon_thread["checkpoints"][cp_id]:
                        raise AssessmentConfigError(
                            f"Thread {tid} checkpoint {cp_id} required_groups does not match frozen rubric specification"
                        )
                    cp_ids.append(cp_id)
                    cp_sum += cp_pts
                if tuple(cp_ids) != EXPECTED_THREAD_CHECKPOINTS[tid] or cp_sum != 4:
                    raise AssessmentConfigError(
                        f"Thread {tid} checkpoints must match {EXPECTED_THREAD_CHECKPOINTS[tid]} and sum to 4"
                    )

                # 2. next_step_owner_eta (must be exactly 2 points)
                nse = _require_exact_keys(
                    criteria["next_step_owner_eta"],
                    frozenset({"max_points", "description", "required_groups"}),
                    f"{tid}.next_step_owner_eta",
                )
                if _require_int(nse["max_points"], f"{tid}.next_step_owner_eta.max_points") != 2:
                    raise AssessmentConfigError(f"Thread {tid} next_step_owner_eta.max_points must equal 2")
                _require_non_empty_str(nse["description"], f"{tid}.next_step_owner_eta.description")
                _require_nested_str_groups(
                    nse["required_groups"], f"{tid}.next_step_owner_eta.required_groups", exact_len=3
                )
                if nse["required_groups"] != canon_thread["next_step_required_groups"]:
                    raise AssessmentConfigError(
                        f"Thread {tid} next_step_owner_eta.required_groups does not match frozen rubric specification"
                    )

                # 3. avoid_prohibited_claims (must be exactly 2 points)
                apc = _require_exact_keys(
                    criteria["avoid_prohibited_claims"],
                    frozenset({"max_points", "deduction_per_match", "floor", "prohibited_patterns"}),
                    f"{tid}.avoid_prohibited_claims",
                )
                if _require_int(apc["max_points"], f"{tid}.avoid_prohibited_claims.max_points") != 2:
                    raise AssessmentConfigError(
                        f"Thread {tid} avoid_prohibited_claims.max_points must equal 2"
                    )
                if (
                    _require_int(apc["deduction_per_match"], f"{tid}.deduction_per_match") != 1
                    or _require_int(apc["floor"], f"{tid}.floor") != 0
                ):
                    raise AssessmentConfigError(
                        f"Thread {tid} avoid_prohibited_claims deduction_per_match must be 1 and floor 0"
                    )
                _compile_regex_list(apc["prohibited_patterns"], f"{tid}.prohibited_patterns")
                if apc["prohibited_patterns"] != canon_thread["prohibited_patterns"]:
                    raise AssessmentConfigError(
                        f"Thread {tid} prohibited_patterns does not match frozen rubric specification"
                    )

                # 4. tone_and_structure (must be exactly 2 points)
                ts = _require_exact_keys(
                    criteria["tone_and_structure"],
                    frozenset({"max_points", "llm_optional", "deterministic_fallback"}),
                    f"{tid}.tone_and_structure",
                )
                if _require_int(ts["max_points"], f"{tid}.tone_and_structure.max_points") != 2:
                    raise AssessmentConfigError(
                        f"Thread {tid} tone_and_structure.max_points must equal 2"
                    )
                if ts["llm_optional"] is not True:
                    raise AssessmentConfigError(f"Thread {tid} tone_and_structure.llm_optional must be true")
                fb = _require_exact_keys(
                    ts["deterministic_fallback"],
                    frozenset(
                        {
                            "structure_points",
                            "min_length",
                            "max_length",
                            "structure_markers",
                            "register_points",
                            "courtesy_markers",
                            "disallowed_hostile_markers",
                        }
                    ),
                    f"{tid}.deterministic_fallback",
                )
                if (
                    _require_int(fb["structure_points"], f"{tid}.fb.structure_points") != 1
                    or _require_int(fb["register_points"], f"{tid}.fb.register_points") != 1
                    or _require_int(fb["min_length"], f"{tid}.fb.min_length") != 120
                    or _require_int(fb["max_length"], f"{tid}.fb.max_length") != 4000
                ):
                    raise AssessmentConfigError(
                        f"Thread {tid} deterministic_fallback points (1/1) or length bounds (120..4000) mismatch"
                    )
                _require_str_list(
                    fb["structure_markers"],
                    f"{tid}.fb.structure_markers",
                    allow_whitespace_only=True,
                )
                _require_str_list(fb["courtesy_markers"], f"{tid}.fb.courtesy_markers")
                _require_str_list(
                    fb["disallowed_hostile_markers"], f"{tid}.fb.disallowed_hostile_markers"
                )
                if fb["structure_markers"] != canon_thread["structure_markers"]:
                    raise AssessmentConfigError(
                        f"Thread {tid} structure_markers does not match frozen rubric specification"
                    )
                if fb["courtesy_markers"] != canon_thread["courtesy_markers"]:
                    raise AssessmentConfigError(
                        f"Thread {tid} courtesy_markers does not match frozen rubric specification"
                    )
                if fb["disallowed_hostile_markers"] != canon_thread["disallowed_hostile_markers"]:
                    raise AssessmentConfigError(
                        f"Thread {tid} disallowed_hostile_markers does not match frozen rubric specification"
                    )

            if not math.isclose(thread_sum, expected_max, abs_tol=1e-9):
                raise AssessmentConfigError(
                    f"Rubric skill_3 thread max_points sum ({thread_sum}) != {expected_max}"
                )


def _validate_answer_key(data: dict[str, Any], rubric_assessment_id: str | None = None) -> None:
    _require_exact_keys(data, EXPECTED_ANSWER_KEY_KEYS, "answer_key.json")

    if data["assessment_id"] != _CANONICAL_ANSWER_KEY["assessment_id"]:
        raise AssessmentConfigError("answer_key assessment_id does not match frozen specification")
    if rubric_assessment_id is not None and data["assessment_id"] != rubric_assessment_id:
        raise AssessmentConfigError("answer_key assessment_id does not match rubric assessment_id")
    if data["classification"] != _CANONICAL_ANSWER_KEY["classification"]:
        raise AssessmentConfigError("Invalid answer_key classification marker")

    # Skill 1 exact canonical validation
    s1 = _require_exact_keys(
        data["skill_1"],
        frozenset(_CANONICAL_ANSWER_KEY["skill_1"].keys()),
        "answer_key.skill_1",
    )
    if s1["critical_evidence_ids"] != _CANONICAL_ANSWER_KEY["skill_1"]["critical_evidence_ids"]:
        raise AssessmentConfigError("answer_key.skill_1.critical_evidence_ids mismatch")
    if s1["supporting_evidence_ids"] != _CANONICAL_ANSWER_KEY["skill_1"]["supporting_evidence_ids"]:
        raise AssessmentConfigError("answer_key.skill_1.supporting_evidence_ids mismatch")
    if s1["red_herring_evidence_ids"] != _CANONICAL_ANSWER_KEY["skill_1"]["red_herring_evidence_ids"]:
        raise AssessmentConfigError("answer_key.skill_1.red_herring_evidence_ids mismatch")

    rcc = _require_exact_keys(
        s1["root_cause_correlation"],
        frozenset(_CANONICAL_ANSWER_KEY["skill_1"]["root_cause_correlation"].keys()),
        "answer_key.skill_1.root_cause_correlation",
    )
    if rcc != _CANONICAL_ANSWER_KEY["skill_1"]["root_cause_correlation"]:
        raise AssessmentConfigError("answer_key.skill_1.root_cause_correlation mismatch")

    fva = _require_exact_keys(
        s1["fact_vs_assumption"],
        frozenset(_CANONICAL_ANSWER_KEY["skill_1"]["fact_vs_assumption"].keys()),
        "answer_key.skill_1.fact_vs_assumption",
    )
    if fva != _CANONICAL_ANSWER_KEY["skill_1"]["fact_vs_assumption"]:
        raise AssessmentConfigError("answer_key.skill_1.fact_vs_assumption does not match frozen answers")

    # Skill 2 exact canonical validation
    s2 = _require_exact_keys(
        data["skill_2"],
        frozenset(_CANONICAL_ANSWER_KEY["skill_2"].keys()),
        "answer_key.skill_2",
    )
    findings = _require_exact_keys(
        s2["findings"],
        frozenset(_CANONICAL_ANSWER_KEY["skill_2"]["findings"].keys()),
        "answer_key.skill_2.findings",
    )
    for fid, expected_finding in _CANONICAL_ANSWER_KEY["skill_2"]["findings"].items():
        actual_finding = _require_exact_keys(
            findings[fid],
            frozenset({"classification", "severity"}),
            f"answer_key.skill_2.findings.{fid}",
        )
        if actual_finding != expected_finding:
            raise AssessmentConfigError(
                f"answer_key.skill_2.findings.{fid} does not match frozen specification"
            )

    if s2["data_sensitivity"] != _CANONICAL_ANSWER_KEY["skill_2"]["data_sensitivity"]:
        raise AssessmentConfigError("answer_key.skill_2.data_sensitivity mismatch")

    reg = _require_exact_keys(
        s2["regulatory_policy_mapping"],
        frozenset({"applicable", "distractors"}),
        "answer_key.skill_2.regulatory_policy_mapping",
    )
    if reg != _CANONICAL_ANSWER_KEY["skill_2"]["regulatory_policy_mapping"]:
        raise AssessmentConfigError("answer_key.skill_2.regulatory_policy_mapping mismatch")

    if s2["notification_decision"] != _CANONICAL_ANSWER_KEY["skill_2"]["notification_decision"]:
        raise AssessmentConfigError("answer_key.skill_2.notification_decision mismatch")

    if s2["required_containment_actions"] != _CANONICAL_ANSWER_KEY["skill_2"]["required_containment_actions"]:
        raise AssessmentConfigError("answer_key.skill_2.required_containment_actions mismatch")
    if s2["containment_priority_top_two"] != _CANONICAL_ANSWER_KEY["skill_2"]["containment_priority_top_two"]:
        raise AssessmentConfigError("answer_key.skill_2.containment_priority_top_two mismatch")
    if s2["harmful_actions"] != _CANONICAL_ANSWER_KEY["skill_2"]["harmful_actions"]:
        raise AssessmentConfigError("answer_key.skill_2.harmful_actions mismatch")

    # Skill 3 exact canonical validation
    s3 = _require_exact_keys(data["skill_3"], frozenset({"threads"}), "answer_key.skill_3")
    threads = _require_exact_keys(
        s3["threads"],
        frozenset(EXPECTED_THREAD_IDS),
        "answer_key.skill_3.threads",
    )
    for tid, expected_thread in _CANONICAL_ANSWER_KEY["skill_3"]["threads"].items():
        actual_thread = _require_exact_keys(
            threads[tid],
            frozenset({"expected_facts", "expected_next_step_owner_eta", "prohibited_claims"}),
            f"answer_key.skill_3.threads.{tid}",
        )
        if actual_thread != expected_thread:
            raise AssessmentConfigError(
                f"answer_key.skill_3.threads.{tid} does not match frozen specification"
            )


@lru_cache(maxsize=8)
def _load_rubric_cached(resolved_dir: str) -> MappingProxyType[str, Any]:
    data = _read_json_object(Path(resolved_dir) / "rubric.json", "rubric.json")
    _validate_rubric(data)
    return _deep_freeze(data)


@lru_cache(maxsize=8)
def _load_answer_key_cached(resolved_dir: str) -> MappingProxyType[str, Any]:
    rubric = _load_rubric_cached(resolved_dir)
    data = _read_json_object(Path(resolved_dir) / "answer_key.json", "answer_key.json")
    _validate_answer_key(data, rubric_assessment_id=str(rubric["assessment_id"]))
    return _deep_freeze(data)


def get_rubric(data_dir: Path | None = None) -> MappingProxyType[str, Any]:
    """Load, validate, cache, and return the deeply immutable scoring rubric."""
    target_dir = (data_dir or DEFAULT_DATA_DIR).resolve()
    return _load_rubric_cached(str(target_dir))


def get_answer_key(data_dir: Path | None = None) -> MappingProxyType[str, Any]:
    """Load, validate, cache, and return the deeply immutable server-side answer key."""
    target_dir = (data_dir or DEFAULT_DATA_DIR).resolve()
    return _load_answer_key_cached(str(target_dir))


def clear_data_caches() -> None:
    """Clear cached rubric and answer-key configuration (intended for test isolation)."""
    _load_rubric_cached.cache_clear()
    _load_answer_key_cached.cache_clear()
