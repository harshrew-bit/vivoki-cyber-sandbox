"""Strict Pydantic v2 schemas for candidate-safe scenario, evidence, and inbox data."""

from pydantic import BaseModel, ConfigDict, Field

from app.services.scoring.contracts import (
    ContainmentActionId,
    DataSensitivityTier,
    EvidenceId,
    FactStatementId,
    FindingClassification,
    FindingId,
    FindingSeverity,
    NotificationDecisionId,
    RegulatoryPolicyId,
    SkillId,
    ThreadId,
)


class CandidateOrganizationSchema(BaseModel):
    """Candidate-visible organization profile."""

    model_config = ConfigDict(extra="forbid")

    name: str
    eu_subsidiary: str
    us_office: str
    cloud_account_id: str
    primary_region: str
    dr_region: str
    business_description: str


class CandidateIncidentSchema(BaseModel):
    """Candidate-visible incident summary and investigation instructions."""

    model_config = ConfigDict(extra="forbid")

    incident_id: str
    siem_correlation_id: str
    initial_detection_time: str
    candidate_role: str
    summary: str
    instructions: list[str]


class CandidateSkillOverviewSchema(BaseModel):
    """High-level skill domain metadata without scoring rules or criteria."""

    model_config = ConfigDict(extra="forbid")

    id: SkillId
    name: str
    max_points: int


class CandidateEvidenceItemSchema(BaseModel):
    """Candidate-visible evidence metadata and Markdown artifact content."""

    model_config = ConfigDict(extra="forbid")

    id: EvidenceId
    title: str
    source_system: str
    timestamp_utc: str
    content_markdown: str


class CandidateFVAStatementSchema(BaseModel):
    """Candidate-visible Fact-vs-Assumption statement prompt."""

    model_config = ConfigDict(extra="forbid")

    id: FactStatementId
    statement: str


class CandidateTriageFindingSchema(BaseModel):
    """Candidate-visible alert/finding metadata for triage."""

    model_config = ConfigDict(extra="forbid")

    id: FindingId
    title: str
    description: str
    related_evidence: list[EvidenceId]


class CandidateRegulatoryOptionSchema(BaseModel):
    """Candidate-visible regulatory/policy choice."""

    model_config = ConfigDict(extra="forbid")

    id: RegulatoryPolicyId
    label: str


class CandidateNotificationOptionSchema(BaseModel):
    """Candidate-visible notification/escalation choice."""

    model_config = ConfigDict(extra="forbid")

    id: NotificationDecisionId
    label: str


class CandidateContainmentOptionSchema(BaseModel):
    """Candidate-visible containment action choice."""

    model_config = ConfigDict(extra="forbid")

    id: ContainmentActionId
    label: str


class CandidateInboxThreadSchema(BaseModel):
    """Candidate-safe stakeholder message (strictly excludes assessment_expectations)."""

    model_config = ConfigDict(extra="forbid")

    thread_id: ThreadId
    incident_id: str
    stakeholder_name: str
    stakeholder_role: str
    stakeholder_email: str
    organization: str
    subject: str
    timestamp_utc: str
    urgency: str
    message_body: str


class CandidateScenarioResponse(BaseModel):
    """Complete candidate-safe static assessment package served by GET /api/scenario."""

    model_config = ConfigDict(extra="forbid")

    assessment_id: str
    version: str
    title: str
    organization: CandidateOrganizationSchema
    incident: CandidateIncidentSchema
    total_points: int = Field(ge=100, le=100)
    skills: list[CandidateSkillOverviewSchema]
    evidence: list[CandidateEvidenceItemSchema]
    fact_vs_assumption_statements: list[CandidateFVAStatementSchema]
    triage_findings: list[CandidateTriageFindingSchema]
    classification_options: list[FindingClassification]
    severity_options: list[FindingSeverity]
    data_sensitivity_options: list[DataSensitivityTier]
    regulatory_policy_options: list[CandidateRegulatoryOptionSchema]
    notification_decision_options: list[CandidateNotificationOptionSchema]
    containment_action_options: list[CandidateContainmentOptionSchema]
    inbox_threads: list[CandidateInboxThreadSchema]
