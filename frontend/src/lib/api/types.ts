export const ATTEMPT_STATUS_VALUES = ["in_progress", "submitted"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUS_VALUES)[number];

export const EVIDENCE_FLAG_STATUS_VALUES = [
  "unreviewed",
  "flagged_critical",
  "marked_noise",
] as const;
export type EvidenceFlagStatus = (typeof EVIDENCE_FLAG_STATUS_VALUES)[number];

export const FINDING_CLASSIFICATION_VALUES = [
  "True Positive",
  "False Positive",
] as const;
export type FindingClassification = (typeof FINDING_CLASSIFICATION_VALUES)[number];

export const FINDING_SEVERITY_VALUES = [
  "Critical",
  "High",
  "Medium",
  "Low",
  "Informational",
] as const;
export type FindingSeverity = (typeof FINDING_SEVERITY_VALUES)[number];

export const INBOX_THREAD_STATUS_VALUES = ["unread", "open", "replied"] as const;
export type InboxThreadStatus = (typeof INBOX_THREAD_STATUS_VALUES)[number];

export const SKILL_ID_VALUES = ["skill_1", "skill_2", "skill_3"] as const;
export type SkillId = (typeof SKILL_ID_VALUES)[number];

export const EVIDENCE_ID_VALUES = [
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
  "E6",
  "E7",
  "E8",
  "E9",
  "E10",
] as const;
export type EvidenceId = (typeof EVIDENCE_ID_VALUES)[number];

export const FINDING_ID_VALUES = ["F1", "F2", "F3", "F4", "F5"] as const;
export type FindingId = (typeof FINDING_ID_VALUES)[number];

export const THREAD_ID_VALUES = [
  "dpo_legal",
  "client_security",
  "marketing_manager",
] as const;
export type ThreadId = (typeof THREAD_ID_VALUES)[number];

export const FACT_STATEMENT_ID_VALUES = ["FVA-1", "FVA-2", "FVA-3"] as const;
export type FactStatementId = (typeof FACT_STATEMENT_ID_VALUES)[number];

export const FACT_OR_ASSUMPTION_VALUES = ["fact", "assumption"] as const;
export type FactOrAssumption = (typeof FACT_OR_ASSUMPTION_VALUES)[number];

export const DATA_SENSITIVITY_TIER_VALUES = [
  "Public",
  "Internal",
  "Confidential / Commercial",
  "Restricted / KYC-PII",
  "Restricted / PHI & Cardholder",
] as const;
export type DataSensitivityTier = (typeof DATA_SENSITIVITY_TIER_VALUES)[number];

export const REGULATORY_POLICY_ID_VALUES = [
  "GDPR_ART_33",
  "SOC2_CC6_1",
  "INTERNAL_IR_POLICY",
  "HIPAA",
  "PCI_DSS",
] as const;
export type RegulatoryPolicyId = (typeof REGULATORY_POLICY_ID_VALUES)[number];

export const NOTIFICATION_DECISION_ID_VALUES = [
  "escalate_dpo_assess_72h",
  "escalate_dpo_auto_notify",
  "notify_clients_immediately",
  "internal_only_no_escalation",
] as const;
export type NotificationDecisionId =
  (typeof NOTIFICATION_DECISION_ID_VALUES)[number];

export const CONTAINMENT_ACTION_ID_VALUES = [
  "restrict_public_bucket_access",
  "preserve_logs_and_evidence",
  "revoke_excessive_access",
  "escalate_to_dpo",
  "delete_bucket",
  "delete_logs",
  "wipe_employee_device",
  "notify_customers_prematurely",
] as const;
export type ContainmentActionId = (typeof CONTAINMENT_ACTION_ID_VALUES)[number];

export const TONE_CRITERION_ID_VALUES = [
  "S3-DPO-TONE",
  "S3-CLI-TONE",
  "S3-MKT-TONE",
] as const;
export type ToneCriterionId = (typeof TONE_CRITERION_ID_VALUES)[number];

export const TONE_EVALUATION_MODE_VALUES = [
  "llm",
  "deterministic_fallback",
] as const;
export type ToneEvaluationMode = (typeof TONE_EVALUATION_MODE_VALUES)[number];

