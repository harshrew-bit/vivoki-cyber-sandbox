# CloudVault System Architecture

This document describes the **implemented full-stack architecture** of CloudVault across its Next.js frontend, FastAPI backend, pure scoring engine, optional bounded LLM tone coordinator, and SQLAlchemy/Alembic persistence layer.

---

## 1. System Context & Boundaries

CloudVault cleanly separates **candidate-facing interaction** from **server-side ground truth and scoring**:

- **Candidate Surface:** The browser interacts exclusively with the Next.js application (`/` and `/attempts/[attemptId]`). All API calls stay same-origin under `/api/*`, forwarded server-side by Next.js to the FastAPI backend. Candidates receive only candidate-safe scenario metadata, Markdown evidence artifacts, inbox prompts (with `assessment_expectations` stripped), hydrated attempt state, and—only after final submission—their evaluated score breakdown (`SubmitAttemptResponse`, excluding internal `model_identifier` and answer-key definitions).
- **Internal Evaluator & Persistence Surface:** `rubric.json` and `answer_key.json` are loaded strictly server-side by `app.services.data_loader`, frozen in memory, and never serialized by candidate scenario or workspace routes.

```mermaid
flowchart LR
    Candidate["Candidate Browser UI"] -->|"App Router & Client Fetch (/api/*)"| NextProxy["Next.js App & Same-Origin Proxy (/api/[...path])"]
    NextProxy -->|"Allowlisted HTTP Proxy (BACKEND_API_URL)"| FastAPI["FastAPI Backend (5 Routers + Error Handlers)"]

    FastAPI --> Services["WorkspaceService & SubmissionService"]
    Services --> CandLoader["candidate_content_loader.py (scenario, E1-E10, allowlisted inbox)"]
    Services --> Repo["AttemptRepository (CAS + write_transaction)"]
    Repo --> DB["SQLite (local) / PostgreSQL (target path)"]

    Services -->|"Pure Scoring (no DB lock held)"| Engine["Deterministic Scoring Engine (skill1, skill2, skill3)"]
    Engine --> DataLoader["data_loader.py (frozen rubric.json & answer_key.json)"]
    Services -->|"Optional Tone Only (max 6 pts)"| LLMCoord["LLMToneCoordinator (BoundedSemaphore + ThreadPool)"]
    LLMCoord -->|"OpenAI-Compatible HTTP (when enabled)"| ExternalLLM["External LLM API"]
```

---

## 2. Component Architecture & Directory Layout

### Actual Repository Components

