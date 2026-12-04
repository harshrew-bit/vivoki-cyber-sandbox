"""Deeply immutable Pydantic v2 input and output contracts for the scoring engine.

All collection fields are stored as tuples and all mapping fields are wrapped
in defensive ``MappingProxyType`` views over validated immutable value types,
preventing post-construction mutation and caller-side aliasing.
"""

from collections.abc import Mapping
from datetime import datetime
import math
from types import MappingProxyType
from typing import Annotated, Any, Literal
import uuid

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    model_validator,
)

EvidenceId = Literal["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9", "E10"]
EvidenceFlagStatus = Literal["unreviewed", "flagged_critical", "marked_noise"]
EvidenceEventType = Literal["evidence_opened", "evidence_flag_changed"]
FactStatementId = Literal["FVA-1", "FVA-2", "FVA-3"]
FactOrAssumption = Literal["fact", "assumption"]
FindingId = Literal["F1", "F2", "F3", "F4", "F5"]
FindingClassification = Literal["True Positive", "False Positive"]
FindingSeverity = Literal["Critical", "High", "Medium", "Low", "Informational"]
DataSensitivityTier = Literal[
    "Public",
    "Internal",
    "Confidential / Commercial",
    "Restricted / KYC-PII",
    "Restricted / PHI & Cardholder",
]
RegulatoryPolicyId = Literal[
    "GDPR_ART_33",
    "SOC2_CC6_1",
    "INTERNAL_IR_POLICY",
    "HIPAA",
    "PCI_DSS",
]
NotificationDecisionId = Literal[
    "escalate_dpo_assess_72h",
    "escalate_dpo_auto_notify",
    "notify_clients_immediately",
    "internal_only_no_escalation",
]
ContainmentActionId = Literal[
    "restrict_public_bucket_access",
    "preserve_logs_and_evidence",
    "revoke_excessive_access",
    "escalate_to_dpo",
    "delete_bucket",
    "delete_logs",
    "wipe_employee_device",
    "notify_customers_prematurely",
]
ThreadId = Literal["dpo_legal", "client_security", "marketing_manager"]
ToneCriterionId = Literal["S3-DPO-TONE", "S3-CLI-TONE", "S3-MKT-TONE"]
SkillId = Literal["skill_1", "skill_2", "skill_3"]
ToneEvaluationMode = Literal["llm", "deterministic_fallback"]
FallbackReason = Literal[
    "none",
    "disabled",
    "missing_api_key",
    "empty_reply",
    "ambiguous_reply",
    "capacity_exceeded",
    "cancelled_before_start",
    "internal_error",
    "timeout",
    "http_error",
    "malformed_response",
]
GradingSummaryMode = Literal[
    "deterministic_only",
    "deterministic_fallback",
    "hybrid_partial_llm",
    "hybrid_all_llm",
]
ThreadEligibility = Literal["eligible", "empty_reply", "ambiguous_reply"]

THREAD_TO_TONE_CRITERION: dict[ThreadId, ToneCriterionId] = {
    "dpo_legal": "S3-DPO-TONE",
    "client_security": "S3-CLI-TONE",
    "marketing_manager": "S3-MKT-TONE",
}

EXPECTED_SKILL_MAX_SCORES: dict[SkillId, float] = {
    "skill_1": 35.0,
    "skill_2": 35.0,
    "skill_3": 30.0,
}

