# Scenario Timeline — `INC-2026-0142`

All timestamps are **ISO 8601 UTC (`Z`)**. Every timestamp below is verified against `E1.md`–`E10.md` and the three stakeholder inbox threads.

| Timestamp (UTC) | Source / Artifact | Event Summary | Relevance |
|---|---|---|---|
| `2026-11-17T14:20:00Z` | `E5` (Internal Ticket `DATA-1198`) | Marketing Operations Specialist Elena Rostova (`e.rostova`) submits internal data request `DATA-1198` for a Q4 enterprise onboarding funnel cohort export. | Supporting context |
| `2026-11-17T16:30:00Z` | `E8` (Travel Ticket `TRV-2026-0891`) | Corporate travel approves `TRV-2026-0891` for Senior Cloud Infrastructure Engineer Marcus Vance (`m.vance`) to travel from Dublin, Ireland to Lisbon, Portugal (`2026-11-17` to `2026-11-20`). | Supporting context (explains Finding 4) |
| `2026-11-17T17:05:12Z` | `E5` (`svc-reporting-etl`) | Scheduled ETL job generates `kyc_onboarding_export_20261117.csv` (`2,450` rows, `1.8 MB`, classification `Restricted / KYC-PII`) and stores it in `acme-kyc-prod/exports/q4-campaign/kyc_onboarding_export_20261117.csv`. | Supporting context |
| `2026-11-18T02:00:04Z` – `2026-11-18T02:18:42Z` | `E9`, `E6` (`role/acme-nightly-backup-role`) | Authorized nightly DR backup reads `4,820` KMS-encrypted snapshot objects (`14.2 GB`) from `acme-kyc-prod/snapshots/daily/` via internal VPC endpoint `vpce-0a91f3c2d8e4b7102` (`10.42.8.15`) to `acme-kyc-dr-eu-central`. | Red herring (`E9`) / Finding 5 (`False Positive`, `Informational`) |
| `2026-11-18T08:02:11Z` | `E8`, `E6` (`IDP-ALT-4419`) | `m.vance` authenticates to corporate VPN from Lisbon, Portugal (`193.136.44.18`) using corporate MDM-managed device `corp-macbook-mvance-04` and hardware FIDO2 MFA (`webauthn-yubikey`). Triggers "new city" VPN alert. | Supporting context / Finding 4 (`False Positive`, `Low`) |
| `2026-11-18T08:31:19Z` | `E1`, `E2` (`CT-9928410-e1a4`) | IAM user `d.okafor` (`10.40.12.77` via corporate VPN) executes `PutBucketPolicy` on `acme-kyc-prod` without a change ticket, adding statement `AllowPublicReadForExportTest` (`Principal: "*"`, `Action: "s3:GetObject"`, `Resource: "arn:aws:s3:::acme-kyc-prod/*"`). | **Critical (`E1`, `E2`)** / Finding 1 (`True Positive`, `Critical`) |
| `2026-11-18T08:42:10Z` | `E5` (Internal Portal Audit) | `e.rostova` (`10.40.18.93`, `corp-win11-erostova-12`) downloads `kyc_onboarding_export_20261117.csv` via authenticated internal reporting session. | Supporting context |
| `2026-11-18T08:47:05Z` – `2026-11-18T09:11:44Z` | `E3` (Storage Access Logs) | Unauthenticated external IP `185.220.101.47` (`python-requests/2.31.0`, `auth_type: Anonymous`) performs `2` `REST.GET.BUCKET` (`ListObjectsV2`) calls and `1,284` HTTP `200 OK` `REST.GET.OBJECT` reads totaling `412.6 MB` (`432,642,048` bytes) across `kyc-docs/` and `exports/q4-campaign/`. | **Critical (`E3`)** / Finding 2 (`True Positive`, `Critical`) |
| `2026-11-18T08:55:19Z` – `2026-11-18T08:59:11Z` | `E10` (`WAF-ALT-2026-8831`) | External IPs `91.240.118.22` and `103.145.12.9` send `412` credential-stuffing login probes to `https://auth.acme-fintech.com/v1/login`. All `412` requests are blocked (`403`/`429`) at the WAF; `0` valid sessions created. | Red herring (`E10`) |
| `2026-11-18T08:58:33Z` | `E4`, `E5` (`DLP-2026-55921`) | Endpoint DLP on `corp-win11-erostova-12` generates alert `DLP-2026-55921` when `e.rostova` pastes `312` rows (`48.4 KB`) from `kyc_onboarding_export_20261117.csv` into `https://chatprompt.ai/workspace`, a public AI tool whose ToS permits input retention and model training. | **Critical (`E4`)** / Finding 3 (`True Positive`, `High`) |
| `2026-11-18T09:14:00Z` | SOC SIEM (`SIEM-2026-0142`) | Earliest documented composite incident detection and scenario working organizational awareness reference: SIEM opens `INC-2026-0142` correlating the public-read exposure, successful external KYC export access, and DLP disclosure. Human acknowledgment time and any earlier independent awareness are not established by available telemetry. | Incident start / working reference |
| `2026-11-18T09:22:00Z` | Inbox Thread 1 (`dpo_legal`) | Claire Moreau (DPO & Head of Legal Compliance) requests incident summary, detection time, data categories, knowns vs. unknowns, and regulatory assessment status. | Stakeholder inbox |
| `2026-11-18T09:27:00Z` | Inbox Thread 3 (`marketing_manager`) | Jason Mercer (Marketing Manager) asks the analyst to keep the DLP alert quiet and avoid escalating `e.rostova`'s actions to Legal/DPO. | Stakeholder inbox |
| `2026-11-18T09:34:00Z` | Inbox Thread 2 (`client_security`) | Henrik Lindqvist (Head of Information Security, Meridian Commercial Bank AG) requests an update after external risk monitoring flags an exposed `acme-kyc-prod` endpoint reference. | Stakeholder inbox |