```text
backend/
├── app/
│   ├── main.py                      # FastAPI app factory (create_app) & lifespan leases
│   ├── config.py                    # Pydantic BaseSettings (.env + LLM_* config)
│   ├── database.py                  # Engine creation, SQLite PRAGMAs/BEGIN IMMEDIATE, transaction managers
│   ├── dependencies.py              # Request-scoped DI for settings, session_factory, repo, services, LLM
│   ├── api/
│   │   ├── errors.py                # Domain exception -> sanitized ErrorResponse mapping
│   │   └── routes/
│   │       ├── health.py            # GET / and GET /health
│   │       ├── scenario.py          # GET /api/scenario
│   │       ├── attempts.py          # POST /api/attempts, GET /api/attempts/{attempt_id}
│   │       ├── workspace.py         # 7 CAS workspace mutation endpoints
│   │       └── submissions.py       # POST /api/attempts/{attempt_id}/submit
│   ├── models/                      # 11 SQLAlchemy 2.0 models + ORM immutability/append-only listeners
│   ├── repositories/                # AttemptRepository, snapshot hydration, CAS mutations, atomic submission
│   ├── schemas/                     # Strict Pydantic v2 contracts (extra="forbid")
│   ├── services/
│   │   ├── candidate_content_loader.py  # Candidate-safe bundle loader (allowlisted inbox keys)
│   │   ├── data_loader.py               # Frozen rubric.json & answer_key.json validator/cache
│   │   ├── workspace_service.py         # Candidate attempt lifecycle & 7 workspace mutations
│   │   ├── submission_service.py        # Read -> evaluate -> atomic CAS finalization orchestration
│   │   └── scoring/                     # contracts, engine, skill1, skill2, skill3, llm_tone, utils
│   └── data/                        # Static JSON/Markdown scenario, evidence, inbox, rubric, answer_key
└── alembic/                         # env.py + 3 schema migrations (fecd5e5f1d93..5b5280a28069)

frontend/
└── src/
    ├── app/
    │   ├── layout.tsx               # Root layout loading Inter & JetBrains Mono fonts
    │   ├── page.tsx                 # Landing route rendering AssessmentLanding
    │   ├── attempts/[attemptId]/page.tsx  # Dynamic attempt workspace route
    │   └── api/[...path]/route.ts   # Catch-all same-origin proxy Route Handler
    ├── components/
    │   ├── attempt/                 # AssessmentLanding, AttemptWorkspaceShell
    │   ├── shell/                   # AppShell, WorkspaceNav, ConflictBanner, StatusBadge
    │   ├── evidence/                # EvidenceVault, EvidenceList, EvidenceDetail, InvestigationWorkspace, Timeline
    │   ├── triage/                  # TriageWorkspace, FindingList/Detail, Compliance & Containment editors
    │   ├── inbox/                   # StakeholderInbox, ThreadList, ThreadDetail
    │   └── summary/                 # AssessmentSummary, FactVsAssumptionPanel, PreSubmissionReview, SubmitConfirmationPanel, PostSubmissionResults
    ├── lib/
    │   ├── api/                     # CloudVaultApiClient (timeout/error normalization) & TypeScript contracts
    │   ├── proxy/forward-backend.ts # Server-side proxy allowlist, header filtering, error mapping
    │   ├── state/                   # AttemptStoreProvider (reducer + lifted drafts) & SerializedRevisionQueue
    │   └── storage/attempt-storage.ts # Safe localStorage active_attempt_id helper
    └── styles/tokens.css            # Warm neutral editorial CSS custom properties
```

---

## 3. Frontend Architecture (`frontend/src/`)

### 3.1 Next.js App Router & Attempt Bootstrap
- **`/` (`AssessmentLanding`):** Fetches `GET /api/scenario` and checks `window.localStorage` (`"cloudvault.active_attempt_id"` via `attempt-storage.ts`). If a stored `attempt_id` hydrates cleanly via `GET /api/attempts/{attemptId}` (`404` clears the stale stored ID), the landing page offers a direct resume path; otherwise a `startLockRef`-guarded button invokes `POST /api/attempts` and navigates to `/attempts/{attemptId}`.
- **`/attempts/[attemptId]` (`AttemptWorkspaceShell`):** Wraps the workspace inside `AttemptStoreProvider`, passes `attemptId` from route params, and renders `AppShell`, `ConflictBanner`, `WorkspaceNav` (`evidence`, `triage`, `inbox`, `summary`, `overview`), a live `Hydrated State Snapshot` sidebar, and the active workspace module.

### 3.2 `AttemptStore` & Lifted `WorkspaceDraftState`
`AttemptStoreProvider` (`frontend/src/lib/state/attempt-store.tsx`) manages server-hydrated state (`scenario`, `attempt`, `loadStatus`, `loadError`, `inFlightCount`, `mutationError`, `conflict`) alongside lifted `state.drafts` (`WorkspaceDraftState`):
- **Lifted Draft Fields:** `evidenceNotes`, `correlatedEvidenceIds`, `timelineNote`, `fva`, `triageDecisions`, `dataSensitivity`, `regulatoryPolicyIds`, `notificationDecision`, `containmentActions`, `containmentOrder`, `containmentRationale`, and `inboxReplies`.
- **Cross-Tab & Failure Survival:** Because `AttemptWorkspaceShell` unmounts inactive workspace tabs when switching sections, holding unsaved edits in `AttemptStore` ensures unsaved drafts survive tab navigation, failed network saves, and `409` rehydration—clearing selectively per confirmed mutation (`CLEAR_EVIDENCE_NOTE_DRAFT`, `CLEAR_TRIAGE_DRAFT`, `CLEAR_INBOX_REPLY_DRAFT`, `CLEAR_SUBMISSION_DRAFT_KEYS`).
- **Pre-Submission Separation:** `collectUnsavedDraftEntries` inspects `state.drafts` against server-confirmed `attempt` values so `PreSubmissionReview` always shows server-confirmed snapshots while highlighting unsaved local edits in amber and `SubmitConfirmationPanel` blocks final submission until unresolved local drafts are saved or cleared.

