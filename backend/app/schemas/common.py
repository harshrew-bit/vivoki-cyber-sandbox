"""Shared Pydantic v2 schemas and domain value literals."""

from datetime import datetime
from typing import Literal
import uuid

from pydantic import BaseModel, ConfigDict

AttemptStatus = Literal["in_progress", "submitted"]
EvidenceFlagStatus = Literal["unreviewed", "flagged_critical", "marked_noise"]
FindingClassification = Literal["True Positive", "False Positive"]
FindingSeverity = Literal["Critical", "High", "Medium", "Low", "Informational"]
InboxThreadStatus = Literal["unread", "open", "replied"]
SkillId = Literal["skill_1", "skill_2", "skill_3"]


class ORMBaseSchema(BaseModel):
    """Base schema configured for SQLAlchemy 2.0 ORM attribute serialization."""

    model_config = ConfigDict(from_attributes=True)


class AttemptRead(ORMBaseSchema):
    """Foundational read schema for an assessment attempt."""

    id: uuid.UUID
    status: AttemptStatus
    started_at: datetime
    submitted_at: datetime | None
    assessment_version: str
    created_at: datetime
    updated_at: datetime
