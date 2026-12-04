# CloudVault API Reference

This document is the authoritative HTTP and schema reference for the implemented CloudVault backend (`backend/app/`) and Next.js same-origin API proxy (`frontend/src/app/api/[...path]/route.ts`, `frontend/src/lib/proxy/forward-backend.ts`).

---

## 1. API Overview

- **Backend Direct Base URL (Local Development):** `http://127.0.0.1:8000` (started via `uvicorn app.main:app --reload` from `backend/`).
- **Next.js Same-Origin Proxy Base URL (Browser UI):** `http://localhost:3000/api` (`CloudVaultApiClient` defaults to `baseUrl = "/api"`). Browser calls stay same-origin and are forwarded server-side by Next.js to `BACKEND_API_URL` (default `http://127.0.0.1:8000`, timeout default `15000` ms capped at `120000` ms).
- **Content Negotiation & Schemas:** Requests and responses use `application/json` (UTF-8) with ISO-8601 UTC timestamps (`Z` / `+00:00`). All `/api/*` request and response schemas define Pydantic v2 `ConfigDict(extra="forbid")` (`additionalProperties: false` in OpenAPI), rejecting unknown JSON fields with HTTP `422`.
- **Sandbox Access Model (No Candidate Auth):** All `/api/attempts*` routes are **unauthenticated** and scoped solely by `attempt_id` (`UUID`). Any caller holding an in-progress `attempt_id` can read or mutate that attempt; there is no login, session cookie, ownership binding, or rate limiting in this sandbox build.
- **OpenAPI 3.1.0 & Interactive Docs:** FastAPI publishes OpenAPI **`3.1.0`** (`CloudVault API` `0.1.0`) at `GET /openapi.json`, Swagger UI at `GET /docs` (plus `/docs/oauth2-redirect`), and ReDoc at `GET /redoc` directly on the backend origin. *(See [Section 8](#8-openapi-limitations) for runtime error schemas omitted from generated OpenAPI.)*

---

## 2. Complete Endpoint Inventory

### Verified Route Counts

- **13 application endpoints** in FastAPI's OpenAPI paths (`app.openapi()["paths"]`):
  - **2** root/health endpoints: `GET /`, `GET /health`
  - **11** `/api/*` endpoints: `GET /api/scenario`, `POST /api/attempts`, `GET /api/attempts/{attempt_id}`, `7` endpoints under `/api/attempts/{attempt_id}/workspace/*`, and `POST /api/attempts/{attempt_id}/submit`
- **4 FastAPI framework/documentation routes** registered on the backend app (`GET` and `HEAD`, excluded from `openapi.json` paths):
  - `/openapi.json`
  - `/docs`
  - `/docs/oauth2-redirect`
  - `/redoc`
- **12 Next.js-proxied endpoints** exposed through `/api/[...path]`:
  - `/api/health` rewrites to backend `/health`
  - All `11` `/api/*` application endpoints forward 1:1
  - The Next.js proxy explicitly **does not** proxy backend `GET /`, `/openapi.json`, `/docs`, `/docs/oauth2-redirect`, or `/redoc` (unlisted paths return `404 not_found` from the proxy).

### Application Endpoint Table

| # | Method | Backend Path | Next.js Proxy Path | Purpose | Request Body | Success Response | Documented Error Codes |
|---|---|---|---|---|---|---|---|
| 1 | `GET` | `/` | *Not proxied* | Root API metadata | — | `200` `RootResponse` | — |
| 2 | `GET` | `/health` | `/api/health` | Service & DB readiness probe (`SELECT 1`) | — | `200` `HealthResponse` | `503` `HealthResponse` (`status: "degraded"`) |
| 3 | `GET` | `/api/scenario` | `/api/scenario` | Fetch candidate-safe scenario, evidence (`E1`–`E10`), findings (`F1`–`F5`), options & inbox prompts | — | `200` `CandidateScenarioResponse` | `500` `internal_error` |
| 4 | `POST` | `/api/attempts` | `/api/attempts` | Create a new attempt (`revision = 1`) seeded with 3 inbox threads | — *(no body)* | `201` `AttemptHydrationResponse` | `500` `internal_error`, `503` `service_unavailable` |
| 5 | `GET` | `/api/attempts/{attempt_id}` | `/api/attempts/{attempt_id}` | Hydrate attempt workspace state (and `result` if submitted) | — | `200` `AttemptHydrationResponse` | `404` `attempt_not_found`, `422`, `500`, `503` |
| 6 | `POST` | `/api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/open` | Same | Record server-timed evidence open | `OpenEvidenceRequest` | `200` `EvidenceMutationResponse` | `400`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 7 | `PUT` | `/api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/flag` | Same | Set evidence flag (`unreviewed` \| `flagged_critical` \| `marked_noise`) | `SetEvidenceFlagRequest` | `200` `EvidenceMutationResponse` | `400`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 8 | `PUT` | `/api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/notes` | Same | Set or clear analyst notes on an evidence artifact | `UpdateEvidenceNotesRequest` | `200` `EvidenceMutationResponse` | `400`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 9 | `PUT` | `/api/attempts/{attempt_id}/workspace/triage/{finding_id}` | Same | Create or update finding classification, severity, and notes | `UpsertTriageDecisionRequest` | `200` `TriageMutationResponse` | `400`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 10 | `POST` | `/api/attempts/{attempt_id}/workspace/inbox/{thread_id}/replies` | Same | Append candidate reply (`status` becomes `"replied"`) | `CreateInboxReplyRequest` | `201` `InboxReplyMutationResponse` | `400` `invalid_request`, `404` (`attempt_not_found` \| `workspace_resource_not_found`), `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 11 | `PATCH` | `/api/attempts/{attempt_id}/workspace/inbox/{thread_id}/status` | Same | Update inbox thread UI status (`unread` \| `open` \| `replied`) | `UpdateInboxThreadStatusRequest` | `200` `InboxThreadMutationResponse` | `400`, `404` (`attempt_not_found` \| `workspace_resource_not_found`), `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 12 | `PUT` | `/api/attempts/{attempt_id}/workspace/submission` | Same | Full replacement of 9-field submission draft | `SaveSubmissionDraftRequest` | `200` `SubmissionDraftMutationResponse` | `400` `invalid_request`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |
| 13 | `POST` | `/api/attempts/{attempt_id}/submit` | Same | Evaluate and finalize attempt atomically | `SubmitAttemptRequest` | `200` `SubmitAttemptResponse` | `400` `invalid_request`, `404` `attempt_not_found`, `409` (`revision_conflict` \| `attempt_already_submitted`), `422`, `500`, `503` |

- **Query parameters:** None across all 13 endpoints.
- **Path parameter types:**
  - `attempt_id`: `uuid.UUID` (invalid UUIDs return `422`).
  - `evidence_id`: `EvidenceId` literal (`"E1"`–`"E10"`).
  - `finding_id`: `FindingId` literal (`"F1"`–`"F5"`).
  - `thread_id`: `ThreadId` literal (`"dpo_legal"`, `"client_security"`, `"marketing_manager"`).
- **OpenAPI / Interactive Documentation Routes (Direct Backend Origin Only):**
  - `GET`/`HEAD /openapi.json` (`200`, `application/json`)
  - `GET`/`HEAD /docs` (`200`, `text/html; charset=utf-8`, Swagger UI)
  - `GET`/`HEAD /docs/oauth2-redirect` (`200`)
  - `GET`/`HEAD /redoc` (`200`, `text/html; charset=utf-8`, ReDoc)

---

## 3. Request and Response Contracts

Unless noted otherwise (`RootResponse` and `HealthResponse`), all models enforce `extra="forbid"` (`additionalProperties: false`).

### 3.1 Root & Health (`backend/app/schemas/health.py`)

- **`RootResponse`** (`GET /` → `200`):
  - `service: str`
  - `version: str`
  - `status: "ok"` (`Literal["ok"]`)
  - `assessment_version: str`
- **`HealthResponse`** (`GET /health` → `200` when connected, `503` when DB check fails):
  - `status: "ok" | "degraded"`
  - `database: "connected" | "unavailable"`
  - `service: str`
  - `version: str`
  - `environment: str` (`"development" | "test" | "production"` from settings)

### 3.2 Scenario Read (`GET /api/scenario`, `backend/app/schemas/scenario.py`)

- **`CandidateScenarioResponse`** (`200`):
  - `assessment_id: str`, `version: str`, `title: str`
  - `organization: CandidateOrganizationSchema` (`name`, `eu_subsidiary`, `us_office`, `cloud_account_id`, `primary_region`, `dr_region`, `business_description`)
  - `incident: CandidateIncidentSchema` (`incident_id`, `siem_correlation_id`, `initial_detection_time`, `candidate_role`, `summary`, `instructions: list[str]`)
  - `total_points: int` (`ge=100, le=100`, always `100`)
  - `skills: list[CandidateSkillOverviewSchema]` (`id: SkillId`, `name: str`, `max_points: int`)
  - `evidence: list[CandidateEvidenceItemSchema]` (`id: EvidenceId`, `title`, `source_system`, `timestamp_utc`, `content_markdown`)
  - `fact_vs_assumption_statements: list[CandidateFVAStatementSchema]` (`id: FactStatementId`, `statement`)
  - `triage_findings: list[CandidateTriageFindingSchema]` (`id: FindingId`, `title`, `description`, `related_evidence: list[EvidenceId]`)
  - `classification_options: list[FindingClassification]` (`["True Positive", "False Positive"]`)
  - `severity_options: list[FindingSeverity]` (`["Critical", "High", "Medium", "Low", "Informational"]`)
  - `data_sensitivity_options: list[DataSensitivityTier]` (`["Public", "Internal", "Confidential / Commercial", "Restricted / KYC-PII", "Restricted / PHI & Cardholder"]`)
  - `regulatory_policy_options: list[CandidateRegulatoryOptionSchema]` (`id: RegulatoryPolicyId`, `label: str`)
  - `notification_decision_options: list[CandidateNotificationOptionSchema]` (`id: NotificationDecisionId`, `label: str`)
  - `containment_action_options: list[CandidateContainmentOptionSchema]` (`id: ContainmentActionId`, `label: str`)
  - `inbox_threads: list[CandidateInboxThreadSchema]` (`thread_id: ThreadId`, `incident_id`, `stakeholder_name`, `stakeholder_role`, `stakeholder_email`, `organization`, `subject`, `timestamp_utc`, `urgency`, `message_body`)

### 3.3 Attempt Creation & Hydration (`POST /api/attempts`, `GET /api/attempts/{attempt_id}`, `backend/app/schemas/attempt.py`)

- **`POST /api/attempts`** accepts **no request body** (`201 Created`).
- **`GET /api/attempts/{attempt_id}`** takes path parameter `attempt_id: uuid.UUID` (`200 OK`).
- **`AttemptHydrationResponse`**:
  - `attempt_id: uuid.UUID`
  - `status: "in_progress" | "submitted"`
  - `revision: int` (`ge=1`; `1` on creation)
  - `started_at: datetime` (UTC)
  - `submitted_at: datetime | None` (`null` while `in_progress`, non-null UTC after submission)
  - `assessment_version: str`
  - `evidence_items: list[HydratedEvidenceItemSchema]` (`evidence_id: EvidenceId`, `opened_at: datetime | None`, `flag_status: EvidenceFlagStatus`, `notes: str | None`, `updated_at: datetime`; sorted by `evidence_id`)
  - `triage_decisions: list[HydratedTriageDecisionSchema]` (`finding_id: FindingId`, `classification: FindingClassification | None`, `severity: FindingSeverity | None`, `notes: str | None`, `updated_at: datetime`; sorted by `finding_id`)
  - `inbox_threads: list[HydratedInboxThreadSchema]` (`thread_id: ThreadId`, `stakeholder_role: str`, `subject: str`, `status: InboxThreadStatus`, `replies: list[HydratedInboxReplySchema]`, canonically ordered `dpo_legal`, `client_security`, `marketing_manager`)
    - `HydratedInboxReplySchema`: `reply_id: uuid.UUID`, `thread_id: ThreadId`, `reply_text: str`, `submitted_at: datetime | None` (sorted chronologically)
  - `submission: AssessmentSubmissionPayload` (defaults to empty 9-field payload before first draft save)
  - `submission_updated_at: datetime | None`
  - `result: SubmitAttemptResponse | None = None` (`null` while `in_progress`; full persisted result when `status == "submitted"`)

### 3.4 Workspace Mutations (`backend/app/schemas/workspace.py`)

#### Evidence Open (`POST /api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/open` → `200`)
- **Request (`OpenEvidenceRequest`):**
  - `expected_revision: int` (`ge=1`, required) — **no `opened_at` field permitted (`extra="forbid"`)**.
- **Response (`EvidenceMutationResponse`):**
  - `attempt_id: uuid.UUID`, `revision: int`, `evidence_id: EvidenceId`, `opened_at: datetime | None`, `flag_status: EvidenceFlagStatus` (`"unreviewed" | "flagged_critical" | "marked_noise"`), `notes: str | None`, `updated_at: datetime`

#### Evidence Flag (`PUT /api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/flag` → `200`)
- **Request (`SetEvidenceFlagRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `flag_status: "unreviewed" | "flagged_critical" | "marked_noise"` (required)
- **Response (`EvidenceMutationResponse`):** Same schema as above.

#### Evidence Notes (`PUT /api/attempts/{attempt_id}/workspace/evidence/{evidence_id}/notes` → `200`)
- **Request (`UpdateEvidenceNotesRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `notes: str | None = None` (optional; nullable to clear notes)
- **Response (`EvidenceMutationResponse`):** Same schema as above.

#### Triage Upsert (`PUT /api/attempts/{attempt_id}/workspace/triage/{finding_id}` → `200`)
- **Request (`UpsertTriageDecisionRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `classification: "True Positive" | "False Positive" | null` (**required JSON key**, nullable value)
  - `severity: "Critical" | "High" | "Medium" | "Low" | "Informational" | null` (**required JSON key**, nullable value)
  - `notes: str | None = None` (optional, nullable)
- **Response (`TriageMutationResponse`):**
  - `attempt_id: uuid.UUID`, `revision: int`, `finding_id: FindingId`, `classification: FindingClassification | None`, `severity: FindingSeverity | None`, `notes: str | None`, `updated_at: datetime`

#### Inbox Reply (`POST /api/attempts/{attempt_id}/workspace/inbox/{thread_id}/replies` → `201 Created`)
- **Request (`CreateInboxReplyRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `reply_text: str` (`min_length=1`, required; whitespace-only rejected with `400 invalid_request`) — **no `submitted_at` field permitted (`extra="forbid"`)**.
- **Response (`InboxReplyMutationResponse`):**
  - `attempt_id: uuid.UUID`, `revision: int`, `reply_id: uuid.UUID`, `thread_id: ThreadId`, `reply_text: str`, `submitted_at: datetime` (UTC, non-null)

#### Inbox Thread Status (`PATCH /api/attempts/{attempt_id}/workspace/inbox/{thread_id}/status` → `200`)
- **Request (`UpdateInboxThreadStatusRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `status: "unread" | "open" | "replied"` (required)
- **Response (`InboxThreadMutationResponse`):**
  - `attempt_id: uuid.UUID`, `revision: int`, `thread_id: ThreadId`, `status: InboxThreadStatus`

#### Submission Draft Save (`PUT /api/attempts/{attempt_id}/workspace/submission` → `200`)
- **Request (`SaveSubmissionDraftRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `submission: AssessmentSubmissionPayload` (required, full replacement; all 9 keys required):
    - `correlated_evidence_ids: list[EvidenceId]` (`"E1"`–`"E10"`)
    - `timeline_note: str`
    - `fact_vs_assumption: dict[FactStatementId, FactOrAssumption | None]` (keys `"FVA-1"`–`"FVA-3"`, values `"fact" | "assumption" | null`)
    - `data_sensitivity: DataSensitivityTier | null`
    - `regulatory_policy_ids: list[RegulatoryPolicyId]` (`"GDPR_ART_33"`, `"SOC2_CC6_1"`, `"INTERNAL_IR_POLICY"`, `"HIPAA"`, `"PCI_DSS"`)
    - `notification_decision: NotificationDecisionId | null` (`"escalate_dpo_assess_72h"`, `"escalate_dpo_auto_notify"`, `"notify_clients_immediately"`, `"internal_only_no_escalation"`, `null`)
    - `containment_actions: list[ContainmentActionId]` (`"restrict_public_bucket_access"`, `"preserve_logs_and_evidence"`, `"revoke_excessive_access"`, `"escalate_to_dpo"`, `"delete_bucket"`, `"delete_logs"`, `"wipe_employee_device"`, `"notify_customers_prematurely"`)
    - `containment_order: list[ContainmentActionId]`
    - `containment_rationale: str`
- **Response (`SubmissionDraftMutationResponse`):**
  - `attempt_id: uuid.UUID`, `revision: int`, all 9 `AssessmentSubmissionPayload` fields flattened at top level, plus `updated_at: datetime` (no nested `submission` wrapper key).

### 3.5 Final Submission & Scoring Results (`POST /api/attempts/{attempt_id}/submit` → `200`, `backend/app/schemas/submission.py`)

- **Request (`SubmitAttemptRequest`):**
  - `expected_revision: int` (`ge=1`, required)
  - `submission: AssessmentSubmissionPayload | null = None` (optional; when `null`/omitted, uses the persisted draft row or empty defaults; when supplied, persists and scores that complete 9-field payload atomically).
- **Response (`SubmitAttemptResponse`):**
  - `attempt_id: uuid.UUID`
  - `status: AttemptStatus` (`"submitted"`)
  - `revision: int` (`expected_revision + 1`)
  - `submitted_at: datetime` (UTC)
  - `scored_at: datetime` (UTC)
  - `assessment_version: str`
  - `total_score: float`
  - `max_total_score: float` (`100.0`)
  - `grading_summary_mode: GradingSummaryMode` (`"deterministic_only" | "deterministic_fallback" | "hybrid_partial_llm" | "hybrid_all_llm"`)
  - `llm_points_awarded: float`
  - `fallback_points_awarded: float`
  - `skill_scores: list[SkillScoreResponse]` (3 items: `skill_1`, `skill_2`, `skill_3`)
  - `tone_provenance: list[ToneProvenanceResponse]` (3 items: `dpo_legal`, `client_security`, `marketing_manager`)

#### Nested Result Schemas

- **`SkillScoreResponse`:**
  - `skill_id: "skill_1" | "skill_2" | "skill_3"`
  - `skill_name: str`
  - `raw_score: float` *(unclamped criterion sum; may be negative if penalties exceed earned points)*
  - `score: float` *(clamped `[0.0, max_score]`)*
  - `max_score: float` (`35.0`, `35.0`, `30.0`)
  - `items: list[ScoreItemResponse]` (`12` Skill 1, `14` Skill 2, `12` Skill 3 = `38` total items)
- **`ScoreItemResponse`:**
  - `criterion_id: str`
  - `awarded_points: float` *(may be `-3.0` on penalty items `S1-C1`, `S1-C2`, `S2-P1`–`S2-P4`)*
  - `max_points: float`
  - `passed: bool`
  - `explanation: str` *(candidate-safe explanation)*
  - `evaluation_rule: str`
- **`ToneProvenanceResponse`** *(omits internal `model_identifier`)*:
  - `thread_id: "dpo_legal" | "client_security" | "marketing_manager"`
  - `criterion_id: "S3-DPO-TONE" | "S3-CLI-TONE" | "S3-MKT-TONE"`
  - `evaluation_mode: "llm" | "deterministic_fallback"`
  - `awarded_points: float`
  - `max_points: float` (`2.0`)
  - `llm_attempted: bool`
  - `fallback_triggered: bool`
  - `fallback_reason: "none" | "disabled" | "missing_api_key" | "empty_reply" | "ambiguous_reply" | "capacity_exceeded" | "cancelled_before_start" | "internal_error" | "timeout" | "http_error" | "malformed_response"`

---

## 4. Concurrency and Revision Control

- **Initial Revision & Increment Rule:** Every attempt begins at `revision = 1` (`in_progress`). Each successful call to any of the `7` workspace mutation routes or `POST /api/attempts/{attempt_id}/submit` requires `expected_revision >= 1` and atomically advances `revision` by `+1` via SQL `WHERE id = :id AND status = 'in_progress' AND revision = :expected_revision`.
- **`409` Precedence & Submitted Immutability:** Both `AttemptRepository._execute_workspace_mutation` and `finalize_submission_atomic` lock/load the attempt and evaluate state in this strict order:
  1. Attempt missing → `404 attempt_not_found`.
  2. `attempt.status == "submitted"` → **`409 attempt_already_submitted`** *(takes precedence even if `expected_revision` is also stale)*.
  3. `attempt.revision != expected_revision` → **`409 revision_conflict`** with `details = {"expected_revision": <int>, "current_revision": <int>}` (or without `current_revision` if the final SQL CAS update returns `rowcount != 1` under a concurrent race).
- **Full-Replacement Draft Semantics (`PUT .../workspace/submission`):** No server-side partial field merge is performed. Every call must supply all `9` required keys of `AssessmentSubmissionPayload` (`correlated_evidence_ids`, `timeline_note`, `fact_vs_assumption`, `data_sensitivity`, `regulatory_policy_ids`, `notification_decision`, `containment_actions`, `containment_order`, `containment_rationale`), completely overwriting the stored draft values.
- **Two-Phase Submission Concurrency (`POST .../submit`):** Reads an immutable snapshot in a short read transaction, releases DB connections during deterministic scoring and optional bounded LLM tone calls, and then re-validates `status == "in_progress"` and `revision == expected_revision` in a final atomic write transaction.
- **Frontend Queue & Rehydration (Client Advisory Only):** `SerializedRevisionQueue` (`frontend/src/lib/state/mutation-queue.ts`) serializes client requests FIFO using the latest server-confirmed `revision`, clears queued downstream tasks on `409` without replaying stale edits, locks `isReadOnly = true` on submission/submitted `409`, and triggers `GET /api/attempts/{attempt_id}` rehydration while preserving unsaved local drafts. Server-side CAS remains the authoritative concurrency control; multiple tabs or external HTTP clients are governed strictly by the backend CAS check.

---

## 5. Server-Authoritative Timestamps

Following Phase 2.6B.4B.2 (`d282979`), all evidence-opening, evidence-flagging, and inbox-reply timestamps are **generated exclusively server-side**:

- **Public Request Rejection:**
  - `OpenEvidenceRequest` accepts **only** `expected_revision` (`opened_at` removed).
  - `CreateInboxReplyRequest` accepts **only** `expected_revision` and `reply_text` (`submitted_at` removed).
  - With `extra="forbid"`, any request supplying `opened_at` or `submitted_at`—including explicit `null`, past timestamps, or future timestamps—returns **HTTP `422`** without incrementing `revision` or persisting any rows.
- **Lock-Scoped Monotonic Generation:** Inside `_mutate` (after `_load_attempt_for_write()` acquires the attempt write transaction/row lock), `AttemptRepository` computes `_next_monotonic_utc`: using `utcnow()`, or `max_existing + 1 microsecond` if `utcnow() <= max_existing` (with both SQLite-naive reads and PostgreSQL-aware reads normalized to UTC before comparison):
  - **Per-evidence-item (`open_evidence`, `set_evidence_flag`):** Compares `utcnow()` against persisted `EvidenceItem.opened_at` (always checked even when event rows are missing or inconsistent) and existing `evidence_opened` / `evidence_flag_changed` `Event.created_at` rows for `(attempt_id, evidence_id)`.
    - **First evidence open:** Stores `ts` on both `EvidenceItem.opened_at` and the new `evidence_opened` `Event.created_at` (matching identically).
    - **Repeated evidence open:** Preserves the original non-null `EvidenceItem.opened_at` unchanged while appending a new `evidence_opened` event with monotonically later `created_at = ts`.
    - **Flagging before opening:** Because `open_evidence` receives a timestamp strictly greater than the prior flag event, `first_opened_at > active_flag_at`, so Skill 1 awards `0.0` points.
  - **Per-inbox-thread (`create_inbox_reply`):** Compares `utcnow()` against all persisted `InboxReply.submitted_at` rows for that thread and existing `inbox_reply_submitted` / `inbox_thread_status_updated` `Event.created_at` rows for `(attempt_id, thread_id)`. Persists the same `ts` on `InboxReply.submitted_at` and `inbox_reply_submitted.created_at`. Multiple replies remain supported and receive strictly increasing per-thread timestamps.
- **Scope & Legacy Data Caveats:**
  - Historical persisted attempts, events, and submitted results are **never rewritten**.
  - Monotonic adjustment is **scoped strictly per entity** (`(attempt_id, evidence_id)` for evidence items; `(attempt_id, thread_id)` for inbox threads)—it does not guarantee global cross-entity ordering across different evidence artifacts/threads, nor exact wall-clock fidelity if the host system clock jumps backwards past a previously stored timestamp.

---

## 6. Error Handling

### Backend Error Envelopes (`ErrorResponse` vs FastAPI `422` vs `/health` `503`)

1. **Structured Domain Errors (`backend/app/api/errors.py`, `ErrorResponse`):**
   ```json
   {
     "code": "revision_conflict",
     "message": "Attempt revision conflict; refresh workspace state and retry.",
     "details": {
       "expected_revision": 1,
       "current_revision": 2
     }
   }
   ```
   | HTTP Status | `code` | Exact `message` | Trigger & `details` |
   |---|---|---|---|
   | `400` | `invalid_request` | `str(exc)` (e.g. `"reply_text must not be empty."`) | Service-layer validation error (`WorkspaceValidationError`, `InvalidSubmissionRequestError`), `details: {}` |
   | `404` | `attempt_not_found` | `"Assessment attempt was not found."` | Unknown `attempt_id` on attempt/workspace/submit routes, `details: {}` |
   | `404` | `workspace_resource_not_found` | `"Requested workspace resource was not found for this attempt."` | Missing seeded `InboxThread` on `inbox/{thread_id}/*` mutations, `details: {}` |
   | `409` | `attempt_already_submitted` | `"Assessment attempt has already been submitted."` | Mutating or re-submitting a submitted attempt, `details: {}` |
   | `409` | `revision_conflict` | `"Attempt revision conflict; refresh workspace state and retry."` | Stale `expected_revision`, `details: {"expected_revision": <int>, "current_revision": <int>}` (`current_revision` omitted if `None`) |
   | `500` | `internal_error` | `"An internal error occurred while processing the request."` | Sanitized scoring/persistence/unhandled failure (`details: {}`; raw tracebacks/secrets suppressed) |
   | `503` | `service_unavailable` | `"Assessment storage is temporarily busy. Please retry."` | SQLite write-lock busy timeout (`DatabaseLockError`), `details: {}` |

2. **FastAPI Structural Request Validation (`422 Unprocessable Content`, `HTTPValidationError`):**
   Triggered before reaching services for invalid UUID path parameters, invalid literal IDs (`E99`, `F99`, bad `thread_id`), missing required keys (`expected_revision`, `classification`, `severity`), `expected_revision < 1`, `reply_text: ""`, or extra JSON fields (`opened_at`, `submitted_at`):
   ```json
   {
     "detail": [
       {
         "type": "extra_forbidden",
         "loc": ["body", "opened_at"],
         "msg": "Extra inputs are not permitted",
         "input": "2020-01-01T00:00:00Z"
       }
     ]
   }
   ```

3. **Degraded Health Check (`GET /health` → `503`):**
   Returns **`HealthResponse`** (`{"status": "degraded", "database": "unavailable", ...}`), **not** `ErrorResponse`.

### Next.js Proxy Error Responses (`frontend/src/lib/proxy/forward-backend.ts`)

Upstream backend JSON/status responses (including `400`, `404`, `409`, `422`, `500`, `503`) pass through intact (with `content-type`, `cache-control`, `x-request-id` preserved). When the proxy itself fails or rejects a path, it returns an `ErrorResponse`-shaped envelope:

| HTTP Status | `code` | `message` | Condition |
|---|---|---|---|
| `404` | `not_found` | `"Requested API route does not exist."` | Path traversal segment (`..`, `\`, `/`, `\0`) or path outside `ALLOWED_BACKEND_PATH_PATTERNS` |
| `500` | `proxy_configuration_error` | `"Assessment backend service configuration is invalid."` | `BACKEND_API_URL` invalid or non-`http:`/`https:` protocol |
| `502` | `upstream_unavailable` | `"Unable to reach the assessment backend service."` | Transport/network failure contacting FastAPI |
| `504` | `upstream_timeout` | `"The assessment backend did not respond in time."` | Request exceeded `BACKEND_API_TIMEOUT_MS` (default `15000` ms, max `120000` ms) |

*(Note: `frontend/src/app/api/[...path]/route.ts` exports `GET`, `POST`, `PUT`, `PATCH`, and `DELETE`, though no backend endpoint currently handles `DELETE`; upstream `405` is passed through.)*

---

## 7. CORS and Security Limitations

- **No CORS Middleware Installed:** `create_app()` in [`backend/app/main.py`](../backend/app/main.py) registers no `CORSMiddleware` (`app.user_middleware == []`).
- **Browser Cross-Origin Behavior:**
  - **Intended architecture:** All browser requests go same-origin to the Next.js server (`/api/*`), which proxies server-side to FastAPI.
  - **Direct preflighted cross-origin requests** (e.g., `PUT`, `PATCH`, `DELETE`, or `POST`/`GET` with `Content-Type: application/json`): FastAPI responds to the browser's `OPTIONS` preflight without `Access-Control-Allow-*` headers (returning `405 Method Not Allowed`), causing the browser to **abort before sending the actual request**.
  - **Direct simple cross-origin requests** (e.g., plain `GET` without custom headers, or a `POST` with no body/`Content-Type: application/json`): the browser **still transmits the request to FastAPI** (which executes it), **but** because the response lacks `Access-Control-Allow-Origin`, the browser's Same-Origin Policy blocks JavaScript (`fetch`/`XMLHttpRequest`) from reading the response.
- **UUID-Scoped Unauthenticated Access:** Possessing an `attempt_id` grants full read/write access while `in_progress` and read access after submission; `POST /api/attempts` has no authentication or rate limiting.
- **Unprotected Backend Documentation Routes:** `/openapi.json`, `/docs`, `/docs/oauth2-redirect`, and `/redoc` on the direct FastAPI origin have no authentication layer (though not exposed through the Next.js `/api/*` proxy).
- **Candidate vs Evaluator Data Isolation:** `GET /api/scenario` (`candidate_content_loader.py`) uses `_INBOX_ALLOWLIST_KEYS`, physically strips `assessment_expectations`, and never imports or reads `rubric.json` or `answer_key.json`. `ToneProvenanceResponse` excludes internal `model_identifier`. Error responses mask raw tracebacks, secret strings, and database dialects (`500` / `/health` `503`).

---

## 8. OpenAPI Limitations

FastAPI generates OpenAPI `3.1.0` accurately for all `13` application endpoints, exact literal enums, `UUID` path formats, `additionalProperties: false` request/response shapes, and default `422 HTTPValidationError` responses. However, runtime OpenAPI has two concrete omissions relative to actual runtime behavior:

1. **`ErrorResponse` and `400`/`404`/`409`/`500`/`503` omitted from route specs:** Route decorators in `backend/app/api/routes/` do not attach `responses={...}` metadata for the exception handlers registered in `backend/app/api/errors.py`, so `ErrorResponse` does not appear in `components.schemas` of `/openapi.json`.
2. **`GET /health` `503` response omitted:** `/openapi.json` documents only `200` on `GET /health`, whereas runtime `health_check()` sets `status_code = 503` returning `HealthResponse(status="degraded", database="unavailable")` when the database probe fails.
