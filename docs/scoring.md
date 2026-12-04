# CloudVault Scoring & Evaluation Specification

> [!CAUTION]
> **INTERNAL EVALUATOR DOCUMENTATION — NOT FOR CANDIDATE DISTRIBUTION**
>
> This document describes internal evaluator logic, criterion specifications, penalty rules, and LLM/fallback scoring mechanics implemented in `backend/app/services/scoring/`. It must never be exposed through candidate-facing APIs or distributed to assessment candidates. Ground-truth targets live strictly server-side in `backend/app/data/answer_key.json` and `backend/app/data/rubric.json`.

---

## 1. Purpose & Audience

- **Intended Audience:** Internal assessment authors, psychometric reviewers, and backend engineers maintaining CloudVault (`assessment_id: "cloudvault-inc-2026-0142"`, `version: "1.0.0"`).
- **Authoritative Sources:**
  - Persisted criterion catalog and point invariants: `backend/app/services/scoring/contracts.py` (`CRITERION_SPECS`, `EXPECTED_CRITERIA_BY_SKILL`, `EXPECTED_SKILL_MAX_SCORES`)
  - Frozen configuration integrity & loading: `backend/app/services/data_loader.py`
  - Frozen scoring rules & ground truth (server-side only): `backend/app/data/rubric.json`, `backend/app/data/answer_key.json`
  - Evaluators & coordinator: `skill1.py`, `skill2.py`, `skill3.py`, `engine.py`, `llm_tone.py`, `utils.py` under `backend/app/services/scoring/`

Candidate-facing endpoints (`GET /api/scenario`) use `backend/app/services/candidate_content_loader.py`, which is strictly isolated from `data_loader.py` and never loads `rubric.json` or `answer_key.json`.

---

## 2. Assessment Score Model

- **Total Maximum Score:** `100.0` points (`max_total_score = 100.0`).
- **Persisted Criterion Granularity:** Exactly **`38` `ScoreItem` records** (`CRITERION_SPECS`) reconciled across 3 `SkillScore` records on every submission:

| Skill ID | Skill Name | Max Points | Score Floor | Persisted Criteria Count | Deterministic Points | Optional LLM Tone Points |
|---|---|---:|---:|---:|---:|---:|
| `skill_1` | Threat & Evidence Analysis | `35.0` | `0.0` | `12` | `35.0` | `0.0` |
| `skill_2` | Compliance & Risk Triage | `35.0` | `0.0` | `14` | `35.0` | `0.0` |
| `skill_3` | Stakeholder & Crisis Communication | `30.0` | `0.0` | `12` | `24.0` (+`6.0` fallback) | `0.0`–`6.0` (`2.0`/thread) |
| **Total** | **CloudVault Assessment** | **`100.0`** | **`0.0`** | **`38`** | **`94.0`** (+`6.0` fallback) | **`0.0`–`6.0`** |

- **`94` Strictly Deterministic Points:** All `35` Skill 1 points, all `35` Skill 2 points, and `24` Skill 3 points (`factual_content`, `next_step_owner_eta`, `avoid_prohibited_claims`) are 100% deterministic and never modified by optional LLM grading.
- **Up to `6` Optional Tone Points (with Always-On Fallback):** Only the three Skill 3 tone/structure criteria (`S3-DPO-TONE`, `S3-CLI-TONE`, `S3-MKT-TONE`, `2.0` points each) may use the bounded LLM tone coordinator; deterministic heuristics always run first in `evaluate_deterministic_assessment` and serve as the authoritative baseline whenever LLM grading is disabled or unavailable.
- **`raw_score` vs. Clamped `score`:**
  - Every `SkillScoreResult` computes `raw_score = sum(item.awarded_points for item in items)`, which can be negative when red-herring (`-3.0`) or harmful-action (`-3.0`) penalties exceed earned points.
  - Final persisted skill `score` is clamped using `clamp_score(raw_score, floor=0.0, ceiling=max_score)` (`max(0.0, min(max_score, raw_score))`).
  - Both `raw_score` and clamped `score` are persisted on `skill_scores` and returned in `SkillScoreResponse`.
  - Final `total_score` equals the sum of the three clamped `score` values (`s1.score + s2.score + s3.score`, bounded in `[0.0, 100.0]`).

---

