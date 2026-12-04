"""Stakeholder inbox thread and candidate reply models."""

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
    column,
    event,
    select,
    table,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import (
    Base,
    UUIDPrimaryKeyMixin,
    assert_attempt_mutable_via_connection,
    utcnow,
)

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_THREAD_IDS: tuple[str, ...] = ("dpo_legal", "client_security", "marketing_manager")
VALID_THREAD_STATUSES: tuple[str, ...] = ("unread", "open", "replied")


class InboxThread(UUIDPrimaryKeyMixin, Base):
    """Represents a stakeholder conversation thread scoped to an assessment attempt."""

    __tablename__ = "inbox_threads"
    __table_args__ = (
        UniqueConstraint("attempt_id", "thread_id", name="uq_inbox_threads_attempt_thread"),
        CheckConstraint(
            "thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')",
            name="thread_id_valid",
        ),
        CheckConstraint(
            "status IN ('unread', 'open', 'replied')",
            name="inbox_thread_status_valid",
        ),
        Index("ix_inbox_threads_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    thread_id: Mapped[str] = mapped_column(String(64), nullable=False)
    stakeholder_role: Mapped[str] = mapped_column(String(128), nullable=False)
    subject: Mapped[str] = mapped_column(String(256), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="unread")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="inbox_threads")
    replies: Mapped[list["InboxReply"]] = relationship(
        back_populates="thread",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="InboxReply.submitted_at",
    )

    @validates("thread_id")
    def _validate_thread_id(self, _key: str, value: str) -> str:
        if value not in VALID_THREAD_IDS:
            raise ValueError(f"Invalid thread_id: {value!r}")
        return value

    @validates("status")
    def _validate_status(self, _key: str, value: str) -> str:
        if value not in VALID_THREAD_STATUSES:
            raise ValueError(f"Invalid inbox thread status: {value!r}")
        return value


class InboxReply(UUIDPrimaryKeyMixin, Base):
    """Stores a candidate reply linked to an attempt via its parent InboxThread."""

    __tablename__ = "inbox_replies"
    __table_args__ = (
        CheckConstraint("length(trim(reply_text)) > 0", name="reply_text_nonempty"),
        Index("ix_inbox_replies_thread_id_submitted_at", "thread_id", "submitted_at"),
    )

    thread_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("inbox_threads.id", ondelete="CASCADE"),
        nullable=False,
    )
    reply_text: Mapped[str] = mapped_column(Text, nullable=False)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    thread: Mapped["InboxThread"] = relationship(back_populates="replies")

    @validates("reply_text")
    def _validate_reply_text(self, _key: str, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("reply_text must not be empty.")
        return value


@event.listens_for(InboxThread, "before_insert")
@event.listens_for(InboxThread, "before_update")
@event.listens_for(InboxThread, "before_delete")
def _protect_submitted_attempt_inbox_thread(
    _mapper: Any,
    connection: Any,
    target: InboxThread,
) -> None:
    assert_attempt_mutable_via_connection(connection, target.attempt_id)


@event.listens_for(InboxReply, "before_insert")
@event.listens_for(InboxReply, "before_update")
@event.listens_for(InboxReply, "before_delete")
def _protect_submitted_attempt_inbox_reply(
    _mapper: Any,
    connection: Any,
    target: InboxReply,
) -> None:
    threads_tbl = table("inbox_threads", column("id"), column("attempt_id"))
    attempts_tbl = table("attempts", column("id"), column("status"))
    status = connection.execute(
        select(attempts_tbl.c.status)
        .select_from(
            threads_tbl.join(attempts_tbl, threads_tbl.c.attempt_id == attempts_tbl.c.id)
        )
        .where(threads_tbl.c.id == target.thread_id)
    ).scalar_one_or_none()
    if status == "submitted":
        raise ValueError("Cannot modify or delete child records of a submitted attempt.")
