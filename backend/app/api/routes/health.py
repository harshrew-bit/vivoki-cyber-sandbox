"""Foundational service root and health check routes."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import check_database_connection
from app.dependencies import get_db
from app.schemas.health import HealthResponse, RootResponse

router = APIRouter(tags=["foundation"])


@router.get("/", response_model=RootResponse, status_code=status.HTTP_200_OK)
def read_root(settings: Settings = Depends(get_settings)) -> RootResponse:
    """Return foundational API metadata without exposing internal paths or assessment secrets."""
    return RootResponse(
        service=settings.app_name,
        version=settings.app_version,
        status="ok",
        assessment_version=settings.assessment_version,
    )


@router.get("/health", response_model=HealthResponse, status_code=status.HTTP_200_OK)
def health_check(
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> HealthResponse:
    """Verify service readiness and database connectivity."""
    try:
        check_database_connection(db)
        return HealthResponse(
            status="ok",
            database="connected",
            service=settings.app_name,
            version=settings.app_version,
            environment=settings.environment,
        )
    except SQLAlchemyError:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return HealthResponse(
            status="degraded",
            database="unavailable",
            service=settings.app_name,
            version=settings.app_version,
            environment=settings.environment,
        )
