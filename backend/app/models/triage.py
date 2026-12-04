"""TriageDecision model storing candidate classifications and severities for findings."""

from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, UniqueConstraint, Uuid, event
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    assert_attempt_mutable_via_connection,
)

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_FINDING_IDS: tuple[str, ...] = ("F1", "F2", "F3", "F4", "F5")
VALID_CLASSIFICATIONS: tuple[str, ...] = ("True Positive", "False Positive")
VALID_SEVERITIES: tuple[str, ...] = ("Critical", "High", "Medium", "Low", "Informational")


class TriageDecision(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Stores one current classification and severity decision per finding per attempt."""

    __tablename__ = "triage_decisions"
    __table_args__ = (
        UniqueConstraint("attempt_id", "finding_id", name="uq_triage_decisions_attempt_finding"),
        CheckConstraint(
            "finding_id IN ('F1','F2','F3','F4','F5')",
            name="finding_id_valid",
        ),
        CheckConstraint(
            "classification IS NULL OR classification IN ('True Positive', 'False Positive')",
            name="classification_valid",
        ),
        CheckConstraint(
            "severity IS NULL OR severity IN ('Critical', 'High', 'Medium', 'Low', 'Informational')",
            name="severity_valid",
        ),
        Index("ix_triage_decisions_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    finding_id: Mapped[str] = mapped_column(String(16), nullable=False)
    classification: Mapped[str | None] = mapped_column(String(32), nullable=True)
    severity: Mapped[str | None] = mapped_column(String(32), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    attempt: Mapped["Attempt"] = relationship(back_populates="triage_decisions")

    @validates("finding_id")
    def _validate_finding_id(self, _key: str, value: str) -> str:
        if value not in VALID_FINDING_IDS:
            raise ValueError(f"Invalid finding_id: {value!r}")
        return value

    @validates("classification")
    def _validate_classification(self, _key: str, value: str | None) -> str | None:
        if value is not None and value not in VALID_CLASSIFICATIONS:
            raise ValueError(f"Invalid classification: {value!r}")
        return value

    @validates("severity")
    def _validate_severity(self, _key: str, value: str | None) -> str | None:
        if value is not None and value not in VALID_SEVERITIES:
            raise ValueError(f"Invalid severity: {value!r}")
        return value


@event.listens_for(TriageDecision, "before_insert")
@event.listens_for(TriageDecision, "before_update")
@event.listens_for(TriageDecision, "before_delete")
def _protect_submitted_attempt_triage(
    _mapper: Any,
    connection: Any,
    target: TriageDecision,
) -> None:
    assert_attempt_mutable_via_connection(connection, target.attempt_id)
