"""Tests for foundational root and health endpoints."""

from collections.abc import Generator

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.dependencies import get_db
from app.main import create_app


def test_root_endpoint(client: TestClient) -> None:
    response = client.get("/")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "CloudVault API"
    assert payload["assessment_version"] == "1.0.0"
    assert "answer_key" not in str(payload).lower()


def test_health_endpoint_ok(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["database"] == "connected"
    assert payload["service"] == "CloudVault API"


def test_health_endpoint_degraded_when_database_unavailable() -> None:
    class _BrokenSession:
        def execute(self, *_args: object, **_kwargs: object) -> None:
            raise OperationalError("SELECT 1", {}, Exception("simulated failure"))

        def close(self) -> None:
            return None

    def _broken_db() -> Generator[Session, None, None]:
        yield _BrokenSession()  # type: ignore[misc]

    application = create_app()
    application.dependency_overrides[get_db] = _broken_db
    with TestClient(application) as test_client:
        response = test_client.get("/health")
        assert response.status_code == 503
        payload = response.json()
        assert payload["status"] == "degraded"
        assert payload["database"] == "unavailable"
        assert "sqlite" not in str(payload).lower()
    application.dependency_overrides.clear()
