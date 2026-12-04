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
        content_markdown: "Sample sanitized event details.",
      },
    ],
    fact_vs_assumption_statements: [
      {
        id: "FVA-1",
        statement:
          "Between 08:47:05 UTC and 09:11:44 UTC, external IP 185.220.101.47 executed 1,284 HTTP 200 GetObject requests.",
      },
    ],
    triage_findings: [
      {
        id: "F1",
        title: "Public bucket policy",
        description: "Bucket policy on acme-kyc-prod allowed public s3:GetObject access.",
        related_evidence: ["E1", "E2"],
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
    ],
    notification_decision_options: [
      {
        id: "escalate_dpo_assess_72h",
        label:
          "Escalate immediately to the DPO/Legal to assess whether a qualifying personal-data breach occurred.",
      },
    ],
    containment_action_options: [
      {
        id: "restrict_public_bucket_access",
        label:
          "Remove the public-read bucket policy on acme-kyc-prod and enforce Block Public Access.",
      },
    ],
    inbox_threads: [
      {
        thread_id: "dpo_legal",
        incident_id: "INC-2026-0142",
        stakeholder_name: "Claire Gallagher",
        stakeholder_role: "Data Protection Officer (DPO) & Legal Counsel",
        stakeholder_email: "c.gallagher@acmefintech.example",
        organization: "Acme FinTech Legal",
        subject: "GDPR 72-hour notification assessment for INC-2026-0142",
        timestamp_utc: "2026-11-18T09:22:00Z",
        urgency: "high",
        message_body: "Please confirm whether EU personal data was exposed.",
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
        stakeholder_role: "Data Protection Officer (DPO) & Legal Counsel",
        subject: "GDPR 72-hour notification assessment for INC-2026-0142",
        status: "unread",
        replies: [],
      },
      {
        thread_id: "client_security",
        stakeholder_role: "Enterprise Client CISO (Meridian Commercial Bank AG)",
        subject: "Urgent inquiry regarding KYC portal storage exposure",
        status: "unread",
        replies: [],
      },
      {
        thread_id: "marketing_manager",
        stakeholder_role: "VP of Marketing",
        subject: "DLP alert on campaign analyst AI tool paste",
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
