"""FastAPI application entrypoint and lifecycle configuration."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.orm import Session, sessionmaker

from app.api.errors import register_exception_handlers
from app.api.routes import (
    attempts_router,
    health_router,
    scenario_router,
    submissions_router,
    workspace_router,
)
from app.config import Settings, get_settings
from app.database import (
    SessionLocal,
    acquire_default_engine_lease,
    release_default_engine_lease,
)
from app.services.scoring.llm_tone import (
    LLMToneCoordinator,
    acquire_shared_llm_tone_coordinator,
    release_shared_llm_tone_coordinator,
)


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    """Manage application startup and ownership-safe disposal of DB and LLM resources."""
    active_settings: Settings = getattr(application.state, "settings", None) or get_settings()
    injected_coordinator = getattr(application.state, "injected_llm_tone_coordinator", None)
    acquired_shared_lease = False
    acquired_engine_lease = False

    try:
        if getattr(application.state, "uses_default_engine", False):
            acquire_default_engine_lease()
            acquired_engine_lease = True

        if injected_coordinator is None and active_settings.llm_tone_enabled:
            application.state.llm_tone_coordinator = acquire_shared_llm_tone_coordinator(
                active_settings
            )
            acquired_shared_lease = True

        yield
    finally:
        if acquired_shared_lease:
            release_shared_llm_tone_coordinator(wait=True)
        elif injected_coordinator is not None:
            shutdown_fn = getattr(injected_coordinator, "shutdown", None)
            if callable(shutdown_fn):
                shutdown_fn(wait=True)

        if acquired_engine_lease:
            release_default_engine_lease()


def create_app(
    *,
    settings: Settings | None = None,
    session_factory: sessionmaker[Session] | None = None,
    llm_tone_coordinator: LLMToneCoordinator | None = None,
) -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    active_settings = settings if settings is not None else get_settings()
    application = FastAPI(
        title=active_settings.app_name,
        version=active_settings.app_version,
        lifespan=lifespan,
    )
    application.state.settings = active_settings
    application.state.db_session_factory = (
        session_factory if session_factory is not None else SessionLocal
    )
    application.state.uses_default_engine = session_factory is None
    application.state.llm_tone_coordinator = llm_tone_coordinator
    application.state.injected_llm_tone_coordinator = llm_tone_coordinator

    register_exception_handlers(application)
    application.include_router(health_router)
    application.include_router(scenario_router)
    application.include_router(attempts_router)
    application.include_router(workspace_router)
    application.include_router(submissions_router)
    return application


app = create_app()
