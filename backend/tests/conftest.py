"""Isolated pytest fixtures for database, API client, and migrations."""

from collections.abc import Generator
from pathlib import Path
import uuid

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.database import create_db_engine
from app.dependencies import get_db
from app.main import create_app
from app.models import Base


@pytest.fixture()
def isolated_db_url(tmp_path: Path) -> str:
    """Provide an isolated temporary SQLite file URL per test."""
    db_file = tmp_path / f"test_{uuid.uuid4().hex}.db"
    return f"sqlite:///{db_file}"


@pytest.fixture()
def db_engine(isolated_db_url: str) -> Generator[Engine, None, None]:
    """Create an isolated SQLAlchemy engine with full schema and dispose it afterward."""
    test_engine = create_db_engine(isolated_db_url)
    Base.metadata.create_all(bind=test_engine)
    try:
        yield test_engine
    finally:
        Base.metadata.drop_all(bind=test_engine)
        test_engine.dispose()


@pytest.fixture()
def db_session(db_engine: Engine) -> Generator[Session, None, None]:
    """Yield an isolated SQLAlchemy session backed by the test engine."""
    testing_session_local = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    session = testing_session_local()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(db_engine: Engine) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to the isolated test database."""
    testing_session_local = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )

    def _override_get_db() -> Generator[Session, None, None]:
        db = testing_session_local()
        try:
            yield db
        finally:
            db.close()

    application = create_app()
    application.dependency_overrides[get_db] = _override_get_db
    with TestClient(application) as test_client:
        yield test_client
    application.dependency_overrides.clear()