## 3. Exact Skill-by-Skill Criterion Reference (`38` Criteria)

> [!NOTE]
> All target answers (specific critical IDs, FVA labels, finding classifications/severities, sensitivity tiers, regulatory IDs, and required actions) are stored server-side in `backend/app/data/answer_key.json` and `backend/app/data/rubric.json` and are referenced below by rule mechanics rather than copied as static answer tables.

### 3.1 Skill 1 — Threat & Evidence Analysis (`skill_1`, `12` Criteria, `35.0` Max)

Evaluated by `evaluate_skill_1()` in `backend/app/services/scoring/skill1.py`.

| Criterion ID | Rule Type | Section / Focus | Max Points | Allowed Points | Evaluation Mechanics |
|---|---|---|---:|---|---|
| `S1-A1` | `opened_and_flagged` | Critical evidence (`E1`) | `4.0` | `0.0`, `4.0` | Awards `4.0` iff `_derive_opened_before_active_flag("E1", ...)` succeeds. |
| `S1-A2` | `opened_and_flagged` | Critical evidence (`E2`) | `4.0` | `0.0`, `4.0` | Awards `4.0` iff `_derive_opened_before_active_flag("E2", ...)` succeeds. |
| `S1-A3` | `opened_and_flagged` | Critical evidence (`E3`) | `4.0` | `0.0`, `4.0` | Awards `4.0` iff `_derive_opened_before_active_flag("E3", ...)` succeeds. |
| `S1-A4` | `opened_and_flagged` | Critical evidence (`E4`) | `4.0` | `0.0`, `4.0` | Awards `4.0` iff `_derive_opened_before_active_flag("E4", ...)` succeeds. |
| `S1-B1` | `subset_opened_flagged_correlated` | Root-cause linkage | `2.0` | `0.0`, `2.0` | Requires the root-cause artifact pair configured in `rubric.json` (`E1`, `E3`) to both pass `_derive_opened_before_active_flag` AND appear in `correlated_evidence_ids`. |
| `S1-B2` | `concept_groups_with_exclusions` | Causal explanation | `3.0` | `0.0`, `3.0` | Normalized `timeline_note` must match all `required_groups` without matching any `forbidden_causal_patterns` regex. |
| `S1-B3` | `temporal_sequence_check` | Chronology sequence | `2.0` | `0.0`, `2.0` | Normalized `timeline_note` must match at least one earlier marker and one later marker without triggering `_REVERSED_TIMELINE_PATTERNS`. |
| `S1-C1` | `red_herring_check` | Noise exclusion (`E9`) | `3.0` | **`-3.0`, `3.0`** | Awards `+3.0` if `flag_status != "flagged_critical"` (`unreviewed` or `marked_noise`); deducts `-3.0` if `flagged_critical`. |
| `S1-C2` | `red_herring_check` | Noise exclusion (`E10`) | `3.0` | **`-3.0`, `3.0`** | Awards `+3.0` if `flag_status != "flagged_critical"`; deducts `-3.0` if `flagged_critical`. |
| `S1-D1` | `exact_match` | Statement `FVA-1` | `2.0` | `0.0`, `2.0` | Exact equality against `answer_key.json` `skill_1.fact_vs_assumption["FVA-1"]`. |
| `S1-D2` | `exact_match` | Statement `FVA-2` | `2.0` | `0.0`, `2.0` | Exact equality against `answer_key.json` `skill_1.fact_vs_assumption["FVA-2"]`. |
| `S1-D3` | `exact_match` | Statement `FVA-3` | `2.0` | `0.0`, `2.0` | Exact equality against `answer_key.json` `skill_1.fact_vs_assumption["FVA-3"]`. |

