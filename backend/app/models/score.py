"""AssessmentResult, ToneGradingProvenance, SkillScore, and ScoreItem ORM models."""

from datetime import datetime
import math
from typing import TYPE_CHECKING, Any
import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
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
from app.services.scoring.contracts import CRITERION_SPECS, THREAD_TO_TONE_CRITERION

if TYPE_CHECKING:
    from app.models.attempt import Attempt

VALID_SKILL_IDS: tuple[str, ...] = ("skill_1", "skill_2", "skill_3")
VALID_GRADING_SUMMARY_MODES: tuple[str, ...] = (
    "deterministic_only",
    "deterministic_fallback",
    "hybrid_partial_llm",
    "hybrid_all_llm",
)
VALID_THREAD_IDS: tuple[str, ...] = ("dpo_legal", "client_security", "marketing_manager")
VALID_TONE_EVALUATION_MODES: tuple[str, ...] = ("llm", "deterministic_fallback")
VALID_FALLBACK_REASONS: tuple[str, ...] = (
    "none",
    "disabled",
    "missing_api_key",
    "empty_reply",
    "ambiguous_reply",
    "capacity_exceeded",
    "cancelled_before_start",
    "internal_error",
    "timeout",
    "http_error",
    "malformed_response",
)


class AssessmentResult(UUIDPrimaryKeyMixin, Base):
    """Stores the final reconciled assessment totals and grading summary per attempt."""

    __tablename__ = "assessment_results"
    __table_args__ = (
        UniqueConstraint("attempt_id", name="uq_assessment_results_attempt_id"),
        CheckConstraint("max_total_score = 100", name="max_total_score_100"),
        CheckConstraint(
            "total_score >= 0 AND total_score <= max_total_score",
            name="total_score_within_bounds",
        ),
        CheckConstraint(
            "grading_summary_mode IN "
            "('deterministic_only', 'deterministic_fallback', 'hybrid_partial_llm', 'hybrid_all_llm')",
            name="grading_summary_mode_valid",
        ),
        CheckConstraint(
            "llm_points_awarded >= 0 AND llm_points_awarded <= 6",
            name="llm_points_within_bounds",
        ),
        CheckConstraint(
            "fallback_points_awarded >= 0 AND fallback_points_awarded <= 6",
            name="fallback_points_within_bounds",
        ),
        Index("ix_assessment_results_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    assessment_version: Mapped[str] = mapped_column(String(32), nullable=False)
    total_score: Mapped[float] = mapped_column(Float, nullable=False)
    max_total_score: Mapped[float] = mapped_column(Float, nullable=False, default=100.0)
    grading_summary_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    llm_points_awarded: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    fallback_points_awarded: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    scored_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="result")

    @validates("grading_summary_mode")
    def _validate_grading_summary_mode(self, _key: str, value: str) -> str:
        if value not in VALID_GRADING_SUMMARY_MODES:
            raise ValueError(f"Invalid grading_summary_mode: {value!r}")
        return value


class ToneGradingProvenance(UUIDPrimaryKeyMixin, Base):
    """Stores per-thread Skill 3 tone/structure evaluation provenance per attempt."""

    __tablename__ = "tone_grading_provenance"
    __table_args__ = (
        UniqueConstraint("attempt_id", "thread_id", name="uq_tone_provenance_attempt_thread"),
        UniqueConstraint("attempt_id", "criterion_id", name="uq_tone_provenance_attempt_criterion"),
        CheckConstraint(
            "thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')",
            name="thread_id_valid",
        ),
        CheckConstraint(
            "criterion_id IN ('S3-DPO-TONE', 'S3-CLI-TONE', 'S3-MKT-TONE')",
            name="criterion_id_valid",
        ),
        CheckConstraint(
            "(thread_id = 'dpo_legal' AND criterion_id = 'S3-DPO-TONE') OR "
            "(thread_id = 'client_security' AND criterion_id = 'S3-CLI-TONE') OR "
            "(thread_id = 'marketing_manager' AND criterion_id = 'S3-MKT-TONE')",
            name="thread_criterion_pair_valid",
        ),
        CheckConstraint(
            "evaluation_mode IN ('llm', 'deterministic_fallback')",
            name="evaluation_mode_valid",
        ),
        CheckConstraint("max_points = 2", name="max_points_2"),
        CheckConstraint(
            "awarded_points >= 0 AND awarded_points <= max_points",
            name="awarded_points_within_bounds",
        ),
        CheckConstraint(
            "fallback_reason IN "
            "('none', 'disabled', 'missing_api_key', 'empty_reply', 'ambiguous_reply', "
            "'capacity_exceeded', 'cancelled_before_start', 'internal_error', "
            "'timeout', 'http_error', 'malformed_response')",
            name="fallback_reason_valid",
        ),
        CheckConstraint(
            "("
            "  evaluation_mode = 'llm' "
            "  AND llm_attempted IS TRUE "
            "  AND fallback_triggered IS FALSE "
            "  AND fallback_reason = 'none'"
            ") OR ("
            "  evaluation_mode = 'deterministic_fallback' "
            "  AND fallback_triggered IS TRUE "
            "  AND ("
            "    (fallback_reason IN ('timeout', 'http_error', 'malformed_response') AND llm_attempted IS TRUE) "
            "    OR ("
            "      fallback_reason IN ('disabled', 'missing_api_key', 'empty_reply', 'ambiguous_reply', "
            "                          'capacity_exceeded', 'cancelled_before_start', 'internal_error') "
            "      AND llm_attempted IS FALSE"
            "    )"
            "  )"
            ")",
            name="provenance_consistency_valid",
        ),
        Index("ix_tone_grading_provenance_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    thread_id: Mapped[str] = mapped_column(String(64), nullable=False)
    criterion_id: Mapped[str] = mapped_column(String(32), nullable=False)
    evaluation_mode: Mapped[str] = mapped_column(String(32), nullable=False)
    awarded_points: Mapped[float] = mapped_column(Float, nullable=False)
    max_points: Mapped[float] = mapped_column(Float, nullable=False, default=2.0)
    llm_attempted: Mapped[bool] = mapped_column(Boolean, nullable=False)
    fallback_triggered: Mapped[bool] = mapped_column(Boolean, nullable=False)
    fallback_reason: Mapped[str] = mapped_column(String(32), nullable=False)
    model_identifier: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    attempt: Mapped["Attempt"] = relationship(back_populates="tone_provenance")

    @validates("thread_id")
    def _validate_thread_id(self, _key: str, value: str) -> str:
        if value not in VALID_THREAD_IDS:
            raise ValueError(f"Invalid thread_id: {value!r}")
        return value

    @validates("criterion_id")
    def _validate_criterion_id(self, _key: str, value: str) -> str:
        if value not in THREAD_TO_TONE_CRITERION.values():
            raise ValueError(f"Invalid tone criterion_id: {value!r}")
        return value

    @validates("evaluation_mode")
    def _validate_evaluation_mode(self, _key: str, value: str) -> str:
        if value not in VALID_TONE_EVALUATION_MODES:
            raise ValueError(f"Invalid evaluation_mode: {value!r}")
        return value

    @validates("fallback_reason")
    def _validate_fallback_reason(self, _key: str, value: str) -> str:
        if value not in VALID_FALLBACK_REASONS:
            raise ValueError(f"Invalid fallback_reason: {value!r}")
        return value


class SkillScore(UUIDPrimaryKeyMixin, Base):
    """Stores the final aggregated score (and raw pre-floor score) for one skill."""

    __tablename__ = "skill_scores"
    __table_args__ = (
        UniqueConstraint("attempt_id", "skill_id", name="uq_skill_scores_attempt_skill"),
        CheckConstraint(
            "skill_id IN ('skill_1', 'skill_2', 'skill_3')",
            name="skill_id_valid",
        ),
        CheckConstraint("max_score > 0", name="max_score_positive"),
        CheckConstraint("score >= 0 AND score <= max_score", name="score_within_bounds"),
        CheckConstraint("raw_score <= max_score", name="raw_score_lte_max_score"),
        Index("ix_skill_scores_attempt_id", "attempt_id"),
    )

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("attempts.id", ondelete="CASCADE"),
        nullable=False,
    )
    skill_id: Mapped[str] = mapped_column(String(32), nullable=False)
    skill_name: Mapped[str] = mapped_column(String(128), nullable=False)
    raw_score: Mapped[float] = mapped_column(Float, nullable=False)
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
        CheckConstraint("max_points >= 0 AND max_points <= 4", name="max_points_within_bounds"),
        CheckConstraint("awarded_points <= max_points", name="awarded_lte_max_points"),
        CheckConstraint(
            "("
            "  criterion_id IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') "
            "  AND awarded_points >= -3"
            ") OR ("
            "  criterion_id NOT IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') "
            "  AND awarded_points >= 0"
            ")",
            name="awarded_points_within_criterion_floor",
        ),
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
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    evaluation_rule: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
    )

    skill_score: Mapped["SkillScore"] = relationship(back_populates="score_items")


def _validate_score_item_against_contract(target: ScoreItem) -> None:
    """Enforce contract bounds from CRITERION_SPECS on insert and update."""
    spec = CRITERION_SPECS.get(target.criterion_id)
    if spec is None:
        raise ValueError(f"Unknown criterion_id on ScoreItem: {target.criterion_id!r}.")
    _skill_id, min_pts, expected_max, allowed_discrete = spec
    if not math.isclose(target.max_points, expected_max, abs_tol=1e-9):
        raise ValueError(
            f"ScoreItem {target.criterion_id} max_points must be {expected_max}, got {target.max_points}."
        )
    if target.awarded_points < min_pts - 1e-9 or target.awarded_points > expected_max + 1e-9:
        raise ValueError(
            f"ScoreItem {target.criterion_id} awarded_points ({target.awarded_points}) "
            f"outside [{min_pts}, {expected_max}]."
        )
    if allowed_discrete is not None and not any(
        math.isclose(target.awarded_points, allowed, abs_tol=1e-9)
        for allowed in allowed_discrete
    ):
        raise ValueError(
            f"ScoreItem {target.criterion_id} awarded_points ({target.awarded_points}) "
            f"must be one of {allowed_discrete}."
        )


@event.listens_for(ScoreItem, "before_insert")
def _validate_score_item_insert(_mapper: Any, connection: Any, target: ScoreItem) -> None:
    _validate_score_item_against_contract(target)
    _assert_score_item_attempt_mutable(connection, target.skill_score_id)


@event.listens_for(ScoreItem, "before_update")
def _validate_and_protect_score_item_update(
    _mapper: Any,
    connection: Any,
    target: ScoreItem,
) -> None:
    _validate_score_item_against_contract(target)
    _assert_score_item_attempt_mutable(connection, target.skill_score_id)


@event.listens_for(ScoreItem, "before_delete")
def _protect_score_item_delete(_mapper: Any, connection: Any, target: ScoreItem) -> None:
    _assert_score_item_attempt_mutable(connection, target.skill_score_id)


def _assert_score_item_attempt_mutable(connection: Any, skill_score_id: uuid.UUID) -> None:
    skill_scores_tbl = table("skill_scores", column("id"), column("attempt_id"))
    attempts_tbl = table("attempts", column("id"), column("status"))
    status = connection.execute(
        select(attempts_tbl.c.status)
        .select_from(
            skill_scores_tbl.join(
                attempts_tbl,
                skill_scores_tbl.c.attempt_id == attempts_tbl.c.id,
            )
        )
        .where(skill_scores_tbl.c.id == skill_score_id)
    ).scalar_one_or_none()
    if status == "submitted":
        raise ValueError("Cannot modify or delete child records of a submitted attempt.")


@event.listens_for(AssessmentResult, "before_insert")
@event.listens_for(AssessmentResult, "before_update")
@event.listens_for(AssessmentResult, "before_delete")
@event.listens_for(ToneGradingProvenance, "before_insert")
@event.listens_for(ToneGradingProvenance, "before_update")
@event.listens_for(ToneGradingProvenance, "before_delete")
@event.listens_for(SkillScore, "before_insert")
@event.listens_for(SkillScore, "before_update")
@event.listens_for(SkillScore, "before_delete")
def _protect_attempt_scoped_score_records(
    _mapper: Any,
    connection: Any,
    target: AssessmentResult | ToneGradingProvenance | SkillScore,
) -> None:
    assert_attempt_mutable_via_connection(connection, target.attempt_id)
