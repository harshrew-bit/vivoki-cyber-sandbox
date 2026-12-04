"""Attempt model storing assessment sessions and lifecycle status.

Security & Integrity Note:
    The ORM validator and ``before_update`` / ``before_delete`` listeners below
    enforce submitted-attempt immutability for ordinary ORM operations. Direct
    SQL statements can bypass ORM listeners, so API/service-layer mutation
    checks must also verify ``attempt.status != 'submitted'`` before modifying
    an attempt or its child records. Administrative database cascade deletion
    remains intact via ``ON DELETE CASCADE`` foreign keys.
"""

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, event, inspect
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow

if TYPE_CHECKING:
    from app.models.event import Event
    from app.models.evidence import EvidenceItem
    from app.models.inbox import InboxThread
    from app.models.score import AssessmentResult, SkillScore, ToneGradingProvenance
    from app.models.submission import AssessmentSubmission
    from app.models.triage import TriageDecision

VALID_ATTEMPT_STATUSES: tuple[str, ...] = ("in_progress", "submitted")


class Attempt(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Represents a single candidate assessment attempt."""

    __tablename__ = "attempts"
    __table_args__ = (
        CheckConstraint(
            "status IN ('in_progress', 'submitted')",
            name="attempt_status_valid",
        ),
        CheckConstraint(
            "(status != 'submitted') OR (submitted_at IS NOT NULL)",
            name="submitted_requires_timestamp",
        ),
        CheckConstraint(
            "revision >= 1",
            name="revision_positive",
        ),
        Index("ix_attempts_status_created_at", "status", "created_at"),
    )

    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="in_progress",
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    assessment_version: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="1.0.0",
    )
    revision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
    )

    evidence_items: Mapped[list["EvidenceItem"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    # Delegate deletion of append-only Event rows strictly to DB ON DELETE CASCADE
    # so ORM deletions of in-progress attempts do not trigger Event.before_delete.
    events: Mapped[list["Event"]] = relationship(
        back_populates="attempt",
        cascade="save-update, merge",
        passive_deletes="all",
        order_by="Event.created_at",
    )
    triage_decisions: Mapped[list["TriageDecision"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    inbox_threads: Mapped[list["InboxThread"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    skill_scores: Mapped[list["SkillScore"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    submission: Mapped["AssessmentSubmission | None"] = relationship(
        back_populates="attempt",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    result: Mapped["AssessmentResult | None"] = relationship(
        back_populates="attempt",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    tone_provenance: Mapped[list["ToneGradingProvenance"]] = relationship(
        back_populates="attempt",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @validates("status")
    def _validate_status(self, _key: str, value: str) -> str:
        if value not in VALID_ATTEMPT_STATUSES:
            raise ValueError(f"Invalid attempt status: {value!r}")
        if self.status == "submitted" and value != "submitted":
            raise ValueError("Submitted attempts are immutable and cannot revert to in_progress.")
        return value


@event.listens_for(Attempt, "before_update")
def _prevent_submitted_attempt_mutation(_mapper: Any, _connection: Any, target: Attempt) -> None:
    """Block field updates on already-submitted attempts while allowing in_progress -> submitted."""
    status_history = inspect(target).attrs.status.history
    was_already_submitted = (
        "submitted" in status_history.deleted
        or (target.status == "submitted" and not status_history.has_changes())
    )
    if was_already_submitted:
        raise ValueError("Submitted attempts are immutable and cannot be modified.")


@event.listens_for(Attempt, "before_delete")
def _prevent_submitted_attempt_deletion(_mapper: Any, _connection: Any, target: Attempt) -> None:
    """Block ordinary ORM deletion of submitted attempts."""
    status_history = inspect(target).attrs.status.history
    if target.status == "submitted" or "submitted" in status_history.deleted:
        raise ValueError("Submitted attempts cannot be deleted via ORM operations.")