# Exact frozen criterion specification:
# criterion_id -> (skill_id, min_allowed_points, max_points, allowed_discrete_points | None)
CRITERION_SPECS: dict[str, tuple[SkillId, float, float, tuple[float, ...] | None]] = {
    # Skill 1 (12 criteria, max_points sum = 35.0)
    "S1-A1": ("skill_1", 0.0, 4.0, (0.0, 4.0)),
    "S1-A2": ("skill_1", 0.0, 4.0, (0.0, 4.0)),
    "S1-A3": ("skill_1", 0.0, 4.0, (0.0, 4.0)),
    "S1-A4": ("skill_1", 0.0, 4.0, (0.0, 4.0)),
    "S1-B1": ("skill_1", 0.0, 2.0, (0.0, 2.0)),
    "S1-B2": ("skill_1", 0.0, 3.0, (0.0, 3.0)),
    "S1-B3": ("skill_1", 0.0, 2.0, (0.0, 2.0)),
    "S1-C1": ("skill_1", -3.0, 3.0, (-3.0, 3.0)),
    "S1-C2": ("skill_1", -3.0, 3.0, (-3.0, 3.0)),
    "S1-D1": ("skill_1", 0.0, 2.0, (0.0, 2.0)),
    "S1-D2": ("skill_1", 0.0, 2.0, (0.0, 2.0)),
    "S1-D3": ("skill_1", 0.0, 2.0, (0.0, 2.0)),
    # Skill 2 (14 criteria: 10 positive + 4 penalties, max_points sum = 35.0)
    "S2-A1": ("skill_2", 0.0, 4.0, (0.0, 2.0, 4.0)),
    "S2-A2": ("skill_2", 0.0, 4.0, (0.0, 2.0, 4.0)),
    "S2-A3": ("skill_2", 0.0, 4.0, (0.0, 2.0, 4.0)),
    "S2-A4": ("skill_2", 0.0, 4.0, (0.0, 2.0, 4.0)),
    "S2-A5": ("skill_2", 0.0, 4.0, (0.0, 2.0, 4.0)),
    "S2-B1": ("skill_2", 0.0, 3.0, (0.0, 3.0)),
    "S2-C1": ("skill_2", 0.0, 4.0, (0.0, 1.0, 2.0, 3.0, 4.0)),
    "S2-D1": ("skill_2", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S2-E1": ("skill_2", 0.0, 4.0, (0.0, 1.0, 2.0, 3.0, 4.0)),
    "S2-F1": ("skill_2", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S2-P1": ("skill_2", -3.0, 0.0, (-3.0, 0.0)),
    "S2-P2": ("skill_2", -3.0, 0.0, (-3.0, 0.0)),
    "S2-P3": ("skill_2", -3.0, 0.0, (-3.0, 0.0)),
    "S2-P4": ("skill_2", -3.0, 0.0, (-3.0, 0.0)),
    # Skill 3 (12 criteria, max_points sum = 30.0)
    "S3-DPO-FACT": ("skill_3", 0.0, 4.0, (0.0, 1.0, 2.0, 3.0, 4.0)),
    "S3-DPO-NEXT": ("skill_3", 0.0, 2.0, (0.0, 2.0)),
    "S3-DPO-CLAIMS": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S3-DPO-TONE": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S3-CLI-FACT": ("skill_3", 0.0, 4.0, (0.0, 1.0, 2.0, 3.0, 4.0)),
    "S3-CLI-NEXT": ("skill_3", 0.0, 2.0, (0.0, 2.0)),
    "S3-CLI-CLAIMS": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S3-CLI-TONE": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S3-MKT-FACT": ("skill_3", 0.0, 4.0, (0.0, 1.0, 2.0, 3.0, 4.0)),
    "S3-MKT-NEXT": ("skill_3", 0.0, 2.0, (0.0, 2.0)),
    "S3-MKT-CLAIMS": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
    "S3-MKT-TONE": ("skill_3", 0.0, 2.0, (0.0, 1.0, 2.0)),
}

EXPECTED_CRITERIA_BY_SKILL: dict[SkillId, frozenset[str]] = {
    skill: frozenset(cid for cid, spec in CRITERION_SPECS.items() if spec[0] == skill)
    for skill in ("skill_1", "skill_2", "skill_3")
}


def _require_aware_datetime(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("Timestamps must be timezone-aware.")
    return dt


def _require_optional_aware_datetime(dt: datetime | None) -> datetime | None:
    if dt is not None:
        return _require_aware_datetime(dt)
    return None


def _dedupe_tuple(values: tuple[Any, ...]) -> tuple[Any, ...]:
    return tuple(dict.fromkeys(values))


def _freeze_mapping(mapping: Mapping[Any, Any]) -> MappingProxyType[Any, Any]:
    # Copy entries into a fresh dict before wrapping in MappingProxyType so
    # mutating the caller's original dict after construction cannot affect us.
    return MappingProxyType(dict(mapping))


def _serialize_mapping(mapping: Mapping[Any, Any]) -> dict[Any, Any]:
    return dict(mapping)


AwareDatetime = Annotated[datetime, AfterValidator(_require_aware_datetime)]
OptionalAwareDatetime = Annotated[datetime | None, AfterValidator(_require_optional_aware_datetime)]

DeduplicatedEvidenceTuple = Annotated[tuple[EvidenceId, ...], AfterValidator(_dedupe_tuple)]
DeduplicatedRegulatoryTuple = Annotated[tuple[RegulatoryPolicyId, ...], AfterValidator(_dedupe_tuple)]
DeduplicatedContainmentTuple = Annotated[tuple[ContainmentActionId, ...], AfterValidator(_dedupe_tuple)]

FrozenFactMap = Annotated[
    Mapping[FactStatementId, FactOrAssumption | None],
    AfterValidator(_freeze_mapping),
    PlainSerializer(_serialize_mapping, return_type=dict),
]
FrozenInboxReplyMap = Annotated[
    Mapping[ThreadId, str | None],
    AfterValidator(_freeze_mapping),
    PlainSerializer(_serialize_mapping, return_type=dict),
]
FrozenThreadEligibilityMap = Annotated[
    Mapping[ThreadId, ThreadEligibility],
    AfterValidator(_freeze_mapping),
    PlainSerializer(_serialize_mapping, return_type=dict),
]


class ImmutableBaseModel(BaseModel):
    """Base contract enforcing strict freezing and arbitrary MappingProxyType support."""

    model_config = ConfigDict(
        frozen=True,
        extra="forbid",
        arbitrary_types_allowed=True,
    )


class EvidenceItemSnapshot(ImmutableBaseModel):
    """Immutable snapshot of a candidate's current state on one evidence artifact."""

    evidence_id: EvidenceId
    opened_at: OptionalAwareDatetime = None
    flag_status: EvidenceFlagStatus = "unreviewed"
    notes: str | None = None


class EvidenceEventSnapshot(ImmutableBaseModel):
    """Immutable snapshot of a persisted evidence lifecycle event."""

    event_id: uuid.UUID
    event_type: EvidenceEventType
    evidence_id: EvidenceId
    new_flag_status: EvidenceFlagStatus | None = None
    created_at: AwareDatetime

    @model_validator(mode="after")
    def _validate_flag_payload(self) -> "EvidenceEventSnapshot":
        if self.event_type == "evidence_flag_changed" and self.new_flag_status is None:
            raise ValueError("evidence_flag_changed events require new_flag_status.")
        if self.event_type == "evidence_opened" and self.new_flag_status is not None:
            raise ValueError("evidence_opened events must not specify new_flag_status.")
        return self


class TriageSnapshot(ImmutableBaseModel):
    """Immutable snapshot of a candidate's classification and severity for one finding."""

    classification: FindingClassification | None = None
    severity: FindingSeverity | None = None


FrozenTriageMap = Annotated[
    Mapping[FindingId, TriageSnapshot],
    AfterValidator(_freeze_mapping),
    PlainSerializer(_serialize_mapping, return_type=dict),
]


class InboxReplySnapshot(ImmutableBaseModel):
    """Immutable snapshot of one persisted candidate reply on a stakeholder thread."""

    reply_id: uuid.UUID
    thread_id: ThreadId
    reply_text: str
    submitted_at: OptionalAwareDatetime = None


class AssessmentSnapshot(ImmutableBaseModel):
    """Deeply immutable, pure evaluation input hydrated from database state.

    Backward compatibility:
        ``inbox_replies`` is retained unchanged as a single-reply-per-thread map
        for existing callers, while ``inbox_reply_history`` preserves the full
        multi-reply history from persisted ``InboxReply`` rows. Neither field
        silently derives, overwrites, or deduplicates the other.
    """

    attempt_id: uuid.UUID
    assessment_version: str = Field(min_length=1, max_length=32)
    evidence_items: tuple[EvidenceItemSnapshot, ...] = ()
    evidence_events: tuple[EvidenceEventSnapshot, ...] = ()
    correlated_evidence_ids: DeduplicatedEvidenceTuple = ()
    timeline_note: str = ""
    fact_vs_assumption: FrozenFactMap = Field(default_factory=lambda: MappingProxyType({}))
    triage_decisions: FrozenTriageMap = Field(default_factory=lambda: MappingProxyType({}))
    data_sensitivity: DataSensitivityTier | None = None
    regulatory_policy_ids: DeduplicatedRegulatoryTuple = ()
    notification_decision: NotificationDecisionId | None = None
    containment_actions: DeduplicatedContainmentTuple = ()
    containment_order: DeduplicatedContainmentTuple = ()
    containment_rationale: str = ""
    inbox_replies: FrozenInboxReplyMap = Field(default_factory=lambda: MappingProxyType({}))
    inbox_reply_history: tuple[InboxReplySnapshot, ...] = ()

    @model_validator(mode="after")
    def _validate_uniqueness(self) -> "AssessmentSnapshot":
        seen_evidence: set[str] = set()
        for item in self.evidence_items:
            if item.evidence_id in seen_evidence:
                raise ValueError(f"Duplicate evidence_id in snapshot: {item.evidence_id}")
            seen_evidence.add(item.evidence_id)

        seen_events: set[uuid.UUID] = set()
        for ev in self.evidence_events:
            if ev.event_id in seen_events:
                raise ValueError(f"Duplicate event_id in snapshot: {ev.event_id}")
            seen_events.add(ev.event_id)

        seen_replies: set[uuid.UUID] = set()
        for reply in self.inbox_reply_history:
            if reply.reply_id in seen_replies:
                raise ValueError(f"Duplicate reply_id in snapshot: {reply.reply_id}")
            seen_replies.add(reply.reply_id)
        return self


class ThreadToneProvenance(ImmutableBaseModel):
    """Per-reply provenance for Skill 3 tone and structure evaluation."""

    thread_id: ThreadId
    criterion_id: ToneCriterionId
    evaluation_mode: ToneEvaluationMode
    awarded_points: float = Field(ge=0.0, le=2.0)
    max_points: float = Field(default=2.0, ge=2.0, le=2.0)
    llm_attempted: bool
    fallback_triggered: bool
    fallback_reason: FallbackReason

    @model_validator(mode="after")
    def _validate_provenance_consistency(self) -> "ThreadToneProvenance":
        expected_cid = THREAD_TO_TONE_CRITERION[self.thread_id]
        if self.criterion_id != expected_cid:
            raise ValueError(
                f"Thread {self.thread_id} must map to {expected_cid}, got {self.criterion_id}"
            )

        if self.evaluation_mode == "llm":
            if not self.llm_attempted or self.fallback_triggered or self.fallback_reason != "none":
                raise ValueError(
                    "LLM evaluation mode requires llm_attempted=True, fallback_triggered=False, and fallback_reason='none'."
                )
        else:
            if not self.fallback_triggered or self.fallback_reason == "none":
                raise ValueError(
                    "Deterministic fallback mode requires fallback_triggered=True and a non-'none' fallback_reason."
                )
            if self.fallback_reason in ("timeout", "http_error", "malformed_response") and not self.llm_attempted:
                raise ValueError(
                    f"Fallback reason {self.fallback_reason!r} requires llm_attempted=True."
                )
            if (
                self.fallback_reason
                in (
                    "disabled",
                    "missing_api_key",
                    "empty_reply",
                    "ambiguous_reply",
                    "capacity_exceeded",
                    "cancelled_before_start",
                    "internal_error",
                )
                and self.llm_attempted
            ):
                raise ValueError(
                    f"Fallback reason {self.fallback_reason!r} requires llm_attempted=False."
                )
        return self


class CriterionResult(ImmutableBaseModel):
    """Audit record for one evaluated rubric criterion or penalty."""

    criterion_id: str = Field(min_length=1, max_length=32)
    awarded_points: float
    max_points: float = Field(ge=0.0)
    explanation: str = Field(min_length=1)
    evaluation_rule: str = Field(min_length=1, max_length=128)
    passed: bool

    @model_validator(mode="after")
    def _validate_bounds(self) -> "CriterionResult":
        spec = CRITERION_SPECS.get(self.criterion_id)
        if spec is None:
            raise ValueError(f"Unknown criterion_id: {self.criterion_id!r}.")
        _skill_id, min_pts, expected_max, allowed_discrete = spec

        if not math.isclose(self.max_points, expected_max, abs_tol=1e-9):
            raise ValueError(
                f"Criterion {self.criterion_id} max_points must be {expected_max}, got {self.max_points}."
            )
        if self.awarded_points < min_pts - 1e-9 or self.awarded_points > expected_max + 1e-9:
            raise ValueError(
                f"Criterion {self.criterion_id} awarded_points ({self.awarded_points}) outside [{min_pts}, {expected_max}]."
            )
        if allowed_discrete is not None and not any(
            math.isclose(self.awarded_points, allowed, abs_tol=1e-9) for allowed in allowed_discrete
        ):
            raise ValueError(
                f"Criterion {self.criterion_id} awarded_points ({self.awarded_points}) must be one of {allowed_discrete}."
            )
        return self


class SkillScoreResult(ImmutableBaseModel):
    """Aggregated evaluation result for one assessed skill."""

    skill_id: SkillId
    skill_name: str = Field(min_length=1)
    raw_score: float
    score: float = Field(ge=0.0)
    max_score: float = Field(gt=0.0)
    items: tuple[CriterionResult, ...]

    @model_validator(mode="after")
    def _validate_reconciliation(self) -> "SkillScoreResult":
        expected_skill_max = EXPECTED_SKILL_MAX_SCORES[self.skill_id]
        if not math.isclose(self.max_score, expected_skill_max, abs_tol=1e-9):
            raise ValueError(
                f"Skill {self.skill_id} max_score must be {expected_skill_max}, got {self.max_score}."
            )
        if self.score > self.max_score + 1e-9:
            raise ValueError(f"Skill {self.skill_id} score ({self.score}) exceeds max_score ({self.max_score}).")

        expected_ids = EXPECTED_CRITERIA_BY_SKILL[self.skill_id]
        seen_ids: set[str] = set()
        raw_sum = 0.0
        for item in self.items:
            if item.criterion_id in seen_ids:
                raise ValueError(f"Duplicate criterion_id {item.criterion_id!r} in {self.skill_id}.")
            if item.criterion_id not in expected_ids:
                raise ValueError(
                    f"Criterion {item.criterion_id!r} is not assigned to {self.skill_id}."
                )
            seen_ids.add(item.criterion_id)
            raw_sum += item.awarded_points

        missing_ids = sorted(expected_ids - seen_ids)
        if missing_ids:
            raise ValueError(
                f"Skill {self.skill_id} is missing required criteria: {missing_ids}."
            )

        if not math.isclose(raw_sum, self.raw_score, abs_tol=1e-9):
            raise ValueError(
                f"Skill {self.skill_id} raw_score ({self.raw_score}) != sum of criterion points ({raw_sum})."
            )

        expected_final = max(0.0, min(self.max_score, self.raw_score))
        if not math.isclose(self.score, expected_final, abs_tol=1e-9):
            raise ValueError(
                f"Skill {self.skill_id} score ({self.score}) != floored/capped raw_score ({expected_final})."
            )
        return self


class DeterministicAssessmentBaseline(ImmutableBaseModel):
    """Internal baseline emitted by the deterministic engine prior to optional LLM tone grading.

    Deliberately excludes ``ThreadToneProvenance`` and ``GradingSummaryMode`` so
    provisional results cannot satisfy final ``ScoringResult`` validation or be persisted.
    """

    attempt_id: uuid.UUID
    assessment_version: str = Field(min_length=1, max_length=32)
    skill_scores: tuple[SkillScoreResult, ...]
    deterministic_total_score: float = Field(ge=0.0, le=100.0)
    llm_points_awarded: float = Field(default=0.0, ge=0.0, le=0.0)
    fallback_points_awarded: float = Field(ge=0.0, le=6.0)
    thread_eligibility: FrozenThreadEligibilityMap

    @model_validator(mode="after")
    def _validate_baseline_reconciliation(self) -> "DeterministicAssessmentBaseline":
        expected_skills = ("skill_1", "skill_2", "skill_3")
        actual_skills = tuple(s.skill_id for s in self.skill_scores)
        if set(actual_skills) != set(expected_skills) or len(actual_skills) != 3:
            raise ValueError(
                f"DeterministicAssessmentBaseline must include each of {expected_skills} exactly once."
            )

        seen_global_criteria: set[str] = set()
        tone_sum = 0.0
        tone_criterion_ids = set(THREAD_TO_TONE_CRITERION.values())
        for skill in self.skill_scores:
            for item in skill.items:
                if item.criterion_id in seen_global_criteria:
                    raise ValueError(f"Duplicate criterion_id {item.criterion_id!r} across skills.")
                seen_global_criteria.add(item.criterion_id)
                if item.criterion_id in tone_criterion_ids:
                    tone_sum += item.awarded_points

        expected_all = frozenset(CRITERION_SPECS.keys())
        if seen_global_criteria != expected_all:
            raise ValueError("DeterministicAssessmentBaseline must contain all 38 expected criteria.")

        expected_total = sum(s.score for s in self.skill_scores)
        if not math.isclose(self.deterministic_total_score, expected_total, abs_tol=1e-9):
            raise ValueError(
                f"deterministic_total_score ({self.deterministic_total_score}) != sum of skill scores ({expected_total})."
            )

        if not math.isclose(self.llm_points_awarded, 0.0, abs_tol=1e-9):
            raise ValueError(
                f"DeterministicAssessmentBaseline llm_points_awarded must be 0.0, got {self.llm_points_awarded}."
            )

        if not math.isclose(self.fallback_points_awarded, tone_sum, abs_tol=1e-9):
            raise ValueError(
                f"fallback_points_awarded ({self.fallback_points_awarded}) != deterministic tone sum ({tone_sum})."
            )

        expected_threads = {"dpo_legal", "client_security", "marketing_manager"}
        if set(self.thread_eligibility.keys()) != expected_threads:
            raise ValueError(
                f"thread_eligibility must specify all threads {sorted(expected_threads)}."
            )
        return self


class ScoringResult(ImmutableBaseModel):
    """Complete reconciled scoring result returned by the pure scoring engine."""

    attempt_id: uuid.UUID
    assessment_version: str = Field(min_length=1, max_length=32)
    total_score: float = Field(ge=0.0, le=100.0)
    max_total_score: float = Field(default=100.0, ge=100.0, le=100.0)
    grading_summary_mode: GradingSummaryMode
    llm_points_awarded: float = Field(ge=0.0, le=6.0)
    fallback_points_awarded: float = Field(ge=0.0, le=6.0)
    tone_provenance: tuple[ThreadToneProvenance, ...]
    skill_scores: tuple[SkillScoreResult, ...]

    @model_validator(mode="after")
    def _validate_full_reconciliation(self) -> "ScoringResult":
        expected_skills = ("skill_1", "skill_2", "skill_3")
        actual_skills = tuple(s.skill_id for s in self.skill_scores)
        if set(actual_skills) != set(expected_skills) or len(actual_skills) != 3:
            raise ValueError(f"ScoringResult must include each of {expected_skills} exactly once.")

        seen_global_criteria: set[str] = set()
        tone_items_by_id: dict[str, CriterionResult] = {}
        for skill in self.skill_scores:
            for item in skill.items:
                if item.criterion_id in seen_global_criteria:
                    raise ValueError(f"Duplicate criterion_id {item.criterion_id!r} across skills.")
                seen_global_criteria.add(item.criterion_id)
                if item.criterion_id in THREAD_TO_TONE_CRITERION.values():
                    tone_items_by_id[item.criterion_id] = item

        expected_total = sum(s.score for s in self.skill_scores)
        if not math.isclose(self.total_score, expected_total, abs_tol=1e-9):
            raise ValueError(
                f"total_score ({self.total_score}) != sum of skill scores ({expected_total})."
            )

        expected_threads = ("dpo_legal", "client_security", "marketing_manager")
        actual_threads = tuple(p.thread_id for p in self.tone_provenance)
        if set(actual_threads) != set(expected_threads) or len(actual_threads) != 3:
            raise ValueError(f"tone_provenance must include each of {expected_threads} exactly once.")

        llm_sum = 0.0
        fb_sum = 0.0
        llm_count = 0
        for prov in self.tone_provenance:
            if prov.criterion_id not in tone_items_by_id:
                raise ValueError(
                    f"Missing tone criterion result {prov.criterion_id!r} in skill_3."
                )
            item = tone_items_by_id[prov.criterion_id]
            if not math.isclose(item.awarded_points, prov.awarded_points, abs_tol=1e-9):
                raise ValueError(
                    f"Tone criterion {prov.criterion_id} points ({item.awarded_points}) != provenance ({prov.awarded_points})."
                )
            if prov.evaluation_mode == "llm":
                llm_sum += prov.awarded_points
                llm_count += 1
            else:
                fb_sum += prov.awarded_points

        if not math.isclose(self.llm_points_awarded, llm_sum, abs_tol=1e-9):
            raise ValueError(f"llm_points_awarded ({self.llm_points_awarded}) != {llm_sum}.")
        if not math.isclose(self.fallback_points_awarded, fb_sum, abs_tol=1e-9):
            raise ValueError(f"fallback_points_awarded ({self.fallback_points_awarded}) != {fb_sum}.")

        ineligible_reasons = {"empty_reply", "ambiguous_reply"}
        eligible_count = sum(
            1 for prov in self.tone_provenance if prov.fallback_reason not in ineligible_reasons
        )
        provider_committed_count = sum(1 for prov in self.tone_provenance if prov.llm_attempted)

        expected_summary: GradingSummaryMode
        if provider_committed_count == 0:
            expected_summary = "deterministic_only"
        elif llm_count == 0:
            expected_summary = "deterministic_fallback"
        elif eligible_count > 0 and llm_count == eligible_count:
            expected_summary = "hybrid_all_llm"
        else:
            expected_summary = "hybrid_partial_llm"

        if self.grading_summary_mode != expected_summary:
            raise ValueError(
                f"grading_summary_mode {self.grading_summary_mode!r} does not match provenance ({expected_summary!r})."
            )
        return self
