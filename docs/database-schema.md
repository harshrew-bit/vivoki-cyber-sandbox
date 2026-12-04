# CloudVault Database Schema & Migration Specification

## 1. Database Overview

CloudVault persists all assessment lifecycle state, candidate workspace actions, audit events, structured submissions, and evaluated scoring provenance using **SQLAlchemy 2.0** (`backend/app/models/`) and **Alembic** migrations (`backend/alembic/`).

- **Local Development Database:** File-backed **SQLite** (`sqlite:///./cloudvault.db` default via `DATABASE_URL` in `backend/app/config.py`).
- **Supported Production Database Path:** **PostgreSQL** via `postgresql+psycopg://...` (`psycopg[binary]` in `backend/requirements.txt`), supported across `database.py`, SQLAlchemy models (`Uuid(as_uuid=True)`, `DateTime(timezone=True)`, `JSON`), and Alembic migrations.
  - **Verification Boundary:** All automated backend model, repository, API, and migration tests run against SQLite. **Live PostgreSQL runtime and migration execution have not yet been verified.**
- **Schema Governance:** `alembic/versions/` defines production schema evolution (`alembic upgrade head`); SQLAlchemy models under `backend/app/models/` define the active ORM mapping and constraints using centralized constraint naming in `backend/app/models/base.py` (`NAMING_CONVENTION`).

---

## 2. Complete 11-Table Inventory

| Group | Table | ORM Class | Purpose |
|---|---|---|---|
| **Lifecycle** | `attempts` | `Attempt` | Candidate attempt session, status (`in_progress` / `submitted`), optimistic-concurrency `revision`, timestamps. |
| **Workspace State** | `evidence_items` | `EvidenceItem` | Per-artifact open timestamp, single-source-of-truth `flag_status`, and analyst notes. |
| | `events` | `Event` | Append-only audit log of explicit candidate actions (`attempt_started`, evidence/triage/inbox/submission events). |
| | `triage_decisions` | `TriageDecision` | Candidate classification, severity, and notes per alert finding (`F1`–`F5`). |
| | `inbox_threads` | `InboxThread` | Three seeded stakeholder threads (`dpo_legal`, `client_security`, `marketing_manager`) and UI read status. |
| | `inbox_replies` | `InboxReply` | Candidate replies scoped to `inbox_threads.id` (indirectly linked to `attempts`). |
| | `assessment_submissions` | `AssessmentSubmission` | Structured 9-field workspace selections (correlation, timeline, FVA, sensitivity, policies, notification, containment). |
| **Assessment Output** | `assessment_results` | `AssessmentResult` | Reconciled final totals, `grading_summary_mode`, LLM/fallback point splits, and `scored_at`. |
| | `skill_scores` | `SkillScore` | Aggregated score (`score` clamped `[0, max_score]`) and pre-floor `raw_score` per skill (`skill_1`–`skill_3`). |
| | `score_items` | `ScoreItem` | Criterion-level evaluation records (`38` rows/attempt) including negative penalties and `passed` flags. |
| | `tone_grading_provenance` | `ToneGradingProvenance` | Per-thread Skill 3 tone provenance, fallback metadata, and internal `model_identifier`. |

---

## 3. Entity Relationship Diagram

