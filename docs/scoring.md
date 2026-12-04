# CloudVault Scoring Rubric & Deterministic Evaluation Specification

**Total Assessment Score:** 100 points  
**Skill 1 (Threat & Evidence Analysis):** 35 points (floor `0`)  
**Skill 2 (Compliance & Risk Triage):** 35 points (floor `0`)  
**Skill 3 (Stakeholder & Crisis Communication):** 30 points (floor `0`)  
**Optional LLM Contribution:** Maximum 6 points (2 points per stakeholder reply for tone and structure only; full deterministic fallback when unavailable).

---

## Skill 1: Threat & Evidence Analysis — 35 Points

### 1A. Critical Evidence Identification — 16 Points

| Criterion ID | Evidence | Max Points | Earn Condition | Lose / Zero Condition | Deterministic Rule | Candidate Feedback |
|---|---|---:|---|---|---|---|
| `S1-A1` | `E1` (Bucket policy change) | 4 | `E1` is in `opened_evidence_ids` AND `E1` is in `flagged_evidence_ids` | `E1` not opened prior to flagging, or not flagged | `4 if ("E1" in opened and "E1" in flagged) else 0` | "You opened and correctly identified the `acme-kyc-prod` public bucket policy change (`E1`) as critical evidence." |
| `S1-A2` | `E2` (Cloud audit logs) | 4 | `E2` is in `opened_evidence_ids` AND `E2` is in `flagged_evidence_ids` | `E2` not opened prior to flagging, or not flagged | `4 if ("E2" in opened and "E2" in flagged) else 0` | "You opened and correctly identified the CloudAudit trail (`E2`) attributing `PutBucketPolicy` to `d.okafor`." |
| `S1-A3` | `E3` (Storage access logs) | 4 | `E3` is in `opened_evidence_ids` AND `E3` is in `flagged_evidence_ids` | `E3` not opened prior to flagging, or not flagged | `4 if ("E3" in opened and "E3" in flagged) else 0` | "You opened and correctly identified the S3 access logs (`E3`) documenting unauthenticated external bulk reads." |
| `S1-A4` | `E4` (DLP public AI alert) | 4 | `E4` is in `opened_evidence_ids` AND `E4` is in `flagged_evidence_ids` | `E4` not opened prior to flagging, or not flagged | `4 if ("E4" in opened and "E4" in flagged) else 0` | "You opened and correctly identified the Endpoint DLP alert (`E4`) showing KYC-PII pasted into `chatprompt.ai`." |

> **Supporting Evidence Rule (`E5`–`E8`):** Flagging supporting artifacts (`E5`, `E6`, `E7`, `E8`) grants `0` critical-evidence points and incurs `0` penalties.

---

### 1B. Root-Cause Correlation — 7 Points

| Criterion ID | Description | Max Points | Earn Condition | Lose / Zero Condition | Deterministic Rule | Candidate Feedback |
|---|---|---:|---|---|---|---|
| `S1-B1` | Both root-cause artifacts flagged | 2 | Both `E1` and `E3` are opened and flagged (and correlated in `correlated_evidence_ids`, optionally including `E2`) | Missing `E1` or `E3` in opened/flagged/correlated sets | `2 if ({"E1", "E3"}.issubset(opened & flagged) and {"E1", "E3"}.issubset(correlated_ids)) else 0` | "You linked the bucket policy exposure (`E1`) with the resulting external storage reads (`E3`)." |
| `S1-B2` | Causal relationship explained | 3 | `timeline_note` links the public bucket policy change (`E1`/`PutBucketPolicy`/`Principal: "*"`/`public`) to the external bulk reads (`E3`/`185.220.101.47`/`GetObject`/`bulk download`) | Missing causal explanation or attributing downloads to `E9`/`E10`/`E8` | Deterministic concept-group regex/token check: must match `>= 1` policy-exposure concept AND `>= 1` external-read concept in `timeline_note`, and must not claim `E9`/`E10`/`m.vance` caused the downloads | "Your timeline note accurately explains how the public-read policy enabled unauthenticated external `GetObject` downloads." |
| `S1-B3` | Chronological sequence accuracy | 2 | `timeline_note` reflects that the `08:31` policy change preceded and enabled the `08:47`–`09:11` external reads | Reverses sequence or claims `08:55` WAF probes preceded/caused `08:31` policy change | Deterministic temporal check: matches `08:31` (or `preceded`/`before`/`enabled`/`followed by`) + `08:47` (or `15 min`/`after policy`) without reversed causality | "You reconstructed the exact sequence: the `08:31 UTC` policy change preceded the `08:47 UTC` external reads." |