### 3.3 `SerializedRevisionQueue` & Revision Conflict Recovery
`SerializedRevisionQueue` (`frontend/src/lib/state/mutation-queue.ts`) maintains strict FIFO mutation ordering against optimistic concurrency on the backend:
- **Sequential Revision Tracking:** Each queued task reads `this.confirmedRevision` immediately before execution, sends it as `expected_revision`, and updates `confirmedRevision` only after server confirmation.
- **`409` Conflict Handling & Rehydration:** When any workspace mutation or `submitAttempt` returns HTTP `409` (`revision_conflict` or `attempt_already_submitted`), the queue immediately drains and rejects downstream pending tasks (`ConflictAbortedQueueError` or `ReadOnlyAttemptError`) so stale edits are **never replayed automatically**. `AttemptStore` then calls `hydrateAttempt(attemptId, { preserveConflict: true })` to reload authoritative server state and displays `ConflictBanner` (with unsaved local `state.drafts` still preserved).
- **Atomic Queue Read-Only Locking & Post-Submission Read-Only Mode:** `submitAttempt` returns `markReadOnly: true`; `SerializedRevisionQueue` immediately flips `this.isReadOnly = true` and rejects any queued tasks behind it (`ReadOnlyAttemptError`) before exiting `run`. On submitted hydration (`attempt.status === "submitted"`), `AttemptWorkspaceShell` defaults to `"summary"`, `PreSubmissionReview` gives way to `PostSubmissionResults` + read-only `FactVsAssumptionPanel`, and all editing controls across `EvidenceVault`, `TriageWorkspace`, and `StakeholderInbox` render disabled.