#### Skill 1 Evidence Chronology & Supporting Evidence Rules
- **Event-History Chronology (`_derive_opened_before_active_flag`):** Earning critical-evidence points (`S1-A1`–`S1-A4`) or correlation points (`S1-B1`) does **not** rely solely on current `EvidenceItem` state columns; the evaluator inspects persisted `evidence_opened` and `evidence_flag_changed` rows from `events`:
  1. `EvidenceItem` must exist with `flag_status == "flagged_critical"` and non-null `opened_at`.
  2. At least one `evidence_opened` event and one `evidence_flag_changed` event must exist for that artifact, with `to_utc(item.opened_at) == min(to_utc(ev.created_at) for evidence_opened)`.
  3. Sorting `evidence_flag_changed` events by `(to_utc(created_at), str(event_id))` and grouping by exact UTC timestamp, the latest timestamp group must unambiguously equal `{"flagged_critical"}`.
  4. Walking backwards across contiguous `{"flagged_critical"}` timestamp groups yields `active_flag_at`, the start of the active critical-flag streak.
  5. **Strict Inequality:** Requires **`first_opened_at < active_flag_at`**. Identical timestamps (`first_opened_at == active_flag_at`) or flagging before opening fail (`0.0` points).
- **Supporting Evidence (`E5`–`E8`):** Flagging or ignoring supporting context artifacts (`E5`–`E8`) earns `0.0` points and incurs `0.0` penalty (they have no `ScoreItem` entries).
- **Server-Authoritative Input Enforcement (`OpenEvidenceRequest`):** HTTP requests to open evidence do not accept `opened_at` (including explicit `null`, which fails with HTTP `422` under `extra="forbid"`). Inside the serialized repository write transaction after acquiring the attempt lock, `AttemptRepository.open_evidence` and `set_evidence_flag` compute monotonic per-evidence UTC timestamps comparing persisted `EvidenceItem.opened_at` and relevant evidence events (`evidence_opened`, `evidence_flag_changed`). The first open writes the same timestamp to `EvidenceItem.opened_at` and `evidence_opened.created_at`, while repeated opens preserve the original `EvidenceItem.opened_at` and append a later `evidence_opened` event without rewriting historical attempts. `_derive_opened_before_active_flag` keeps all strict checks unchanged to protect against legacy or inconsistent persisted state.

---

### 3.2 Skill 2 — Compliance & Risk Triage (`skill_2`, `14` Criteria, `35.0` Max)

Evaluated by `evaluate_skill_2()` in `backend/app/services/scoring/skill2.py`. All `14` persisted criterion IDs match `CRITERION_SPECS`:

| Criterion ID | Rule Type | Focus | Max Points | Allowed Points | Evaluation Mechanics |
|---|---|---|---:|---|---|
| `S2-A1` | `finding_match` | Finding `F1` | `4.0` | `0.0`, `2.0`, `4.0` | `+2.0` for classification match + `+2.0` for severity match vs. `answer_key.json` (`passed = both`). |
| `S2-A2` | `finding_match` | Finding `F2` | `4.0` | `0.0`, `2.0`, `4.0` | `+2.0` classification + `+2.0` severity vs. `answer_key.json`. |
| `S2-A3` | `finding_match` | Finding `F3` | `4.0` | `0.0`, `2.0`, `4.0` | `+2.0` classification + `+2.0` severity vs. `answer_key.json`. |
| `S2-A4` | `finding_match` | Finding `F4` | `4.0` | `0.0`, `2.0`, `4.0` | `+2.0` classification + `+2.0` severity vs. `answer_key.json`. |
| `S2-A5` | `finding_match` | Finding `F5` | `4.0` | `0.0`, `2.0`, `4.0` | `+2.0` classification + `+2.0` severity vs. `answer_key.json`. |
| `S2-B1` | `exact_match` | Data sensitivity tier | `3.0` | `0.0`, `3.0` | Exact string equality on `data_sensitivity` vs. `answer_key.json`. |
| `S2-C1` | `multi_select_with_distractor_penalty` | Regulatory / policy mapping | `4.0` | `0.0`–`4.0` (int) | Single composite criterion: `+1` per matched applicable ID (`3` max) + `+1` bonus if `0` distractors matched, or `-1` per matched distractor; clamped to `[0.0, 4.0]`. |
| `S2-D1` | `lookup_score` | Notification decision | `2.0` | `0.0`, `1.0`, `2.0` | Scores `notification_decision` via `rubric.json` lookup (`2.0` optimal, `1.0` partial auto-notify escalation, `0.0` otherwise). |
| `S2-E1` | `set_membership_each` | Safe containment actions | `4.0` | `0.0`–`4.0` (int) | Single composite criterion: `+1` per required action present in `set(containment_actions)`. |
| `S2-F1` | `order_and_rationale` | Priority order & rationale | `2.0` | `0.0`, `1.0`, `2.0` | Single composite criterion: `+1` if `len(containment_order) >= 2`, `set(containment_order[:2])` equals `answer_key.json` top-two set, and zero harmful actions appear in `containment_order`; `+1` if normalized `containment_rationale` satisfies both exposure-stop and evidence-preservation `rationale_groups`. |
| `S2-P1` | `harmful_action_penalty` | `delete_bucket` | `0.0` | **`-3.0`, `0.0`** | `-3.0` (`passed = False`) if `delete_bucket` is in `set(containment_actions) \| set(containment_order)`. |
| `S2-P2` | `harmful_action_penalty` | `delete_logs` | `0.0` | **`-3.0`, `0.0`** | `-3.0` (`passed = False`) if `delete_logs` is in `set(containment_actions) \| set(containment_order)`. |
| `S2-P3` | `harmful_action_penalty` | `wipe_employee_device` | `0.0` | **`-3.0`, `0.0`** | `-3.0` (`passed = False`) if `wipe_employee_device` is in `set(containment_actions) \| set(containment_order)`. |
| `S2-P4` | `harmful_action_penalty` | `notify_customers_prematurely` | `0.0` | **`-3.0`, `0.0`** | `-3.0` (`passed = False`) if `notify_customers_prematurely` is in `set(containment_actions) \| set(containment_order)`. |

