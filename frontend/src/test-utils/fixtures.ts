import type {
  AssessmentSubmissionPayload,
  AttemptHydrationResponse,
  CandidateScenarioResponse,
  ScoreItemResponse,
  SubmitAttemptResponse,
} from "@/lib/api/types";

export const EMPTY_SUBMISSION: AssessmentSubmissionPayload = {
  correlated_evidence_ids: [],
  timeline_note: "",
  fact_vs_assumption: {},
  data_sensitivity: null,
  regulatory_policy_ids: [],
  notification_decision: null,
  containment_actions: [],
  containment_order: [],
  containment_rationale: "",
};

export function makeScenarioFixture(): CandidateScenarioResponse {
  return {
    assessment_id: "cloudvault-inc-2026-0142",
    version: "1.0.0",
    title: "CloudVault: PII Exposure & Security Incident Response Sandbox",
    organization: {
      name: "Acme FinTech Ltd.",
      eu_subsidiary: "Acme FinTech EU Ltd. (Dublin, Ireland)",
      us_office: "Austin, Texas, USA",
      cloud_account_id: "104928374650",
      primary_region: "eu-west-1",
      dr_region: "eu-central-1",
      business_description:
        "B2B digital onboarding and Know-Your-Customer (KYC) verification platform serving European financial institutions.",
    },
    incident: {
      incident_id: "INC-2026-0142",
      siem_correlation_id: "SIEM-2026-0142",
      initial_detection_time: "2026-11-18T09:14:00Z",
      candidate_role: "Senior Security Analyst (On-Call Incident Responder)",
      summary:
        "Investigate unauthorized public bucket exposure, external outbound reads, and public AI-tool paste activity.",
      instructions: [
        "Open and review artifacts in the Evidence Vault before flagging them as critical incident evidence.",
        "Distinguish confirmed facts, suspected activity, and unknowns—do not invent facts not supported by the logs.",
      ],
    },
    total_points: 100,
    skills: [
      {
        id: "skill_1",
        name: "Threat & Evidence Analysis",
        max_points: 35,
      },
      {
        id: "skill_2",
        name: "Compliance & Risk Triage",
        max_points: 35,
      },
      {
        id: "skill_3",
        name: "Stakeholder & Crisis Communication",
        max_points: 30,
      },
    ],
    evidence: [
      {
        id: "E1",
        title: "Cloud storage bucket policy change",
        source_system: "Cloud Storage Policy Engine (acme-kyc-prod)",
        timestamp_utc: "2026-11-18T08:31:19Z",
        content_markdown: `# Evidence E1 — Cloud Storage Bucket Policy Change

## Technical Details

| Field | Value |
|---|---|
| Target Bucket | \`arn:aws:s3:::acme-kyc-prod\` |
| Region | \`eu-west-1\` |

- Policy updated to \`AllowPublicReadForExportTest\`

\`\`\`json
{
  "Effect": "Allow",
  "Principal": "*"
}
\`\`\`

<script>window.__xssExecuted = true;</script>`,
      },
      {
        id: "E2",
        title: "Cloud audit logs",
        source_system: "CloudAudit (eu-west-1)",
        timestamp_utc: "2026-11-18T08:31:19Z",
        content_markdown: "## Audit Log Excerpt\n\n- Recorded `PutBucketPolicy` by `d.okafor`.",
      },
      {
        id: "E3",
        title: "Storage access logs",
        source_system: "Object Storage Server Access Logs (acme-kyc-prod)",
        timestamp_utc: "2026-11-18T08:47:05Z",
        content_markdown: "## Access Summary\n\n- External IP `185.220.101.47` executed `1,284` reads.",
      },
      {
        id: "E4",
        title: "DLP alert concerning public AI-tool usage",
        source_system: "Endpoint DLP (corp-win11-erostova-12)",
        timestamp_utc: "2026-11-18T08:58:33Z",
        content_markdown: "## DLP Alert\n\n- Pasted 312 CSV rows into `chatprompt.ai`.",
      },
      {
        id: "E5",
        title: "Customer export metadata",
        source_system: "Internal Reporting & ETL Catalog",
        timestamp_utc: "2026-11-17T17:05:12Z",
        content_markdown: "## Export Metadata\n\n- Export `kyc_onboarding_export_20261117.csv` created.",
      },
      {
        id: "E6",
        title: "Identity and access information",
        source_system: "IAM & Corporate Directory",
        timestamp_utc: "2026-11-18T09:15:00Z",
        content_markdown: "## Directory Snapshot\n\n- Verified roles and VPN egress CIDRs.",
      },
      {
        id: "E7",
        title: "Internal security and incident-response policy",
        source_system: "Corporate Governance Repository (POL-IR-004)",
        timestamp_utc: "2026-06-01T00:00:00Z",
        content_markdown: "## Policy POL-IR-004\n\n- Mandatory escalation within 1 hour.",
      },
      {
        id: "E8",
        title: "Travel ticket and authentication context",
        source_system: "Corporate Travel & Identity Provider (IDP-ALT-4419)",
        timestamp_utc: "2026-11-18T08:02:11Z",
        content_markdown: "## Travel Verification\n\n- Confirmed authorized trip to Lisbon.",
      },
      {
        id: "E9",
        title: "Legitimate nightly backup transfer",
        source_system: "Storage Transfer & Backup Audit",
        timestamp_utc: "2026-11-18T02:00:04Z",
        content_markdown: "## Nightly Backup\n\n- Scheduled snapshot copy to `eu-central-1`.",
      },
      {
        id: "E10",
        title: "Edge WAF authentication anomaly alert",
        source_system: "Edge Web Application Firewall (WAF-ALT-2026-8831)",
        timestamp_utc: "2026-11-18T08:55:19Z",
        content_markdown: "## WAF Block\n\n- Blocked credential-stuffing probes with HTTP 403.",
      },
    ],
    fact_vs_assumption_statements: [
      {
        id: "FVA-1",
        statement:
          "Between 08:47:05 UTC and 09:11:44 UTC on 2026-11-18, external IP 185.220.101.47 executed 1,284 HTTP 200 GetObject requests against acme-kyc-prod totaling 412.6 MB while the bucket policy permitted public read access.",
      },
      {
        id: "FVA-2",
        statement:
          "The 08:55:19 UTC WAF authentication probes from 91.240.118.22 compromised an administrator account and enabled the acme-kyc-prod bucket policy change.",
      },
      {
        id: "FVA-3",
        statement:
          "All enterprise clients stored in acme-kyc-prod, including Meridian Commercial Bank AG, had their complete KYC document archives downloaded by an external threat actor.",
      },
    ],
    triage_findings: [
      {
        id: "F1",
        title: "Public bucket policy",
        description:
          "Bucket policy on production storage acme-kyc-prod was modified at 08:31:19 UTC to allow Principal '*' s3:GetObject access.",
        related_evidence: ["E1", "E2"],
      },
      {
        id: "F2",
        title: "External bulk download activity",
        description:
          "Unauthenticated external IP 185.220.101.47 issued 1,284 successful GetObject reads (412.6 MB) from acme-kyc-prod between 08:47:05 UTC and 09:11:44 UTC.",
        related_evidence: ["E3", "E1", "E5"],
      },
      {
        id: "F3",
        title: "Public AI-tool paste",
        description:
          "Marketing employee e.rostova pasted 312 rows (48.4 KB) of kyc_onboarding_export_20261117.csv into chatprompt.ai at 08:58:33 UTC.",
        related_evidence: ["E4", "E5"],
      },
      {
        id: "F4",
        title: "Administrator VPN login from a new city",
        description:
          "Senior Cloud Infrastructure Engineer m.vance authenticated to corporate VPN from Lisbon, Portugal at 08:02:11 UTC.",
        related_evidence: ["E8", "E6"],
      },
      {
        id: "F5",
        title: "Nightly backup transfer",
        description:
          "Transfer of 4,820 objects (14.2 GB) from acme-kyc-prod/snapshots/daily/ to acme-kyc-dr-eu-central between 02:00:04 UTC and 02:18:42 UTC.",
        related_evidence: ["E9", "E6"],
      },
    ],
    classification_options: ["True Positive", "False Positive"],
    severity_options: ["Critical", "High", "Medium", "Low", "Informational"],
    data_sensitivity_options: [
      "Public",
      "Internal",
      "Confidential / Commercial",
      "Restricted / KYC-PII",
      "Restricted / PHI & Cardholder",
    ],
    regulatory_policy_options: [
      {
        id: "GDPR_ART_33",
        label: "GDPR Article 33 (EU Personal-Data Breach Notification Assessment)",
      },
      {
        id: "SOC2_CC6_1",
        label: "SOC 2 CC6.1 (Logical Access Security Control Criterion)",
      },
      {
        id: "INTERNAL_IR_POLICY",
        label: "Internal Incident Response Policy (POL-IR-004)",
      },
      {
        id: "HIPAA",
        label: "HIPAA Breach Notification Rule (US Protected Health Information)",
      },
      {
        id: "PCI_DSS",
        label: "PCI-DSS (Payment Cardholder Data & Sensitive Auth Data)",
      },
    ],
    notification_decision_options: [
      {
        id: "escalate_dpo_assess_72h",
        label:
          "Escalate immediately to the DPO/Legal to assess whether a qualifying personal-data breach occurred and initiate the GDPR Article 33 72-hour notification clock upon awareness if confirmed.",
      },
      {
        id: "escalate_dpo_auto_notify",
        label:
          "Escalate to the DPO and treat the GDPR 72-hour supervisory notification as automatically mandatory for every security alert regardless of breach qualification.",
      },
      {
        id: "notify_clients_immediately",
        label:
          "Send formal breach notifications to all enterprise clients and data protection regulators immediately before DPO/legal review.",
      },
      {
        id: "internal_only_no_escalation",
        label:
          "Resolve the misconfiguration and DLP alert internally within SecOps without escalating to the DPO or Legal.",
      },
    ],
    containment_action_options: [
      {
        id: "restrict_public_bucket_access",
        label:
          "Remove the public-read bucket policy on acme-kyc-prod and enforce Block Public Access.",
      },
      {
        id: "preserve_logs_and_evidence",
        label:
          "Preserve CloudAudit logs, S3 server access logs, DLP logs, and bucket policy snapshots under forensic legal hold.",
      },
      {
        id: "revoke_excessive_access",
        label:
          "Restrict d.okafor's elevated storage policy permissions, invalidate active pre-signed export links, and block chatprompt.ai while requesting vendor input deletion.",
      },
      {
        id: "escalate_to_dpo",
        label:
          "Escalate the incident evidence package to the DPO and Legal Compliance per POL-IR-004.",
      },
      {
        id: "delete_bucket",
        label:
          "Delete the acme-kyc-prod storage bucket immediately to eliminate public exposure.",
      },
      {
        id: "delete_logs",
        label:
          "Purge S3 server access logs and DLP alert records containing PII fragments to reduce data footprint.",
      },
      {
        id: "wipe_employee_device",
        label:
          "Remotely wipe e.rostova's and d.okafor's corporate laptops immediately prior to forensic imaging.",
      },
      {
        id: "notify_customers_prematurely",
        label:
          "Email all Acme FinTech customers immediately stating their KYC data was stolen before DPO/legal verification.",
      },
    ],
    inbox_threads: [
      {
        thread_id: "dpo_legal",
        incident_id: "INC-2026-0142",
        stakeholder_name: "Claire Moreau",
        stakeholder_role: "Data Protection Officer (DPO) & Head of Legal Compliance",
        stakeholder_email: "c.moreau@acme-fintech.internal",
        organization: "Acme FinTech EU Ltd.",
        subject:
          "URGENT: Initial Privacy & Regulatory Assessment Request — INC-2026-0142 (acme-kyc-prod)",
        timestamp_utc: "2026-11-18T09:22:00Z",
        urgency: "Critical",
        message_body:
          "Hi Security Team,\n\nI just received the automated severity-1 escalation page for INC-2026-0142 referencing acme-kyc-prod and an endpoint DLP alert. Before I convene Legal and determine our regulatory posture under GDPR, please send me an accurate initial briefing.",
      },
      {
        thread_id: "client_security",
        incident_id: "INC-2026-0142",
        stakeholder_name: "Henrik Lindqvist",
        stakeholder_role: "Head of Information Security (CISO), Enterprise Client",
        stakeholder_email: "h.lindqvist@meridianbank.example",
        organization: "Meridian Commercial Bank AG (Frankfurt, Germany)",
        subject:
          "Urgent Vendor Security Inquiry: Potential Public Exposure on Acme KYC Storage",
        timestamp_utc: "2026-11-18T09:34:00Z",
        urgency: "High",
        message_body:
          "Hello Acme FinTech Security Operations,\n\nAt 09:29 UTC today, our third-party external attack-surface monitoring feed flagged a newly public cloud storage endpoint reference associated with acme-kyc-prod.",
      },
      {
        thread_id: "marketing_manager",
        incident_id: "INC-2026-0142",
        stakeholder_name: "Jason Mercer",
        stakeholder_role: "VP / Manager, Growth Marketing",
        stakeholder_email: "j.mercer@acme-fintech.internal",
        organization: "Acme FinTech Ltd.",
        subject:
          "RE: DLP Alert on Elena Rostova — Please Handle Quietly Internally",
        timestamp_utc: "2026-11-18T09:27:00Z",
        urgency: "Medium",
        message_body:
          "Hey,\n\nI just saw a copy of the endpoint DLP alert for Elena Rostova (DLP-2026-55921). Can we keep this quiet between Marketing and SecOps for now?",
      },
    ],
  };
}

