"""Repository layer, snapshot hydration, and atomic persistence for CloudVault attempts."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import math
from typing import Any, Generic, Literal, TypeVar
import uuid

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload, sessionmaker

from app.database import read_transaction, write_transaction
from app.models import (
    AssessmentResult,
    AssessmentSubmission,
    Attempt,
    Event,
    EvidenceItem,
    InboxReply,
    InboxThread,
    ScoreItem,
    SkillScore,
    ToneGradingProvenance,
    TriageDecision,
)
from app.models.base import utcnow
from app.schemas.attempt import (
    AttemptHydrationResponse,
    HydratedEvidenceItemSchema,
    HydratedInboxReplySchema,
    HydratedInboxThreadSchema,
    HydratedTriageDecisionSchema,
)
from app.schemas.common import (
    EvidenceFlagStatus,
    FindingClassification,
    FindingSeverity,
    InboxThreadStatus,
)
from app.schemas.submission import (
    AssessmentSubmissionPayload,
    ScoreItemResponse,
    SkillScoreResponse,
    SubmitAttemptResponse,
    ToneProvenanceResponse,
)
from app.services.scoring.contracts import (
    CRITERION_SPECS,
    EXPECTED_CRITERIA_BY_SKILL,
    EXPECTED_SKILL_MAX_SCORES,
    THREAD_TO_TONE_CRITERION,
    AssessmentSnapshot,
    EvidenceEventSnapshot,
    EvidenceId,
    EvidenceItemSnapshot,
    FindingId,
    InboxReplySnapshot,
    ScoringResult,
    ThreadId,
    TriageSnapshot,
)

T = TypeVar("T")

_VALID_EVIDENCE_IDS: frozenset[str] = frozenset(EvidenceId.__args__)
_VALID_FLAG_STATUSES: frozenset[str] = frozenset(EvidenceFlagStatus.__args__)
_MIN_UTC = datetime.min.replace(tzinfo=timezone.utc)
_CANONICAL_THREAD_ORDER: dict[str, int] = {
    "dpo_legal": 0,
    "client_security": 1,
    "marketing_manager": 2,
}
_CANONICAL_SKILL_ORDER: dict[str, int] = {
    "skill_1": 0,
    "skill_2": 1,
    "skill_3": 2,
}
_CANONICAL_CRITERION_ORDER: dict[str, int] = {
    cid: idx for idx, cid in enumerate(CRITERION_SPECS.keys())
}


class RepositoryError(RuntimeError):
    """Base error raised by the attempt repository layer."""


class AttemptNotFoundError(RepositoryError):
    """Raised when the requested attempt ID does not exist."""


class AttemptAlreadySubmittedError(RepositoryError):
    """Raised when a mutation or submission targets an already-submitted attempt."""


class RevisionConflictError(RepositoryError):
    """Raised when the expected attempt revision does not match persisted state."""

    def __init__(
        self,
        attempt_id: uuid.UUID,
        expected_revision: int,
        current_revision: int | None = None,
    ) -> None:
        self.attempt_id = attempt_id
        self.expected_revision = expected_revision
        self.current_revision = current_revision
        detail = (
            f"Revision conflict for attempt {attempt_id}: expected {expected_revision}"
            + (f", actual {current_revision}." if current_revision is not None else ".")
        )
        super().__init__(detail)


class SnapshotConsistencyError(RepositoryError):
    """Raised when persisted database records are structurally inconsistent for hydration."""


class ReconciliationError(RepositoryError):
    """Raised when scoring totals or provenance invariants fail pre-commit verification."""


@dataclass(frozen=True)
class WorkspaceMutationResult(Generic[T]):
    """Outcome returned by every atomic workspace mutation."""

    attempt_id: uuid.UUID
    revision: int
    record: T


@dataclass(frozen=True)
class PersistedSubmissionRecord:
    """Committed summary returned by atomic submission persistence."""

    attempt_id: uuid.UUID
    status: Literal["submitted"]
    revision: int
    submitted_at: datetime
    scored_at: datetime
    scoring_result: ScoringResult


def _as_uuid(value: uuid.UUID | str) -> uuid.UUID:
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError) as exc:
        raise SnapshotConsistencyError(f"Invalid UUID value in persisted record: {value!r}") from exc


def _normalize_optional_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        # SQLite DateTime(timezone=True) returns naive UTC datetimes on read.
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _normalize_utc(dt: datetime | None, *, field_name: str) -> datetime:
    normalized = _normalize_optional_utc(dt)
    if normalized is None:
        raise SnapshotConsistencyError(f"Required timestamp {field_name!r} is missing.")
    return normalized


def _next_monotonic_utc(existing_timestamps: Sequence[datetime | None]) -> datetime:
    """Return a UTC timestamp strictly greater than any existing timestamp."""
    now_ts = utcnow()
    normalized = [
        ts
        for raw in existing_timestamps
        if (ts := _normalize_optional_utc(raw)) is not None
    ]
    if not normalized:
        return now_ts
    max_existing = max(normalized)
    if now_ts <= max_existing:
        return max_existing + timedelta(microseconds=1)
    return now_ts


def _next_evidence_timestamp(
    session: Session,
    attempt_id: uuid.UUID,
    evidence_id: EvidenceId,
    item: EvidenceItem | None,
) -> datetime:
    """Compute a monotonic server UTC timestamp after persisted item and event timestamps."""
    event_timestamps = session.execute(
        select(Event.created_at).where(
            Event.attempt_id == attempt_id,
            Event.entity_id == evidence_id,
            Event.event_type.in_(("evidence_opened", "evidence_flag_changed")),
        )
    ).scalars().all()
    existing: list[datetime | None] = [*event_timestamps]
    if item is not None:
        existing.append(item.opened_at)
    return _next_monotonic_utc(existing)


def _extract_evidence_event_snapshot(ev: Event) -> EvidenceEventSnapshot:
    if not isinstance(ev.payload, Mapping):
        raise SnapshotConsistencyError(
            f"Evidence event {ev.id} has non-mapping payload: {type(ev.payload).__name__}."
        )

    payload_eid = ev.payload.get("evidence_id")
    entity_eid = ev.entity_id
    if payload_eid is not None and entity_eid and str(payload_eid) != entity_eid:
        raise SnapshotConsistencyError(
            f"Evidence event {ev.id} payload.evidence_id ({payload_eid!r}) "
            f"disagrees with entity_id ({entity_eid!r})."
        )

    raw_eid = str(payload_eid) if payload_eid is not None else entity_eid
    if raw_eid not in _VALID_EVIDENCE_IDS:
        raise SnapshotConsistencyError(
            f"Evidence event {ev.id} references invalid evidence_id {raw_eid!r}."
        )

    if ev.event_type == "evidence_flag_changed":
        new_flag_status = ev.payload.get("new_flag_status")
        if not isinstance(new_flag_status, str) or new_flag_status not in _VALID_FLAG_STATUSES:
            raise SnapshotConsistencyError(
                f"evidence_flag_changed event {ev.id} has invalid new_flag_status: {new_flag_status!r}."
            )
    elif ev.event_type == "evidence_opened":
        if "new_flag_status" in ev.payload and ev.payload["new_flag_status"] is not None:
            raise SnapshotConsistencyError(
                f"evidence_opened event {ev.id} must not specify new_flag_status."
            )
        new_flag_status = None
    else:
        raise SnapshotConsistencyError(f"Unsupported evidence event type: {ev.event_type!r}.")

    created_at = _normalize_utc(ev.created_at, field_name=f"events[{ev.id}].created_at")
    return EvidenceEventSnapshot(
        event_id=_as_uuid(ev.id),
        event_type=ev.event_type,  # type: ignore[arg-type]
        evidence_id=raw_eid,  # type: ignore[arg-type]
        new_flag_status=new_flag_status,  # type: ignore[arg-type]
        created_at=created_at,
    )


def hydrate_assessment_snapshot(
    attempt: Attempt,
    submission_override: AssessmentSubmissionPayload | None = None,
) -> AssessmentSnapshot:
    """Convert a loaded ORM ``Attempt`` graph into an immutable ``AssessmentSnapshot``."""
    evidence_items = [
        EvidenceItemSnapshot(
            evidence_id=item.evidence_id,  # type: ignore[arg-type]
            opened_at=_normalize_optional_utc(item.opened_at),
            flag_status=item.flag_status,  # type: ignore[arg-type]
            notes=item.notes,
        )
        for item in sorted(attempt.evidence_items, key=lambda row: row.evidence_id)
    ]

    evidence_events = [
        _extract_evidence_event_snapshot(ev)
        for ev in attempt.events
        if ev.event_type in ("evidence_opened", "evidence_flag_changed")
    ]
    evidence_events.sort(key=lambda ev: (ev.created_at, str(ev.event_id)))

    triage_decisions = {
        decision.finding_id: TriageSnapshot(
            classification=decision.classification,  # type: ignore[arg-type]
            severity=decision.severity,  # type: ignore[arg-type]
        )
        for decision in sorted(attempt.triage_decisions, key=lambda row: row.finding_id)
    }

    if submission_override is not None:
        correlated_evidence_ids = tuple(submission_override.correlated_evidence_ids)
        timeline_note = submission_override.timeline_note
        fact_vs_assumption = dict(submission_override.fact_vs_assumption)
        data_sensitivity = submission_override.data_sensitivity
        regulatory_policy_ids = tuple(submission_override.regulatory_policy_ids)
        notification_decision = submission_override.notification_decision
        containment_actions = tuple(submission_override.containment_actions)
        containment_order = tuple(submission_override.containment_order)
        containment_rationale = submission_override.containment_rationale
    elif attempt.submission is not None:
        sub = attempt.submission
        correlated_evidence_ids = tuple(sub.correlated_evidence_ids)
        timeline_note = sub.timeline_note
        fact_vs_assumption = dict(sub.fact_vs_assumption)
        data_sensitivity = sub.data_sensitivity
        regulatory_policy_ids = tuple(sub.regulatory_policy_ids)
        notification_decision = sub.notification_decision
        containment_actions = tuple(sub.containment_actions)
        containment_order = tuple(sub.containment_order)
        containment_rationale = sub.containment_rationale
    else:
        correlated_evidence_ids = ()
        timeline_note = ""
        fact_vs_assumption = {}
        data_sensitivity = None
        regulatory_policy_ids = ()
        notification_decision = None
        containment_actions = ()
        containment_order = ()
        containment_rationale = ""

    inbox_reply_history: list[InboxReplySnapshot] = []
    for thread in attempt.inbox_threads:
        for reply in thread.replies:
            inbox_reply_history.append(
                InboxReplySnapshot(
                    reply_id=_as_uuid(reply.id),
                    thread_id=thread.thread_id,  # type: ignore[arg-type]
                    reply_text=reply.reply_text,
                    submitted_at=_normalize_optional_utc(reply.submitted_at),
                )
            )
    inbox_reply_history.sort(
        key=lambda snap: (
            snap.thread_id,
            snap.submitted_at if snap.submitted_at is not None else _MIN_UTC,
            str(snap.reply_id),
        )
    )

    try:
        return AssessmentSnapshot(
            attempt_id=_as_uuid(attempt.id),
            assessment_version=attempt.assessment_version,
            evidence_items=tuple(evidence_items),
            evidence_events=tuple(evidence_events),
            correlated_evidence_ids=correlated_evidence_ids,  # type: ignore[arg-type]
            timeline_note=timeline_note,
            fact_vs_assumption=fact_vs_assumption,  # type: ignore[arg-type]
            triage_decisions=triage_decisions,  # type: ignore[arg-type]
            data_sensitivity=data_sensitivity,
            regulatory_policy_ids=regulatory_policy_ids,  # type: ignore[arg-type]
            notification_decision=notification_decision,
            containment_actions=containment_actions,  # type: ignore[arg-type]
            containment_order=containment_order,  # type: ignore[arg-type]
            containment_rationale=containment_rationale,
            inbox_replies={},
            inbox_reply_history=tuple(inbox_reply_history),
        )
    except (ValidationError, ValueError) as exc:
        raise SnapshotConsistencyError(f"Failed to hydrate valid AssessmentSnapshot: {exc}") from exc


def _verify_scoring_result_for_persistence(
    attempt_id: uuid.UUID,
    scoring_result: ScoringResult,
) -> None:
    """Re-verify every reconciliation invariant before persisting scores."""
    if scoring_result.attempt_id != attempt_id:
        raise ReconciliationError(
            f"ScoringResult attempt_id ({scoring_result.attempt_id}) != target attempt_id ({attempt_id})."
        )
    if not math.isclose(scoring_result.max_total_score, 100.0, abs_tol=1e-9):
        raise ReconciliationError(
            f"ScoringResult max_total_score must be 100.0, got {scoring_result.max_total_score}."
        )
    if len(scoring_result.skill_scores) != 3:
        raise ReconciliationError(
            f"Expected 3 skill scores, got {len(scoring_result.skill_scores)}."
        )

    seen_skills: set[str] = set()
    seen_criteria: set[str] = set()
    tone_points_by_criterion: dict[str, float] = {}
    skill_score_sum = 0.0

    for skill in scoring_result.skill_scores:
        if skill.skill_id in seen_skills:
            raise ReconciliationError(f"Duplicate skill_id {skill.skill_id!r}.")
        seen_skills.add(skill.skill_id)
        expected_max = EXPECTED_SKILL_MAX_SCORES[skill.skill_id]
        if not math.isclose(skill.max_score, expected_max, abs_tol=1e-9):
            raise ReconciliationError(
                f"Skill {skill.skill_id} max_score must be {expected_max}, got {skill.max_score}."
            )

        expected_skill_criteria = EXPECTED_CRITERIA_BY_SKILL[skill.skill_id]
        raw_sum = 0.0
        skill_criteria: set[str] = set()
        for item in skill.items:
            if item.criterion_id in seen_criteria:
                raise ReconciliationError(f"Duplicate criterion_id {item.criterion_id!r}.")
            seen_criteria.add(item.criterion_id)
            skill_criteria.add(item.criterion_id)
            raw_sum += item.awarded_points
            if item.criterion_id in THREAD_TO_TONE_CRITERION.values():
                tone_points_by_criterion[item.criterion_id] = item.awarded_points

        if skill_criteria != expected_skill_criteria:
            raise ReconciliationError(
                f"Skill {skill.skill_id} criteria mismatch: {sorted(skill_criteria)}."
            )
        if not math.isclose(raw_sum, skill.raw_score, abs_tol=1e-9):
            raise ReconciliationError(f"Skill {skill.skill_id} raw_score reconciliation failed.")
        expected_floored = max(0.0, min(skill.max_score, raw_sum))
        if not math.isclose(expected_floored, skill.score, abs_tol=1e-9):
            raise ReconciliationError(f"Skill {skill.skill_id} score reconciliation failed.")
        skill_score_sum += skill.score

    if seen_criteria != frozenset(CRITERION_SPECS.keys()) or len(seen_criteria) != 38:
        raise ReconciliationError(f"Expected 38 unique criteria, got {len(seen_criteria)}.")
    if not math.isclose(skill_score_sum, scoring_result.total_score, abs_tol=1e-9):
        raise ReconciliationError(
            f"total_score ({scoring_result.total_score}) != sum(skill_scores) ({skill_score_sum})."
        )

    if len(scoring_result.tone_provenance) != 3:
        raise ReconciliationError(
            f"Expected 3 tone provenance records, got {len(scoring_result.tone_provenance)}."
        )
    seen_threads: set[str] = set()
    llm_sum = 0.0
    fb_sum = 0.0
    for prov in scoring_result.tone_provenance:
        if prov.thread_id in seen_threads:
            raise ReconciliationError(f"Duplicate tone provenance thread {prov.thread_id!r}.")
        seen_threads.add(prov.thread_id)
        expected_cid = THREAD_TO_TONE_CRITERION[prov.thread_id]
        if prov.criterion_id != expected_cid:
            raise ReconciliationError(
                f"Tone provenance {prov.thread_id} mapped to {prov.criterion_id} instead of {expected_cid}."
            )
        item_pts = tone_points_by_criterion.get(prov.criterion_id)
        if item_pts is None or not math.isclose(item_pts, prov.awarded_points, abs_tol=1e-9):
            raise ReconciliationError(
                f"Tone provenance {prov.criterion_id} points mismatch with ScoreItem."
            )
        if prov.evaluation_mode == "llm":
            llm_sum += prov.awarded_points
        else:
            fb_sum += prov.awarded_points

    if not math.isclose(llm_sum, scoring_result.llm_points_awarded, abs_tol=1e-9):
        raise ReconciliationError("llm_points_awarded mismatch with tone provenance.")
    if not math.isclose(fb_sum, scoring_result.fallback_points_awarded, abs_tol=1e-9):
        raise ReconciliationError("fallback_points_awarded mismatch with tone provenance.")


class AttemptRepository:
    """Owns all database reads, snapshot hydration, workspace CAS mutations, and submission persistence."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def create_attempt(
        self,
        *,
        assessment_version: str,
        inbox_threads: Sequence[tuple[ThreadId, str, str]],
    ) -> AttemptHydrationResponse:
        """Atomically create a new in-progress Attempt, seed 3 InboxThreads, and log attempt_started."""
        expected_thread_ids = set(_CANONICAL_THREAD_ORDER.keys())
        provided_thread_ids = [t[0] for t in inbox_threads]
        if len(provided_thread_ids) != 3 or set(provided_thread_ids) != expected_thread_ids:
            raise SnapshotConsistencyError(
                "Attempt initialization requires exactly the three canonical stakeholder threads."
            )

        now_ts = utcnow()
        with write_transaction(self._session_factory) as session:
            attempt = Attempt(
                assessment_version=assessment_version,
                status="in_progress",
                started_at=now_ts,
                submitted_at=None,
                revision=1,
            )
            session.add(attempt)
            session.flush()

            created_threads: list[InboxThread] = []
            for thread_id, stakeholder_role, subject in sorted(
                inbox_threads,
                key=lambda item: _CANONICAL_THREAD_ORDER[item[0]],
            ):
                thread = InboxThread(
                    attempt_id=attempt.id,
                    thread_id=thread_id,
                    stakeholder_role=stakeholder_role,
                    subject=subject,
                    status="unread",
                    created_at=now_ts,
                )
                session.add(thread)
                created_threads.append(thread)

            session.add(
                Event(
                    attempt_id=attempt.id,
                    event_type="attempt_started",
                    entity_type="attempt",
                    entity_id=str(attempt.id),
                    payload={"assessment_version": assessment_version},
                    created_at=now_ts,
                )
            )
            session.flush()

            return AttemptHydrationResponse(
                attempt_id=_as_uuid(attempt.id),
                status="in_progress",
                revision=attempt.revision,
                started_at=_normalize_utc(attempt.started_at, field_name="attempt.started_at"),
                submitted_at=None,
                assessment_version=attempt.assessment_version,
                evidence_items=[],
                triage_decisions=[],
                inbox_threads=[
                    HydratedInboxThreadSchema(
                        thread_id=thread.thread_id,  # type: ignore[arg-type]
                        stakeholder_role=thread.stakeholder_role,
                        subject=thread.subject,
                        status="unread",
                        replies=[],
                    )
                    for thread in created_threads
                ],
                submission=_empty_submission_payload(),
                submission_updated_at=None,
                result=None,
            )

    def get_attempt_state(self, attempt_id: uuid.UUID) -> AttemptHydrationResponse:
        """Read and hydrate complete candidate workspace state for in-progress or submitted attempts."""
        with read_transaction(self._session_factory) as session:
            stmt = (
                select(Attempt)
                .where(Attempt.id == attempt_id)
                .options(
                    selectinload(Attempt.evidence_items),
                    selectinload(Attempt.triage_decisions),
                    selectinload(Attempt.inbox_threads).selectinload(InboxThread.replies),
                    selectinload(Attempt.submission),
                    selectinload(Attempt.result),
                    selectinload(Attempt.skill_scores).selectinload(SkillScore.score_items),
                    selectinload(Attempt.tone_provenance),
                )
            )
            attempt = session.execute(stmt).scalar_one_or_none()
            if attempt is None:
                raise AttemptNotFoundError(f"Attempt {attempt_id} not found.")

            return _build_attempt_hydration_response(attempt)

    def get_attempt_for_submission(self, session: Session, attempt_id: uuid.UUID) -> Attempt:
        """Load an Attempt and all child collections required for snapshot hydration."""
        stmt = (
            select(Attempt)
            .where(Attempt.id == attempt_id)
            .options(
                selectinload(Attempt.evidence_items),
                selectinload(Attempt.events),
                selectinload(Attempt.triage_decisions),
                selectinload(Attempt.inbox_threads).selectinload(InboxThread.replies),
                selectinload(Attempt.submission),
                selectinload(Attempt.result),
            )
        )
        attempt = session.execute(stmt).scalar_one_or_none()
        if attempt is None:
            raise AttemptNotFoundError(f"Attempt {attempt_id} not found.")
        return attempt

    def load_snapshot_for_submission(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int | None = None,
        submission_override: AssessmentSubmissionPayload | None = None,
    ) -> tuple[int, AssessmentSnapshot]:
        """Read Attempt inside a short read transaction, validate mutability/revision, and hydrate."""
        with read_transaction(self._session_factory) as session:
            attempt = self.get_attempt_for_submission(session, attempt_id)
            if attempt.status == "submitted":
                raise AttemptAlreadySubmittedError(
                    f"Attempt {attempt_id} has already been submitted."
                )
            if expected_revision is not None and attempt.revision != expected_revision:
                raise RevisionConflictError(attempt_id, expected_revision, attempt.revision)
            snapshot = hydrate_assessment_snapshot(attempt, submission_override=submission_override)
            return attempt.revision, snapshot

    @staticmethod
    def _load_attempt_for_write(session: Session, attempt_id: uuid.UUID) -> Attempt:
        stmt = select(Attempt).where(Attempt.id == attempt_id)
        bind = session.get_bind()
        if bind.dialect.name != "sqlite":
            stmt = stmt.with_for_update()
        attempt = session.execute(stmt).scalar_one_or_none()
        if attempt is None:
            raise AttemptNotFoundError(f"Attempt {attempt_id} not found.")
        return attempt

    def _execute_workspace_mutation(
        self,
        attempt_id: uuid.UUID,
        expected_revision: int,
        mutate_fn: Callable[[Session, Attempt], T],
    ) -> WorkspaceMutationResult[T]:
        if expected_revision < 1:
            raise ValueError("expected_revision must be >= 1.")

        with write_transaction(self._session_factory) as session:
            attempt = self._load_attempt_for_write(session, attempt_id)
            if attempt.status == "submitted":
                raise AttemptAlreadySubmittedError(
                    f"Attempt {attempt_id} is already submitted and immutable."
                )
            if attempt.revision != expected_revision:
                raise RevisionConflictError(attempt_id, expected_revision, attempt.revision)

            record = mutate_fn(session, attempt)
            session.flush()

            now_ts = utcnow()
            cas_result = session.execute(
                update(Attempt)
                .where(
                    Attempt.id == attempt_id,
                    Attempt.status == "in_progress",
                    Attempt.revision == expected_revision,
                )
                .values(
                    revision=expected_revision + 1,
                    updated_at=now_ts,
                )
            )
            if cas_result.rowcount != 1:
                raise RevisionConflictError(attempt_id, expected_revision, None)

            return WorkspaceMutationResult(
                attempt_id=attempt_id,
                revision=expected_revision + 1,
                record=record,
            )

    def open_evidence(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Record opening an evidence artifact and append an ``evidence_opened`` Event."""

        def _mutate(session: Session, _attempt: Attempt) -> EvidenceItem:
            item = session.execute(
                select(EvidenceItem).where(
                    EvidenceItem.attempt_id == attempt_id,
                    EvidenceItem.evidence_id == evidence_id,
                )
            ).scalar_one_or_none()
            ts = _next_evidence_timestamp(session, attempt_id, evidence_id, item)
            if item is None:
                item = EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id=evidence_id,
                    opened_at=ts,
                    flag_status="unreviewed",
                )
                session.add(item)
            elif item.opened_at is None:
                item.opened_at = ts

            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="evidence_opened",
                    entity_type="evidence",
                    entity_id=evidence_id,
                    payload={"evidence_id": evidence_id},
                    created_at=ts,
                )
            )
            return item

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def set_evidence_flag(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
        flag_status: EvidenceFlagStatus,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Update evidence flag status and append an ``evidence_flag_changed`` Event."""

        def _mutate(session: Session, _attempt: Attempt) -> EvidenceItem:
            item = session.execute(
                select(EvidenceItem).where(
                    EvidenceItem.attempt_id == attempt_id,
                    EvidenceItem.evidence_id == evidence_id,
                )
            ).scalar_one_or_none()
            ts = _next_evidence_timestamp(session, attempt_id, evidence_id, item)
            if item is None:
                item = EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id=evidence_id,
                    flag_status=flag_status,
                )
                session.add(item)
            else:
                item.flag_status = flag_status

            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="evidence_flag_changed",
                    entity_type="evidence",
                    entity_id=evidence_id,
                    payload={"evidence_id": evidence_id, "new_flag_status": flag_status},
                    created_at=ts,
                )
            )
            return item

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def update_evidence_notes(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
        notes: str | None,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Update analyst notes on an evidence artifact and append an audit Event."""
        ts = utcnow()

        def _mutate(session: Session, _attempt: Attempt) -> EvidenceItem:
            item = session.execute(
                select(EvidenceItem).where(
                    EvidenceItem.attempt_id == attempt_id,
                    EvidenceItem.evidence_id == evidence_id,
                )
            ).scalar_one_or_none()
            if item is None:
                item = EvidenceItem(
                    attempt_id=attempt_id,
                    evidence_id=evidence_id,
                    flag_status="unreviewed",
                    notes=notes,
                )
                session.add(item)
            else:
                item.notes = notes

            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="evidence_notes_updated",
                    entity_type="evidence",
                    entity_id=evidence_id,
                    payload={"evidence_id": evidence_id, "has_notes": bool(notes and notes.strip())},
                    created_at=ts,
                )
            )
            return item

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def upsert_triage_decision(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        finding_id: FindingId,
        classification: FindingClassification | None,
        severity: FindingSeverity | None,
        notes: str | None = None,
    ) -> WorkspaceMutationResult[TriageDecision]:
        """Create or update a finding triage decision and append a ``triage_updated`` Event."""
        ts = utcnow()

        def _mutate(session: Session, _attempt: Attempt) -> TriageDecision:
            decision = session.execute(
                select(TriageDecision).where(
                    TriageDecision.attempt_id == attempt_id,
                    TriageDecision.finding_id == finding_id,
                )
            ).scalar_one_or_none()
            if decision is None:
                decision = TriageDecision(
                    attempt_id=attempt_id,
                    finding_id=finding_id,
                    classification=classification,
                    severity=severity,
                    notes=notes,
                )
                session.add(decision)
            else:
                decision.classification = classification
                decision.severity = severity
                decision.notes = notes

            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="triage_updated",
                    entity_type="triage_decision",
                    entity_id=finding_id,
                    payload={
                        "finding_id": finding_id,
                        "classification": classification,
                        "severity": severity,
                    },
                    created_at=ts,
                )
            )
            return decision

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def create_inbox_reply(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        thread_id: ThreadId,
        reply_text: str,
    ) -> WorkspaceMutationResult[InboxReply]:
        """Append a candidate reply to an existing InboxThread and append an audit Event."""

        def _mutate(session: Session, _attempt: Attempt) -> InboxReply:
            thread = session.execute(
                select(InboxThread).where(
                    InboxThread.attempt_id == attempt_id,
                    InboxThread.thread_id == thread_id,
                )
            ).scalar_one_or_none()
            if thread is None:
                raise SnapshotConsistencyError(
                    f"InboxThread {thread_id!r} does not exist for attempt {attempt_id}."
                )

            reply_timestamps = session.execute(
                select(InboxReply.submitted_at).where(InboxReply.thread_id == thread.id)
            ).scalars().all()
            event_timestamps = session.execute(
                select(Event.created_at).where(
                    Event.attempt_id == attempt_id,
                    Event.entity_id == thread_id,
                    Event.event_type.in_(("inbox_reply_submitted", "inbox_thread_status_updated")),
                )
            ).scalars().all()
            ts = _next_monotonic_utc([*reply_timestamps, *event_timestamps])

            reply = InboxReply(
                thread_id=thread.id,
                reply_text=reply_text,
                submitted_at=ts,
            )
            thread.status = "replied"
            session.add(reply)
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="inbox_reply_submitted",
                    entity_type="inbox_thread",
                    entity_id=thread_id,
                    payload={"thread_id": thread_id},
                    created_at=ts,
                )
            )
            return reply

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def update_inbox_thread_status(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        thread_id: ThreadId,
        status: InboxThreadStatus,
    ) -> WorkspaceMutationResult[InboxThread]:
        """Update an InboxThread's UI state (unread/open/replied) and append an audit Event."""
        ts = utcnow()

        def _mutate(session: Session, _attempt: Attempt) -> InboxThread:
            thread = session.execute(
                select(InboxThread).where(
                    InboxThread.attempt_id == attempt_id,
                    InboxThread.thread_id == thread_id,
                )
            ).scalar_one_or_none()
            if thread is None:
                raise SnapshotConsistencyError(
                    f"InboxThread {thread_id!r} does not exist for attempt {attempt_id}."
                )

            thread.status = status
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="inbox_thread_status_updated",
                    entity_type="inbox_thread",
                    entity_id=thread_id,
                    payload={"thread_id": thread_id, "status": status},
                    created_at=ts,
                )
            )
            return thread

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def save_submission_draft(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        payload: AssessmentSubmissionPayload,
    ) -> WorkspaceMutationResult[AssessmentSubmission]:
        """Save a complete 9-field AssessmentSubmission draft and append an audit Event."""
        ts = utcnow()

        def _mutate(session: Session, _attempt: Attempt) -> AssessmentSubmission:
            submission = _upsert_submission_row(session, attempt_id, payload)
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="submission_draft_saved",
                    entity_type="assessment_submission",
                    entity_id=str(attempt_id),
                    payload={
                        "data_sensitivity": payload.data_sensitivity,
                        "notification_decision": payload.notification_decision,
                    },
                    created_at=ts,
                )
            )
            return submission

        return self._execute_workspace_mutation(attempt_id, expected_revision, _mutate)

    def finalize_submission_atomic(
        self,
        *,
        attempt_id: uuid.UUID,
        expected_revision: int,
        scoring_result: ScoringResult,
        submission_payload: AssessmentSubmissionPayload | None = None,
        model_identifier: str | None = None,
        submitted_at: datetime | None = None,
    ) -> PersistedSubmissionRecord:
        """Atomically persist submission, result, skills, items, provenance, event, and CAS transition."""
        if expected_revision < 1:
            raise ValueError("expected_revision must be >= 1.")
        _verify_scoring_result_for_persistence(attempt_id, scoring_result)
        now_ts = _normalize_optional_utc(submitted_at) or utcnow()

        with write_transaction(self._session_factory) as session:
            attempt = self._load_attempt_for_write(session, attempt_id)
            if attempt.status == "submitted":
                raise AttemptAlreadySubmittedError(
                    f"Attempt {attempt_id} has already been submitted."
                )
            if attempt.revision != expected_revision:
                raise RevisionConflictError(attempt_id, expected_revision, attempt.revision)

            # 1. Persist or replace candidate submission while attempt is still in_progress
            if submission_payload is not None:
                _upsert_submission_row(session, attempt_id, submission_payload)
            else:
                existing_sub = session.execute(
                    select(AssessmentSubmission).where(AssessmentSubmission.attempt_id == attempt_id)
                ).scalar_one_or_none()
                if existing_sub is None:
                    session.add(AssessmentSubmission(attempt_id=attempt_id))

            # 2. Persist AssessmentResult
            session.add(
                AssessmentResult(
                    attempt_id=attempt_id,
                    assessment_version=scoring_result.assessment_version,
                    total_score=scoring_result.total_score,
                    max_total_score=scoring_result.max_total_score,
                    grading_summary_mode=scoring_result.grading_summary_mode,
                    llm_points_awarded=scoring_result.llm_points_awarded,
                    fallback_points_awarded=scoring_result.fallback_points_awarded,
                    scored_at=now_ts,
                )
            )

            # 3. Persist all 3 SkillScore and 38 ScoreItem records
            for skill_res in scoring_result.skill_scores:
                skill_row = SkillScore(
                    attempt_id=attempt_id,
                    skill_id=skill_res.skill_id,
                    skill_name=skill_res.skill_name,
                    raw_score=skill_res.raw_score,
                    score=skill_res.score,
                    max_score=skill_res.max_score,
                    calculated_at=now_ts,
                )
                session.add(skill_row)
                for item_res in skill_res.items:
                    session.add(
                        ScoreItem(
                            skill_score=skill_row,
                            criterion_id=item_res.criterion_id,
                            awarded_points=item_res.awarded_points,
                            max_points=item_res.max_points,
                            passed=item_res.passed,
                            explanation=item_res.explanation,
                            evaluation_rule=item_res.evaluation_rule,
                            created_at=now_ts,
                        )
                    )

            # 4. Persist all 3 ToneGradingProvenance records
            for prov in scoring_result.tone_provenance:
                session.add(
                    ToneGradingProvenance(
                        attempt_id=attempt_id,
                        thread_id=prov.thread_id,
                        criterion_id=prov.criterion_id,
                        evaluation_mode=prov.evaluation_mode,
                        awarded_points=prov.awarded_points,
                        max_points=prov.max_points,
                        llm_attempted=prov.llm_attempted,
                        fallback_triggered=prov.fallback_triggered,
                        fallback_reason=prov.fallback_reason,
                        model_identifier=(model_identifier if prov.llm_attempted else None),
                        created_at=now_ts,
                    )
                )

            # 5. Append attempt_submitted Event BEFORE transitioning Attempt.status to 'submitted'
            session.add(
                Event(
                    attempt_id=attempt_id,
                    event_type="attempt_submitted",
                    entity_type="attempt",
                    entity_id=str(attempt_id),
                    payload={
                        "revision": expected_revision + 1,
                        "total_score": scoring_result.total_score,
                        "grading_summary_mode": scoring_result.grading_summary_mode,
                    },
                    created_at=now_ts,
                )
            )

            # Flush all child inserts & trigger ORM before_insert listeners while Attempt is in_progress
            session.flush()

            # 6. Conditional CAS transition to submitted
            cas_result = session.execute(
                update(Attempt)
                .where(
                    Attempt.id == attempt_id,
                    Attempt.status == "in_progress",
                    Attempt.revision == expected_revision,
                )
                .values(
                    status="submitted",
                    submitted_at=now_ts,
                    revision=expected_revision + 1,
                    updated_at=now_ts,
                )
            )
            if cas_result.rowcount != 1:
                raise RevisionConflictError(attempt_id, expected_revision, None)

            return PersistedSubmissionRecord(
                attempt_id=attempt_id,
                status="submitted",
                revision=expected_revision + 1,
                submitted_at=now_ts,
                scored_at=now_ts,
                scoring_result=scoring_result,
            )