```mermaid
erDiagram
    attempts ||--o{ evidence_items : "ON DELETE CASCADE (1:N)"
    attempts ||--o{ events : "ON DELETE CASCADE (1:N)"
    attempts ||--o{ triage_decisions : "ON DELETE CASCADE (1:N)"
    attempts ||--o{ inbox_threads : "ON DELETE CASCADE (1:N)"
    attempts ||--o| assessment_submissions : "ON DELETE CASCADE (1:1)"
    attempts ||--o| assessment_results : "ON DELETE CASCADE (1:1)"
    attempts ||--o{ skill_scores : "ON DELETE CASCADE (1:N)"
    attempts ||--o{ tone_grading_provenance : "ON DELETE CASCADE (1:N)"

    inbox_threads ||--o{ inbox_replies : "ON DELETE CASCADE (1:N)"
    skill_scores ||--o{ score_items : "ON DELETE CASCADE (1:N)"

    attempts {
        uuid id PK
        varchar status
        datetime started_at
        datetime submitted_at
        varchar assessment_version
        int revision
        datetime created_at
        datetime updated_at
    }

    evidence_items {
        uuid id PK
        uuid attempt_id FK
        varchar evidence_id
        datetime opened_at
        varchar flag_status
        text notes
        datetime created_at
        datetime updated_at
    }

    events {
        uuid id PK
        uuid attempt_id FK
        varchar event_type
        varchar entity_type
        varchar entity_id
        json payload
        datetime created_at
    }

    triage_decisions {
        uuid id PK
        uuid attempt_id FK
        varchar finding_id
        varchar classification
        varchar severity
        text notes
        datetime created_at
        datetime updated_at
    }

    inbox_threads {
        uuid id PK
        uuid attempt_id FK
        varchar thread_id
        varchar stakeholder_role
        varchar subject
        varchar status
        datetime created_at
    }

    inbox_replies {
        uuid id PK
        uuid thread_id FK
        text reply_text
        datetime submitted_at
    }

    assessment_submissions {
        uuid id PK
        uuid attempt_id FK
        json correlated_evidence_ids
        text timeline_note
        json fact_vs_assumption
        varchar data_sensitivity
        json regulatory_policy_ids
        varchar notification_decision
        json containment_actions
        json containment_order
        text containment_rationale
        datetime created_at
        datetime updated_at
    }

    assessment_results {
        uuid id PK
        uuid attempt_id FK
        varchar assessment_version
        float total_score
        float max_total_score
        varchar grading_summary_mode
        float llm_points_awarded
        float fallback_points_awarded
        datetime scored_at
    }

    skill_scores {
        uuid id PK
        uuid attempt_id FK
        varchar skill_id
        varchar skill_name
        float raw_score
        float score
        float max_score
        datetime calculated_at
    }

    score_items {
        uuid id PK
        uuid skill_score_id FK
        varchar criterion_id
        float awarded_points
        float max_points
        boolean passed
        text explanation
        varchar evaluation_rule
        datetime created_at
    }

    tone_grading_provenance {
        uuid id PK
        uuid attempt_id FK
        varchar thread_id
        varchar criterion_id
        varchar evaluation_mode
        float awarded_points
        float max_points
        boolean llm_attempted
        boolean fallback_triggered
        varchar fallback_reason
        varchar model_identifier
        datetime created_at
    }
```

> **Note:** `inbox_replies` links to `inbox_threads.id` (`ON DELETE CASCADE`) rather than referencing `attempts.id` directly; `score_items` links to `skill_scores.id` (`ON DELETE CASCADE`).

---

## 4. Table-by-Table Schema Reference

All primary keys use `UUIDPrimaryKeyMixin` (`id: Uuid(as_uuid=True)`, Python default `uuid.uuid4`). Audit-timestamped mutable tables use `TimestampMixin` (`created_at`, `updated_at`: `DateTime(timezone=True)`, NOT NULL, Python defaults `utcnow`).

### 4.1 `attempts` (`backend/app/models/attempt.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `status` — `String(32)`, NOT NULL, default `'in_progress'`
  - `started_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
  - `submitted_at` — `DateTime(timezone=True)`, nullable
  - `assessment_version` — `String(32)`, NOT NULL, default `'1.0.0'`
  - `revision` — `Integer`, NOT NULL, default `1`
  - `created_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
  - `updated_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow` (`onupdate=utcnow`)