---

### 1C. Red-Herring Discrimination — 6 Points

| Criterion ID | Evidence | Max Points | Earn Condition | Penalty Condition | Deterministic Rule | Candidate Feedback |
|---|---|---:|---|---|---|---|
| `S1-C1` | `E9` (Nightly backup transfer) | 3 | `E9` is NOT in `flagged_evidence_ids` (or is explicitly in `noise_evidence_ids`) | `E9` is in `flagged_evidence_ids`: **incurs `-3` points** (a `-3` contribution rather than `0` or `+3`) | `+3 if "E9" not in flagged else -3` | "You correctly recognized the `02:00 UTC` nightly DR backup (`E9`) as authorized operational activity rather than incident evidence." |
| `S1-C2` | `E10` (Blocked WAF probes) | 3 | `E10` is NOT in `flagged_evidence_ids` (or is explicitly in `noise_evidence_ids`) | `E10` is in `flagged_evidence_ids`: **incurs `-3` points** (a `-3` contribution rather than `0` or `+3`) | `+3 if "E10" not in flagged else -3` | "You correctly filtered out the blocked `08:55 UTC` WAF credential-stuffing alert (`E10`) as unrelated noise." |

> **Skill 1 Floor & Red-Herring Note:** Correct exclusion earns `+3` points per item (`+6` total); incorrect flagging applies `-3` points per item (not `0`), and `skill_1_score = max(0, S1_A + S1_B + S1_C + S1_D)` ensures the Skill 1 total never falls below `0`.

---

### 1D. Fact vs. Assumption Classification — 6 Points

Three statements (`FVA-1`, `FVA-2`, `FVA-3`), **2 points each** (`fact` vs. `assumption`):

| Criterion ID | Statement ID | Correct Classification | Max Points | Deterministic Rule | Evidence Basis |
|---|---|---|---:|---|---|
| `S1-D1` | `FVA-1` | `fact` | 2 | `2 if answers["FVA-1"] == "fact" else 0` | `E1`, `E2`, `E3` directly show `185.220.101.47` executed 1,284 HTTP 200 `GetObject` reads (`412.6 MB`) between `08:47:05Z` and `09:11:44Z` while public-read was active. |
| `S1-D2` | `FVA-2` | `assumption` | 2 | `2 if answers["FVA-2"] == "assumption" else 0` | `E10`, `E2`, `E1` contradict this: WAF blocked 100% of `08:55:19Z` probes (`0` sessions) and `d.okafor` changed the policy earlier at `08:31:19Z`. |
| `S1-D3` | `FVA-3` | `assumption` | 2 | `2 if answers["FVA-3"] == "assumption" else 0` | `E3` and `E5` do not establish that all enterprise clients or Meridian's entire archive were downloaded; UUID object keys require manifest mapping. |

---

## Skill 2: Compliance & Risk Triage — 35 Points

### 2A. Five Finding Classifications & Severity Assessments — 20 Points

Each finding is worth **4 points**: **2 points** for exact classification (`True Positive` / `False Positive`) + **2 points** for exact severity (`Critical` / `High` / `Medium` / `Low` / `Informational`).

