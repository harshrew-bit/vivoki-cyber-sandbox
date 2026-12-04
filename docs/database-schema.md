# CloudVault Database Schema & Migration Guide

## 1. Entity-Relationship Overview

```text
attempts (1) ──┬──< evidence_items (N)      [UNIQUE(attempt_id, evidence_id)]
               ├──< events (N)              [append-only action history]
               ├──< triage_decisions (N)    [UNIQUE(attempt_id, finding_id)]
               ├──< inbox_threads (N)       [UNIQUE(attempt_id, thread_id)]
               │       └──< inbox_replies (N)
               └──< skill_scores (N)        [UNIQUE(attempt_id, skill_id)]
                       └──< score_items (N) [UNIQUE(skill_score_id, criterion_id)]
```

All child foreign keys specify `ON DELETE CASCADE`, and SQLite connections explicitly enable `PRAGMA foreign_keys=ON` on connect (plus `PRAGMA journal_mode=WAL` for file-backed SQLite databases).

---

## 2. Table Definitions & Constraints

### `attempts`
Stores candidate assessment sessions.
- `id`: `UUID` primary key.
- `status`: `VARCHAR(32)` NOT NULL (`CHECK status IN ('in_progress', 'submitted')`).
- `started_at`: `TIMESTAMPTZ` NOT NULL.
- `submitted_at`: `TIMESTAMPTZ` nullable (`CHECK (status != 'submitted') OR (submitted_at IS NOT NULL)`).
- `assessment_version`: `VARCHAR(32)` NOT NULL (default `'1.0.0'`).
- `created_at`, `updated_at`: `TIMESTAMPTZ` NOT NULL.
- **Submitted-Attempt Protection (ORM-level):** `@validates("status")` prevents `submitted → in_progress`, `before_update` blocks modifying any field on an already-submitted attempt (while permitting `in_progress → submitted`), and `before_delete` blocks ordinary ORM deletion of submitted attempts. Direct SQL can bypass ORM listeners, so API/service-layer mutation checks are also required; administrative database `ON DELETE CASCADE` remains intact.
- Index: `ix_attempts_status_created_at (status, created_at)`.

### `evidence_items`
Tracks candidate interactions and notes per evidence artifact within an attempt.
- `id`: `UUID` primary key.
- `attempt_id`: `UUID` FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL.
- `evidence_id`: `VARCHAR(16)` NOT NULL (`CHECK evidence_id IN ('E1'..'E10')`).
- `opened_at`: `TIMESTAMPTZ` nullable (tracks whether/when artifact was opened before flagging).
- `flag_status`: `VARCHAR(32)` NOT NULL (`CHECK flag_status IN ('unreviewed', 'flagged_critical', 'marked_noise')`) — **single source of truth** for candidate flagging state (redundant `is_flagged` boolean removed in revision `04c8a079a4dc`).
- `notes`: `TEXT` nullable.
- `created_at`, `updated_at`: `TIMESTAMPTZ` NOT NULL.
- Constraints/Indexes: `UNIQUE (attempt_id, evidence_id)`, `ix_evidence_items_attempt_id`.

### `events`
Append-only audit trail of explicit candidate assessment actions.
- `id`: `UUID` primary key.
- `attempt_id`: `UUID` FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL.
- `event_type`: `VARCHAR(64)` NOT NULL.
- `entity_type`: `VARCHAR(64)` NOT NULL.
- `entity_id`: `VARCHAR(64)` NOT NULL.
- `payload`: `JSON` NOT NULL.
- `created_at`: `TIMESTAMPTZ` NOT NULL.
- **Append-Only Protection (ORM-level):** No `updated_at` column; SQLAlchemy `before_update` and `before_delete` listeners raise `ValueError` to block ordinary ORM updates and deletions (`Attempt.events` delegates deletion of in-progress attempts strictly to database `ON DELETE CASCADE`). **Limitation:** Bulk SQL operations and direct database access can bypass ORM listeners; this is not cryptographic or tamper-proof audit storage.
- Indexes: `ix_events_attempt_created_at (attempt_id, created_at)`, `ix_events_event_type (event_type)`.

