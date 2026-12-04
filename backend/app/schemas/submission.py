"""Pydantic v2 schemas for assessment submission payloads and scored results."""

from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import AttemptStatus
from app.services.scoring.contracts import (
    ContainmentActionId,
    DataSensitivityTier,
    EvidenceId,
    FactOrAssumption,
    FactStatementId,
    FallbackReason,
    GradingSummaryMode,
    NotificationDecisionId,
    RegulatoryPolicyId,
    SkillId,
    ThreadId,
    ToneCriterionId,
    ToneEvaluationMode,
)


class AssessmentSubmissionPayload(BaseModel):
    """Complete 9-field candidate workspace submission payload (no partial merges)."""

    model_config = ConfigDict(extra="forbid")

    correlated_evidence_ids: list[EvidenceId]
    timeline_note: str
    fact_vs_assumption: dict[FactStatementId, FactOrAssumption | None]
    data_sensitivity: DataSensitivityTier | None
    regulatory_policy_ids: list[RegulatoryPolicyId]
    notification_decision: NotificationDecisionId | None
    containment_actions: list[ContainmentActionId]
    containment_order: list[ContainmentActionId]
    containment_rationale: str


class SubmitAttemptRequest(BaseModel):
    """Request contract for final assessment attempt submission."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    submission: AssessmentSubmissionPayload | None = None


class ScoreItemResponse(BaseModel):
    """Candidate-facing criterion score breakdown without internal answer-key secrets."""

    model_config = ConfigDict(extra="forbid")

    criterion_id: str
    awarded_points: float
    max_points: float
    passed: bool
    explanation: str
    evaluation_rule: str


class SkillScoreResponse(BaseModel):
    """Candidate-facing skill score summary."""

    model_config = ConfigDict(extra="forbid")

    skill_id: SkillId
    skill_name: str
    raw_score: float
    score: float
    max_score: float
    items: list[ScoreItemResponse]


class ToneProvenanceResponse(BaseModel):
    """Candidate-facing per-thread Skill 3 tone evaluation provenance."""

    model_config = ConfigDict(extra="forbid")

    thread_id: ThreadId
    criterion_id: ToneCriterionId
    evaluation_mode: ToneEvaluationMode
    awarded_points: float
    max_points: float
    llm_attempted: bool
    fallback_triggered: bool
    fallback_reason: FallbackReason


class SubmitAttemptResponse(BaseModel):
    """Persisted final assessment result returned upon successful submission."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    status: AttemptStatus
    revision: int
    submitted_at: datetime
    scored_at: datetime
    assessment_version: str
    total_score: float
    max_total_score: float
    grading_summary_mode: GradingSummaryMode
    llm_points_awarded: float
    fallback_points_awarded: float
    skill_scores: list[SkillScoreResponse]
    tone_provenance: list[ToneProvenanceResponse]


class ErrorResponse(BaseModel):
    """Structured API error response contract."""

    model_config = ConfigDict(extra="forbid")

    code: str
    message: str
    details: dict[str, object] = Field(default_factory=dict)
