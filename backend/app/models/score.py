"""SkillScore and ScoreItem models storing final assessment evaluation results."""

from datetime import datetime
from typing import TYPE_CHECKING
import uuid

from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Index, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.models.base import Base, UUIDPrimaryKeyMixin, utcnow

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_SKILL_IDS: tuple[str, ...] = ("skill_1", "skill_2", "skill_3")


class SkillScore(UUIDPrimaryKeyMixin, Base):
    """Stores the final aggregated score for one assessed skill in an attempt."""

    __tablename__ = "skill_scores"
    __table_args__ = (
        UniqueConstraint("attempt_id", "skill_id", name="uq_skill_scores_attempt_skill"),
        CheckConstraint(
            "skill_id IN ('skill_1', 'skill_2', 'skill_3')",
            name="skill_id_valid",
        ),
        CheckConstraint("max_score > 0", name="max_score_positive"),
        CheckConstraint("score >= 0 AND score <= max_score", name="score_within_bounds"),
        Index("ix_skill_scores_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    skill_id: Mapped[str] = mapped_column(String(32), nullable=False)
    score: Mapped[float] = mapped_column(Float, nullable=False)
    max_score: Mapped[float] = mapped_column(Float, nullable=False)
    calculated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="skill_scores")
    score_items: Mapped[list["ScoreItem"]] = relationship(
        back_populates="skill_score",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    @validates("skill_id")
    def _validate_skill_id(self, _key: str, value: str) -> str:
        if value not in VALID_SKILL_IDS:
            raise ValueError(f"Invalid skill_id: {value!r}")
        return value


class ScoreItem(UUIDPrimaryKeyMixin, Base):
    """Stores criterion-level scoring breakdown and explanation under a SkillScore."""

    __tablename__ = "score_items"
    __table_args__ = (
        UniqueConstraint("skill_score_id", "criterion_id", name="uq_score_items_skill_criterion"),
        CheckConstraint("max_points >= 0", name="max_points_nonnegative"),
        CheckConstraint("awarded_points <= max_points", name="awarded_lte_max_points"),
        Index("ix_score_items_skill_score_id", "skill_score_id"),
    )

    skill_score_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("skill_scores.id", ondelete="CASCADE"),
        nullable=False,
    )
    criterion_id: Mapped[str] = mapped_column(String(32), nullable=False)
    awarded_points: Mapped[float] = mapped_column(Float, nullable=False)
    max_points: Mapped[float] = mapped_column(Float, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    evaluation_rule: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    skill_score: Mapped["SkillScore"] = relationship(back_populates="score_items")