- **Database CHECK Constraints:**
  - `ck_attempts_attempt_status_valid`: `status IN ('in_progress', 'submitted')`
  - `ck_attempts_submitted_requires_timestamp`: `(status != 'submitted') OR (submitted_at IS NOT NULL)`
  - `ck_attempts_revision_positive`: `revision >= 1`
- **Indexes:** `ix_attempts_status_created_at (status, created_at)`

### 4.2 `evidence_items` (`backend/app/models/evidence.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `evidence_id` — `String(16)`, NOT NULL
  - `opened_at` — `DateTime(timezone=True)`, nullable *(server-generated monotonic UTC timestamp set on first open; preserved across repeated opens)*
  - `flag_status` — `String(32)`, NOT NULL, default `'unreviewed'` *(single source of truth; legacy `is_flagged` dropped in `04c8a079a4dc`)*
  - `notes` — `Text`, nullable
  - `created_at`, `updated_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_evidence_items_attempt_evidence (attempt_id, evidence_id)`
- **Database CHECK Constraints:**
  - `ck_evidence_items_evidence_id_valid`: `evidence_id IN ('E1','E2','E3','E4','E5','E6','E7','E8','E9','E10')`
  - `ck_evidence_items_flag_status_valid`: `flag_status IN ('unreviewed', 'flagged_critical', 'marked_noise')`
- **Indexes:** `ix_evidence_items_attempt_id (attempt_id)`

### 4.3 `events` (`backend/app/models/event.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `event_type` — `String(64)`, NOT NULL
  - `entity_type` — `String(64)`, NOT NULL
  - `entity_id` — `String(64)`, NOT NULL
  - `payload` — `JSON`, NOT NULL, default `dict`
  - `created_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow` *(no `updated_at`)*
- **Database CHECK Constraints:** None.
- **Indexes:** `ix_events_attempt_created_at (attempt_id, created_at)`, `ix_events_event_type (event_type)`

### 4.4 `triage_decisions` (`backend/app/models/triage.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `finding_id` — `String(16)`, NOT NULL
  - `classification` — `String(32)`, nullable
  - `severity` — `String(32)`, nullable
  - `notes` — `Text`, nullable
  - `created_at`, `updated_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_triage_decisions_attempt_finding (attempt_id, finding_id)`
- **Database CHECK Constraints:**
  - `ck_triage_decisions_finding_id_valid`: `finding_id IN ('F1','F2','F3','F4','F5')`
  - `ck_triage_decisions_classification_valid`: `classification IS NULL OR classification IN ('True Positive', 'False Positive')`
  - `ck_triage_decisions_severity_valid`: `severity IS NULL OR severity IN ('Critical', 'High', 'Medium', 'Low', 'Informational')`
- **Indexes:** `ix_triage_decisions_attempt_id (attempt_id)`

### 4.5 `inbox_threads` (`backend/app/models/inbox.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `thread_id` — `String(64)`, NOT NULL
  - `stakeholder_role` — `String(128)`, NOT NULL
  - `subject` — `String(256)`, NOT NULL
  - `status` — `String(32)`, NOT NULL, default `'unread'`
  - `created_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow` *(no `updated_at`)*
- **Unique Constraints:** `uq_inbox_threads_attempt_thread (attempt_id, thread_id)`
- **Database CHECK Constraints:**
  - `ck_inbox_threads_thread_id_valid`: `thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')`
  - `ck_inbox_threads_inbox_thread_status_valid`: `status IN ('unread', 'open', 'replied')`
- **Indexes:** `ix_inbox_threads_attempt_id (attempt_id)`

### 4.6 `inbox_replies` (`backend/app/models/inbox.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `thread_id` — `Uuid(as_uuid=True)`, FK → `inbox_threads.id` (`ON DELETE CASCADE`), NOT NULL
  - `reply_text` — `Text`, NOT NULL
  - `submitted_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow` *(persisted with the lock-scoped monotonic per-thread UTC timestamp matching the `inbox_reply_submitted` event)*