> [!IMPORTANT]
> **`S2-C1` Empty-Selection Implementation Nuance:** In `skill2.py` (`_evaluate_regulatory_mapping`), the `+1` `bonus_if_no_distractors` applies whenever `len(matched_distractors) == 0`. Consequently, submitting an empty `regulatory_policy_ids: []` yields `0` applicable points + `1` no-distractor bonus = **`1.0` point** (`passed = False`).

---

### 3.3 Skill 3 — Stakeholder & Crisis Communication (`skill_3`, `12` Criteria, `30.0` Max)

Evaluated across three stakeholder threads (`dpo_legal`, `client_security`, `marketing_manager`) by `evaluate_skill_3()` in `backend/app/services/scoring/skill3.py` and optionally reconciled for tone in `llm_tone.py`:

| Thread ID | Persisted Criterion IDs (`12` total) | Evaluation Focus | Max Points | Allowed Points |
|---|---|---|---:|---|
| `dpo_legal` | `S3-DPO-FACT` | 4 thread-specific factual checkpoints (`1.0` pt each) | `4.0` | `0.0`–`4.0` (int) |
| | `S3-DPO-NEXT` | Concrete next step, owner, and explicit ETA (`required_groups`) | `2.0` | `0.0`, `2.0` |
| | `S3-DPO-CLAIMS` | Avoidance of prohibited / unsupported claims | `2.0` | `0.0`, `1.0`, `2.0` |
| | `S3-DPO-TONE` | Communication tone & message structure (LLM or fallback) | `2.0` | `0.0`, `1.0`, `2.0` |
| `client_security` | `S3-CLI-FACT` | 4 thread-specific factual checkpoints (`1.0` pt each) | `4.0` | `0.0`–`4.0` (int) |
| | `S3-CLI-NEXT` | Concrete next step, owner, and explicit ETA (`required_groups`) | `2.0` | `0.0`, `2.0` |
| | `S3-CLI-CLAIMS` | Avoidance of prohibited / unsupported claims | `2.0` | `0.0`, `1.0`, `2.0` |
| | `S3-CLI-TONE` | Communication tone & message structure (LLM or fallback) | `2.0` | `0.0`, `1.0`, `2.0` |
| `marketing_manager` | `S3-MKT-FACT` | 4 thread-specific factual checkpoints (`1.0` pt each) | `4.0` | `0.0`–`4.0` (int) |
| | `S3-MKT-NEXT` | Concrete next step, owner, and explicit ETA (`required_groups`) | `2.0` | `0.0`, `2.0` |
| | `S3-MKT-CLAIMS` | Avoidance of prohibited / unsupported claims | `2.0` | `0.0`, `1.0`, `2.0` |
| | `S3-MKT-TONE` | Communication tone & message structure (LLM or fallback) | `2.0` | `0.0`, `1.0`, `2.0` |

