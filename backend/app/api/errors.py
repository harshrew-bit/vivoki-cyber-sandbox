"""Shared FastAPI exception handlers mapping service errors to safe HTTP responses."""

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

from app.schemas.submission import ErrorResponse
from app.services.submission_service import (
    InvalidSubmissionRequestError,
    SubmissionAlreadySubmittedError,
    SubmissionAttemptNotFoundError,
    SubmissionPersistenceError,
    SubmissionRevisionConflictError,
    SubmissionScoringError,
    SubmissionUnavailableError,
)
from app.services.workspace_service import (
    WorkspaceAlreadySubmittedError,
    WorkspaceAttemptNotFoundError,
    WorkspaceConsistencyError,
    WorkspacePersistenceError,
    WorkspaceRevisionConflictError,
    WorkspaceUnavailableError,
    WorkspaceValidationError,
)


def _error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, object] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(
        code=code,
        message=message,
        details=details or {},
    )
    return JSONResponse(status_code=status_code, content=payload.model_dump(mode="json"))


def register_exception_handlers(application: FastAPI) -> None:
    """Register centralized exception-to-HTTP handlers without leaking internal details."""

    @application.exception_handler(WorkspaceValidationError)
    @application.exception_handler(InvalidSubmissionRequestError)
    async def _handle_bad_request(_request: Request, exc: Exception) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_request",
            message=str(exc),
        )

    @application.exception_handler(WorkspaceAttemptNotFoundError)
    @application.exception_handler(SubmissionAttemptNotFoundError)
    async def _handle_attempt_not_found(_request: Request, _exc: Exception) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code="attempt_not_found",
            message="Assessment attempt was not found.",
        )

    @application.exception_handler(WorkspaceConsistencyError)
    async def _handle_workspace_resource_not_found(
        _request: Request,
        _exc: WorkspaceConsistencyError,
    ) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_404_NOT_FOUND,
            code="workspace_resource_not_found",
            message="Requested workspace resource was not found for this attempt.",
        )

    @application.exception_handler(WorkspaceAlreadySubmittedError)
    @application.exception_handler(SubmissionAlreadySubmittedError)
    async def _handle_already_submitted(_request: Request, _exc: Exception) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_409_CONFLICT,
            code="attempt_already_submitted",
            message="Assessment attempt has already been submitted.",
        )

    @application.exception_handler(WorkspaceRevisionConflictError)
    @application.exception_handler(SubmissionRevisionConflictError)
    async def _handle_revision_conflict(
        _request: Request,
        exc: WorkspaceRevisionConflictError | SubmissionRevisionConflictError,
    ) -> JSONResponse:
        details: dict[str, object] = {"expected_revision": exc.expected_revision}
        if exc.current_revision is not None:
            details["current_revision"] = exc.current_revision
        return _error_response(
            status_code=status.HTTP_409_CONFLICT,
            code="revision_conflict",
            message="Attempt revision conflict; refresh workspace state and retry.",
            details=details,
        )

    @application.exception_handler(WorkspaceUnavailableError)
    @application.exception_handler(SubmissionUnavailableError)
    async def _handle_unavailable(_request: Request, _exc: Exception) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            code="service_unavailable",
            message="Assessment storage is temporarily busy. Please retry.",
        )

    @application.exception_handler(SubmissionScoringError)
    @application.exception_handler(WorkspacePersistenceError)
    @application.exception_handler(SubmissionPersistenceError)
    @application.exception_handler(Exception)
    async def _handle_internal_error(_request: Request, _exc: Exception) -> JSONResponse:
        return _error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="internal_error",
            message="An internal error occurred while processing the request.",
        )
