"""Strict Pydantic v2 schemas for attempt creation and full workspace hydration."""

from datetime import datetime
import uuid

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import (
    AttemptStatus,
    EvidenceFlagStatus,
    FindingClassification,
    FindingSeverity,
    InboxThreadStatus,
)
from app.schemas.submission import AssessmentSubmissionPayload, SubmitAttemptResponse
from app.services.scoring.contracts import EvidenceId, FindingId, ThreadId


class HydratedEvidenceItemSchema(BaseModel):
    """Persisted candidate state for one opened or annotated evidence item."""

    model_config = ConfigDict(extra="forbid")

    evidence_id: EvidenceId
    opened_at: datetime | None
    flag_status: EvidenceFlagStatus
    notes: str | None
    updated_at: datetime


class HydratedTriageDecisionSchema(BaseModel):
    """Persisted candidate triage decision for one finding."""

    model_config = ConfigDict(extra="forbid")

    finding_id: FindingId
    classification: FindingClassification | None
    severity: FindingSeverity | None
    notes: str | None
    updated_at: datetime


class HydratedInboxReplySchema(BaseModel):
    """Persisted candidate reply inside a stakeholder thread."""

    model_config = ConfigDict(extra="forbid")

    reply_id: uuid.UUID
    thread_id: ThreadId
    reply_text: str
    submitted_at: datetime | None


class HydratedInboxThreadSchema(BaseModel):
    """Persisted stakeholder thread status and chronological reply history."""

    model_config = ConfigDict(extra="forbid")

    thread_id: ThreadId
    stakeholder_role: str
    subject: str
    status: InboxThreadStatus
    replies: list[HydratedInboxReplySchema]


class AttemptHydrationResponse(BaseModel):
    """Complete candidate-facing attempt state for both in-progress and submitted attempts."""

    model_config = ConfigDict(extra="forbid")

    attempt_id: uuid.UUID
    status: AttemptStatus
    revision: int = Field(ge=1)
    started_at: datetime
    submitted_at: datetime | None
    assessment_version: str
    evidence_items: list[HydratedEvidenceItemSchema]
    triage_decisions: list[HydratedTriageDecisionSchema]
    inbox_threads: list[HydratedInboxThreadSchema]
    submission: AssessmentSubmissionPayload
    submission_updated_at: datetime | None
    result: SubmitAttemptResponse | None = None