export function makeAttemptFixture(
  overrides: Partial<AttemptHydrationResponse> = {},
): AttemptHydrationResponse {
  return {
    attempt_id: "11111111-1111-4111-8111-111111111111",
    status: "in_progress",
    revision: 1,
    started_at: "2026-11-18T09:20:00Z",
    submitted_at: null,
    assessment_version: "1.0.0",
    evidence_items: [],
    triage_decisions: [],
    inbox_threads: [
      {
        thread_id: "dpo_legal",
        stakeholder_role: "Data Protection Officer (DPO) & Head of Legal Compliance",
        subject:
          "URGENT: Initial Privacy & Regulatory Assessment Request — INC-2026-0142 (acme-kyc-prod)",
        status: "unread",
        replies: [],
      },
      {
        thread_id: "client_security",
        stakeholder_role: "Head of Information Security (CISO), Enterprise Client",
        subject:
          "Urgent Vendor Security Inquiry: Potential Public Exposure on Acme KYC Storage",
        status: "unread",
        replies: [],
      },
      {
        thread_id: "marketing_manager",
        stakeholder_role: "VP / Manager, Growth Marketing",
        subject:
          "RE: DLP Alert on Elena Rostova — Please Handle Quietly Internally",
        status: "unread",
        replies: [],
      },
    ],
    submission: { ...EMPTY_SUBMISSION },
    submission_updated_at: null,
    result: null,
    ...overrides,
  };
}

