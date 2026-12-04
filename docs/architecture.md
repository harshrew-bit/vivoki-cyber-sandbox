# CloudVault Backend Architecture

## 1. Overview

The CloudVault backend is built with **FastAPI**, **Pydantic v2**, **SQLAlchemy 2.0**, and **Alembic**, designed for local development on **SQLite** and production deployment on **PostgreSQL** via `DATABASE_URL`.

Phase 2.1 establishes the backend foundation, configuration, database lifecycle, ORM data model, migrations, and foundational health endpoints without introducing assessment scoring or frontend logic yet.

---

## 2. Directory Layout & Responsibilities

```text
backend/
├── app/
│   ├── __init__.py
│   ├── main.py              # FastAPI app factory and lifespan engine disposal
│   ├── config.py            # Environment-driven Pydantic Settings
│   ├── database.py          # Engine builder, SQLite PRAGMAs, SessionLocal, health query
│   ├── dependencies.py      # Request-scoped get_db() session dependency
│   ├── api/
│   │   ├── __init__.py
│   │   └── routes/
│   │       ├── __init__.py
│   │       └── health.py    # Foundational GET / and GET /health endpoints
│   ├── models/
│   │   ├── __init__.py      # Exports Base and all ORM models for metadata discovery
│   │   ├── base.py          # DeclarativeBase, naming conventions, UUID/timestamp mixins
│   │   ├── attempt.py       # Attempt lifecycle model
│   │   ├── evidence.py      # EvidenceItem interaction state
│   │   ├── event.py         # Append-only candidate action audit log
│   │   ├── triage.py        # TriageDecision finding classifications & severities
│   │   ├── inbox.py         # InboxThread and InboxReply stakeholder communications
│   │   └── score.py         # SkillScore and ScoreItem evaluation records
│   ├── schemas/
│   │   ├── __init__.py
│   │   ├── common.py        # Shared domain literals and ORM base schema
│   │   └── health.py        # RootResponse and HealthResponse schemas
│   └── data/                # Approved Phase 1 assessment artifacts (untouched)
├── alembic/
│   ├── env.py               # Environment-aware online/offline migration runner
│   ├── script.py.mako       # Migration template
│   └── versions/            # Versioned schema migrations
├── tests/                   # Isolated pytest test suite
├── alembic.ini
├── pyproject.toml
├── requirements.txt
└── .env.example
```

### Key Architectural Decisions

1. **Dedicated `models/base.py` and `api/routes/health.py`:** Extracting `Base` (with explicit `MetaData(naming_convention=...)`) into `models/base.py` avoids circular imports and ensures deterministic constraint naming across both SQLite batch migrations and PostgreSQL. Placing routes under `app/api/routes/` prepares clean modular router registration for Phase 2.2.
2. **Portable SQLAlchemy 2.0 Types:** All primary keys and foreign keys use `Uuid(as_uuid=True)` (mapping natively to PostgreSQL `UUID` and SQLite `CHAR(32)`), timestamps use `DateTime(timezone=True)`, and event payloads use portable `JSON`.
3. **Strict Separation of Server-Side Truth:** `backend/app/data/answer_key.json` is never loaded or exposed by foundational routes, and API responses never leak filesystem paths or connection strings.
4. **No Invasive Telemetry:** `events` records only explicit assessment actions (opening/flagging evidence, triage updates, replies, submission) and never implements tab-switch, clipboard, or keystroke monitoring.

---

## 3. Environment Configuration

Configuration is managed by `app.config.Settings` (`pydantic-settings`) reading environment variables or `backend/.env`:

| Variable | Default | Description |
|---|---|---|
| `APP_NAME` | `"CloudVault API"` | Service display name |
| `APP_VERSION` | `"0.1.0"` | API semantic version |
| `ENVIRONMENT` | `"development"` | One of `development`, `test`, `production` |
| `DATABASE_URL` | `"sqlite:///./cloudvault.db"` | SQLAlchemy database URL (SQLite or `postgresql+psycopg://...`) |
| `SQL_ECHO` | `false` | Enables SQLAlchemy SQL logging when `true` |
| `ASSESSMENT_VERSION` | `"1.0.0"` | Active assessment specification version |

---

## 4. Local Setup Instructions

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

# Apply database migrations
alembic upgrade head

# Start the development server
uvicorn app.main:app --reload
```

Verify the running service:
- `GET http://127.0.0.1:8000/` → API metadata (`200 OK`)
- `GET http://127.0.0.1:8000/health` → Database readiness check (`200 OK`, or `503 Service Unavailable` if DB is unreachable)

Run the automated test suite:

```bash
cd backend
pytest -q
```
