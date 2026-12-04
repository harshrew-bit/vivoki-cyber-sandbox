"""SQLAlchemy 2.0 declarative base, naming conventions, and shared mixins."""

from datetime import datetime, timezone
import uuid

from sqlalchemy import Connection, DateTime, MetaData, Uuid, column, select, table
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


def utcnow() -> datetime:
    """Return a timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    """Base declarative class for all CloudVault ORM models."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UUIDPrimaryKeyMixin:
    """Adds a portable UUID primary key column (UUID on PostgreSQL, CHAR(32) on SQLite)."""

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )


class TimestampMixin:
    """Adds timezone-aware created_at and updated_at audit columns."""

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )


def assert_attempt_mutable_via_connection(
    connection: Connection,
    attempt_id: uuid.UUID,
) -> None:
    """Reject ORM mutations/deletions when parent Attempt is already submitted."""
    attempts_tbl = table("attempts", column("id"), column("status"))
    status = connection.execute(
        select(attempts_tbl.c.status).where(attempts_tbl.c.id == attempt_id)
    ).scalar_one_or_none()
    if status == "submitted":
        raise ValueError("Cannot modify or delete child records of a submitted attempt.")
