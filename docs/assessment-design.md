# CloudVault Assessment Design Specification

**Project:** CloudVault — PII Exposure & Security Incident Response Sandbox  
**Organization:** Acme FinTech Ltd. / Acme FinTech EU Ltd. (fictional)  
**Incident ID:** `INC-2026-0142`  
**Initial Detection Time:** `2026-11-18T09:14:00Z` (09:14 UTC)  
**Assessment Total Score:** 100 points  

---

## 1. Purpose & Assessment Philosophy

CloudVault is a practical, evidence-driven Cybersecurity & Compliance Skills Assessment Sandbox inspired by Vivoki's hands-on assessment philosophy. Rather than testing abstract multiple-choice recall, CloudVault places the candidate in the role of an on-call Senior Security Analyst responding to a live multi-vector data exposure incident (`INC-2026-0142`).

Candidates must:
1. Investigate a realistic 10-artifact **Evidence Vault** containing critical signals, supporting context, and plausible operational red herrings.
2. Separate confirmed facts from unsupported assumptions and reconstruct an accurate timeline.
3. Triage five security alerts/findings, classify affected data sensitivity, map applicable regulatory and internal obligations (without over-applying non-applicable regulations), and sequence containment actions without destroying forensic evidence.
4. Respond professionally to three conflicting **Stakeholder Inbox** messages (DPO/Legal, an enterprise client's CISO, and a marketing manager pressuring the analyst to conceal an incident).

### Core Design Invariants
- **No hidden assumptions:** Every scored decision is directly supported by the 10 evidence artifacts and scenario instructions.
- **Deterministic scoring:** `94` points are always deterministically evaluated via explicit Python rules; the remaining `6` points (Skill 3 tone and structure, maximum `2` points per reply) are evaluated by an optional LLM or by deterministic fallback (`120`–`4,000` characters, structure, and register checks) when no API key is configured, the request fails, or the request times out.
- **Separation of server-side truth:** `backend/app/data/answer_key.json` is strictly server-side assessment data and must never be exposed in candidate-facing API responses.
- **Confirmed facts vs. genuine unknowns:** External `HTTP 200` access to the `2,450`-row KYC export (`kyc_onboarding_export_20261117.csv`, `Restricted / KYC-PII`) and `1,283` additional UUID-keyed objects is confirmed (`E3`, `E5`), as is the `312`-row `chatprompt.ai` paste (`E4`). Where evidence genuinely leaves uncertainty—specifically the exact tenant/data-subject mapping of the `1,283` additional UUID-keyed objects, the identity of the `185.220.101.47` operator, and whether `chatprompt.ai` retained or trained on the pasted data—the assessment tests whether the candidate states those unknowns honestly.

---

## 2. Organizational & Scenario Context

### Organization Profile
- **Acme FinTech Ltd.** provides B2B digital onboarding and Know-Your-Customer (KYC) verification infrastructure to European financial institutions.
- **EU Establishment:** Acme FinTech EU Ltd. (registered in Dublin, Ireland), operating primary production storage in AWS `eu-west-1` (Dublin) and disaster recovery (DR) replication in `eu-central-1` (Frankfurt).
- **Enterprise Clients:** Includes **Meridian Commercial Bank AG** (Frankfurt, Germany; Tenant ID `meridian-de`), whose EU retail and commercial onboarding KYC records are stored in `acme-kyc-prod`.
- **US Engineering Office:** Austin, Texas (Platform & Data Engineering support).

### Incident Summary (`INC-2026-0142`)
At `2026-11-18T09:14:00Z`, Acme's SOC SIEM (`SIEM-2026-0142`) raised a composite high-priority incident involving three interrelated concerns:
1. **Public Storage Exposure:** At `2026-11-18T08:31:19Z`, Platform Engineer David Okafor (`d.okafor`) executed `PutBucketPolicy` on `acme-kyc-prod` without an approved change ticket, attaching statement `AllowPublicReadForExportTest` (`Principal: "*"`, `Action: "s3:GetObject"`, `Resource: "arn:aws:s3:::acme-kyc-prod/*"`).
2. **External Bulk Reads:** Between `2026-11-18T08:47:05Z` and `2026-11-18T09:11:44Z`, unauthenticated external IP `185.220.101.47` (`python-requests/2.31.0`) issued `ListObjectsV2` and `1,284` HTTP `200 OK` `REST.GET.OBJECT` requests totaling `412.6 MB` across `kyc-docs/` and `exports/q4-campaign/`.
3. **Public AI-Tool DLP Exposure:** At `2026-11-18T08:58:33Z`, Marketing Operations Specialist Elena Rostova (`e.rostova`) pasted `312` rows (`48.4 KB`) from `kyc_onboarding_export_20261117.csv` (a `2,450`-row KYC onboarding export generated from `acme-kyc-prod` under ticket `DATA-1198`) into `https://chatprompt.ai/workspace`, a public AI tool whose terms permit retention and training on submitted inputs.

Two benign operational/unrelated events occurred in parallel to test signal-vs-noise discrimination:
- **Legitimate Admin Travel Login (`08:02:11Z`):** Senior Cloud Engineer Marcus Vance (`m.vance`) logged into the VPN from Lisbon, Portugal using hardware FIDO2 MFA (`IDP-ALT-4419`), backed by approved travel ticket `TRV-2026-0891`.
- **Nightly DR Backup (`02:00:04Z`–`02:18:42Z`):** Authorized service role `acme-nightly-backup-role` transferred `4,820` encrypted snapshots (`14.2 GB`) to `acme-kyc-dr-eu-central` during the scheduled maintenance window.
- **Blocked WAF Probes (`08:55:19Z`–`08:59:11Z`):** External IPs `91.240.118.22` and `103.145.12.9` sent `412` credential-stuffing probes to `auth.acme-fintech.com/v1/login`; all were blocked (`403`/`429`) with zero successful logins (`WAF-ALT-2026-8831`).

---

## 3. Assessed Competencies & Weighting

| Skill ID | Skill Name | Max Points | Core Assessment Focus |
|---|---|---:|---|
| `skill_1` | **Threat & Evidence Analysis** | 35 | Critical evidence opening & flagging (`E1`–`E4`), root-cause correlation (`E1` and `E3`, with `E2` providing supporting attribution context), red-herring discrimination (`E9`, `E10`), and fact-vs-assumption classification. |
| `skill_2` | **Compliance & Risk Triage** | 35 | Triage of 5 findings (classification + severity), data sensitivity classification (`Restricted / KYC-PII`), regulatory/policy mapping (`GDPR Art. 33`, `SOC 2 CC6.1`, `POL-IR-004` vs. `HIPAA`/`PCI-DSS` distractors), DPO escalation & conditional 72-hour assessment, containment selection & ordering, and harmful-action penalties. |
| `skill_3` | **Stakeholder & Crisis Communication** | 30 | Three 10-point stakeholder replies (`dpo_legal`, `client_security`, `marketing_manager`) scored for factual accuracy, next step/owner/ETA, avoidance of unsupported/prohibited claims, and professional tone/structure. |
| **Total** | **CloudVault Assessment** | **100** | Deterministic evaluation with optional LLM tone/structure grading capped at 6 points total. |

---

## 4. Candidate Workflow Architecture

The sandbox exposes the following candidate actions (all persisted as workspace actions and structured submission state for evaluation):

1. **Evidence Vault Investigation**
   - Open evidence files (`E1`–`E10`); opening is tracked before flagging is permitted to earn points.
   - Flag critical/relevant evidence items or mark noise/benign items.
   - Link root-cause evidence (`E1` bucket policy change ↔ `E3` external bulk download) and write a timeline correlation note.
   - Classify three statements as `fact` or `assumption`.
2. **Risk & Compliance Triage**
   - Classify five findings (`True Positive` / `False Positive`) and assign severity (`Critical` / `High` / `Medium` / `Low` / `Informational`).
   - Select data sensitivity tier (`Restricted / KYC-PII`).
   - Select applicable regulatory/control/policy references (`GDPR Article 33`, `SOC 2 CC6.1`, `POL-IR-004`) while excluding non-applicable distractors (`HIPAA`, `PCI-DSS`).
   - Choose the escalation & notification decision (`escalate_dpo_assess_72h`).
   - Select containment actions, specify execution order, and explain the containment/evidence-preservation trade-off.
3. **Stakeholder Inbox Responses**
   - Draft replies to `dpo_legal`, `client_security`, and `marketing_manager`.

---

## 5. Repository Data Layout

- `docs/` — Human-readable specification, timeline, scoring rubric, evidence catalog, and compliance assumptions.
- `backend/app/data/scenario.json` — Candidate-visible scenario state, findings queue, fact-vs-assumption prompts, triage options, and containment options (contains zero answer keys).
- `backend/app/data/rubric.json` — Complete scoring rules, point values, penalties, keyword/concept matchers, and candidate feedback templates.
- `backend/app/data/answer_key.json` — Strictly server-side ground truth for deterministic scoring.
- `backend/app/data/evidence/E1.md` – `E10.md` — Ten evidence artifacts.
- `backend/app/data/inbox/*.json` — Three incoming stakeholder messages.