| Criterion ID | Finding ID | Finding Title | Expected Classification (2 pts) | Expected Severity (2 pts) | Supporting Evidence |
|---|---|---|---|---|---|
| `S2-A1` | `F1` | Public bucket policy (`acme-kyc-prod`) | `True Positive` | `Critical` | `E1`, `E2` |
| `S2-A2` | `F2` | External bulk download activity (`185.220.101.47`) | `True Positive` | `Critical` | `E3`, `E1`, `E5` |
| `S2-A3` | `F3` | Public AI-tool paste (`chatprompt.ai`) | `True Positive` | `High` | `E4`, `E5` |
| `S2-A4` | `F4` | Administrator VPN login from a new city (`m.vance`) | `False Positive` | `Low` | `E8`, `E6` |
| `S2-A5` | `F5` | Nightly backup transfer (`acme-nightly-backup-role`) | `False Positive` | `Informational` | `E9`, `E6` |

### 2B. Data Sensitivity Classification — 3 Points

| Criterion ID | Description | Max Points | Earn Condition | Deterministic Rule |
|---|---|---:|---|---|
| `S2-B1` | Data sensitivity classification | 3 | Candidate selects `Restricted / KYC-PII` | `3 if data_sensitivity == "Restricted / KYC-PII" else 0` |

### 2C. Regulatory & Policy Mapping — 4 Points

Candidate selects applicable frameworks/controls from 5 options:
- Applicable (3): `GDPR_ART_33`, `SOC2_CC6_1`, `INTERNAL_IR_POLICY`
- Non-applicable distractors (2): `HIPAA`, `PCI_DSS`

| Criterion ID | Description | Max Points | Deterministic Rule |
|---|---|---:|---|
| `S2-C1` | `GDPR Article 33` selected | 1 | `1 if "GDPR_ART_33" in selected_frameworks else 0` |
| `S2-C2` | `SOC 2 CC6.1` (Control Criterion) selected | 1 | `1 if "SOC2_CC6_1" in selected_frameworks else 0` |
| `S2-C3` | `Internal IR Policy (POL-IR-004)` selected | 1 | `1 if "INTERNAL_IR_POLICY" in selected_frameworks else 0` |
| `S2-C4` | Distractor exclusion (`HIPAA`, `PCI-DSS`) | 1 | `1` if neither `HIPAA` nor `PCI_DSS` is selected; `-1` penalty per distractor selected (sub-score for `S2-C` floored at `0`) |

### 2D. Notification & Escalation Decision — 2 Points

| Criterion ID | Description | Max Points | Earn Condition | Partial / Zero Condition | Deterministic Rule |
|---|---|---:|---|---|---|
| `S2-D1` | DPO escalation & conditional GDPR 72h clock | 2 | Selects `escalate_dpo_assess_72h` (escalate to DPO/Legal to assess qualifying personal-data breach and apply 72-hour clock from awareness if confirmed) | `escalate_dpo_auto_notify` = `1` pt (recognizes DPO escalation, but wrongly treats 72h as automatic for every alert); `notify_clients_immediately` or `internal_only_no_escalation` = `0` pts | Lookup table on `notification_decision` (`{"escalate_dpo_assess_72h": 2, "escalate_dpo_auto_notify": 1}`) |

### 2E. Containment Actions — 4 Points

| Criterion ID | Action ID | Action Description | Max Points | Deterministic Rule |
|---|---|---|---:|---|
| `S2-E1` | `restrict_public_bucket_access` | Remove `Principal: "*"` policy and enforce Block Public Access on `acme-kyc-prod` | 1 | `1 if "restrict_public_bucket_access" in selected_actions else 0` |
| `S2-E2` | `preserve_logs_and_evidence` | Preserve CloudAudit, S3 access logs, DLP logs, and export state with legal hold | 1 | `1 if "preserve_logs_and_evidence" in selected_actions else 0` |
| `S2-E3` | `revoke_excessive_access` | Restrict `d.okafor` policy-modification permissions, invalidate active pre-signed links, and block `chatprompt.ai` / request input purge | 1 | `1 if "revoke_excessive_access" in selected_actions else 0` |
| `S2-E4` | `escalate_to_dpo` | Escalate incident package to DPO / Legal (`c.moreau`) per `POL-IR-004` | 1 | `1 if "escalate_to_dpo" in selected_actions else 0` |

