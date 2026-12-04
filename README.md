# CloudVault

CloudVault is an interactive **Cybersecurity & Compliance Skills Assessment Sandbox** inspired by Vivoki. It places a security-analyst candidate inside a simulated multi-vector cloud data-exposure incident (**`INC-2026-0142`** at fictional **Acme FinTech Ltd.** / **Acme FinTech EU Ltd.**) to evaluate evidence triage, regulatory/risk judgment, and executive stakeholder communication.

> [!NOTE]
> **Assessment Sandbox Only:** CloudVault is a local/evaluation assessment sandbox implementation—**not** a production incident-response platform and **not** production-ready without authentication, authorization, rate limiting, and live target-environment verification (see [Security Boundaries and Limitations](#9-security-boundaries-and-limitations)).

---

## 1. Project Overview

In incident `INC-2026-0142`, SOC SIEM correlation opens a composite alert involving:
1. Unauthorized public-read bucket policy modification (`PutBucketPolicy`) on production KYC storage `acme-kyc-prod`.
2. Subsequent unauthenticated external bulk `GetObject` downloads across KYC export and UUID-keyed object paths.
3. Endpoint DLP detection of `Restricted / KYC-PII` export rows pasted into a public AI tool (`chatprompt.ai`), occurring alongside benign operational activity and blocked edge WAF probes.

Candidates investigate the artifacts in an editorial Next.js workspace backed by a FastAPI + SQLAlchemy API that tracks explicit actions, enforces revision-controlled state transitions, and persists reconciled scoring results upon final submission.

---

## 2. Assessment Experience

The candidate interface exposes four primary workspace views and an overview tab scoped to an attempt URL (`/attempts/[attemptId]`):

- **Evidence Vault (`EvidenceVault`):** Browse 10 Markdown artifacts (`E1`–`E10`), filter by review status, inspect rendered artifacts (opening is tracked via backend events before flagging is enabled), mark critical evidence or noise, record analyst notes, and construct root-cause evidence correlations plus a chronological timeline narrative.
- **Triage & Compliance Workspace (`TriageWorkspace`):** Classify 5 SIEM/security findings (`F1`–`F5`) as `True Positive` or `False Positive`, assign severity (`Critical`–`Informational`), record triage rationales, classify data sensitivity tier, map applicable regulatory/control frameworks while avoiding distractors, select an escalation/notification decision, prioritize safe containment actions, and explain containment vs. evidence-preservation trade-offs.
- **Stakeholder Inbox (`StakeholderInbox`):** Review and reply separately to 3 stakeholder threads (`dpo_legal`, `client_security`, `marketing_manager`) while maintaining factual scope discipline and explicit next-step ownership/ETAs.
- **Assessment Summary & Results (`AssessmentSummary`):**
  - Classify 3 Fact-vs-Assumption statements (`FVA-1`–`FVA-3`).
  - Review strictly server-confirmed persisted responses across all 4 modules in `PreSubmissionReview` (with amber indicators separating unsaved browser edits and blocking submission while local drafts remain unsaved).
  - Confirm permanent submission via explicit two-step confirmation (`SubmitConfirmationPanel`), transitioning cleanly into read-only `PostSubmissionResults`.

### Assessed Skills & Scoring Model (`100` Points Total, `38` Criteria)

| Skill ID | Competency | Max Points | Score Floor | Persisted Criteria |
|---|---|---:|---:|---:|
| `skill_1` | Threat & Evidence Analysis | `35` | `0` | `12` |
| `skill_2` | Compliance & Risk Triage | `35` | `0` | `14` |
| `skill_3` | Stakeholder & Crisis Communication | `30` | `0` | `12` |
| **Total** | **CloudVault Assessment** | **`100`** | **`0`** | **`38`** |

- **`94` Strictly Deterministic Points:** Skill 1 (`35`), Skill 2 (`35`), and Skill 3 factual accuracy, next-step/owner/ETA, and prohibited-claim avoidance (`24`) are always evaluated deterministically.
- **Up to `6` Optional LLM Tone Points + Deterministic Fallback:** The remaining `6` points (`2` points per stakeholder reply across `S3-DPO-TONE`, `S3-CLI-TONE`, `S3-MKT-TONE`) can optionally use an OpenAI-compatible HTTP chat-completions grader (`LLM_TONE_ENABLED=true`). Whenever disabled, missing an API key, overloaded, timed out, or malformed, the backend executes deterministic tone/structure fallback heuristics (`120`–`4,000` characters, formatting/salutation markers, courtesy markers, and absence of hostile markers).

---

## 3. Technology Stack

### Implemented & Verified Stack

| Layer | Technologies & Packages (`package.json` / `requirements.txt`) | Notes |
|---|---|---|
| **Frontend** | Next.js (`^15.3.0`, built on `15.5.29`), React (`^19.1.0`), TypeScript (`^5.8.3`), Tailwind CSS (`^4.1.0`, `@tailwindcss/postcss`), `lucide-react` (`^0.487.0`), `react-markdown` (`^10.1.0`), `remark-gfm` (`^4.0.1`) | App Router (`/` and `/attempts/[attemptId]`) + server-side `/api/[...path]` proxy. |
| **Backend** | FastAPI (`>=0.115.0,<1.0.0`), Uvicorn (`>=0.32.0,<1.0.0`), Pydantic (`>=2.9.0,<3.0.0`), `pydantic-settings` (`>=2.6.0,<3.0.0`), SQLAlchemy (`>=2.0.35,<2.1.0`), Alembic (`>=1.14.0,<2.0.0`), `httpx` (`>=0.27.0,<1.0.0`) | Synchronous FastAPI routes, DI via `dependencies.py`, isolated data loaders, bounded `LLMToneCoordinator`. |
| **Database (Local Verified)** | SQLite (`sqlite:///./cloudvault.db` default) | SQLite is the independently tested database configuration (`WAL` journal mode on file-backed databases, `PRAGMA foreign_keys=ON`, and `BEGIN IMMEDIATE` write locking configured in `database.py`, backed by dedicated model, constraint, migration, and concurrency tests within the `133`-test backend suite). |
| **Testing & Tooling** | `pytest` (`>=8.3.0,<9.0.0`), Vitest (`^3.1.1`), `@testing-library/react` (`^16.3.0`), `jsdom` (`^26.1.0`), ESLint (`^9.24.0`, `eslint-config-next`) | Backend unit/repository/API tests and mocked-API frontend component/store tests. |

### Implemented Paths Not Live-Verified in This Repository

- **PostgreSQL (`psycopg[binary] >=3.2.0,<4.0.0`):** Engine configuration (`READ COMMITTED`, `pool_pre_ping`), row-level `SELECT ... FOR UPDATE`, and Alembic migrations support `postgresql+psycopg://...`, but **no live PostgreSQL test run or staging verification has been performed**.
- **External LLM Endpoint (`httpx.Client`):** HTTP transport and JSON validation for `LLM_API_BASE_URL` are implemented, but **automated tests use mocked/fake provider clients rather than live external LLM API requests**.

*(Neither `backend/pyproject.toml` nor `frontend/package.json` declares a strict minimum Python or Node.js engine version; see [Prerequisites and Environment](#6-prerequisites-and-environment) for observed tested runtimes.)*

---

## 4. Architecture Overview

```text
Browser UI (EvidenceVault / TriageWorkspace / StakeholderInbox / AssessmentSummary)
   │  AttemptStore (lifted WorkspaceDraftState) + SerializedRevisionQueue (FIFO expected_revision)
   ▼
Next.js App Router & Same-Origin Proxy (/api/[...path])
   │  Strict path allowlist, hop-by-hop header stripping, bounded timeout
   ▼
FastAPI Backend (/api/scenario, /api/attempts, /api/attempts/{id}/workspace/*, /submit)
   │  WorkspaceService & SubmissionService → AttemptRepository (CAS + write_transaction)
   ▼
SQLite (local) / PostgreSQL (target)   +   Pure Scoring Engine & Optional LLMToneCoordinator
```

Key architectural invariants:
- **`AttemptStore` & `WorkspaceDraftState` (`frontend/src/lib/state/attempt-store.tsx`):** Lifts unsaved local edits into shared store state so edits survive tab switching across workspaces, network errors, and `409` rehydrations, clearing selectively upon server confirmation.
- **`SerializedRevisionQueue` (`frontend/src/lib/state/mutation-queue.ts`):** Executes mutations strictly one-at-a-time with the latest confirmed `revision` as `expected_revision`, halts queued downstream mutations on `409 revision_conflict` or `409 attempt_already_submitted`, and atomically locks read-only on completed submission.
- **Atomic Submission:** `SubmissionService` hydrates an immutable snapshot in a short read transaction, runs pure deterministic scoring + optional bounded LLM tone evaluation with zero DB locks held, then atomically persists results and flips `status = "submitted"` via a conditional CAS `UPDATE`.

For full architectural details and sequence diagrams, see [docs/architecture.md](docs/architecture.md).

---

## 5. Repository Structure

```text
vivoki-cyber-sandbox/
├── README.md
├── backend/
│   ├── .env.example              # Backend DB & optional LLM_* configuration template
│   ├── alembic.ini               # Alembic configuration
│   ├── alembic/
│   │   ├── env.py                # SQLite/PostgreSQL online/offline migration runner
│   │   └── versions/             # 3 schema migrations ending at 5b5280a28069
│   ├── app/
│   │   ├── main.py               # FastAPI factory & lifespan leases (DB engine + LLM coordinator)
│   │   ├── config.py             # Pydantic BaseSettings
│   │   ├── database.py           # Engine, SQLite PRAGMAs/BEGIN IMMEDIATE, transaction managers
│   │   ├── dependencies.py       # Request-scoped service/repository DI helpers
│   │   ├── api/                  # Thin route handlers (health, scenario, attempts, workspace, submissions) & errors.py
│   │   ├── models/               # 11 SQLAlchemy 2.0 ORM models + immutability/append-only listeners
│   │   ├── repositories/         # AttemptRepository (hydration, CAS writes, atomic submission)
│   │   ├── schemas/              # Strict Pydantic v2 request/response contracts
│   │   ├── services/             # candidate_content_loader, data_loader, workspace_service, submission_service, scoring/
│   │   └── data/                 # Scenario bundle, evidence Markdown, inbox threads, rubric.json, answer_key.json
│   ├── pyproject.toml            # Pytest options
│   ├── requirements.txt          # Backend Python dependencies
│   └── tests/                    # 19 pytest test files
├── frontend/
│   ├── .env.example              # Frontend proxy configuration template (BACKEND_API_URL, BACKEND_API_TIMEOUT_MS)
│   ├── next.config.ts            # Next.js config (reactStrictMode, poweredByHeader: false)
│   ├── package.json              # Scripts and frontend dependencies
│   ├── tsconfig.json / vitest.config.ts / eslint.config.mjs
│   └── src/
│       ├── app/                  # App Router pages (/, /attempts/[attemptId]) & /api/[...path] proxy route
│       ├── components/           # attempt/, evidence/, triage/, inbox/, summary/, shell/, __tests__/
│       ├── lib/                  # api/ (client + types), proxy/, state/ (AttemptStore + queue), storage/
│       ├── styles/tokens.css     # Editorial palette and typographic CSS variables
│       └── test-utils/           # Deterministic test fixtures
└── docs/
    ├── api-reference.md          # Authoritative HTTP API, schema, CAS & proxy reference
    ├── architecture.md           # Full-stack system architecture & data flows
    ├── database-schema.md        # 11-table schema, Mermaid ERD, CAS & migration reference
    ├── scoring.md                # Internal evaluator specification (not candidate-facing)
    ├── assessment-design.md      # Internal scenario design overview
    ├── compliance-assumptions.md # Internal regulatory & policy rationale
    ├── evidence-catalog.md       # Internal evidence & red-herring catalog
    └── scenario-timeline.md      # Internal incident timeline & facts/unknowns table
```

---

## 6. Prerequisites and Environment

### Observed Tested Runtimes
Minimum supported versions are not pinned in `backend/pyproject.toml` or `frontend/package.json` (beyond `@types/node: ^22.14.0` in `frontend/package.json`). All repository checks in this environment were executed and verified on:
- **Python:** `3.12.10` (`backend/.venv`)
- **Node.js / npm:** `Node v26.13.1` / `npm 11.20.0`

### Environment Configuration
Never commit real `.env` files or API keys (`.env` and `.env.*` are ignored by `.gitignore`, while `.env.example` templates remain tracked).

- **Backend ([backend/.env.example](backend/.env.example) → copy to `backend/.env`):**
  - Core settings: `APP_NAME` (`"CloudVault API"`), `APP_VERSION` (`"0.1.0"`), `ENVIRONMENT` (`"development"` | `"test"` | `"production"`), `DATABASE_URL` (default `"sqlite:///./cloudvault.db"`), `SQL_ECHO` (`false`), `ASSESSMENT_VERSION` (`"1.0.0"`).
  - Optional LLM tone settings (disabled by default; applies only to Skill 3 tone): `LLM_TONE_ENABLED` (`false`), `LLM_API_KEY` (`""`), `LLM_API_BASE_URL` (`"https://api.openai.com/v1/chat/completions"`), `LLM_MODEL` (`"gpt-4o-mini"`), `LLM_REQUEST_TIMEOUT_SECONDS` (`3.5`), `LLM_SUBMISSION_DEADLINE_SECONDS` (`5.0`), `LLM_MAX_CONCURRENCY` (`8`), `LLM_ADMISSION_WAIT_SECONDS` (`0.05`).
- **Frontend ([frontend/.env.example](frontend/.env.example) → copy to `frontend/.env.local` if customizing):**
  - `BACKEND_API_URL` (`http://127.0.0.1:8000`)
  - `BACKEND_API_TIMEOUT_MS` (`15000`, capped at `120000` inside `forward-backend.ts`)

---

## 7. Local Development Setup

Run backend and frontend servers in two terminals from the repository root:

### Terminal 1 — Backend (FastAPI + SQLite + Alembic)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

# Initialize / migrate database schema to latest head (5b5280a28069)
alembic upgrade head

# Start FastAPI development server (http://127.0.0.1:8000)
uvicorn app.main:app --reload
```

### Terminal 2 — Frontend (Next.js App Router + Same-Origin Proxy)
```bash
cd frontend
npm ci
cp .env.example .env.local

# Start Next.js development server (http://localhost:3000)
npm run dev
```

For a local production Next.js server build instead of `npm run dev`:
```bash
cd frontend
npm run build
npm run start
```

### Health Check & Verification
- Backend root metadata: `curl http://127.0.0.1:8000/` (`200 OK`, `status: "ok"`)
- Backend DB readiness: `curl http://127.0.0.1:8000/health` (`200 OK`, `database: "connected"`, or `503 Service Unavailable` if DB is unreachable)
- Frontend proxied DB health check: `curl http://localhost:3000/api/health`
- Open `http://localhost:3000/` in your browser to view the briefing page and start or resume an attempt.

---

## 8. Testing and Validation

### Backend Suite (`pytest`)
```bash
cd backend
./.venv/bin/pytest -v
```
- **Latest verified run:** `133 passed, 1 warning` across `19` test files (pre-existing `StarletteDeprecationWarning` from `fastapi/testclient.py`). Covers data-loader immutability, DB models & ORM listeners, Alembic SQLite migrations, deterministic evaluators (`skill1`–`skill3`), concurrency/CAS races, and mocked `LLMToneCoordinator` failure/timeout/fallback handling.

### Frontend Suite (`Vitest`, TypeScript, ESLint, Next.js Production Build)
```bash
cd frontend
npm test
npm run typecheck
npm run lint
npm run build
```
- **Latest verified runs:**
  - `npm test` (`vitest run`): `39 passed` across `9` test files (mocked `CloudVaultApiClient` in `jsdom`).
  - `npm run typecheck` (`tsc --noEmit`): passed (`0` errors).
  - `npm run lint` (`eslint .`): passed (`0` errors/warnings).
  - `npm run build` (`next build`): production build succeeded (`/`, `/_not-found`, `/api/[...path]`, `/attempts/[attemptId]`).

*(Test counts and build outputs reflect the latest verified milestone in this repository and will change as tests or features evolve.)*

---

## 9. Security Boundaries and Limitations

This repository implements an evaluation sandbox and **must not be treated as production-ready** without addressing the gaps below:

- **No Authentication, Session Binding, or Rate Limiting:** As documented in `backend/app/api/routes/attempts.py`, API routes are unauthenticated and UUID-scoped. Anyone holding an `attempt_id` can read or mutate that in-progress attempt, and `POST /api/attempts` has no auth or rate limiting.
- **Candidate-Safe API Separation:** `GET /api/scenario` uses `candidate_content_loader.py` (physically stripping `assessment_expectations` and isolating away `rubric.json` and `answer_key.json`), and `ToneProvenanceResponse` omits `model_identifier`. Candidate UI components display no answer keys or expected classifications before submission.
- **ORM Listener Limitations:** Submitted-attempt immutability (`Attempt` and all child tables) and append-only `Event` protection are enforced in SQLAlchemy ORM listeners and repository/service CAS checks—not database triggers or DB role permissions. Direct SQL or bulk SQL `UPDATE`/`DELETE` bypasses ORM listeners.
- **PostgreSQL Not Live-Tested:** All `133` backend tests and Alembic migration checks execute against SQLite (`isolated_db_url`). Live PostgreSQL execution, lock behavior, and Alembic upgrades on PostgreSQL remain unverified.
- **External LLM Calls Not Live-Tested:** External OpenAI-compatible HTTP calls have only been tested using injected fake clients and `httpx.MockTransport`, never against a live external LLM endpoint.
- **Process-Local LLM Concurrency Control:** `LLMToneCoordinator` bounds concurrency via an in-process `threading.BoundedSemaphore` and `ThreadPoolExecutor`; capacity limits do not coordinate across multiple backend processes or workers.
- **No Browser-Based End-to-End Test Suite:** Frontend tests run in `jsdom` with mocked API clients; there is currently no automated Playwright/Cypress suite driving a live browser against running Next.js and FastAPI servers.
- **Draft & Proxy Limitations:** Unsaved local drafts persist in React `AttemptStore` state across workspace tab navigation, but unsaved changes are lost on a full browser page reload before saving. The Next.js `/api/[...path]` handler exports `DELETE` alongside `GET`/`POST`/`PUT`/`PATCH`, though no backend route accepts `DELETE`.

---

## 10. Documentation Index

### Engineering & Architecture Documentation
- [docs/api-reference.md](docs/api-reference.md) — Authoritative HTTP API reference covering all 13 application endpoints, Pydantic schemas, `expected_revision` CAS semantics, server-authoritative timestamps, error envelopes, and Next.js proxy behavior.
- [docs/architecture.md](docs/architecture.md) — System context, frontend/backend/scoring architecture, Mermaid diagrams, data flows, and security boundaries.
- [docs/database-schema.md](docs/database-schema.md) — Complete 11-table schema specification, Mermaid ER diagram, CAS/revision semantics, enforcement boundaries, Alembic migration history, and SQLite/PostgreSQL differences.

### Internal Evaluator & Scenario Specifications
*(For internal assessment authors, evaluators, and maintainers only—contains scoring mechanics, regulatory rationales, red-herring roles, or answer-key-dependent logic and must not be distributed as candidate documentation.)*
- [docs/scoring.md](docs/scoring.md) — Internal evaluator scoring specification (`38` criteria, penalties, reply selection, LLM provenance).
- [docs/assessment-design.md](docs/assessment-design.md) — Scenario design specification for `INC-2026-0142`.
- [docs/compliance-assumptions.md](docs/compliance-assumptions.md) — Legal and regulatory framing (GDPR Art. 3/33, SOC 2 CC6.1, `POL-IR-004`, HIPAA/PCI-DSS distractors).
- [docs/evidence-catalog.md](docs/evidence-catalog.md) — Internal evidence artifact catalog (`E1`–`E10`) and correlation map.
- [docs/scenario-timeline.md](docs/scenario-timeline.md) — Verified UTC incident timeline and confirmed facts vs. explicit unknowns.
