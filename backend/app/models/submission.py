"""AssessmentSubmission model persisting candidate workspace inputs per attempt."""

from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, JSON, String, Text, UniqueConstraint, Uuid, event
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    assert_attempt_mutable_via_connection,
)
from app.services.scoring.contracts import (
    ContainmentActionId,
    DataSensitivityTier,
    EvidenceId,
    FactOrAssumption,
    FactStatementId,
    NotificationDecisionId,
    RegulatoryPolicyId,
)

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_DATA_SENSITIVITIES: tuple[str, ...] = (
    "Public",
    "Internal",
    "Confidential / Commercial",
    "Restricted / KYC-PII",
    "Restricted / PHI & Cardholder",
)
VALID_NOTIFICATION_DECISIONS: tuple[str, ...] = (
    "escalate_dpo_assess_72h",
    "escalate_dpo_auto_notify",
    "notify_clients_immediately",
    "internal_only_no_escalation",
)
_VALID_EVIDENCE_IDS: frozenset[str] = frozenset(EvidenceId.__args__)
_VALID_FACT_STATEMENTS: frozenset[str] = frozenset(FactStatementId.__args__)
_VALID_FACT_VALUES: frozenset[str] = frozenset(FactOrAssumption.__args__)
_VALID_REGULATORY_IDS: frozenset[str] = frozenset(RegulatoryPolicyId.__args__)
_VALID_CONTAINMENT_IDS: frozenset[str] = frozenset(ContainmentActionId.__args__)


class AssessmentSubmission(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Stores the candidate's structured workspace selections for one attempt.

    Maps directly to the nine candidate-input fields on ``AssessmentSnapshot``
    that are not stored in ``evidence_items``, ``events``, ``triage_decisions``,
    or ``inbox_replies``. Derived scores are strictly excluded.
    """

    __tablename__ = "assessment_submissions"
    __table_args__ = (
        UniqueConstraint("attempt_id", name="uq_assessment_submissions_attempt_id"),
        CheckConstraint(
            "data_sensitivity IS NULL OR data_sensitivity IN "
            "('Public', 'Internal', 'Confidential / Commercial', "
            "'Restricted / KYC-PII', 'Restricted / PHI & Cardholder')",
            name="data_sensitivity_valid",
        ),
        CheckConstraint(
            "notification_decision IS NULL OR notification_decision IN "
            "('escalate_dpo_assess_72h', 'escalate_dpo_auto_notify', "
            "'notify_clients_immediately', 'internal_only_no_escalation')",
            name="notification_decision_valid",
        ),
        Index("ix_assessment_submissions_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    correlated_evidence_ids: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    timeline_note: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
    )
    fact_vs_assumption: Mapped[dict[str, str | None]] = mapped_column(
        JSON,
        nullable=False,
        default=dict,
    )
    data_sensitivity: Mapped[DataSensitivityTier | None] = mapped_column(
        String(64),
        nullable=True,
    )
    regulatory_policy_ids: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    notification_decision: Mapped[NotificationDecisionId | None] = mapped_column(
        String(64),
        nullable=True,
    )
    containment_actions: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    containment_order: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    containment_rationale: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="",
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="submission")

    @validates("data_sensitivity")
    def _validate_data_sensitivity(self, _key: str, value: str | None) -> str | None:
        if value is not None and value not in VALID_DATA_SENSITIVITIES:
            raise ValueError(f"Invalid data_sensitivity: {value!r}")
        return value

    @validates("notification_decision")
    def _validate_notification_decision(self, _key: str, value: str | None) -> str | None:
        if value is not None and value not in VALID_NOTIFICATION_DECISIONS:
            raise ValueError(f"Invalid notification_decision: {value!r}")
        return value

    @validates("correlated_evidence_ids")
    def _validate_correlated_evidence_ids(self, _key: str, value: list[Any]) -> list[str]:
        if not isinstance(value, list):
            raise ValueError("correlated_evidence_ids must be a list.")
        for item in value:
            if not isinstance(item, str) or item not in _VALID_EVIDENCE_IDS:
                raise ValueError(f"Invalid correlated evidence_id: {item!r}")
        return list(value)

    @validates("fact_vs_assumption")
    def _validate_fact_vs_assumption(
        self,
        _key: str,
        value: dict[str, Any],
    ) -> dict[str, str | None]:
        if not isinstance(value, dict):
            raise ValueError("fact_vs_assumption must be a mapping.")
        for k, v in value.items():
            if not isinstance(k, str) or k not in _VALID_FACT_STATEMENTS:
                raise ValueError(f"Invalid fact_vs_assumption statement ID: {k!r}")
            if v is not None and (not isinstance(v, str) or v not in _VALID_FACT_VALUES):
                raise ValueError(f"Invalid fact_vs_assumption classification for {k}: {v!r}")
        return dict(value)

    @validates("regulatory_policy_ids")
    def _validate_regulatory_policy_ids(self, _key: str, value: list[Any]) -> list[str]:
        if not isinstance(value, list):
            raise ValueError("regulatory_policy_ids must be a list.")
        for item in value:
            if not isinstance(item, str) or item not in _VALID_REGULATORY_IDS:
                raise ValueError(f"Invalid regulatory_policy_id: {item!r}")
        return list(value)

    @validates("containment_actions", "containment_order")
    def _validate_containment_list(self, key: str, value: list[Any]) -> list[str]:
        if not isinstance(value, list):
            raise ValueError(f"{key} must be a list.")
        for item in value:
            if not isinstance(item, str) or item not in _VALID_CONTAINMENT_IDS:
                raise ValueError(f"Invalid containment action ID in {key}: {item!r}")
        return list(value)


@event.listens_for(AssessmentSubmission, "before_insert")
@event.listens_for(AssessmentSubmission, "before_update")
@event.listens_for(AssessmentSubmission, "before_delete")
def _protect_submitted_attempt_submission(
    _mapper: Any,
    connection: Any,
    target: AssessmentSubmission,
) -> None:
    assert_attempt_mutable_via_connection(connection, target.attempt_id)
