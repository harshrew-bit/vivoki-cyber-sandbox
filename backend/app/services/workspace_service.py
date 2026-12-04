"""Application-level workspace orchestration service independent of FastAPI/HTTP."""

from collections.abc import Callable, Mapping
from datetime import datetime
from typing import Any, TypeVar
import uuid

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.models import (
    AssessmentSubmission,
    EvidenceItem,
    InboxReply,
    InboxThread,
    TriageDecision,
)
from app.repositories import (
    AttemptAlreadySubmittedError,
    AttemptNotFoundError,
    AttemptRepository,
    DatabaseLockError,
    RepositoryError,
    RevisionConflictError,
    SnapshotConsistencyError,
    WorkspaceMutationResult,
)
from app.schemas.attempt import AttemptHydrationResponse
from app.schemas.common import (
    EvidenceFlagStatus,
    FindingClassification,
    FindingSeverity,
    InboxThreadStatus,
)
from app.schemas.submission import AssessmentSubmissionPayload
from app.services.candidate_content_loader import get_seed_inbox_thread_specs
from app.services.scoring.contracts import EvidenceId, FindingId, ThreadId

T = TypeVar("T")


class WorkspaceServiceError(RuntimeError):
    """Base application-level error raised by ``WorkspaceService``."""


class WorkspaceValidationError(WorkspaceServiceError):
    """Raised when workspace mutation arguments fail domain or schema validation."""


class WorkspaceAttemptNotFoundError(WorkspaceServiceError):
    """Raised when the target attempt does not exist."""


class WorkspaceAlreadySubmittedError(WorkspaceServiceError):
    """Raised when attempting to mutate an already-submitted attempt."""


class WorkspaceRevisionConflictError(WorkspaceServiceError):
    """Raised when ``expected_revision`` does not match the current attempt revision."""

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
            f"Workspace revision conflict for attempt {attempt_id}: expected {expected_revision}"
            + (f", current {current_revision}." if current_revision is not None else ".")
        )
        super().__init__(detail)


class WorkspaceConsistencyError(WorkspaceServiceError):
    """Raised when required workspace scaffolding (e.g. seeded inbox threads) is missing."""


class WorkspaceUnavailableError(WorkspaceServiceError):
    """Raised when database write-lock acquisition times out."""


class WorkspacePersistenceError(WorkspaceServiceError):
    """Raised when an unexpected persistence error prevents workspace mutation."""