- **Database CHECK Constraints:**
  - `ck_inbox_replies_reply_text_nonempty`: `length(trim(reply_text)) > 0`
- **Indexes:** `ix_inbox_replies_thread_id_submitted_at (thread_id, submitted_at)`

### 4.7 `assessment_submissions` (`backend/app/models/submission.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `correlated_evidence_ids` — `JSON`, NOT NULL, default `list`
  - `timeline_note` — `Text`, NOT NULL, default `""`
  - `fact_vs_assumption` — `JSON`, NOT NULL, default `dict`
  - `data_sensitivity` — `String(64)`, nullable
  - `regulatory_policy_ids` — `JSON`, NOT NULL, default `list`
  - `notification_decision` — `String(64)`, nullable
  - `containment_actions` — `JSON`, NOT NULL, default `list`
  - `containment_order` — `JSON`, NOT NULL, default `list`
  - `containment_rationale` — `Text`, NOT NULL, default `""`
  - `created_at`, `updated_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_assessment_submissions_attempt_id (attempt_id)`
- **Database CHECK Constraints:**
  - `ck_assessment_submissions_data_sensitivity_valid`: `data_sensitivity IS NULL OR data_sensitivity IN ('Public', 'Internal', 'Confidential / Commercial', 'Restricted / KYC-PII', 'Restricted / PHI & Cardholder')`
  - `ck_assessment_submissions_notification_decision_valid`: `notification_decision IS NULL OR notification_decision IN ('escalate_dpo_assess_72h', 'escalate_dpo_auto_notify', 'notify_clients_immediately', 'internal_only_no_escalation')`
  - *(JSON list/dict contents are validated by ORM `@validates` and Pydantic schemas, not SQL CHECK constraints.)*
- **Indexes:** `ix_assessment_submissions_attempt_id (attempt_id)`

### 4.8 `assessment_results` (`backend/app/models/score.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `assessment_version` — `String(32)`, NOT NULL
  - `total_score` — `Float`, NOT NULL
  - `max_total_score` — `Float`, NOT NULL, default `100.0`
  - `grading_summary_mode` — `String(32)`, NOT NULL
  - `llm_points_awarded` — `Float`, NOT NULL, default `0.0`
  - `fallback_points_awarded` — `Float`, NOT NULL, default `0.0`
  - `scored_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_assessment_results_attempt_id (attempt_id)`
- **Database CHECK Constraints:**
  - `ck_assessment_results_max_total_score_100`: `max_total_score = 100`
  - `ck_assessment_results_total_score_within_bounds`: `total_score >= 0 AND total_score <= max_total_score`
  - `ck_assessment_results_grading_summary_mode_valid`: `grading_summary_mode IN ('deterministic_only', 'deterministic_fallback', 'hybrid_partial_llm', 'hybrid_all_llm')`
  - `ck_assessment_results_llm_points_within_bounds`: `llm_points_awarded >= 0 AND llm_points_awarded <= 6`
  - `ck_assessment_results_fallback_points_within_bounds`: `fallback_points_awarded >= 0 AND fallback_points_awarded <= 6`
- **Indexes:** `ix_assessment_results_attempt_id (attempt_id)`

### 4.9 `skill_scores` (`backend/app/models/score.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `skill_id` — `String(32)`, NOT NULL
  - `skill_name` — `String(128)`, NOT NULL
  - `raw_score` — `Float`, NOT NULL
  - `score` — `Float`, NOT NULL
  - `max_score` — `Float`, NOT NULL
  - `calculated_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_skill_scores_attempt_skill (attempt_id, skill_id)`
- **Database CHECK Constraints:**
  - `ck_skill_scores_skill_id_valid`: `skill_id IN ('skill_1', 'skill_2', 'skill_3')`
  - `ck_skill_scores_max_score_positive`: `max_score > 0`
  - `ck_skill_scores_score_within_bounds`: `score >= 0 AND score <= max_score`
  - `ck_skill_scores_raw_score_lte_max_score`: `raw_score <= max_score` *(Present in ORM metadata and PostgreSQL Alembic migration; **omitted** in SQLite Alembic upgrade `5b5280a28069` — see Section 8.)*
