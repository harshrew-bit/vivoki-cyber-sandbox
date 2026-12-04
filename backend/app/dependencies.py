"""FastAPI dependency injection helpers for DB sessions, repositories, services, and LLM coordinator."""

from collections.abc import Generator

from fastapi import Depends, Request
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings, get_settings
from app.database import SessionLocal
from app.repositories import AttemptRepository
from app.services.scoring.llm_tone import LLMToneCoordinator, get_shared_llm_tone_coordinator
from app.services.submission_service import SubmissionService
from app.services.workspace_service import WorkspaceService


def get_app_settings(request: Request) -> Settings:
    """Return active application settings (supporting app-level test overrides)."""
    state_settings = getattr(request.app.state, "settings", None)
    if isinstance(state_settings, Settings):
        return state_settings
    return get_settings()


def get_session_factory(request: Request) -> sessionmaker[Session]:
    """Return the application-configured sessionmaker for repository/DB access."""
    state_factory = getattr(request.app.state, "db_session_factory", None)
    if state_factory is not None:
        return state_factory
    return SessionLocal


def get_db(
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> Generator[Session, None, None]:
    """Provide a request-scoped database session for routes that execute queries directly."""
    db = session_factory()
    try:
        yield db
    finally:
        db.close()


def get_llm_tone_coordinator(
    request: Request,
    settings: Settings = Depends(get_app_settings),
) -> LLMToneCoordinator | None:
    """Return the process-wide or app-injected LLM tone coordinator when enabled."""
    if not settings.llm_tone_enabled:
        return None
    state_coordinator = getattr(request.app.state, "llm_tone_coordinator", None)
    if state_coordinator is not None and not getattr(state_coordinator, "is_closed", False):
        return state_coordinator
    return get_shared_llm_tone_coordinator(settings)


def get_attempt_repository(
    session_factory: sessionmaker[Session] = Depends(get_session_factory),
) -> AttemptRepository:
    """Provide an AttemptRepository backed by the configured session factory."""
    return AttemptRepository(session_factory)


def get_workspace_service(
    repository: AttemptRepository = Depends(get_attempt_repository),
) -> WorkspaceService:
    """Provide a request-scoped WorkspaceService backed by AttemptRepository."""
    return WorkspaceService(repository)


def get_submission_service(
    repository: AttemptRepository = Depends(get_attempt_repository),
    settings: Settings = Depends(get_app_settings),
    coordinator: LLMToneCoordinator | None = Depends(get_llm_tone_coordinator),
) -> SubmissionService:
    """Provide a request-scoped SubmissionService sharing the configured coordinator."""
    return SubmissionService(
        repository,
        settings=settings,
        coordinator=coordinator,
    )