def _upsert_submission_row(
    session: Session,
    attempt_id: uuid.UUID,
    payload: AssessmentSubmissionPayload,
) -> AssessmentSubmission:
    """Create or completely replace the 9 candidate-input fields on AssessmentSubmission."""
    submission = session.execute(
        select(AssessmentSubmission).where(AssessmentSubmission.attempt_id == attempt_id)
    ).scalar_one_or_none()
    if submission is None:
        submission = AssessmentSubmission(
            attempt_id=attempt_id,
            correlated_evidence_ids=list(payload.correlated_evidence_ids),
            timeline_note=payload.timeline_note,
            fact_vs_assumption=dict(payload.fact_vs_assumption),
            data_sensitivity=payload.data_sensitivity,
            regulatory_policy_ids=list(payload.regulatory_policy_ids),
            notification_decision=payload.notification_decision,
            containment_actions=list(payload.containment_actions),
            containment_order=list(payload.containment_order),
            containment_rationale=payload.containment_rationale,
        )
        session.add(submission)
        return submission

    submission.correlated_evidence_ids = list(payload.correlated_evidence_ids)
    submission.timeline_note = payload.timeline_note
    submission.fact_vs_assumption = dict(payload.fact_vs_assumption)
    submission.data_sensitivity = payload.data_sensitivity
    submission.regulatory_policy_ids = list(payload.regulatory_policy_ids)
    submission.notification_decision = payload.notification_decision
    submission.containment_actions = list(payload.containment_actions)
    submission.containment_order = list(payload.containment_order)
    submission.containment_rationale = payload.containment_rationale
    return submission


