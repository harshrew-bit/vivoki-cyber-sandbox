# Regulatory & Compliance Assumptions — `INC-2026-0142`

This document establishes the regulatory, contractual, and internal-governance boundaries for CloudVault. It prevents over-claiming legal conclusions where technical evidence is still incomplete and explains why specific compliance frameworks apply or act as distractors.

---

## 1. GDPR Applicability & Required Facts

### What Must Be Established for GDPR to Apply
Under **Article 3** of the EU General Data Protection Regulation (Regulation (EU) 2016/679), GDPR applies when:
1. **Territorial / Establishment Scope (Art. 3(1)):** Personal data is processed in the context of the activities of an establishment of a controller or processor in the EU/EEA (regardless of whether the processing itself takes place in the EU).
   - *Scenario Fact (`E6`, `E5`):* Acme FinTech EU Ltd. is established in **Dublin, Ireland** (EU), and primary KYC storage `acme-kyc-prod` operates in `eu-west-1` (Dublin) with DR replication in `eu-central-1` (Frankfurt).
2. **Personal Data & Data Subjects (Art. 4(1)):** Information relating to an identified or identifiable natural person.
   - *Scenario Fact (`E5`):* `kyc_onboarding_export_20261117.csv` and `kyc-docs/` contain `full_name`, `email`, `national_id_last4`, `dob_year`, `country_code` (including `DE`, `FR`, `IE`, `NL`), and KYC identity documents.
3. **Controller vs. Processor Role (Art. 4(7), Art. 4(8), Art. 28 & Art. 33(2)):**
   - Acme FinTech's role is **not uniform across all data in `INC-2026-0142`** and **must be assessed for each processing activity**:
     - For **KYC processing performed on behalf of enterprise clients** (such as onboarding verification for clients like Meridian Commercial Bank AG under their client agreements), Acme FinTech may act as a **processor** (or sub-processor). Under **GDPR Article 33(2)**, a processor must notify the **controller without undue delay** after becoming aware of a personal-data breach so the controller can fulfill its own Article 33(1) duties.
     - For **Acme's own processing purposes** (such as direct onboarding/employee records or internal marketing/analytics operations conducted for Acme's own purposes, depending on legal/contractual basis), Acme FinTech may act as a **controller** (or independent controller).
   - **Competent Supervisory Authority:** The competent supervisory authority **must be determined from the applicable controller, establishment, and GDPR supervisory-authority rules** (Articles 55 and 56, including lead-authority criteria where cross-border processing is involved). Do **not** automatically assign every incident notification to a single national authority (such as the Irish or German supervisory authority) without first establishing the controller and applicable establishment facts for each affected processing activity.

---

## 2. Security Incident vs. Personal-Data Breach

A critical distinction in incident response and privacy law:

- **Security Incident:** An event that compromises or threatens the confidentiality, integrity, or availability of an information system or violates security policy (e.g., an unapproved `PutBucketPolicy` change, a blocked WAF probe, or an anomalous login). **Not every security incident is a personal-data breach.**
  - *Examples in `INC-2026-0142`:* `E10` (blocked WAF credential stuffing) and `E8` (Marcus Vance's verified Lisbon travel login) are security alerts/events, **not** personal-data breaches.
- **Personal-Data Breach (GDPR Art. 4(12)):** A breach of security leading to the accidental or unlawful destruction, loss, alteration, **unauthorized disclosure of, or access to**, personal data transmitted, stored, or otherwise processed.
  - *Vector A (`E4` — `chatprompt.ai` paste):* Confirmed unauthorized disclosure of `312` rows of `Restricted / KYC-PII` outside Acme's controlled environment to a third-party service whose terms permit retention.
  - *Vector B (`E1` + `E3` + `E5` — Public S3 `GetObject` reads):* **Confirmed personal-data exposure**, not merely a potential breach. `E3` explicitly records an unauthenticated HTTP `200` `REST.GET.OBJECT` download of `exports/q4-campaign/kyc_onboarding_export_20261117.csv` by `185.220.101.47`, and `E5` establishes that this file contains `2,450` rows of `Restricted / KYC-PII` (including EU natural persons and `Meridian Commercial Bank AG` references). In addition, `E3` records `1,283` further HTTP `200` `GetObject` downloads across UUID-keyed paths (`kyc-docs/` and `onboarding-packets/`).
  - **Confirmed vs. Unknown Distinction:**
    - *Confirmed:* The `2,450`-row KYC export (`kyc_onboarding_export_20261117.csv`) was successfully accessed by an unauthenticated external IP (`185.220.101.47`).
    - *Confirmed:* The accessed export contains personal data (`Restricted / KYC-PII`).
    - *Confirmed:* `1,283` additional UUID-keyed objects were accessed (`941` in `kyc-docs/`, `342` in `onboarding-packets/`).
    - *Unknown:* The exact tenant and data-subject mapping of those `1,283` additional UUID-keyed objects.
    - *Unknown:* The identity of the operator behind external IP `185.220.101.47`.
    - *Unknown:* Whether `chatprompt.ai` retained or used the `312` pasted rows for model training.

---

## 3. GDPR Article 33 Notification Threshold & Awareness Timeline

- **Distinguishing Event, Alert, Routing, and Awareness Times in `INC-2026-0142`:**
  - *Event occurrence times:* `2026-11-18T08:31:19Z` (`PutBucketPolicy` public read, `E1`/`E2`); `08:47:05Z`–`09:11:44Z` (external S3 `GetObject` reads including `kyc_onboarding_export_20261117.csv`, `E3`); and `2026-11-18T08:58:33Z` (DLP `chatprompt.ai` paste event, `E4`).
  - *Alert generation times:* Endpoint DLP alert `DLP-2026-55921` was generated at `2026-11-18T08:58:33Z` (`E4`); composite SIEM incident `SIEM-2026-0142` (`INC-2026-0142`) was generated and opened at `2026-11-18T09:14:00Z` when the SIEM correlated the public-read exposure, successful external KYC export access, and DLP disclosure.
  - *Alert acknowledgment and earlier awareness:* **Human acknowledgment time and any earlier independent organizational awareness are not established** by available telemetry. No synthetic acknowledgment timestamp is invented; `2026-11-18T09:14:00Z` (`09:14 UTC`) is recorded as the **earliest documented composite incident detection** and serves as the **scenario's working organizational awareness reference**.
  - *Working reference vs. definitive GDPR awareness:* `09:14 UTC` as the scenario's working organizational awareness reference is **distinct from a definitive legal determination of GDPR awareness**. Under EDPB guidance, legal "awareness" depends on when the relevant controller or processor obtains a reasonable degree of certainty that a security incident has led to personal data being compromised; the DPO (`c.moreau`) and Legal must formally assess the relevant controller/processor awareness and notification obligations for each processing activity.
- **Controller vs. Processor Notification Obligations:**
  - **GDPR Article 33(1) (Controller → Supervisory Authority):** Requires a **controller** to notify the competent supervisory authority—determined from the applicable controller, establishment, and GDPR supervisory-authority rules rather than automatically assigned to the Irish or German authority—**without undue delay and, where feasible, not later than 72 hours after becoming aware** of a personal-data breach, unless the breach is **unlikely to result in a risk to the rights and freedoms of natural persons**. (Separately, **Article 34** requires notifying affected individuals only when the breach is likely to result in a **high risk**.)
  - **GDPR Article 33(2) (Processor → Controller):** Requires a **processor** (for processing performed on behalf of enterprise clients) to notify the **controller without undue delay** after becoming aware of a personal-data breach so the controller can evaluate and fulfill its Article 33(1) obligations.
- **DPO Assessment Rule:** Candidates must **escalate immediately to the DPO (`c.moreau`)** so Legal/DPO can assess the confirmed personal-data exposure, controller versus processor roles per processing activity, controller/processor awareness, risk threshold, competent supervisory authority, and applicable Article 33(1)/33(2) notification obligations. Do **not** claim that every security alert automatically starts a 72-hour regulatory notification requirement, and do **not** notify customers prematurely before DPO/Legal review.

---

## 4. SOC 2 CC6.1 — Control Criterion, Not Legislation

- **What It Is:** **CC6.1** is a **Trust Services Criteria (TSC)** control criterion within the AICPA **SOC 2** attestation framework (*Logical Access Security*: *"The entity implements logical access security software, infrastructure, and architectures over protected information assets to protect them from security events..."*).
- **Why It Applies Here:** `d.okafor` bypassed change management (`E2`) and modified `acme-kyc-prod` bucket policy (`E1`) to `Principal: "*"`, violating least-privilege logical access controls over `Restricted / KYC-PII` assets. Similarly, unrestricted egress/clipboard paste of `kyc_onboarding_export_20261117.csv` into an unapproved public AI tool (`E4`) reflects a logical access / data-handling control gap.
- **Compliance Distinction:** SOC 2 CC6.1 is **not a statute or regulation**; it carries no statutory 72-hour regulator reporting mandate, though it does affect Acme's SOC 2 Type II audit evidence, exception remediation, and enterprise customer assurance obligations.

---

## 5. Why HIPAA and PCI-DSS Are Plausible Distractors

Enterprise FinTech incidents often tempt analysts to check every compliance box. In `INC-2026-0142`, **neither HIPAA nor PCI-DSS is established by the evidence**:

- **HIPAA (US Health Insurance Portability and Accountability Act):** Applies to US *Covered Entities* and *Business Associates* handling **Protected Health Information (PHI)**. Acme FinTech is a KYC/FinTech onboarding platform; `E5` confirms the exported dataset contains identity/onboarding fields (`full_name`, `email`, `national_id_last4`, `dob_year`, `kyc_status`, `client_org_name`) and **zero medical, clinical, or health-plan records**.
- **PCI-DSS (Payment Card Industry Data Security Standard):** Applies to environments that store, process, or transmit **Cardholder Data (PAN, cardholder name, expiration, service code)** or **Sensitive Authentication Data (CVV/CVC, PIN)**. `E5` explicitly confirms `acme-kyc-prod` stores KYC identity verification records and **does not store PANs, CVVs, or payment card track data** (card processing is handled by a separate tokenized PCI vault outside this scope).

Unless scenario evidence explicitly establishes PHI or payment cardholder data in scope, mapping HIPAA or PCI-DSS is factually unsupported.

---

## 6. Internal Incident-Response Policy Obligations (`POL-IR-004`)

Per `E7` ([E7.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E7.md)):
1. **Mandatory Escalation:** Any confirmed or suspected unauthorized external exposure of `Restricted / KYC-PII` data — including public cloud storage misconfigurations and unapproved third-party AI submissions — **must** be escalated to the DPO and Security Leadership within **1 hour** of detection. No manager or business unit has authority to suppress or delay escalation.
2. **Containment Priority & Forensic Preservation:** Analysts must stop ongoing unauthorized exposure (e.g., remove public bucket policies) and preserve all logs, object snapshots, and endpoint artifacts under legal hold. **Strictly prohibited:** deleting buckets, purging logs, wiping employee endpoints prior to forensic acquisition, or sending external customer/regulator breach notifications without DPO/Legal authorization.
