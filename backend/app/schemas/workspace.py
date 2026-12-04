"""Pydantic v2 request and response schemas for CloudVault workspace endpoints."""

from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import (
    EvidenceFlagStatus,
    FindingClassification,
    FindingSeverity,
    InboxThreadStatus,
)
from app.schemas.submission import AssessmentSubmissionPayload
from app.services.scoring.contracts import (
    ContainmentActionId,
    DataSensitivityTier,
    EvidenceId,
    FactOrAssumption,
    FactStatementId,
    FindingId,
    NotificationDecisionId,
    RegulatoryPolicyId,
    ThreadId,
)


class OpenEvidenceRequest(BaseModel):
    """Request body for recording that a candidate opened an evidence artifact."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    opened_at: datetime | None = None


class SetEvidenceFlagRequest(BaseModel):
    """Request body for updating an evidence artifact's flag status."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    flag_status: EvidenceFlagStatus


class UpdateEvidenceNotesRequest(BaseModel):
    """Request body for updating analyst notes on an evidence artifact."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    notes: str | None = None


class EvidenceMutationResponse(BaseModel):
    """Response body returned after any atomic evidence workspace mutation."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    revision: int
    evidence_id: EvidenceId
    opened_at: datetime | None
    flag_status: EvidenceFlagStatus
    notes: str | None
    updated_at: datetime


class UpsertTriageDecisionRequest(BaseModel):
    """Request body for creating or updating a finding triage decision."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    classification: FindingClassification | None
    severity: FindingSeverity | None
    notes: str | None = None


class TriageMutationResponse(BaseModel):
    """Response body returned after an atomic finding triage mutation."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    revision: int
    finding_id: FindingId
    classification: FindingClassification | None
    severity: FindingSeverity | None
    notes: str | None
    updated_at: datetime


class CreateInboxReplyRequest(BaseModel):
    """Request body for submitting a candidate reply to a stakeholder inbox thread."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    reply_text: str = Field(min_length=1)
    submitted_at: datetime | None = None


class InboxReplyMutationResponse(BaseModel):
    """Response body returned after appending a candidate inbox reply."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    revision: int
    reply_id: uuid.UUID
    thread_id: ThreadId
    reply_text: str
    submitted_at: datetime


class UpdateInboxThreadStatusRequest(BaseModel):
    """Request body for updating a stakeholder thread's UI status."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    status: InboxThreadStatus


class InboxThreadMutationResponse(BaseModel):
    """Response body returned after updating an inbox thread's status."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    revision: int
    thread_id: ThreadId
    status: InboxThreadStatus


class SaveSubmissionDraftRequest(BaseModel):
    """Request body for saving a complete 9-field workspace submission draft."""

    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=1)
    submission: AssessmentSubmissionPayload


class SubmissionDraftMutationResponse(BaseModel):
    """Response body returned after saving a complete submission draft."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    revision: int
    correlated_evidence_ids: list[EvidenceId]
    timeline_note: str
    fact_vs_assumption: dict[FactStatementId, FactOrAssumption | None]
    data_sensitivity: DataSensitivityTier | None
    regulatory_policy_ids: list[RegulatoryPolicyId]
    notification_decision: NotificationDecisionId | None
    containment_actions: list[ContainmentActionId]
    containment_order: list[ContainmentActionId]
    containment_rationale: str
    updated_at: datetime
