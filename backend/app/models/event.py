"""Append-only candidate action log model.

Security & Integrity Note:
    The ``before_update`` and ``before_delete`` listeners below provide ORM-level
    append-only protection against ordinary application updates and deletions.
    Bulk SQL operations (e.g., ``DELETE``/``UPDATE`` statements executed outside
    the ORM unit of work) and direct database access can bypass ORM listeners.
    This implementation is not cryptographic or tamper-proof audit storage.
"""

from datetime import datetime
from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import DateTime, ForeignKey, Index, JSON, String, Uuid, event
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import (
    Base,
    UUIDPrimaryKeyMixin,
    assert_attempt_mutable_via_connection,
    utcnow,
)

if TYPE_CHECKING:
    from app.models.attempt import Attempt


class Event(UUIDPrimaryKeyMixin, Base):
    """Append-only candidate action event preserving assessment audit history."""

    __tablename__ = "events"
    __table_args__ = (
        Index("ix_events_attempt_created_at", "attempt_id", "created_at"),
        Index("ix_events_event_type", "event_type"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="events")


@event.listens_for(Event, "before_insert")
def _protect_submitted_attempt_event_insert(
    _mapper: Any,
    connection: Any,
    target: Event,
) -> None:
    """Block inserting new events onto an already-submitted attempt via ORM."""
    assert_attempt_mutable_via_connection(connection, target.attempt_id)


@event.listens_for(Event, "before_update")
def _prevent_event_mutation(_mapper: Any, _connection: Any, _target: Event) -> None:
    """Block ordinary ORM updates to preserve append-only event history."""
    raise ValueError("Event records are append-only and cannot be updated.")


@event.listens_for(Event, "before_delete")
def _prevent_event_deletion(_mapper: Any, _connection: Any, _target: Event) -> None:
    """Block ordinary ORM deletions to preserve append-only event history."""
    raise ValueError("Event records are append-only and cannot be deleted via ORM operations.")