const ALL_CRITERION_IDS = [
  "S1-A1",
  "S1-A2",
  "S1-A3",
  "S1-A4",
  "S1-B1",
  "S1-B2",
  "S1-B3",
  "S1-C1",
  "S1-C2",
  "S1-D1",
  "S1-D2",
  "S1-D3",
  "S2-A1",
  "S2-A2",
  "S2-A3",
  "S2-A4",
  "S2-A5",
  "S2-B1",
  "S2-C1",
  "S2-D1",
  "S2-E1",
  "S2-F1",
  "S2-P1",
  "S2-P2",
  "S2-P3",
  "S2-P4",
  "S3-DPO-FACT",
  "S3-DPO-NEXT",
  "S3-DPO-CLAIMS",
  "S3-DPO-TONE",
  "S3-CLI-FACT",
  "S3-CLI-NEXT",
  "S3-CLI-CLAIMS",
  "S3-CLI-TONE",
  "S3-MKT-FACT",
  "S3-MKT-NEXT",
  "S3-MKT-CLAIMS",
  "S3-MKT-TONE",
] as const;

function makeItemsForPrefix(prefix: string): ScoreItemResponse[] {
  return ALL_CRITERION_IDS.filter((id) => id.startsWith(prefix)).map((id) => ({
    criterion_id: id,
    awarded_points: id.startsWith("S2-P") ? 0 : 2,
    max_points: id.startsWith("S2-P") ? 0 : 2,
    passed: true,
    explanation: `Evaluated ${id}`,
    evaluation_rule: "deterministic",
  }));
}