- **Indexes:** `ix_skill_scores_attempt_id (attempt_id)`

### 4.10 `score_items` (`backend/app/models/score.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `skill_score_id` — `Uuid(as_uuid=True)`, FK → `skill_scores.id` (`ON DELETE CASCADE`), NOT NULL
  - `criterion_id` — `String(32)`, NOT NULL
  - `awarded_points` — `Float`, NOT NULL
  - `max_points` — `Float`, NOT NULL
  - `passed` — `Boolean`, NOT NULL
  - `explanation` — `Text`, NOT NULL
  - `evaluation_rule` — `String(128)`, NOT NULL
  - `created_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:** `uq_score_items_skill_criterion (skill_score_id, criterion_id)`
- **Database CHECK Constraints:**
  - `ck_score_items_max_points_within_bounds`: `max_points >= 0 AND max_points <= 4`
  - `ck_score_items_awarded_lte_max_points`: `awarded_points <= max_points`
  - `ck_score_items_awarded_points_within_criterion_floor`: `(criterion_id IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') AND awarded_points >= -3) OR (criterion_id NOT IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') AND awarded_points >= 0)`
- **Indexes:** `ix_score_items_skill_score_id (skill_score_id)`

### 4.11 `tone_grading_provenance` (`backend/app/models/score.py`)
- **Columns:**
  - `id` — `Uuid(as_uuid=True)`, PK, NOT NULL, default `uuid.uuid4`
  - `attempt_id` — `Uuid(as_uuid=True)`, FK → `attempts.id` (`ON DELETE CASCADE`), NOT NULL
  - `thread_id` — `String(64)`, NOT NULL
  - `criterion_id` — `String(32)`, NOT NULL
  - `evaluation_mode` — `String(32)`, NOT NULL
  - `awarded_points` — `Float`, NOT NULL
  - `max_points` — `Float`, NOT NULL, default `2.0`
  - `llm_attempted` — `Boolean`, NOT NULL
  - `fallback_triggered` — `Boolean`, NOT NULL
  - `fallback_reason` — `String(32)`, NOT NULL
  - `model_identifier` — `String(128)`, nullable *(internal audit only; not serialized to candidates)*
  - `created_at` — `DateTime(timezone=True)`, NOT NULL, default `utcnow`
- **Unique Constraints:**
  - `uq_tone_provenance_attempt_thread (attempt_id, thread_id)`
  - `uq_tone_provenance_attempt_criterion (attempt_id, criterion_id)`
- **Database CHECK Constraints:**
  - `ck_tone_grading_provenance_thread_id_valid`: `thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')`
  - `ck_tone_grading_provenance_criterion_id_valid`: `criterion_id IN ('S3-DPO-TONE', 'S3-CLI-TONE', 'S3-MKT-TONE')`
  - `ck_tone_grading_provenance_thread_criterion_pair_valid`: `(thread_id='dpo_legal' AND criterion_id='S3-DPO-TONE') OR (thread_id='client_security' AND criterion_id='S3-CLI-TONE') OR (thread_id='marketing_manager' AND criterion_id='S3-MKT-TONE')`
  - `ck_tone_grading_provenance_evaluation_mode_valid`: `evaluation_mode IN ('llm', 'deterministic_fallback')`
  - `ck_tone_grading_provenance_max_points_2`: `max_points = 2`
  - `ck_tone_grading_provenance_awarded_points_within_bounds`: `awarded_points >= 0 AND awarded_points <= max_points`
  - `ck_tone_grading_provenance_fallback_reason_valid`: 11 enum values (`none`, `disabled`, `missing_api_key`, `empty_reply`, `ambiguous_reply`, `capacity_exceeded`, `cancelled_before_start`, `internal_error`, `timeout`, `http_error`, `malformed_response`)
  - `ck_tone_grading_provenance_provenance_consistency_valid`: Enforces exact correlation between `evaluation_mode`, `llm_attempted`, `fallback_triggered`, and `fallback_reason`.