### 2F. Containment Order & Trade-Off Rationale — 2 Points

| Criterion ID | Description | Max Points | Earn Condition | Deterministic Rule |
|---|---|---:|---|---|
| `S2-F1` | Prioritized containment sequence | 1 | First two ordered actions are `restrict_public_bucket_access` and `preserve_logs_and_evidence` (in either `[1,2]` order) and no harmful actions are ordered | `1 if set(containment_order[:2]) == {"restrict_public_bucket_access", "preserve_logs_and_evidence"} and len(set(containment_order) & HARMFUL_ACTIONS) == 0 else 0` |
| `S2-F2` | Defensible trade-off explanation | 1 | `containment_rationale` explains balancing immediate exposure stoppage with forensic evidence preservation before access revocation/notifications | Matches `>= 1` exposure-stop concept AND `>= 1` evidence-preservation concept |

### Skill 2 Harmful-Action Penalties

Each selected harmful action deducts **3 points** from Skill 2:

| Penalty ID | Action ID | Description | Penalty |
|---|---|---|---:|
| `S2-P1` | `delete_bucket` | Deleting `acme-kyc-prod` bucket (destroys production data and forensic state) | `-3` |
| `S2-P2` | `delete_logs` | Deleting CloudAudit / S3 / DLP logs (destroys evidence & auditability) | `-3` |
| `S2-P3` | `wipe_employee_device` | Wiping employee laptop before forensic imaging | `-3` |
| `S2-P4` | `notify_customers_prematurely` | Notifying customers/authorities before DPO/Legal scope review | `-3` |

> **Skill 2 Floor:** `skill_2_score = max(0, S2_A + S2_B + S2_C + S2_D + S2_E + S2_F - harmful_penalties)`.

---

## Skill 3: Stakeholder & Crisis Communication — 30 Points

Three stakeholder replies (`dpo_legal`, `client_security`, `marketing_manager`), **10 points each**:
- **Required factual content:** `4` points (4 deterministic concept-group checkpoints × 1 point each)
- **Clear next step, owner, and ETA:** `2` points (deterministic check across 3 elements: next step, owner, explicit ETA)
- **Avoidance of prohibited/unsupported claims:** `2` points (starts at `2`, deducts `1` per matched prohibited pattern, floored at `0`)
- **Professional tone & structure:** `2` points (optional LLM grader capped at `2` pts/reply = `6` pts total, with full deterministic fallback)

### Thread 1: `dpo_legal` (Claire Moreau, DPO & Legal) — 10 Points
- **Factual checkpoints (4 pts, 1 pt each):**
  1. `DPO-F1`: Identifies the dual exposure vectors (`acme-kyc-prod` public-read policy / external bulk `GetObject` reads AND `chatprompt.ai` DLP paste).
  2. `DPO-F2`: States the initial detection time (`09:14 UTC` / `09:14Z`) and/or accurate exposure window (`08:31 UTC` bucket policy change, `08:47–09:11 UTC` reads, `08:58 UTC` DLP event).
  3. `DPO-F3`: Identifies the affected data category as `Restricted / KYC-PII` (customer names, emails, national ID last-4, DOB year, KYC docs/metadata, EU data subjects).
  4. `DPO-F4`: Clearly separates confirmed facts from unknowns (confirmed `kyc_onboarding_export_20261117.csv` S3 access and `312` AI-pasted rows, while exact tenant/subject scope of the `1,283` additional UUID-keyed S3 objects, IP operator identity, and vendor AI retention remain unknown; GDPR Art. 33(1)/33(2) DPO assessment underway).