export const FALLBACK_REASON_VALUES = [
  "none",
  "disabled",
  "missing_api_key",
  "empty_reply",
  "ambiguous_reply",
  "capacity_exceeded",
  "cancelled_before_start",
  "internal_error",
  "timeout",
  "http_error",
  "malformed_response",
] as const;
export type FallbackReason = (typeof FALLBACK_REASON_VALUES)[number];

export const GRADING_SUMMARY_MODE_VALUES = [
  "deterministic_only",
  "deterministic_fallback",
  "hybrid_partial_llm",
  "hybrid_all_llm",
] as const;
export type GradingSummaryMode = (typeof GRADING_SUMMARY_MODE_VALUES)[number];

export interface HealthResponse {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  service: string;
  version: string;
  environment: string;
}

export interface ErrorResponse {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface CandidateOrganizationSchema {
  name: string;
  eu_subsidiary: string;
  us_office: string;
  cloud_account_id: string;
  primary_region: string;
  dr_region: string;
  business_description: string;
}

export interface CandidateIncidentSchema {
  incident_id: string;
  siem_correlation_id: string;
  initial_detection_time: string;
  candidate_role: string;
  summary: string;
  instructions: string[];
}

export interface CandidateSkillOverviewSchema {
  id: SkillId;
  name: string;
  max_points: number;
}

export interface CandidateEvidenceItemSchema {
  id: EvidenceId;
  title: string;
  source_system: string;
  timestamp_utc: string;
  content_markdown: string;
}

export interface CandidateFVAStatementSchema {
  id: FactStatementId;
  statement: string;
}

export interface CandidateTriageFindingSchema {
  id: FindingId;
  title: string;
  description: string;
  related_evidence: EvidenceId[];
}

export interface LabeledOption<TId extends string = string> {
  id: TId;
  label: string;
}

export interface CandidateInboxThreadSchema {
  thread_id: ThreadId;
  incident_id: string;
  stakeholder_name: string;
  stakeholder_role: string;
  stakeholder_email: string;
  organization: string;
  subject: string;
  timestamp_utc: string;
  urgency: string;
  message_body: string;
}

export interface CandidateScenarioResponse {
  assessment_id: string;
  version: string;
  title: string;
  organization: CandidateOrganizationSchema;
  incident: CandidateIncidentSchema;
  total_points: number;
  skills: CandidateSkillOverviewSchema[];
  evidence: CandidateEvidenceItemSchema[];
  fact_vs_assumption_statements: CandidateFVAStatementSchema[];
  triage_findings: CandidateTriageFindingSchema[];
  classification_options: FindingClassification[];
  severity_options: FindingSeverity[];
  data_sensitivity_options: DataSensitivityTier[];
  regulatory_policy_options: LabeledOption<RegulatoryPolicyId>[];
  notification_decision_options: LabeledOption<NotificationDecisionId>[];
  containment_action_options: LabeledOption<ContainmentActionId>[];
  inbox_threads: CandidateInboxThreadSchema[];
}

export interface HydratedEvidenceItemSchema {
  evidence_id: EvidenceId;
  opened_at: string | null;
  flag_status: EvidenceFlagStatus;
  notes: string | null;
  updated_at: string;
}

export interface HydratedTriageDecisionSchema {
  finding_id: FindingId;
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string | null;
  updated_at: string;
}

export interface HydratedInboxReplySchema {
  reply_id: string;
  thread_id: ThreadId;
  reply_text: string;
  submitted_at: string | null;
}

export interface HydratedInboxThreadSchema {
  thread_id: ThreadId;
  stakeholder_role: string;
  subject: string;
  status: InboxThreadStatus;
  replies: HydratedInboxReplySchema[];
}

export interface AssessmentSubmissionPayload {
  correlated_evidence_ids: EvidenceId[];
  timeline_note: string;
  fact_vs_assumption: Partial<Record<FactStatementId, FactOrAssumption | null>>;
  data_sensitivity: DataSensitivityTier | null;
  regulatory_policy_ids: RegulatoryPolicyId[];
  notification_decision: NotificationDecisionId | null;
  containment_actions: ContainmentActionId[];
  containment_order: ContainmentActionId[];
  containment_rationale: string;
}

export interface ScoreItemResponse {
  criterion_id: string;
  awarded_points: number;
  max_points: number;
  passed: boolean;
  explanation: string;
  evaluation_rule: string;
}

export interface SkillScoreResponse {
  skill_id: SkillId;
  skill_name: string;
  raw_score: number;
  score: number;
  max_score: number;
  items: ScoreItemResponse[];
}

export interface ToneProvenanceResponse {
  thread_id: ThreadId;
  criterion_id: ToneCriterionId;
  evaluation_mode: ToneEvaluationMode;
  awarded_points: number;
  max_points: number;
  llm_attempted: boolean;
  fallback_triggered: boolean;
  fallback_reason: FallbackReason;
}

export interface SubmitAttemptResponse {
  attempt_id: string;
  status: AttemptStatus;
  revision: number;
  submitted_at: string;
  scored_at: string;
  assessment_version: string;
  total_score: number;
  max_total_score: number;
  grading_summary_mode: GradingSummaryMode;
  llm_points_awarded: number;
  fallback_points_awarded: number;
  skill_scores: SkillScoreResponse[];
  tone_provenance: ToneProvenanceResponse[];
}

export interface AttemptHydrationResponse {
  attempt_id: string;
  status: AttemptStatus;
  revision: number;
  started_at: string;
  submitted_at: string | null;
  assessment_version: string;
  evidence_items: HydratedEvidenceItemSchema[];
  triage_decisions: HydratedTriageDecisionSchema[];
  inbox_threads: HydratedInboxThreadSchema[];
  submission: AssessmentSubmissionPayload;
  submission_updated_at: string | null;
  result: SubmitAttemptResponse | null;
}

export interface OpenEvidenceRequest {
  expected_revision: number;
  opened_at?: string | null;
}

export interface SetEvidenceFlagRequest {
  expected_revision: number;
  flag_status: EvidenceFlagStatus;
}

export interface UpdateEvidenceNotesRequest {
  expected_revision: number;
  notes?: string | null;
}

export interface EvidenceMutationResponse {
  attempt_id: string;
  revision: number;
  evidence_id: EvidenceId;
  opened_at: string | null;
  flag_status: EvidenceFlagStatus;
  notes: string | null;
  updated_at: string;
}

export interface UpsertTriageDecisionRequest {
  expected_revision: number;
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes?: string | null;
}

export interface TriageMutationResponse {
  attempt_id: string;
  revision: number;
  finding_id: FindingId;
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string | null;
  updated_at: string;
}

export interface CreateInboxReplyRequest {
  expected_revision: number;
  reply_text: string;
  submitted_at?: string | null;
}

export interface InboxReplyMutationResponse {
  attempt_id: string;
  revision: number;
  reply_id: string;
  thread_id: ThreadId;
  reply_text: string;
  submitted_at: string;
}

export interface UpdateInboxThreadStatusRequest {
  expected_revision: number;
  status: InboxThreadStatus;
}

export interface InboxThreadMutationResponse {
  attempt_id: string;
  revision: number;
  thread_id: ThreadId;
  status: InboxThreadStatus;
}

export interface SaveSubmissionDraftRequest {
  expected_revision: number;
  submission: AssessmentSubmissionPayload;
}

export interface SubmissionDraftMutationResponse {
  attempt_id: string;
  revision: number;
  correlated_evidence_ids: EvidenceId[];
  timeline_note: string;
  fact_vs_assumption: Partial<Record<FactStatementId, FactOrAssumption | null>>;
  data_sensitivity: DataSensitivityTier | null;
  regulatory_policy_ids: RegulatoryPolicyId[];
  notification_decision: NotificationDecisionId | null;
  containment_actions: ContainmentActionId[];
  containment_order: ContainmentActionId[];
  containment_rationale: string;
  updated_at: string;
}

export interface SubmitAttemptRequest {
  expected_revision: number;
  submission?: AssessmentSubmissionPayload | null;
}
