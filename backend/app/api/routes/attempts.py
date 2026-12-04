"""Thin attempt creation and hydration routes delegating to WorkspaceService.

Security & Access Control Note:
    This local assessment sandbox phase exposes unauthenticated UUID-scoped
    attempt creation and hydration endpoints without user login or RBAC. Any
    caller possessing an ``attempt_id`` can view its workspace state or mutate
    it while ``in_progress``. Production deployment requires candidate session
    authentication binding ``attempt_id`` ownership and per-IP/per-user rate
    limiting on ``POST /api/attempts`` to prevent storage/resource exhaustion.
"""

import uuid

from fastapi import APIRouter, Depends, status

from app.config import Settings
from app.dependencies import get_app_settings, get_workspace_service
from app.schemas.attempt import AttemptHydrationResponse
from app.services.workspace_service import WorkspaceService

router = APIRouter(
    prefix="/api/attempts",
    tags=["attempts"],
)


@router.post(
    "",
    response_model=AttemptHydrationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_attempt(
    service: WorkspaceService = Depends(get_workspace_service),
    settings: Settings = Depends(get_app_settings),
) -> AttemptHydrationResponse:
    """Create a new in-progress assessment attempt seeded with three inbox threads."""
    return service.create_attempt(assessment_version=settings.assessment_version)


@router.get(
    "/{attempt_id}",
    response_model=AttemptHydrationResponse,
    status_code=status.HTTP_200_OK,
)
def get_attempt(
    attempt_id: uuid.UUID,
    service: WorkspaceService = Depends(get_workspace_service),
) -> AttemptHydrationResponse:
    """Return full candidate workspace hydration state (and result if submitted)."""
    return service.get_attempt(attempt_id)
