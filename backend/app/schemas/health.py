"""Pydantic v2 response schemas for root and health endpoints."""

from typing import Literal

from pydantic import BaseModel


class RootResponse(BaseModel):
    """Structured metadata response for GET /."""

    service: str
    version: str
    status: Literal["ok"]
    assessment_version: str


class HealthResponse(BaseModel):
    """Structured health check response for GET /health."""

    status: Literal["ok", "degraded"]
    database: Literal["connected", "unavailable"]
    service: str
    version: str
    environment: str
