"""EvidenceItem model tracking candidate interactions with evidence artifacts."""

from datetime import datetime
from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    assert_attempt_mutable_via_connection,
)

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_EVIDENCE_IDS: tuple[str, ...] = tuple(f"E{i}" for i in range(1, 11))
VALID_FLAG_STATUSES: tuple[str, ...] = ("unreviewed", "flagged_critical", "marked_noise")


class EvidenceItem(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Stores candidate interaction state and notes for an evidence artifact within an attempt.

    `flag_status` is the single source of truth for candidate flagging state.
    """

    __tablename__ = "evidence_items"
    __table_args__ = (
        UniqueConstraint("attempt_id", "evidence_id", name="uq_evidence_items_attempt_evidence"),
        CheckConstraint(
            "evidence_id IN ('E1','E2','E3','E4','E5','E6','E7','E8','E9','E10')",
            name="evidence_id_valid",
        ),
        CheckConstraint(
            "flag_status IN ('unreviewed', 'flagged_critical', 'marked_noise')",
            name="flag_status_valid",
        ),
        Index("ix_evidence_items_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    evidence_id: Mapped[str] = mapped_column(String(16), nullable=False)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    flag_status: Mapped[str] = mapped_column(String(32), nullable=False, default="unreviewed")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    attempt: Mapped["Attempt"] = relationship(back_populates="evidence_items")

    @validates("evidence_id")
    def _validate_evidence_id(self, _key: str, value: str) -> str:
        if value not in VALID_EVIDENCE_IDS:
            raise ValueError(f"Invalid evidence_id: {value!r}")
        return value

    @validates("flag_status")
    def _validate_flag_status(self, _key: str, value: str) -> str:
        if value not in VALID_FLAG_STATUSES:
            raise ValueError(f"Invalid flag_status: {value!r}")
        return value


@event.listens_for(EvidenceItem, "before_insert")
@event.listens_for(EvidenceItem, "before_update")
@event.listens_for(EvidenceItem, "before_delete")
def _protect_submitted_attempt_evidence(
    _mapper: Any,
    connection: Any,
    target: EvidenceItem,
) -> None:
    assert_attempt_mutable_via_connection(connection, target.attempt_id)