### `triage_decisions`
Stores one current classification and severity assessment per finding per attempt.
- `id`: `UUID` primary key.
- `attempt_id`: `UUID` FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL.
- `finding_id`: `VARCHAR(16)` NOT NULL (`CHECK finding_id IN ('F1','F2','F3','F4','F5')`).
- `classification`: `VARCHAR(32)` nullable (`CHECK classification IS NULL OR classification IN ('True Positive', 'False Positive')`).
- `severity`: `VARCHAR(32)` nullable (`CHECK severity IS NULL OR severity IN ('Critical', 'High', 'Medium', 'Low', 'Informational')`).
- `notes`: `TEXT` nullable.
- `created_at`, `updated_at`: `TIMESTAMPTZ` NOT NULL.
- Constraints/Indexes: `UNIQUE (attempt_id, finding_id)`, `ix_triage_decisions_attempt_id`.

### `inbox_threads`
Represents each stakeholder thread scoped to an attempt.
- `id`: `UUID` primary key.
- `attempt_id`: `UUID` FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL.
- `thread_id`: `VARCHAR(64)` NOT NULL (`CHECK thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')`).
- `stakeholder_role`: `VARCHAR(128)` NOT NULL.
- `subject`: `VARCHAR(256)` NOT NULL.
- `status`: `VARCHAR(32)` NOT NULL (`CHECK status IN ('unread', 'open', 'replied')`).
- `created_at`: `TIMESTAMPTZ` NOT NULL.
- Constraints/Indexes: `UNIQUE (attempt_id, thread_id)`, `ix_inbox_threads_attempt_id`.

### `inbox_replies`
Stores candidate replies linked to an `Attempt` indirectly through `inbox_threads.id` (avoiding duplicate `attempt_id` storage).
- `id`: `UUID` primary key.
- `thread_id`: `UUID` FK → `inbox_threads.id` (`ON DELETE CASCADE`), NOT NULL.
- `reply_text`: `TEXT` NOT NULL (`CHECK length(trim(reply_text)) > 0`).
- `submitted_at`: `TIMESTAMPTZ` NOT NULL.
- Index: `ix_inbox_replies_thread_id_submitted_at (thread_id, submitted_at)`.

### `skill_scores`
Stores final evaluated score per skill (`skill_1`, `skill_2`, `skill_3`) for an attempt.
- `id`: `UUID` primary key.
- `attempt_id`: `UUID` FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL.
- `skill_id`: `VARCHAR(32)` NOT NULL (`CHECK skill_id IN ('skill_1', 'skill_2', 'skill_3')`).
- `score`: `FLOAT` NOT NULL (`CHECK score >= 0 AND score <= max_score`).
- `max_score`: `FLOAT` NOT NULL (`CHECK max_score > 0`).
- `calculated_at`: `TIMESTAMPTZ` NOT NULL.
- Constraints/Indexes: `UNIQUE (attempt_id, skill_id)`, `ix_skill_scores_attempt_id`.

### `score_items`
Stores criterion-level scoring details and penalties under a `SkillScore`.
- `id`: `UUID` primary key.
- `skill_score_id`: `UUID` FK → `skill_scores.id` (`ON DELETE CASCADE`), NOT NULL.
- `criterion_id`: `VARCHAR(32)` NOT NULL.
- `awarded_points`: `FLOAT` NOT NULL (may be negative, e.g., `-3` for red-herring or harmful-action penalties; `CHECK awarded_points <= max_points`).
- `max_points`: `FLOAT` NOT NULL (`CHECK max_points >= 0`).
- `explanation`: `TEXT` NOT NULL.
- `evaluation_rule`: `VARCHAR(128)` NOT NULL.
- `created_at`: `TIMESTAMPTZ` NOT NULL.
- Constraints/Indexes: `UNIQUE (skill_score_id, criterion_id)`, `ix_score_items_skill_score_id`.

---

## 3. Alembic Migration Workflow

Schema management is handled exclusively through **Alembic** (`backend/alembic/`), not `Base.metadata.create_all()` in production.

### Common Commands

Run from `backend/`:

```bash
# Apply all migrations
alembic upgrade head

# Inspect current revision
alembic current

# Roll back the latest migration (or all migrations with 'base')
alembic downgrade -1
alembic downgrade base

# Generate a new migration after model changes
alembic revision --autogenerate -m "describe_schema_change"
```

### SQLite vs. PostgreSQL Notes
- `alembic/env.py` enables `render_as_batch=True` automatically when `DATABASE_URL` uses SQLite, allowing constraint and column alterations on SQLite without manual table recreation scripts.
- Target database selection uses `DATABASE_URL` from `app.config.Settings` (or an explicit `sqlalchemy.url` override when invoked programmatically in tests).