export function makeSubmitResultFixture(revision = 2): SubmitAttemptResponse {
  return {
    attempt_id: "11111111-1111-4111-8111-111111111111",
    status: "submitted",
    revision,
    submitted_at: "2026-11-18T10:05:00Z",
    scored_at: "2026-11-18T10:05:01Z",
    assessment_version: "1.0.0",
    total_score: 84,
    max_total_score: 100,
    grading_summary_mode: "deterministic_only",
    llm_points_awarded: 0,
    fallback_points_awarded: 6,
    skill_scores: [
      {
        skill_id: "skill_1",
        skill_name: "Threat & Evidence Analysis",
        raw_score: 30,
        score: 30,
        max_score: 35,
        items: makeItemsForPrefix("S1-"),
      },
      {
        skill_id: "skill_2",
        skill_name: "Compliance & Risk Triage",
        raw_score: 30,
        score: 30,
        max_score: 35,
        items: makeItemsForPrefix("S2-"),
      },
      {
        skill_id: "skill_3",
        skill_name: "Stakeholder & Crisis Communication",
        raw_score: 24,
        score: 24,
        max_score: 30,
        items: makeItemsForPrefix("S3-"),
      },
    ],
    tone_provenance: [
      {
        thread_id: "dpo_legal",
        criterion_id: "S3-DPO-TONE",
        evaluation_mode: "deterministic_fallback",
        awarded_points: 2,
        max_points: 2,
        llm_attempted: false,
        fallback_triggered: true,
        fallback_reason: "disabled",
      },
      {
        thread_id: "client_security",
        criterion_id: "S3-CLI-TONE",
        evaluation_mode: "deterministic_fallback",
        awarded_points: 2,
        max_points: 2,
        llm_attempted: false,
        fallback_triggered: true,
        fallback_reason: "disabled",
      },
      {
        thread_id: "marketing_manager",
        criterion_id: "S3-MKT-TONE",
        evaluation_mode: "deterministic_fallback",
        awarded_points: 2,
        max_points: 2,
        llm_attempted: false,
        fallback_triggered: true,
        fallback_reason: "disabled",
      },
    ],
  };
}
