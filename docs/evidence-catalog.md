# Evidence Catalog — `INC-2026-0142`

The Evidence Vault contains **10 artifacts (`E1.md` – `E10.md`)**:
- **4 Critical Evidence Items (`E1`–`E4`):** Directly prove the incident's root cause, unauthorized external exposure/reads, and public AI-tool disclosure. Used in the Skill 1A critical-evidence rubric (4 points each = 16 points).
- **4 Supporting Evidence Items (`E5`–`E8`):** Provide essential data-classification, IAM/role verification, policy/regulatory baselines, and travel/MFA context required to triage correctly and avoid false positives. Neither earn critical-evidence points nor incur red-herring penalties if flagged.
- **2 Red Herrings (`E9`–`E10`):** Realistic operational or security alerts occurring on the same day that are unrelated to the compromise. Leaving them unflagged (or explicitly marking them as noise) earns `+3` points each (`+6` points total); incorrectly flagging either incurs a `-3`-point deduction (rather than `0` points), with the Skill 1 total floored at `0`.

---

## Master Catalog Table

| ID | File | Title | Source System | Timestamp (UTC) | Role in Assessment | Why It Matters |
|---|---|---|---|---|---|---|
| `E1` | [E1.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E1.md) | Cloud storage bucket policy change | Cloud Storage Policy Engine (`acme-kyc-prod`) | `2026-11-18T08:31:19Z` | **Critical** | Captures the exact `PutBucketPolicy` diff introducing `AllowPublicReadForExportTest` with `Principal: "*"` and `Action: "s3:GetObject"` on `arn:aws:s3:::acme-kyc-prod/*`. Proves public read exposure (Finding 1). |
| `E2` | [E2.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E2.md) | Cloud audit logs | CloudAudit (`eu-west-1`) | `2026-11-18T08:25:00Z` – `08:35:00Z` | **Critical** | Establishes *who* (`user/d.okafor` from VPN IP `10.40.12.77`) executed `PutBucketPolicy` (`CT-9928410-e1a4`) at `08:31:19Z`, confirms no change ticket was attached, and proves `m.vance` performed zero bucket changes. |
| `E3` | [E3.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E3.md) | Storage access logs | Object Storage Server Access Logs (`acme-kyc-prod`) | `2026-11-18T08:47:05Z` – `09:11:44Z` | **Critical** | Shows unauthenticated external IP `185.220.101.47` (`python-requests/2.31.0`) executing `ListObjectsV2` and `1,284` HTTP `200` `REST.GET.OBJECT` reads (`412.6 MB`), confirming access to `kyc_onboarding_export_20261117.csv` plus `1,283` additional UUID-keyed objects while leaving exact tenant/data-subject mapping of those `1,283` UUID paths and the IP operator's identity unknown (Finding 2). |
| `E4` | [E4.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E4.md) | DLP alert concerning public AI-tool usage | Endpoint DLP (`corp-win11-erostova-12`) | `2026-11-18T08:58:33Z` | **Critical** | Documents `e.rostova` pasting `312` rows (`48.4 KB`) from `kyc_onboarding_export_20261117.csv` into `https://chatprompt.ai/workspace`, whose ToS permits input retention/training (Finding 3). |
| `E5` | [E5.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E5.md) | Customer export metadata | Internal Reporting / ETL Metadata Catalog | `2026-11-17T14:20:00Z` – `2026-11-18T08:42:10Z` | **Supporting** | Establishes data sensitivity (`Restricted / KYC-PII`), exact schema fields (`full_name`, `email`, `national_id_last4`, `dob_year`, `client_org_name`, etc. — no payment card PAN/CVV or PHI), total row count (`2,450`), and presence of EU subjects and `Meridian Commercial Bank AG` references. |
| `E6` | [E6.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E6.md) | Identity and access information | IAM & Corporate Directory | Snapshot `2026-11-18T09:15:00Z` | **Supporting** | Maps `d.okafor`, `m.vance`, `e.rostova`, `c.moreau`, `j.mercer`, and service roles (`acme-nightly-backup-role`, `svc-reporting-etl`), documenting authorized maintenance windows (`02:00–03:00 UTC`) and VPC endpoints. |
| `E7` | [E7.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E7.md) | Internal security and incident-response policy | Corporate Governance Repository (`POL-IR-004`) | Effective `2026-06-01T00:00:00Z` | **Supporting** | Defines data classification tiers, mandatory DPO escalation rules, forensic preservation rules (prohibiting log/bucket deletion or premature device wiping), change-management requirements, and SOC 2 CC6.1 control alignment. |
| `E8` | [E8.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E8.md) | Travel ticket and authentication context | Corporate Travel & IdP (`IDP-ALT-4419`) | `2026-11-17T16:30:00Z` & `2026-11-18T08:02:11Z` | **Supporting** | Proves Marcus Vance's Lisbon VPN login (`193.136.44.18`) used hardware FIDO2 MFA on a compliant corporate laptop during approved business travel (`TRV-2026-0891`), confirming Finding 4 is a `False Positive` (`Low`). |
| `E9` | [E9.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E9.md) | Legitimate nightly backup transfer | Storage Transfer & Backup Audit (`eu-west-1` → `eu-central-1`) | `2026-11-18T02:00:04Z` – `02:18:42Z` | **Red Herring** | Large `14.2 GB` (`4,820` objects) read from `acme-kyc-prod` that looks alarming at first glance, but matches `acme-nightly-backup-role`, internal VPC endpoint `vpce-0a91f3c2d8e4b7102`, scheduled window `02:00–03:00 UTC`, and approved DR destination `acme-kyc-dr-eu-central` (Finding 5: `False Positive`, `Informational`). |
| `E10` | [E10.md](file:///Users/harshkumar/Desktop/vivoki-cyber-sandbox/backend/app/data/evidence/E10.md) | WAF credential-stuffing alert against login portal | Edge WAF (`WAF-ALT-2026-8831`) | `2026-11-18T08:55:19Z` – `08:59:11Z` | **Red Herring** | Realistic external credential-stuffing burst (`412` probes) occurring mid-incident against `auth.acme-fintech.com/v1/login`, but 100% blocked (`403`/`429`), zero sessions created, and isolated from AWS IAM and `acme-kyc-prod`. |

---

## Correlation Map

```text
[E2: d.okafor PutBucketPolicy @ 08:31:19Z] ──► [E1: acme-kyc-prod Public Read]
                                                      │
                                                      ▼ (15m 46s later)
[E5: KYC-PII Export Metadata (2,450 rows)] ──► [E3: 185.220.101.47 Bulk GetObject (1,284 reads, 412.6 MB) @ 08:47:05Z–09:11:44Z]
       │
       └──► [E4: e.rostova Pastes 312 Rows into chatprompt.ai @ 08:58:33Z]

Noise / False Positives (Do NOT conflate with root cause):
- [E8 + E6] m.vance Lisbon VPN Login @ 08:02:11Z (Approved travel TRV-2026-0891 + FIDO2 MFA)
- [E9 + E6] Nightly DR Backup @ 02:00:04Z–02:18:42Z (Authorized svc role + VPC endpoint)
- [E10]     WAF Login Probes @ 08:55:19Z–08:59:11Z (100% blocked, 0 sessions, post-dates E1)
```