class WorkspaceService:
    """Orchestrates candidate workspace mutations via ``AttemptRepository`` CAS primitives."""

    def __init__(self, repository: AttemptRepository) -> None:
        self._repository = repository

    @staticmethod
    def _validate_inputs(attempt_id: uuid.UUID, expected_revision: int) -> None:
        if not isinstance(attempt_id, uuid.UUID):
            raise WorkspaceValidationError("attempt_id must be a valid UUID.")
        if isinstance(expected_revision, bool) or not isinstance(expected_revision, int) or expected_revision < 1:
            raise WorkspaceValidationError("expected_revision must be an integer >= 1.")

    def _translate_call(
        self,
        action: Callable[[], T],
        *,
        attempt_id: uuid.UUID | None = None,
    ) -> T:
        try:
            return action()
        except AttemptNotFoundError as exc:
            raise WorkspaceAttemptNotFoundError(f"Attempt {attempt_id} not found.") from exc
        except AttemptAlreadySubmittedError as exc:
            raise WorkspaceAlreadySubmittedError(
                f"Attempt {attempt_id} is already submitted and immutable."
            ) from exc
        except RevisionConflictError as exc:
            raise WorkspaceRevisionConflictError(
                exc.attempt_id,
                exc.expected_revision,
                exc.current_revision,
            ) from exc
        except SnapshotConsistencyError as exc:
            raise WorkspaceConsistencyError(str(exc)) from exc
        except DatabaseLockError as exc:
            raise WorkspaceUnavailableError("Workspace storage is temporarily busy.") from exc
        except (ValidationError, ValueError) as exc:
            raise WorkspaceValidationError(str(exc)) from exc
        except (SQLAlchemyError, RepositoryError) as exc:
            raise WorkspacePersistenceError("Failed to process workspace operation.") from exc

    def _run_mutation(
        self,
        attempt_id: uuid.UUID,
        expected_revision: int,
        action: Callable[[], WorkspaceMutationResult[T]],
    ) -> WorkspaceMutationResult[T]:
        self._validate_inputs(attempt_id, expected_revision)
        return self._translate_call(action, attempt_id=attempt_id)

    def create_attempt(self, *, assessment_version: str) -> AttemptHydrationResponse:
        """Create a new in-progress attempt seeded with the three candidate inbox threads."""
        if not isinstance(assessment_version, str) or not assessment_version.strip():
            raise WorkspaceValidationError("assessment_version must not be empty.")
        return self._translate_call(
            lambda: self._repository.create_attempt(
                assessment_version=assessment_version,
                inbox_threads=get_seed_inbox_thread_specs(),
            )
        )

    def get_attempt(self, attempt_id: uuid.UUID) -> AttemptHydrationResponse:
        """Hydrate complete candidate workspace state for an in-progress or submitted attempt."""
        if not isinstance(attempt_id, uuid.UUID):
            raise WorkspaceValidationError("attempt_id must be a valid UUID.")
        return self._translate_call(
            lambda: self._repository.get_attempt_state(attempt_id),
            attempt_id=attempt_id,
        )

    def open_evidence(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
        opened_at: datetime | None = None,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Record opening an evidence artifact atomically."""
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.open_evidence(
                attempt_id,
                expected_revision=expected_revision,
                evidence_id=evidence_id,
                opened_at=opened_at,
            ),
        )

    def set_evidence_flag(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
        flag_status: EvidenceFlagStatus,
        changed_at: datetime | None = None,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Update evidence flag status atomically."""
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.set_evidence_flag(
                attempt_id,
                expected_revision=expected_revision,
                evidence_id=evidence_id,
                flag_status=flag_status,
                changed_at=changed_at,
            ),
        )

    def update_evidence_notes(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        evidence_id: EvidenceId,
        notes: str | None,
    ) -> WorkspaceMutationResult[EvidenceItem]:
        """Update analyst notes on an evidence item atomically."""
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.update_evidence_notes(
                attempt_id,
                expected_revision=expected_revision,
                evidence_id=evidence_id,
                notes=notes,
            ),
        )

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
        """Create or update a finding triage decision atomically."""
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.upsert_triage_decision(
                attempt_id,
                expected_revision=expected_revision,
                finding_id=finding_id,
                classification=classification,
                severity=severity,
                notes=notes,
            ),
        )

    def create_inbox_reply(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        thread_id: ThreadId,
        reply_text: str,
        submitted_at: datetime | None = None,
    ) -> WorkspaceMutationResult[InboxReply]:
        """Append a candidate reply to an inbox thread atomically."""
        if not isinstance(reply_text, str) or not reply_text.strip():
            raise WorkspaceValidationError("reply_text must not be empty.")
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.create_inbox_reply(
                attempt_id,
                expected_revision=expected_revision,
                thread_id=thread_id,
                reply_text=reply_text,
                submitted_at=submitted_at,
            ),
        )

    def update_inbox_thread_status(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        thread_id: ThreadId,
        status: InboxThreadStatus,
    ) -> WorkspaceMutationResult[InboxThread]:
        """Update an inbox thread's read/open/replied status atomically."""
        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.update_inbox_thread_status(
                attempt_id,
                expected_revision=expected_revision,
                thread_id=thread_id,
                status=status,
            ),
        )

    def save_submission_draft(
        self,
        attempt_id: uuid.UUID,
        *,
        expected_revision: int,
        payload: AssessmentSubmissionPayload | Mapping[str, Any],
    ) -> WorkspaceMutationResult[AssessmentSubmission]:
        """Save a complete 9-field submission draft replacement atomically."""
        try:
            validated_payload = (
                payload
                if isinstance(payload, AssessmentSubmissionPayload)
                else AssessmentSubmissionPayload.model_validate(payload)
            )
        except ValidationError as exc:
            raise WorkspaceValidationError("Invalid submission draft payload.") from exc

        return self._run_mutation(
            attempt_id,
            expected_revision,
            lambda: self._repository.save_submission_draft(
                attempt_id,
                expected_revision=expected_revision,
                payload=validated_payload,
            ),
        )
