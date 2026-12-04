"""Tests for Alembic migration upgrade, data preservation, and downgrade."""

from datetime import datetime, timezone
from pathlib import Path
import uuid

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text

from app.database import create_db_engine

PREVIOUS_TABLES: set[str] = {
    "attempts",
    "evidence_items",
    "events",
    "triage_decisions",
    "inbox_threads",
    "inbox_replies",
    "skill_scores",
    "score_items",
}

HEAD_TABLES: set[str] = PREVIOUS_TABLES | {
    "assessment_submissions",
    "assessment_results",
    "tone_grading_provenance",
}

REV_INITIAL = "fecd5e5f1d93"
REV_PREVIOUS = "04c8a079a4dc"
REV_HEAD = "5b5280a28069"


def _make_alembic_config(db_url: str) -> Config:
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    return alembic_cfg


def test_alembic_upgrade_with_existing_data_downgrade_and_reupgrade(isolated_db_url: str) -> None:
    alembic_cfg = _make_alembic_config(isolated_db_url)

    # 1. Start at previous head (04c8a079a4dc) and seed existing records
    command.upgrade(alembic_cfg, REV_PREVIOUS)
    attempt_id = uuid.uuid4().hex
    skill_score_id = uuid.uuid4().hex
    item_pass_id = uuid.uuid4().hex
    item_fail_id = uuid.uuid4().hex
    now_iso = datetime(2026, 11, 18, 9, 30, tzinfo=timezone.utc).isoformat()

    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert PREVIOUS_TABLES.issubset(set(inspector.get_table_names()))
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO attempts (id, status, started_at, submitted_at, assessment_version, created_at, updated_at) "
                    "VALUES (:id, 'in_progress', :now, NULL, '1.0.0', :now, :now)"
                ),
                {"id": attempt_id, "now": now_iso},
            )
            conn.execute(
                text(
                    "INSERT INTO skill_scores (id, attempt_id, skill_id, score, max_score, calculated_at) "
                    "VALUES (:id, :aid, 'skill_1', 4.0, 35.0, :now)"
                ),
                {"id": skill_score_id, "aid": attempt_id, "now": now_iso},
            )
            conn.execute(
                text(
                    "INSERT INTO score_items (id, skill_score_id, criterion_id, awarded_points, max_points, explanation, evaluation_rule, created_at) "
                    "VALUES (:id, :ssid, 'S1-A1', 4.0, 4.0, 'Opened E1', 'opened_and_flagged', :now)"
                ),
                {"id": item_pass_id, "ssid": skill_score_id, "now": now_iso},
            )
            conn.execute(
                text(
                    "INSERT INTO score_items (id, skill_score_id, criterion_id, awarded_points, max_points, explanation, evaluation_rule, created_at) "
                    "VALUES (:id, :ssid, 'S1-A2', 0.0, 4.0, 'Missed E2', 'opened_and_flagged', :now)"
                ),
                {"id": item_fail_id, "ssid": skill_score_id, "now": now_iso},
            )
    finally:
        engine.dispose()

    # 2. Upgrade from 04c8a079a4dc -> 5b5280a28069; verify existing rows preserved & backfilled
    command.upgrade(alembic_cfg, REV_HEAD)
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert HEAD_TABLES.issubset(set(inspector.get_table_names()))
        assert "revision" in {c["name"] for c in inspector.get_columns("attempts")}
        assert {"skill_name", "raw_score"}.issubset({c["name"] for c in inspector.get_columns("skill_scores")})
        assert "passed" in {c["name"] for c in inspector.get_columns("score_items")}

        prov_uniques = {u["name"] for u in inspector.get_unique_constraints("tone_grading_provenance")}
        assert {"uq_tone_provenance_attempt_thread", "uq_tone_provenance_attempt_criterion"}.issubset(prov_uniques)

        with engine.connect() as conn:
            rev = conn.execute(
                text("SELECT revision FROM attempts WHERE id = :id"),
                {"id": attempt_id},
            ).scalar_one()
            assert rev == 1

            skill_name, raw_score, score = conn.execute(
                text("SELECT skill_name, raw_score, score FROM skill_scores WHERE id = :id"),
                {"id": skill_score_id},
            ).one()
            assert skill_name == "Threat & Evidence Analysis"
            assert raw_score == 4.0
            assert score == 4.0

            passed_ok = conn.execute(
                text("SELECT passed FROM score_items WHERE id = :id"),
                {"id": item_pass_id},
            ).scalar_one()
            passed_fail = conn.execute(
                text("SELECT passed FROM score_items WHERE id = :id"),
                {"id": item_fail_id},
            ).scalar_one()
            assert bool(passed_ok) is True
            assert bool(passed_fail) is False
    finally:
        engine.dispose()

    # 3. Downgrade one revision back to 04c8a079a4dc cleanly while keeping base rows
    command.downgrade(alembic_cfg, REV_PREVIOUS)
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        tables = set(inspector.get_table_names())
        assert "assessment_submissions" not in tables
        assert "assessment_results" not in tables
        assert "tone_grading_provenance" not in tables
        assert "revision" not in {c["name"] for c in inspector.get_columns("attempts")}
        with engine.connect() as conn:
            count = conn.execute(text("SELECT count(*) FROM attempts WHERE id = :id"), {"id": attempt_id}).scalar_one()
            assert count == 1
    finally:
        engine.dispose()

    # 4. Re-upgrade to head successfully
    command.upgrade(alembic_cfg, "head")
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert HEAD_TABLES.issubset(set(inspector.get_table_names()))
    finally:
        engine.dispose()


def test_fresh_database_reaches_latest_head_and_downgrades_to_base(isolated_db_url: str) -> None:
    alembic_cfg = _make_alembic_config(isolated_db_url)

    command.upgrade(alembic_cfg, "head")
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert HEAD_TABLES.issubset(set(inspector.get_table_names()))
    finally:
        engine.dispose()

    command.downgrade(alembic_cfg, "base")
    engine = create_db_engine(isolated_db_url)
    try:
        inspector = inspect(engine)
        assert HEAD_TABLES.isdisjoint(set(inspector.get_table_names()))
    finally:
        engine.dispose()
