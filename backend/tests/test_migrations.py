"""Tests for Alembic migration upgrade and downgrade on an isolated database."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from app.database import create_db_engine

EXPECTED_TABLES: set[str] = {
    "attempts",
    "evidence_items",
    "events",
    "triage_decisions",
    "inbox_threads",
    "inbox_replies",
    "skill_scores",
    "score_items",
}

PREVIOUS_REVISION = "fecd5e5f1d93"
HEAD_REVISION = "04c8a079a4dc"


def _make_alembic_config(db_url: str) -> Config:
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    return alembic_cfg


def test_alembic_upgrade_and_downgrade(isolated_db_url: str) -> None:
    alembic_cfg = _make_alembic_config(isolated_db_url)

    # 1. Start at previous revision (fecd5e5f1d93) where is_flagged existed
    command.upgrade(alembic_cfg, PREVIOUS_REVISION)
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert EXPECTED_TABLES.issubset(set(inspector.get_table_names()))
        cols_prev = {c["name"] for c in inspector.get_columns("evidence_items")}
        assert "is_flagged" in cols_prev
    finally:
        engine.dispose()

    # 2. Upgrade from previous revision to head (removes is_flagged, keeps unique constraint)
    command.upgrade(alembic_cfg, HEAD_REVISION)
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        cols_head = {c["name"] for c in inspector.get_columns("evidence_items")}
        assert "is_flagged" not in cols_head
        assert "flag_status" in cols_head
        unique_names = {u["name"] for u in inspector.get_unique_constraints("evidence_items")}
        assert "uq_evidence_items_attempt_evidence" in unique_names
    finally:
        engine.dispose()

    # 3. Downgrade to previous revision (restores is_flagged)
    command.downgrade(alembic_cfg, PREVIOUS_REVISION)
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        cols_back = {c["name"] for c in inspector.get_columns("evidence_items")}
        assert "is_flagged" in cols_back
    finally:
        engine.dispose()

    # 4. Upgrade again to head
    command.upgrade(alembic_cfg, "head")
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        cols_reup = {c["name"] for c in inspector.get_columns("evidence_items")}
        assert "is_flagged" not in cols_reup
        unique_names = {u["name"] for u in inspector.get_unique_constraints("evidence_items")}
        assert "uq_evidence_items_attempt_evidence" in unique_names
    finally:
        engine.dispose()

    # 5. Downgrade cleanly to base
    command.downgrade(alembic_cfg, "base")
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert EXPECTED_TABLES.isdisjoint(set(inspector.get_table_names()))
    finally:
        engine.dispose()
