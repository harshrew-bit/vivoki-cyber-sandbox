"""Application-level submission orchestration service independent of FastAPI/HTTP."""

import asyncio
from collections.abc import Mapping
import concurrent.futures
from typing import Any
import uuid

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.config import Settings, get_settings
from app.repositories import (
    AttemptAlreadySubmittedError,
    AttemptNotFoundError,
    AttemptRepository,
    DatabaseLockError,
    PersistedSubmissionRecord,
    ReconciliationError,
    RepositoryError,
    RevisionConflictError,
    SnapshotConsistencyError,
)
from app.schemas.submission import (
    ScoreItemResponse,
    SkillScoreResponse,
    SubmitAttemptRequest,
    SubmitAttemptResponse,
    ToneProvenanceResponse,
)
from app.services.scoring.engine import (
    ScoringEngineError,
    evaluate_deterministic_assessment,
)
from app.services.scoring.llm_tone import (
    CoordinatorConfigurationError,
    LLMToneCoordinator,
    evaluate_tone_and_reconcile,
)


class SubmissionServiceError(RuntimeError):
    """Base application-level error raised by ``SubmissionService``."""


class InvalidSubmissionRequestError(SubmissionServiceError):
    """Raised when attempt_id or SubmitAttemptRequest fails strict validation."""


class SubmissionAttemptNotFoundError(SubmissionServiceError):
    """Raised when the target attempt does not exist."""


class SubmissionAlreadySubmittedError(SubmissionServiceError):
    """Raised when submitting an already-submitted attempt."""


class SubmissionRevisionConflictError(SubmissionServiceError):
    """Raised when expected_revision is stale before scoring or at final CAS."""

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
            f"Submission revision conflict for attempt {attempt_id}: expected {expected_revision}"
            + (f", current {current_revision}." if current_revision is not None else ".")
        )
        super().__init__(detail)


class SubmissionScoringError(SubmissionServiceError):
    """Raised when deterministic evaluation or coordinator configuration fails."""


class SubmissionUnavailableError(SubmissionServiceError):
    """Raised when database write-lock acquisition times out during finalization."""


class SubmissionPersistenceError(SubmissionServiceError):
    """Raised when final atomic persistence fails (without exposing internal secrets/SQL)."""