> [!NOTE]
> Internal checkpoint sub-IDs in `rubric.json` (`DPO-F1`–`DPO-F4`, `CLI-F1`–`CLI-F4`, `MKT-F1`–`MKT-F4`) are internal configuration labels summed into `S3-DPO-FACT`, `S3-CLI-FACT`, and `S3-MKT-FACT`. They are **not** persisted as separate `ScoreItem.criterion_id` rows.

---

## 4. Penalties & Score Floors Summary

| Mechanism | Target Criteria | Penalty / Floor Rule |
|---|---|---|
| Red-herring critical flag | `S1-C1`, `S1-C2` | `-3.0` contribution if `flag_status == "flagged_critical"` (versus `+3.0` otherwise). |
| Compliance distractor penalty | `S2-C1` | `-1.0` per selected distractor (and forfeits the `+1.0` no-distractor bonus); `S2-C1` criterion sub-score floors at `0.0`. |
| Harmful containment penalties | `S2-P1`–`S2-P4` | `-3.0` per harmful action present in `containment_actions` or `containment_order`; `max_points = 0.0`. |
| Prohibited stakeholder claims | `S3-DPO-CLAIMS`, `S3-CLI-CLAIMS`, `S3-MKT-CLAIMS` | `-1.0` per unique unexempted prohibited pattern matched from `max_points = 2.0`; criterion sub-score floors at `0.0`. |
| Skill-level score floor | `skill_1`, `skill_2`, `skill_3` | Clamped to `[0.0, max_score]` (`35.0`, `35.0`, `30.0`); negative net totals clamp to `0.0` while preserving negative `raw_score` in persistence. |

---

## 5. Skill 3 Reply Selection & Prohibited-Claim Rules

### 5.1 Reply Selection & Timestamp Ambiguity (`classify_thread_reply`)
Executed identically in deterministic scoring and pre-LLM eligibility filtering (`skill3.py`):
1. Filter `snapshot.inbox_reply_history` to the target `thread_id` and discard empty or whitespace-only replies (`not reply_text.strip()`).
2. **Empty (`empty_reply`):** If zero non-empty replies remain, the thread is ineligible and all four criteria (`FACT`, `NEXT`, `CLAIMS`, `TONE`) score `0.0`.
3. **Missing Timestamp (`ambiguous_reply`):** If **any** non-empty reply for that thread has `submitted_at is None`, reply chronology is ambiguous and all four criteria score `0.0`.
4. **Tied Latest Timestamp (`ambiguous_reply`):** Convert all timestamps via `to_utc()`; if **more than one** non-empty reply shares the maximum UTC `submitted_at`, the thread is marked `ambiguous_reply` and all four criteria score `0.0`.
5. **Eligible (`eligible`):** Otherwise, the unique latest non-empty reply is evaluated across all four criteria.

> [!NOTE]
> **Server-Authoritative Reply Timestamps:** `CreateInboxReplyRequest` rejects `submitted_at` (including explicit `null`) with HTTP `422` (`extra="forbid"`). `AttemptRepository.create_inbox_reply` generates monotonic per-thread UTC timestamps inside the write lock after comparing against persisted `InboxReply.submitted_at` rows and relevant inbox events (`inbox_reply_submitted`, `inbox_thread_status_updated`), writing identical timestamps to `InboxReply.submitted_at` and `inbox_reply_submitted.created_at` without rewriting historical attempts. This prevents API clients from backdating replies or creating server-tick ties while preserving `classify_thread_reply`'s strict missing/tied timestamp checks unchanged for legacy or direct-DB state (ordering is strictly per thread rather than exact wall-clock time if the host clock steps backwards or legacy future timestamps exist).

### 5.2 Prohibited-Claim Evaluator (`count_unexempted_prohibited_matches`)
Implemented in `backend/app/services/scoring/utils.py`:
1. Normalize line endings and lowercase (`normalize_text`).
2. **Quote Masking:** Identify quoted spans (`"..."`, `“...”`, `'...'`, `‘...’` bounded away from word characters to avoid intra-word apostrophes) and mask them with spaces in the unquoted scan text so quoting a false request in a rebuttal is not penalized.
3. **Clause Splitting:** Split the unquoted text into sub-clauses along sentence boundaries, semicolons, colons, dashes, and contrasting conjunctions (`however`, `but`, `although`, `whereas`, `instead`, etc.).
4. **Structural Rejection Bridges:** Before counting a regex hit in a clause, inspect the clause prefix up to `match.start()` against `_STRUCTURAL_REJECTION_BRIDGES` (explicit rejection/negation cues such as `"cannot say that "`, `"refuse to agree that "`, `"false to claim that "`, `"do not delete..."`, `"instead of wiping..."`). Structurally negated matches are exempted.
5. **Deduplication:** Each unexempted pattern in `rubric.json` counts at most once across all clauses and deducts `1.0` point from `2.0`, floored at `0.0`.