def _empty_submission_payload() -> AssessmentSubmissionPayload:
    return AssessmentSubmissionPayload(
        correlated_evidence_ids=[],
        timeline_note="",
        fact_vs_assumption={},
        data_sensitivity=None,
        regulatory_policy_ids=[],
        notification_decision=None,
        containment_actions=[],
        containment_order=[],
        containment_rationale="",
    )


def _build_attempt_hydration_response(attempt: Attempt) -> AttemptHydrationResponse:
    attempt_id = _as_uuid(attempt.id)

    evidence_items = [
        HydratedEvidenceItemSchema(
            evidence_id=item.evidence_id,  # type: ignore[arg-type]
            opened_at=_normalize_optional_utc(item.opened_at),
            flag_status=item.flag_status,  # type: ignore[arg-type]
            notes=item.notes,
            updated_at=_normalize_utc(item.updated_at, field_name="evidence_item.updated_at"),
        )
        for item in sorted(attempt.evidence_items, key=lambda row: row.evidence_id)
    ]

    triage_decisions = [
        HydratedTriageDecisionSchema(
            finding_id=decision.finding_id,  # type: ignore[arg-type]
            classification=decision.classification,  # type: ignore[arg-type]
            severity=decision.severity,  # type: ignore[arg-type]
            notes=decision.notes,
            updated_at=_normalize_utc(decision.updated_at, field_name="triage_decision.updated_at"),
        )
        for decision in sorted(attempt.triage_decisions, key=lambda row: row.finding_id)
    ]

    inbox_threads = [
        HydratedInboxThreadSchema(
            thread_id=thread.thread_id,  # type: ignore[arg-type]
            stakeholder_role=thread.stakeholder_role,
            subject=thread.subject,
            status=thread.status,  # type: ignore[arg-type]
            replies=[
                HydratedInboxReplySchema(
                    reply_id=_as_uuid(reply.id),
                    thread_id=thread.thread_id,  # type: ignore[arg-type]
                    reply_text=reply.reply_text,
                    submitted_at=_normalize_optional_utc(reply.submitted_at),
                )
                for reply in sorted(
                    thread.replies,
                    key=lambda row: (
                        _normalize_optional_utc(row.submitted_at) or _MIN_UTC,
                        str(row.id),
                    ),
                )
            ],
        )
        for thread in sorted(
            attempt.inbox_threads,
            key=lambda row: _CANONICAL_THREAD_ORDER.get(row.thread_id, 99),
        )
    ]

    if attempt.submission is not None:
        sub = attempt.submission
        submission_payload = AssessmentSubmissionPayload(
            correlated_evidence_ids=list(sub.correlated_evidence_ids),  # type: ignore[arg-type]
            timeline_note=sub.timeline_note,
            fact_vs_assumption=dict(sub.fact_vs_assumption),  # type: ignore[arg-type]
            data_sensitivity=sub.data_sensitivity,
            regulatory_policy_ids=list(sub.regulatory_policy_ids),  # type: ignore[arg-type]
            notification_decision=sub.notification_decision,
            containment_actions=list(sub.containment_actions),  # type: ignore[arg-type]
            containment_order=list(sub.containment_order),  # type: ignore[arg-type]
            containment_rationale=sub.containment_rationale,
        )
        submission_updated_at = _normalize_utc(
            sub.updated_at,
            field_name="assessment_submission.updated_at",
        )
    else:
        submission_payload = _empty_submission_payload()
        submission_updated_at = None

    persisted_result: SubmitAttemptResponse | None = None
    if attempt.status == "submitted":
        if (
            attempt.result is None
            or len(attempt.skill_scores) != 3
            or len(attempt.tone_provenance) != 3
        ):
            raise SnapshotConsistencyError(
                f"Submitted attempt {attempt_id} is missing persisted assessment results."
            )
        res = attempt.result
        persisted_result = SubmitAttemptResponse(
            attempt_id=attempt_id,
            status="submitted",
            revision=attempt.revision,
            submitted_at=_normalize_utc(attempt.submitted_at, field_name="attempt.submitted_at"),
            scored_at=_normalize_utc(res.scored_at, field_name="assessment_result.scored_at"),
            assessment_version=res.assessment_version,
            total_score=res.total_score,
            max_total_score=res.max_total_score,
            grading_summary_mode=res.grading_summary_mode,  # type: ignore[arg-type]
            llm_points_awarded=res.llm_points_awarded,
            fallback_points_awarded=res.fallback_points_awarded,
            skill_scores=[
                SkillScoreResponse(
                    skill_id=skill.skill_id,  # type: ignore[arg-type]
                    skill_name=skill.skill_name,
                    raw_score=skill.raw_score,
                    score=skill.score,
                    max_score=skill.max_score,
                    items=[
                        ScoreItemResponse(
                            criterion_id=item.criterion_id,
                            awarded_points=item.awarded_points,
                            max_points=item.max_points,
                            passed=item.passed,
                            explanation=item.explanation,
                            evaluation_rule=item.evaluation_rule,
                        )
                        for item in sorted(
                            skill.score_items,
                            key=lambda row: _CANONICAL_CRITERION_ORDER.get(row.criterion_id, 999),
                        )
                    ],
                )
                for skill in sorted(
                    attempt.skill_scores,
                    key=lambda row: _CANONICAL_SKILL_ORDER.get(row.skill_id, 99),
                )
            ],
            tone_provenance=[
                ToneProvenanceResponse(
                    thread_id=prov.thread_id,  # type: ignore[arg-type]
                    criterion_id=prov.criterion_id,  # type: ignore[arg-type]
                    evaluation_mode=prov.evaluation_mode,  # type: ignore[arg-type]
                    awarded_points=prov.awarded_points,
                    max_points=prov.max_points,
                    llm_attempted=prov.llm_attempted,
                    fallback_triggered=prov.fallback_triggered,
                    fallback_reason=prov.fallback_reason,  # type: ignore[arg-type]
                )
                for prov in sorted(
                    attempt.tone_provenance,
                    key=lambda row: _CANONICAL_THREAD_ORDER.get(row.thread_id, 99),
                )
            ],
        )

    return AttemptHydrationResponse(
        attempt_id=attempt_id,
        status=attempt.status,  # type: ignore[arg-type]
        revision=attempt.revision,
        started_at=_normalize_utc(attempt.started_at, field_name="attempt.started_at"),
        submitted_at=_normalize_optional_utc(attempt.submitted_at),
        assessment_version=attempt.assessment_version,
        evidence_items=evidence_items,
        triage_decisions=triage_decisions,
        inbox_threads=inbox_threads,
        submission=submission_payload,
        submission_updated_at=submission_updated_at,
        result=persisted_result,
    )