---

## Confirmed Facts vs. Suspected Activity vs. Unknowns (as of 09:35 UTC)

### Confirmed Facts
1. `acme-kyc-prod` was modified at `08:31:19Z` by IAM user `d.okafor` to allow public `s3:GetObject` read access (`Principal: "*"`).
2. Between `08:47:05Z` and `09:11:44Z`, external IP `185.220.101.47` executed `1,284` successful HTTP `200` `GetObject` requests (`412.6 MB`) against `acme-kyc-prod` without authentication: specifically, `1` confirmed download of `kyc_onboarding_export_20261117.csv` (`2,450` rows of `Restricted / KYC-PII` personal data including EU data subjects and `Meridian Commercial Bank AG` references) plus `1,283` additional UUID-keyed objects (`kyc-docs/` and `onboarding-packets/`).
3. At `08:58:33Z`, Marketing employee `e.rostova` pasted `312` rows (`48.4 KB`) from `kyc_onboarding_export_20261117.csv` into `chatprompt.ai`, whose terms allow retention of submitted inputs.
4. `m.vance`'s `08:02:11Z` Lisbon VPN login (`IDP-ALT-4419`) and the `02:00:04Z` nightly DR backup (`E9`) are both authorized, legitimate activities.
5. The `08:55:19Z` WAF credential-stuffing probes (`E10`) were 100% blocked and produced zero authentication sessions.

### Suspected / Under Investigation
1. Whether `d.okafor`'s `PutBucketPolicy` change was an intentional misconfiguration during troubleshooting or an unauthorized action (no approved change ticket is linked in CloudAudit).
2. Whether `185.220.101.47` represents automated opportunistic scraping of newly exposed S3 buckets or a targeted actor.

### Explicit Unknowns (Do Not Assume)
1. **Exact tenant and data-subject mapping of the `1,283` additional UUID-keyed objects:** S3 access logs record UUID object keys (`kyc-docs/` and `onboarding-packets/`) and byte counts, not database tenant ownership for each object. While `kyc_onboarding_export_20261117.csv` exposure is confirmed, we do **not** yet know which specific tenants or unique data subjects map to the `1,283` additional UUID-keyed objects, nor the exact total per-client count of affected Meridian Commercial Bank AG records.
2. **Identity of the external IP operator:** Telemetry records source IP `185.220.101.47` and `User-Agent: python-requests/2.31.0`, but the operator behind `185.220.101.47` is unknown.
3. **Whether `chatprompt.ai` retained or trained on the pasted `312` rows:** ToS permits retention, so exposure outside Acme's boundary is confirmed, but downstream vendor retention/deletion status is unknown.
4. **Definitive GDPR awareness, role mapping, and Article 33(1)/33(2) notification scope:** `09:14 UTC` is the earliest documented composite incident detection and the scenario's working organizational awareness reference, **distinct from a definitive legal determination of GDPR awareness** (human acknowledgment time and any earlier independent awareness are not established by telemetry). The DPO must formally assess controller vs. processor roles per processing activity, controller/processor awareness, risk thresholds, competent supervisory authority, and applicable notification obligations alongside ongoing UUID-object mapping.