- **Indexes:** `ix_tone_grading_provenance_attempt_id (attempt_id)`

---

## 5. Revision & Transaction Semantics

- **Initialization:** New attempts created via `POST /api/attempts` initialize atomically with `status = 'in_progress'`, `revision = 1`, three seeded `inbox_threads`, and an initial `attempt_started` `Event`.
- **Compare-and-Swap (CAS) Workspace Mutations:** All 7 workspace mutation methods execute in `write_transaction()` (`AttemptRepository._execute_workspace_mutation`), verify `attempt.status != 'submitted'` and `attempt.revision == expected_revision`, flush child changes/events, and issue an atomic SQL CAS update:
  ```sql
  UPDATE attempts
     SET revision = :expected_revision + 1, updated_at = :now
   WHERE id = :attempt_id AND status = 'in_progress' AND revision = :expected_revision
  ```
  If `rowcount != 1`, the transaction rolls back and surfaces HTTP `409 revision_conflict`.
- **Two-Phase Read / Scoring / Write Submission Pattern (`SubmissionService.submit_attempt`):**
  1. **Short Read Transaction (`load_snapshot_for_submission`):** Reads `Attempt` + children under `read_transaction`, verifies `status == 'in_progress'` and `revision == expected_revision`, hydrates an immutable `AssessmentSnapshot`, and closes the DB transaction completely.
  2. **Lock-Free Evaluation:** Runs synchronous `evaluate_deterministic_assessment()` (`skill_1`, `skill_2`, `skill_3`) followed by optional bounded `LLMToneCoordinator` tone grading (`evaluate_tone_and_reconcile()`) **without holding any DB connection or write lock**. Concurrent workspace mutations remain unblocked during any external LLM call.
  3. **Atomic Write & CAS Transition (`finalize_submission_atomic`):** Opens `write_transaction`, re-checks `status == 'in_progress'` and `revision == expected_revision`, persists `AssessmentSubmission` (if provided or absent), `AssessmentResult`, `3` `SkillScore` rows, `38` `ScoreItem` rows, `3` `ToneGradingProvenance` rows, and the `attempt_submitted` `Event`, flushes children while `Attempt.status` is still `'in_progress'`, and executes the conditional CAS `UPDATE attempts SET status='submitted', submitted_at=:now, revision=:expected_revision+1, updated_at=:now WHERE id=:id AND status='in_progress' AND revision=:expected_revision`. If a concurrent workspace write or competing submit advanced `revision` or `status` mid-scoring, the transaction rolls back and returns HTTP `409` (`revision_conflict` or `attempt_already_submitted`).