class SubmissionService:
    """Orchestrates validation, snapshot hydration, pure scoring, optional LLM tone, and atomic persistence."""

    def __init__(
        self,
        repository: AttemptRepository,
        *,
        settings: Settings | None = None,
        coordinator: LLMToneCoordinator | None = None,
    ) -> None:
        self._repository = repository
        self._settings = settings
        self._coordinator = coordinator

    def submit_attempt(
        self,
        attempt_id: uuid.UUID,
        request: SubmitAttemptRequest | Mapping[str, Any],
    ) -> SubmitAttemptResponse:
        """Execute the 6-step assessment submission sequence without holding DB locks during scoring."""
        # Step 1: Validate request structure (including strict 9-field replacement payload if supplied)
        if not isinstance(attempt_id, uuid.UUID):
            raise InvalidSubmissionRequestError("attempt_id must be a valid UUID.")
        try:
            validated_request = (
                request
                if isinstance(request, SubmitAttemptRequest)
                else SubmitAttemptRequest.model_validate(request)
            )
        except ValidationError as exc:
            raise InvalidSubmissionRequestError("Invalid submission request payload.") from exc

        # Step 2: Read and hydrate immutable AssessmentSnapshot in a short read transaction
        #         (closes read transaction completely before deterministic or LLM evaluation).
        try:
            _hydrated_revision, snapshot = self._repository.load_snapshot_for_submission(
                attempt_id,
                expected_revision=validated_request.expected_revision,
                submission_override=validated_request.submission,
            )
        except AttemptNotFoundError as exc:
            raise SubmissionAttemptNotFoundError(f"Attempt {attempt_id} not found.") from exc
        except AttemptAlreadySubmittedError as exc:
            raise SubmissionAlreadySubmittedError(
                f"Attempt {attempt_id} has already been submitted."
            ) from exc
        except RevisionConflictError as exc:
            raise SubmissionRevisionConflictError(
                exc.attempt_id,
                exc.expected_revision,
                exc.current_revision,
            ) from exc
        except SnapshotConsistencyError as exc:
            raise SubmissionPersistenceError("Persisted workspace state is inconsistent.") from exc
        except (SQLAlchemyError, RepositoryError) as exc:
            raise SubmissionPersistenceError("Failed to read attempt for submission.") from exc

        # Step 3: Pure deterministic evaluation (no DB transaction/connection held)
        try:
            baseline = evaluate_deterministic_assessment(snapshot)
        except ScoringEngineError as exc:
            raise SubmissionScoringError("Deterministic assessment evaluation failed.") from exc

        # Step 4: Optional bounded LLM tone evaluation & reconciliation (no DB lock held)
        active_settings = (
            self._settings
            if self._settings is not None
            else (self._coordinator._settings if self._coordinator is not None else get_settings())
        )
        try:
            scoring_result = evaluate_tone_and_reconcile(
                snapshot,
                baseline,
                coordinator=self._coordinator,
                settings=active_settings,
            )
        except (asyncio.CancelledError, concurrent.futures.CancelledError):
            raise
        except CoordinatorConfigurationError as exc:
            raise SubmissionScoringError(
                "Tone evaluation coordinator configuration conflict."
            ) from exc
        except Exception as exc:
            raise SubmissionScoringError("Assessment tone reconciliation failed.") from exc

        # Step 5: Atomic final persistence and conditional CAS transition
        model_identifier = active_settings.llm_model if active_settings.llm_tone_enabled else None
        try:
            persisted = self._repository.finalize_submission_atomic(
                attempt_id=attempt_id,
                expected_revision=validated_request.expected_revision,
                scoring_result=scoring_result,
                submission_payload=validated_request.submission,
                model_identifier=model_identifier,
            )
        except AttemptNotFoundError as exc:
            raise SubmissionAttemptNotFoundError(f"Attempt {attempt_id} not found.") from exc
        except AttemptAlreadySubmittedError as exc:
            raise SubmissionAlreadySubmittedError(
                f"Attempt {attempt_id} has already been submitted."
            ) from exc
        except RevisionConflictError as exc:
            raise SubmissionRevisionConflictError(
                exc.attempt_id,
                exc.expected_revision,
                exc.current_revision,
            ) from exc
        except DatabaseLockError as exc:
            raise SubmissionUnavailableError("Assessment storage is temporarily busy.") from exc
        except (ReconciliationError, SnapshotConsistencyError, SQLAlchemyError, RepositoryError, ValueError) as exc:
            raise SubmissionPersistenceError("Failed to persist assessment submission.") from exc

        # Step 6: Return candidate-safe response (no secrets, answer keys, or raw internals)
        return _to_submit_response(persisted)


def _to_submit_response(persisted: PersistedSubmissionRecord) -> SubmitAttemptResponse:
    result = persisted.scoring_result
    return SubmitAttemptResponse(
        attempt_id=persisted.attempt_id,
        status=persisted.status,
        revision=persisted.revision,
        submitted_at=persisted.submitted_at,
        scored_at=persisted.scored_at,
        assessment_version=result.assessment_version,
        total_score=result.total_score,
        max_total_score=result.max_total_score,
        grading_summary_mode=result.grading_summary_mode,
        llm_points_awarded=result.llm_points_awarded,
        fallback_points_awarded=result.fallback_points_awarded,
        skill_scores=[
            SkillScoreResponse(
                skill_id=skill.skill_id,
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
                    for item in skill.items
                ],
            )
            for skill in result.skill_scores
        ],
        tone_provenance=[
            ToneProvenanceResponse(
                thread_id=prov.thread_id,
                criterion_id=prov.criterion_id,
                evaluation_mode=prov.evaluation_mode,
                awarded_points=prov.awarded_points,
                max_points=prov.max_points,
                llm_attempted=prov.llm_attempted,
                fallback_triggered=prov.fallback_triggered,
                fallback_reason=prov.fallback_reason,
            )
            for prov in result.tone_provenance
        ],
    )
