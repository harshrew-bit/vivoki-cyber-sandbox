"""Thin assessment submission API route delegating to SubmissionService."""

import uuid

from fastapi import APIRouter, Depends, status

from app.dependencies import get_submission_service
from app.schemas.submission import SubmitAttemptRequest, SubmitAttemptResponse
from app.services.submission_service import SubmissionService

router = APIRouter(
    prefix="/api/attempts",
    tags=["submissions"],
)


@router.post(
    "/{attempt_id}/submit",
    response_model=SubmitAttemptResponse,
    status_code=status.HTTP_200_OK,
)
def submit_attempt(
    attempt_id: uuid.UUID,
    body: SubmitAttemptRequest,
    service: SubmissionService = Depends(get_submission_service),
) -> SubmitAttemptResponse:
    """Evaluate and finalize an assessment attempt atomically."""
    return service.submit_attempt(attempt_id, body)
