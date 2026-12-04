"""Repository interfaces, domain persistence exceptions, and snapshot hydrators."""

from app.database import DatabaseLockError
from app.repositories.attempt_repository import (
    AttemptAlreadySubmittedError,
    AttemptNotFoundError,
    AttemptRepository,
    PersistedSubmissionRecord,
    ReconciliationError,
    RepositoryError,
    RevisionConflictError,
    SnapshotConsistencyError,
    WorkspaceMutationResult,
    hydrate_assessment_snapshot,
)

__all__ = [
    "AttemptAlreadySubmittedError",
    "AttemptNotFoundError",
    "AttemptRepository",
    "DatabaseLockError",
    "PersistedSubmissionRecord",
    "ReconciliationError",
    "RepositoryError",
    "RevisionConflictError",
    "SnapshotConsistencyError",
    "WorkspaceMutationResult",
    "hydrate_assessment_snapshot",
]
