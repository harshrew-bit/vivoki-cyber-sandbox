"""API route modules."""

from app.api.routes.attempts import router as attempts_router
from app.api.routes.health import router as health_router
from app.api.routes.scenario import router as scenario_router
from app.api.routes.submissions import router as submissions_router
from app.api.routes.workspace import router as workspace_router

__all__ = [
    "attempts_router",
    "health_router",
    "scenario_router",
    "submissions_router",
    "workspace_router",
]