### 3.4 Same-Origin API Proxy (`/api/[...path]`)
Browser requests via `CloudVaultApiClient` (`frontend/src/lib/api/client.ts`, 15s default client timeout, sanitized identifier segments) hit Next.js catch-all route `frontend/src/app/api/[...path]/route.ts`, delegating to `forwardApiRequest()` (`frontend/src/lib/proxy/forward-backend.ts`):
- Rejects path-traversal segments (`..`, `\`, `/`, `\0`) and enforces `ALLOWED_BACKEND_PATH_PATTERNS` (returning `404 not_found` for unlisted paths).
- Maps `/api/health` → `/health` and all other allowlisted `/api/...` paths → `/api/...` on `BACKEND_API_URL`.
- Strips hop-by-hop headers and forwards only `accept`, `content-type`, and `x-request-id` with `cache: "no-store"` and bounded `BACKEND_API_TIMEOUT_MS` (default `15_000` ms, capped at `120_000` ms).
- Normalizes upstream timeouts to `504 upstream_timeout` and transport failures to `502 upstream_unavailable`.
- *(Note: `route.ts` exports a `DELETE` handler in addition to `GET`/`POST`/`PUT`/`PATCH`, though no backend endpoint accepts `DELETE`.)*

---

## 4. Backend Architecture (`backend/app/`)

### 4.1 FastAPI Application, Lifespan & Dependency Injection
- **`create_app()` & `lifespan` (`main.py`):** Configures `application.state` (`settings`, `db_session_factory`, `uses_default_engine`, `llm_tone_coordinator`), registers centralized exception handlers (`errors.py`), and includes all 5 routers (`health`, `scenario`, `attempts`, `workspace`, `submissions`). During `lifespan`, the app acquires/releases reference-counted leases on the default SQLAlchemy engine (`acquire_default_engine_lease` / `release_default_engine_lease`) and, when `llm_tone_enabled=True` without an injected coordinator, the process-wide shared `LLMToneCoordinator`.
- **Dependency Injection (`dependencies.py`):** Thin synchronous route functions receive request-scoped `WorkspaceService` (`get_workspace_service`) or `SubmissionService` (`get_submission_service`) backed by `AttemptRepository(session_factory)`. `GET /health` uses `get_db()` directly for a `SELECT 1` readiness probe.
- **Exception Handling (`api/errors.py`):** Maps service/domain exceptions cleanly to `ErrorResponse(code, message, details)` without leaking stack traces, filesystem paths, or secrets: `400 invalid_request`, `404 attempt_not_found`, `404 workspace_resource_not_found`, `409 attempt_already_submitted`, `409 revision_conflict` (with `expected_revision` / `current_revision`), `503 service_unavailable`, and `500 internal_error`.

### 4.2 Services & Repository Boundaries
- **`WorkspaceService` (`workspace_service.py`):** FastAPI-independent orchestration validating UUID/revision inputs and Pydantic payloads (`AssessmentSubmissionPayload`) and translating repository exceptions for `create_attempt`, `get_attempt`, and the 7 workspace mutations (`open_evidence`, `set_evidence_flag`, `update_evidence_notes`, `upsert_triage_decision`, `create_inbox_reply`, `update_inbox_thread_status`, `save_submission_draft`).
- **`SubmissionService` (`submission_service.py`):** Orchestrates the 5-step lock-free submission pipeline: request validation → `load_snapshot_for_submission` → `evaluate_deterministic_assessment` → `evaluate_tone_and_reconcile` → `finalize_submission_atomic`, converting outputs into `SubmitAttemptResponse`.
- **`AttemptRepository` (`attempt_repository.py`):** Owns all SQLAlchemy `read_transaction` and `write_transaction` blocks, UTC normalization for SQLite naive timestamps (`_normalize_utc`, `_normalize_optional_utc`), lock-scoped per-entity monotonic UTC timestamp generation (`_next_monotonic_utc`, `_next_evidence_timestamp`), `AssessmentSnapshot` hydration (`hydrate_assessment_snapshot`), atomic CAS updates, and pre-commit scoring reconciliation (`_verify_scoring_result_for_persistence`).
- **ORM Models & Migrations (`models/`, `alembic/`):** 11 SQLAlchemy 2.0 tables managed via 3 Alembic migrations (`fecd5e5f1d93` → `04c8a079a4dc` → `5b5280a28069`), detailed in [docs/database-schema.md](database-schema.md).

---

## 5. Assessment & Scoring Architecture

### 5.1 Content vs. Truth Isolation
- **`candidate_content_loader.py`:** Reads `scenario.json`, `evidence/*.md`, and allowlisted keys from `inbox/*.json` (`_INBOX_ALLOWLIST_KEYS`), physically discarding `assessment_expectations` and caching `CandidateScenarioResponse` (`GET /api/scenario`). Never imports or reads `rubric.json` or `answer_key.json`.
- **`data_loader.py`:** Validates `rubric.json` and `answer_key.json` at load time against frozen canonical definitions (`_CANONICAL_ANSWER_KEY`, `CRITERION_SPECS`) and caches recursive read-only `MappingProxyType` / `tuple` views.

### 5.2 Pure Evaluation Pipeline & Bounded LLM Tone Coordinator
Scoring executes completely outside DB transactions against deeply immutable `AssessmentSnapshot` contracts (`services/scoring/contracts.py`):

1. **Deterministic Evaluation (`engine.py`, `skill1.py`, `skill2.py`, `skill3.py`):**
   - Evaluates `12` Skill 1 criteria (`35` pts), `14` Skill 2 criteria (`35` pts), and `12` Skill 3 criteria (`30` pts) = **`38` criteria (`100` pts total)**, clamping each skill to `[0.0, max_score]` while preserving raw sums (`raw_score`).
   - Skill 1 enforces strict event-history chronology (`evidence_opened.created_at < active_flag_at` in `events`) via `_derive_opened_before_active_flag`.
   - Skill 3 deterministically classifies each thread (`eligible`, `empty_reply`, `ambiguous_reply`), enforces quote/structural-negation exemptions on prohibited claims (`utils.py`), and computes deterministic tone fallbacks (`S3-*-TONE`).
   - Emits `DeterministicAssessmentBaseline` (which cannot pass `ScoringResult` persistence validation).
2. **Optional LLM Tone Evaluation (`llm_tone.py`):**
   - Disabled by default (`LLM_TONE_ENABLED=false`). When enabled with a valid `LLM_API_KEY`, `evaluate_tone_and_reconcile()` submits only eligible threads' reply text to `LLMToneCoordinator` (`HttpProviderClient` via `httpx.Client` to `LLM_API_BASE_URL`).
   - `LLMToneCoordinator` uses a process-wide `BoundedSemaphore(llm_max_concurrency=8)` and `ThreadPoolExecutor`, bounded admission wait (`llm_admission_wait_seconds=0.05`), per-request timeout (`llm_request_timeout_seconds=3.5`), and submission deadline (`llm_submission_deadline_seconds=5.0`).
   - Candidate text is framed as untrusted data inside per-call random `<candidate_reply_{nonce}>` delimiters with zero answer keys, rubric regexes, or tools. Strict JSON validation accepts only `{"score": <0|1|2>, "rationale": "<str>"}`.
   - A 7-state `ToneTaskHandle` guarantees clean slot release and accurate per-thread provenance (`evaluation_mode`, `llm_attempted`, `fallback_triggered`, and 11 `fallback_reason` values) reconciled with `grading_summary_mode` (`deterministic_only`, `deterministic_fallback`, `hybrid_partial_llm`, `hybrid_all_llm`) into `ScoringResult`.

---

## 6. End-to-End Data Flows

### 6.1 Workspace Mutation & Conflict Recovery Flow

```mermaid
sequenceDiagram
    participant UI as Workspace UI
    participant Store as AttemptStore + Drafts
    participant Queue as SerializedRevisionQueue
    participant Proxy as Next.js /api Proxy
    participant API as FastAPI + WorkspaceService
    participant DB as AttemptRepository + DB

    UI->>Store: Edit input (stored in state.drafts)
    UI->>Store: Click Save / Flag / Open / Send
    Store->>Queue: enqueue(action)
    Queue->>Proxy: Request with expected_revision
    Proxy->>API: Forward request
    API->>DB: write_transaction + load_attempt_for_write
    alt Attempt status == in_progress AND revision == expected_revision
        DB->>DB: Write entity + Event + CAS UPDATE (revision + 1)
        DB-->>API: WorkspaceMutationResult(nextRevision)
        API-->>Proxy: 200/201 JSON (updated state + revision)
        Proxy-->>Queue: Response
        Queue-->>Store: Update confirmedRevision & attempt state; clear saved draft key
    else Stale expected_revision (or already submitted)
        DB-->>API: RevisionConflictError / AttemptAlreadySubmittedError
        API-->>Proxy: 409 revision_conflict / attempt_already_submitted
        Proxy-->>Queue: 409 error
        Queue->>Queue: Abort & clear pending queued tasks (no replay)
        Queue-->>Store: Reject task
        Store->>Proxy: GET /api/attempts/{attempt_id} (rehydrate)
        Proxy-->>Store: Latest attempt state (unsaved state.drafts preserved)
        Store-->>UI: Render ConflictBanner + rehydrated server state
    end
```

### 6.2 Final Submission Lifecycle (Read → Evaluate → CAS Persist)

```mermaid
sequenceDiagram
    participant UI as AssessmentSummary
    participant Queue as SerializedRevisionQueue
    participant SubSvc as SubmissionService
    participant Repo as AttemptRepository
    participant Score as Engine + LLMToneCoordinator

    UI->>UI: PreSubmissionReview checks persisted snapshot + blocks if state.drafts non-empty
    UI->>Queue: submitAttempt() with expected_revision (after two-step confirmation)
    Queue->>SubSvc: POST /api/attempts/{attempt_id}/submit
    SubSvc->>Repo: load_snapshot_for_submission() in read_transaction
    Repo-->>SubSvc: Immutable AssessmentSnapshot (read lock released)
    SubSvc->>Score: evaluate_deterministic_assessment(snapshot)
    SubSvc->>Score: evaluate_tone_and_reconcile(snapshot, baseline) [optional bounded LLM]
    Score-->>SubSvc: Reconciled immutable ScoringResult
    SubSvc->>Repo: finalize_submission_atomic(attempt_id, expected_revision, ScoringResult)
    Repo->>Repo: write_transaction: insert Submission/Result/3 Skills/38 Items/3 Provenance/Event -> flush
    Repo->>Repo: CAS UPDATE attempts SET status='submitted', revision=expected+1 WHERE id & in_progress & expected_revision
    Repo-->>SubSvc: PersistedSubmissionRecord
    SubSvc-->>Queue: 200 SubmitAttemptResponse
    Queue->>Queue: Set isReadOnly=true & reject queued writes
    Queue-->>UI: Transition to PostSubmissionResults (read-only)
```

### 6.3 Core Lifecycle Summary
- **Attempt Creation:** `POST /api/attempts` atomically inserts `Attempt(status="in_progress", revision=1)`, seeds 3 `InboxThread` rows (`unread`), and logs `attempt_started`.
- **Attempt Hydration:** `GET /api/attempts/{attempt_id}` loads evidence items, triage decisions, threads + chronologically sorted replies, 9-field submission draft (or empty defaults), and—when `status == "submitted"`—persisted `SubmitAttemptResponse` without `model_identifier`.
- **Evidence Open & Flag:** Selecting an artifact triggers `POST .../evidence/{id}/open` (`OpenEvidenceRequest`, which forbids `opened_at` with HTTP `422` via `extra="forbid"`), enabling flag buttons (`PUT .../flag`). Inside the serialized write transaction after the lock is acquired, `AttemptRepository` compares `utcnow()` against persisted `EvidenceItem.opened_at` and relevant `evidence_opened` / `evidence_flag_changed` events for that item, advancing monotonically per evidence item if `utcnow() <= max_existing`. First open sets identical timestamps on `EvidenceItem.opened_at` and `evidence_opened.created_at`; repeated opens preserve the original `EvidenceItem.opened_at` while appending a later `evidence_opened` event. Notes save via `PUT .../notes`.
- **Triage & Draft Updates:** Findings save individually via `PUT .../triage/{finding_id}`; correlation, timeline, FVA, sensitivity, regulatory policies, notification decision, and containment actions/order/rationale merge client-side against `submissionRef` and replace all 9 fields via `PUT .../submission`.
- **Stakeholder Replies:** Replies append via `POST .../inbox/{thread_id}/replies` (`201 Created`; `CreateInboxReplyRequest` forbids `submitted_at` with HTTP `422`) and transition thread `status` to `"replied"`. Inside the serialized write transaction after lock acquisition, `AttemptRepository` compares `utcnow()` against persisted `InboxReply.submitted_at` rows and relevant inbox events for that thread, assigning identical monotonic per-thread UTC timestamps to `InboxReply.submitted_at` and `inbox_reply_submitted.created_at` without rewriting historical attempts. Per-entity monotonic ordering prevents ties but does not promise exact wall-clock timestamps if the host clock steps backwards or legacy future timestamps exist. (`PATCH .../inbox/{thread_id}/status` also exists on backend & `AttemptStore`.)
- **Submitted Reload:** Loading a submitted attempt opens directly to `summary` (`PostSubmissionResults` + read-only `FactVsAssumptionPanel`) with all workspace inputs disabled.

---

## 7. Persistence & Concurrency Model

- **Revision / CAS Semantics:** Every workspace write and submission verifies `status == "in_progress"` and increments `attempts.revision` atomically via SQL `WHERE id = :id AND status = 'in_progress' AND revision = :expected_revision`.
- **SQLite vs. PostgreSQL:**
  - *SQLite (`database.py`):* Enables `PRAGMA foreign_keys=ON`, `WAL` (file-backed DBs), `busy_timeout=5000`, `isolation_level=None`, and explicit `BEGIN IMMEDIATE` in `write_transaction` with up to 3 jittered retries on pre-lock contention (`DatabaseLockError` → `503`). Repository helpers normalize naive SQLite timestamps back to UTC on read.
  - *PostgreSQL (`database.py` / `attempt_repository.py`):* Configured with `pool_pre_ping=True`, `READ COMMITTED` transaction blocks, native `UUID`/`TIMESTAMPTZ`, and row-level `SELECT ... FOR UPDATE` (`with_for_update()`).
- **Atomic Submission:** Child inserts (`AssessmentResult`, `SkillScore`, `ScoreItem`, `ToneGradingProvenance`, `attempt_submitted` `Event`) flush while `attempts.status == "in_progress"`, immediately followed by the conditional CAS transition to `"submitted"`.
- **Enforcement Boundaries:** Foreign keys, `UNIQUE` pairs, `NOT NULL`, and scalar/enum `CHECK` constraints are enforced by the database; submitted-attempt immutability (`before_insert`/`before_update`/`before_delete`), append-only `events`, per-criterion `CRITERION_SPECS` bounds, and JSON submission field checks are enforced at the ORM/service layer (see [docs/database-schema.md](database-schema.md) for the full 11-table reference and SQLite migration notes).

---

## 8. Security Boundaries & Known Limitations

| Area | Implemented Safeguard | Production Requirement / Known Gap |
|---|---|---|
| **Auth & Abuse Protection** | Proxy path allowlisting (`forward-backend.ts`) & UUID validation (`client.ts`, FastAPI path UUID parsing). | **Missing authentication, candidate session ownership binding, RBAC, and rate limiting.** Any caller possessing an `attempt_id` can access or mutate an in-progress attempt (`attempts.py`). |
| **Immutability Enforcement** | SQLAlchemy ORM listeners on `Attempt`, `Event`, and child tables + repository CAS guards. | **ORM listeners can be bypassed by direct or bulk SQL.** Production requires DB role isolation / triggers and restricted DB credentials. |
| **PostgreSQL Verification** | Dialect-aware SQLAlchemy models, `database.py`, and Alembic migrations (`5b5280a28069`). | **PostgreSQL has not been live-tested** (`133` backend tests run on SQLite; SQLite Alembic upgrade also omits `ck_skill_scores_raw_score_lte_max_score`). |
| **External LLM Integration** | Disabled by default; nonce-framed prompts; bounded `BoundedSemaphore`; strict JSON validation; deterministic fallback. | **External LLM HTTP calls have not been live-tested** (mocked/fake providers in `test_scoring_llm_tone.py`). Concurrency semaphore is **process-local**, not shared across multiple workers. |
| **End-to-End Testing** | `133` backend pytest tests across `19` test files (`133 passed, 1 warning`) + `39` frontend Vitest component/store/proxy tests + `tsc`/`eslint`/`next build`. | **No live browser E2E suite (Playwright/Cypress)** running against live Next.js + FastAPI processes exists. |
| **Client & Content Boundaries** | `candidate_content_loader.py` strips internal answer keys/expectations; `ToneProvenanceResponse` omits `model_identifier`. | Unsaved `state.drafts` live in browser memory only (lost on full browser reload). Internal evaluator docs in `docs/` (`scoring.md`, `evidence-catalog.md`, `scenario-timeline.md`) contain evaluator rules and should remain excluded from candidate access controls in any deployment. |