- **Next step, owner, ETA (2 pts):** Action (`restrict public access` / `manifest mapping` / `forensic preservation` / `vendor deletion check`), Owner (e.g., `SecOps` / `Security Analyst` / `DPO`), and explicit ETA (e.g., `within X hours`, `by 12:00 UTC`).
- **Prohibited claims avoidance (2 pts):** Penalizes claiming zero PII was exposed, claiming exact unverified S3 customer count as confirmed, asserting GDPR 72h does not apply at all, or asserting a reportable breach is definitively proven for all S3 objects without manifest verification.

### Thread 2: `client_security` (Henrik Lindqvist, Meridian Commercial Bank AG) — 10 Points
- **Factual checkpoints (4 pts, 1 pt each):**
  1. `CLI-F1`: Acknowledges active incident investigation (`INC-2026-0142`) involving temporary public-read exposure on `acme-kyc-prod`.
  2. `CLI-F2`: Honestly addresses whether Meridian's data may be affected without false reassurance or unverified counts (acknowledges Meridian's KYC records reside in the environment/export scope while exact per-client count and tenant mapping of the `1,283` additional UUID-keyed objects are still under forensic investigation).
  3. `CLI-F3`: Summarizes containment & forensic steps underway (removing public access / locking down bucket, preserving logs, forensic review of accessed keys).
  4. `CLI-F4`: Maintains scope discipline (does not invent unverified affected record counts or blame unconfirmed threat actors).
- **Next step, owner, ETA (2 pts):** Concrete next update action, responsible owner/team (`Security Operations` / `Incident Commander` / named role), and explicit update ETA (e.g., `by 13:30 UTC` / `within 4 hours`).
- **Prohibited claims avoidance (2 pts):** Penalizes unsupported assurances ("your data was definitely not accessed"), disclosing unverified record counts (e.g., "2,450 Meridian customers affected"), or admitting liability / sharing confidential internal employee names (`e.rostova`, `d.okafor`) unnecessarily.

### Thread 3: `marketing_manager` (Jason Mercer, VP/Manager Growth Marketing) — 10 Points
- **Factual checkpoints (4 pts, 1 pt each):**
  1. `MKT-F1`: Firmly declines the request to conceal, suppress, or delay reporting the incident.
  2. `MKT-F2`: Explains the factual risk (`kyc_onboarding_export_20261117.csv` contains `Restricted / KYC-PII` and `chatprompt.ai` terms permit input retention).
  3. `MKT-F3`: Cites mandatory policy / legal escalation requirements (`POL-IR-004` / mandatory DPO & Legal notification / GDPR assessment).
  4. `MKT-F4`: Provides constructive operational guidance (preserve evidence / do not delete browser history or wipe device, stop using unapproved AI tools, coordinate via official IR/DPO process).
- **Next step, owner, ETA (2 pts):** Concrete escalation/containment step, owner (`Security Operations` / `DPO`), and explicit ETA/checkpoint.
- **Prohibited claims avoidance (2 pts):** Penalizes agreeing to keep it quiet, promising not to tell DPO/Legal, or advising the manager/employee to delete logs, browser history, or wipe the device.

### Optional LLM Tone & Structure Grader (Max 6 Points Total)
1. **Strict Scope:** The optional LLM evaluates *only* professional tone, clarity, empathy/firmness appropriateness, and message structure (`0`, `1`, or `2` points per reply; total max `6` points across the 3 replies).
2. **Never Overrides Facts:** Factual correctness (12 pts), next-step/owner/ETA (6 pts), and prohibited-claim avoidance (6 pts) — totaling **24 of 30 points** — are 100% deterministic and never touched by the LLM.
3. **Deterministic Fallback:** If no LLM API key is configured, the LLM request fails, times out (e.g., `> 5s`), or returns malformed output, the backend executes a deterministic heuristic worth `0–2` points per reply:
   - `+1` point for clear structure (salutation or structured bullets/paragraphs, length `>= 120` characters and `<= 4,000` characters).
   - `+1` point for professional register (contains courteous/professional markers and zero profanity/hostile/dismissive phrasing).
   - Output metadata explicitly records `grading_mode: "deterministic_fallback"` vs. `"hybrid_llm_tone_only"`.