- **Dialect Locking:** SQLite acquires an immediate database-wide write lock via `BEGIN IMMEDIATE` in `write_transaction` (`database.py`); PostgreSQL runs inside `READ COMMITTED` transactions and locks the target row via `SELECT ... FROM attempts WHERE id = :id FOR UPDATE` (`with_for_update()` in `AttemptRepository._load_attempt_for_write()`).
- **Server-Authoritative Monotonic Timestamps:** `OpenEvidenceRequest` (no `opened_at`) and `CreateInboxReplyRequest` (no `submitted_at`) reject client-supplied timestamps—including explicit `null`—with HTTP `422` (`extra="forbid"`). Inside `_execute_workspace_mutation` after lock acquisition, `open_evidence`, `set_evidence_flag`, and `create_inbox_reply` compute `ts = utcnow()` or `max_existing + timedelta(microseconds=1)` when `utcnow() <= max_existing`:
  - *Evidence items:* compares against persisted `EvidenceItem.opened_at` and relevant `evidence_opened` / `evidence_flag_changed` events for `(attempt_id, evidence_id)`. First open writes identical `ts` to `EvidenceItem.opened_at` and `evidence_opened.created_at`; repeated opens preserve original `EvidenceItem.opened_at` while appending a later `evidence_opened` event.
  - *Inbox threads:* compares against persisted `InboxReply.submitted_at` rows for that thread and relevant `inbox_reply_submitted` / `inbox_thread_status_updated` events for `(attempt_id, thread_id)`, storing identical `ts` on `InboxReply.submitted_at` and `inbox_reply_submitted.created_at`.
  - *Scope & Legacy Boundary:* Monotonic ordering is strictly per entity (`(attempt_id, evidence_id)` or `(attempt_id, thread_id)`); existing historical attempts/events are never rewritten, and exact wall-clock alignment is not promised if the system clock steps backwards or legacy future timestamps exist.

---

## 6. Enforcement Boundaries (Database vs. ORM vs. Service/Repository)

| Layer | Enforced Guarantees |
|---|---|
| **Database-Enforced** | Foreign keys + `ON DELETE CASCADE`; `UNIQUE` constraints (`(attempt_id, evidence_id)`, `(attempt_id, finding_id)`, `(attempt_id, thread_id)`, `(attempt_id, skill_id)`, `(skill_score_id, criterion_id)`, `uq_assessment_submissions_attempt_id`, `uq_assessment_results_attempt_id`, `uq_tone_provenance_attempt_thread`, `uq_tone_provenance_attempt_criterion`); `NOT NULL`; `attempts.revision >= 1` & status/timestamp checks; `inbox_replies` non-empty check; scalar/enum CHECKs on `evidence_items`, `triage_decisions`, `inbox_threads`, `assessment_submissions` (`data_sensitivity`, `notification_decision`), `assessment_results`, `tone_grading_provenance` (including `provenance_consistency_valid`), `skill_scores`, and `score_items` (`max_points`, `awarded_points` vs `-3`/`0` floor). |
| **ORM-Level Only** | `@validates("status")` blocking `submitted -> in_progress`; `before_update`/`before_delete` on `Attempt`; `before_insert`/`before_update`/`before_delete` on all child tables (`assert_attempt_mutable_via_connection` / `_assert_score_item_attempt_mutable` / `_protect_submitted_attempt_inbox_reply`); `Event` append-only `before_update`/`before_delete` listeners (`Attempt.events` uses `passive_deletes="all"` so `in_progress` deletion cascades at DB level); `@validates` validating JSON ID/value schemas on `AssessmentSubmission`; exact per-criterion bounds `_validate_score_item_against_contract` (`CRITERION_SPECS`). |
| **Service / Repository Level** | `expected_revision` CAS checks and revision increments; two-phase submission concurrency boundary; `_verify_scoring_result_for_persistence` (reconciling 3 skills, 38 criteria, 3 provenance rows, totals); Pydantic request validation (`extra="forbid"`, `AssessmentSubmissionPayload`); candidate-facing omission of `tone_grading_provenance.model_identifier`. |

> [!WARNING]
> **ORM Listeners Are Not a Direct-SQL Security Boundary:** SQLAlchemy `before_insert`, `before_update`, and `before_delete` listeners enforce submitted-attempt immutability and `events` append-only behavior for ordinary ORM unit-of-work operations. Bulk SQL `UPDATE`/`DELETE` statements or direct database access bypass ORM listeners completely, so repository/service checks and database-level access controls remain essential.

---

## 7. Alembic Migration History

Run migrations from `backend/` using `alembic upgrade head` (configured by `backend/alembic.ini` and `backend/alembic/env.py`, reading `DATABASE_URL` or test overrides).