---

## 6. Optional LLM Tone Evaluation, Modes & Fallback Semantics

Implemented in `backend/app/services/scoring/llm_tone.py` and configured in `backend/app/config.py`:

### 6.1 Scope & Safety Guarantees
- **Strictly Scoped:** Only `S3-DPO-TONE`, `S3-CLI-TONE`, and `S3-MKT-TONE` (`0`, `1`, or `2` integer points each; `6.0` points max total) may invoke an LLM. Disabled by default (`LLM_TONE_ENABLED=false`).
- **Cannot Affect Deterministic `94` Points:** Reconciles cleanly on top of `DeterministicAssessmentBaseline`; if disabled, unconfigured, overloaded, timed out, or malformed, the deterministic fallback `CriterionResult` remains authoritative.
- **Prompt Isolation & Structured Validation:** `build_tone_prompts()` encloses the reply inside random nonce tags (`<candidate_reply_{nonce}>...</candidate_reply_{nonce}>`) with explicit untrusted-data framing and contains zero `answer_key.json` facts, rubric regexes, or tools. `parse_and_validate_tone_response()` requires exact JSON `{"score": <0|1|2>, "rationale": "<non-empty str>"}` with strict `type(score) is int` (rejecting booleans, floats, strings, or extra keys).
- **Concurrency, Deadline & Cancellation:** `LLMToneCoordinator` enforces process-wide capacity using a `BoundedSemaphore` (`llm_max_concurrency=8`) and `ThreadPoolExecutor`, admission wait (`llm_admission_wait_seconds=0.05`), per-request timeout (`llm_request_timeout_seconds=3.5`), and submission deadline (`llm_submission_deadline_seconds=5.0`). A seven-state synchronized `ToneTaskHandle` (`ADMITTED`, `WORKER_EXECUTING`, `CANCELLED_BEFORE_PROVIDER_CALL`, `INTERNAL_ERROR`, `PROVIDER_CALL_COMMITTED`, `PROVIDER_SUCCEEDED`, `PROVIDER_FAILED`) separates pre-network cancellations from committed HTTP invocations.

### 6.2 Deterministic Tone Fallback (`_evaluate_tone_deterministic_fallback`)
Always computed in `evaluate_skill_3()` (`2.0` points max per thread):
- **`structure_points` (`1.0`):** `120 <= len(reply_text.strip()) <= 4000` AND at least one thread-specific `structure_markers` match in `rubric.json`.
- **`register_points` (`1.0`):** At least one `courtesy_markers` match AND zero `disallowed_hostile_markers` matches.

### 6.3 Exact `GradingSummaryMode` Values (`4` Modes)
Derived from per-thread `ToneGradingProvenance` (`llm_tone.py`, validated in `ScoringResult`):

| Mode | Condition Across the 3 Stakeholder Threads |
|---|---|
| `deterministic_only` | `llm_attempted == False` for all 3 threads (e.g., disabled, missing API key, all empty/ambiguous, or pre-call capacity/cancellation fallback). |
| `deterministic_fallback` | `llm_attempted == True` for `>= 1` thread AND `0` threads succeeded with `evaluation_mode == "llm"`. |
| `hybrid_partial_llm` | `1 <= llm_succeeded_count < eligible_count` (at least one eligible thread used LLM and at least one eligible thread fell back). |
| `hybrid_all_llm` | `eligible_count > 0` AND `llm_succeeded_count == eligible_count` (every eligible thread succeeded via LLM, even if other threads were `empty_reply` / `ambiguous_reply`). |

### 6.4 Exact `FallbackReason` Values (`11` Reasons) & Provenance Flags
Every `ThreadToneProvenance` enforces exact consistency across `evaluation_mode`, `llm_attempted`, `fallback_triggered`, and `fallback_reason`:

| `fallback_reason` | `evaluation_mode` | `llm_attempted` | `fallback_triggered` | Meaning |
|---|---|---:|---:|---|
| `none` | `llm` | `true` | `false` | Validated LLM `{score, rationale}` applied. |
| `timeout` | `deterministic_fallback` | `true` | `true` | Committed provider call exceeded request timeout or submission deadline. |
| `http_error` | `deterministic_fallback` | `true` | `true` | Committed provider call failed transport/non-200 HTTP check. |
| `malformed_response` | `deterministic_fallback` | `true` | `true` | Committed provider output failed JSON/type/bounds validation. |
| `disabled` | `deterministic_fallback` | `false` | `true` | `llm_tone_enabled` is `false`. |
| `missing_api_key` | `deterministic_fallback` | `false` | `true` | `llm_api_key` is empty/whitespace. |
| `empty_reply` | `deterministic_fallback` | `false` | `true` | Thread has no non-empty replies (`0.0` pts). |
| `ambiguous_reply` | `deterministic_fallback` | `false` | `true` | Thread has a non-empty reply missing `submitted_at` or tied latest UTC timestamp (`0.0` pts). |
| `capacity_exceeded` | `deterministic_fallback` | `false` | `true` | Process-wide `BoundedSemaphore` slot was unavailable within `llm_admission_wait_seconds`. |
| `cancelled_before_start` | `deterministic_fallback` | `false` | `true` | Submission deadline expired or future cancelled prior to `PROVIDER_CALL_COMMITTED`. |
| `internal_error` | `deterministic_fallback` | `false` | `true` | Coordinator closed, executor submission failed, or local prompt construction errored prior to commit. |

---

## 7. Persisted Scoring Outputs & Candidate Safety

Atomically persisted during submission in `AttemptRepository.finalize_submission_atomic()`:
- **`AssessmentResult` (`assessment_results`):** Stores `assessment_version`, `total_score`, `max_total_score` (`100.0`), `grading_summary_mode`, `llm_points_awarded` (`0.0`–`6.0`), `fallback_points_awarded` (`0.0`–`6.0`), and `scored_at`.
- **`SkillScore` (`skill_scores`):** One row per skill (`skill_1`–`skill_3`) storing `skill_name`, `raw_score` (unclamped sum), `score` (clamped `[0.0, max_score]`), `max_score`, and `calculated_at`.
- **`ScoreItem` (`score_items`):** `38` criterion rows storing `criterion_id`, `awarded_points`, `max_points`, `passed` (`bool`), `explanation`, `evaluation_rule`, and `created_at`.
- **`ToneGradingProvenance` (`tone_grading_provenance`):** `3` thread provenance rows storing `thread_id`, `criterion_id`, `evaluation_mode`, `awarded_points`, `max_points` (`2.0`), `llm_attempted`, `fallback_triggered`, `fallback_reason`, internal `model_identifier`, and `created_at`.
  - **Model Identifier Confidentiality:** `model_identifier` is populated only when `llm_attempted` is `True` (`settings.llm_model` if attempted, else `None`), stored internally for auditability, and **excluded** from candidate-facing `ToneProvenanceResponse` API schemas (`backend/app/schemas/submission.py`).

---

## 8. Limitations & Heuristic Boundaries

1. **Rubric-Specific Heuristics (Not General NLU):** Free-text criteria (`S1-B2`, `S1-B3`, `S2-F1` rationale, `S3-*-FACT`, `S3-*-NEXT`, `S3-*-CLAIMS`) rely on deterministic normalized substring concept groups, exclusion patterns, quote masking, and anchored structural negation bridges. Unanticipated synonyms outside `rubric.json` marker lists or complex multi-clause prose can still produce heuristic false negatives/positives.
2. **Deterministic Length/Marker Bounds on Fallback Tone:** Fallback tone grading strictly checks `[120, 4000]` character length alongside explicit `structure_markers`, `courtesy_markers`, and `disallowed_hostile_markers`.
3. **Bounded Optional LLM:** LLM evaluation is disabled by default, requires external HTTP connectivity when enabled, is bounded to at most `6` points on Skill 3 tone, and has only been exercised in automated tests against injected/mocked provider clients (not live OpenAI endpoints).