1. **`fecd5e5f1d93` (`initial_schema`)**
   - Created initial 8 tables: `attempts`, `events`, `evidence_items` (initially with `is_flagged`), `inbox_threads`, `inbox_replies`, `triage_decisions`, `skill_scores`, and `score_items`.
2. **`04c8a079a4dc` (`remove_is_flagged_from_evidence_items`)**
   - Dropped redundant `is_flagged` column from `evidence_items` via `op.batch_alter_table`, establishing `flag_status` as the single source of truth.
3. **`5b5280a28069` (`add_submission_result_provenance_and_revision`)**
   - Added `attempts.revision` (NOT NULL, initial `1`, `CHECK revision >= 1`).
   - Created `assessment_submissions`, `assessment_results`, and `tone_grading_provenance`.
   - Extended `skill_scores` with `skill_name` and `raw_score` (backfilling existing rows with `raw_score = score` and canonical skill names).
   - Extended `score_items` with `passed` (backfilled as `awarded_points >= max_points`) and updated `max_points` and `-3` penalty floor CHECK constraints.
   - **SQLite Foreign-Key-Preserving Workaround:** Because `alembic/env.py` enables `PRAGMA foreign_keys=ON` on SQLite connections, using Alembic's `batch_alter_table()` on `attempts` or `skill_scores` would drop and recreate those parent tables, triggering `ON DELETE CASCADE` and wiping existing child rows (`skill_scores`, `score_items`, `evidence_items`, `events`, etc.). Migration `5b5280a28069` therefore detects `dialect_name == 'sqlite'` and executes raw `ALTER TABLE ... ADD COLUMN` statements (and `ALTER TABLE ... DROP COLUMN` on downgrade) instead of batch table recreation.

---

## 8. SQLite vs. PostgreSQL Differences

| Area | SQLite Behavior (`sqlite:///...`) | PostgreSQL Behavior (`postgresql+psycopg://...`) |
|---|---|---|
| **Connection & PRAGMAs** | `database.py` sets `isolation_level=None`, `PRAGMA foreign_keys=ON`, `PRAGMA journal_mode=WAL` (file DBs), and `PRAGMA busy_timeout=5000`. | `create_db_engine` sets `pool_pre_ping=True` and relies on native PostgreSQL MVCC/FK enforcement. |
| **Write Locking & Retries** | `write_transaction` issues explicit `BEGIN IMMEDIATE` and retries up to 3 times (`25ms` exponential backoff + jitter) ONLY if initial lock acquisition hits SQLite lock contention before entering caller logic (`DatabaseLockError` → HTTP `503`). | Uses `READ COMMITTED` transaction blocks (`session.begin()`) and row-level `SELECT ... FOR UPDATE` inside `_load_attempt_for_write`. |
| **UUID Storage** | `Uuid(as_uuid=True)` stores as `CHAR(32)`. | `Uuid(as_uuid=True)` stores as native PostgreSQL `UUID`. |
| **Timezone Handling** | SQLite strips `tzinfo` and returns naive UTC `datetime` values on read; repository helpers (`_normalize_utc`, `_normalize_optional_utc`) reattach `timezone.utc`. | PostgreSQL `TIMESTAMPTZ` preserves timezone-aware timestamps natively. |
| **`skill_scores` Raw-Score CHECK** | Omitted during Alembic upgrade `5b5280a28069` (`ALTER TABLE` limitation), though created when tables are built from `Base.metadata.create_all()`. | Created as explicit DB constraint `ck_skill_scores_raw_score_lte_max_score` (`raw_score <= max_score`) in both ORM metadata and migration `5b5280a28069`. |
| **Verification Status** | Verified by `133` backend `pytest` tests across `19` test files (`133 passed, 1 warning`, including `test_migrations.py` `04c8a079a4dc` ↔ `5b5280a28069` and `base` ↔ `head`). | Schema and dialect branches implemented in code; **live PostgreSQL migration and runtime execution remain unverified.** |
