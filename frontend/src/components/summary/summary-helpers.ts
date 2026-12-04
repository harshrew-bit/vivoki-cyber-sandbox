import type {
  AttemptHydrationResponse,
  CandidateScenarioResponse,
  EvidenceFlagStatus,
  EvidenceId,
  FactOrAssumption,
  FactStatementId,
  FallbackReason,
  FindingClassification,
  FindingId,
  FindingSeverity,
  GradingSummaryMode,
  InboxThreadStatus,
  ThreadId,
  ToneEvaluationMode,
} from "@/lib/api/types";
import type { ActiveWorkspaceSection } from "@/components/shell/WorkspaceNav";
import type {
  TriageDraftValue,
  WorkspaceDraftState,
} from "@/lib/state/attempt-store";
import { buildHydratedEvidenceMap, resolveEvidenceState } from "@/components/evidence/evidence-helpers";
import {
  arraysEqual,
  buildHydratedTriageMap,
  isFindingComplete,
  resolveTriageDecision,
} from "@/components/triage/triage-helpers";
import {
  buildHydratedThreadMap,
  sortRepliesChronologically,
} from "@/components/inbox/inbox-helpers";

export interface UnsavedDraftEntry {
  id: string;
  label: string;
  section: ActiveWorkspaceSection;
}

export interface PreSubmissionEvidenceReviewItem {
  evidenceId: EvidenceId;
  title: string;
  opened: boolean;
  flagStatus: EvidenceFlagStatus;
  notes: string | null;
}

export interface PreSubmissionFvaReviewItem {
  id: FactStatementId;
  statement: string;
  classification: FactOrAssumption | null;
}

export interface PreSubmissionTriageFindingReviewItem {
  findingId: FindingId;
  title: string;
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string | null;
}

export interface PreSubmissionLabeledValue {
  id: string;
  label: string;
}

export interface PreSubmissionInboxReviewItem {
  threadId: ThreadId;
  stakeholderName: string;
  stakeholderRole: string;
  status: InboxThreadStatus;
  replyCount: number;
  latestReplyText: string | null;
  latestReplyAt: string | null;
}

export interface PreSubmissionReviewData {
  openedEvidenceCount: number;
  totalEvidenceCount: number;
  flaggedCriticalCount: number;
  markedNoiseCount: number;
  evidenceNotesCount: number;
  correlatedEvidenceCount: number;
  hasTimelineNote: boolean;
  evidenceItems: PreSubmissionEvidenceReviewItem[];
  correlatedEvidenceIds: EvidenceId[];
  timelineNote: string;
  fvaCompletedCount: number;
  totalFvaCount: number;
  fvaItems: PreSubmissionFvaReviewItem[];
  triageCompleteCount: number;
  triagePartialCount: number;
  totalFindingCount: number;
  triageFindings: PreSubmissionTriageFindingReviewItem[];
  dataSensitivity: string | null;
  regulatoryPolicyCount: number;
  regulatoryPolicyIds: string[];
  regulatoryPolicies: PreSubmissionLabeledValue[];
  notificationDecision: string | null;
  notificationDecisionLabel: string | null;
  containmentActionsCount: number;
  containmentOrderCount: number;
  containmentActions: PreSubmissionLabeledValue[];
  containmentOrder: PreSubmissionLabeledValue[];
  containmentRationale: string;
  hasContainmentRationale: boolean;
  repliedThreadCount: number;
  totalThreadCount: number;
  totalReplyCount: number;
  inboxThreads: PreSubmissionInboxReviewItem[];
  missingItems: Array<{ label: string; section: ActiveWorkspaceSection }>;
}

const FVA_KEYS: readonly FactStatementId[] = ["FVA-1", "FVA-2", "FVA-3"];

export function fvaMapsEqual(
  a: Partial<Record<FactStatementId, FactOrAssumption | null>>,
  b: Partial<Record<FactStatementId, FactOrAssumption | null>>,
): boolean {
  return FVA_KEYS.every((key) => (a[key] ?? null) === (b[key] ?? null));
}

export function collectUnsavedDraftEntries(
  drafts: WorkspaceDraftState,
  attempt: AttemptHydrationResponse,
): UnsavedDraftEntry[] {
  const entries: UnsavedDraftEntry[] = [];
  const evidenceMap = buildHydratedEvidenceMap(attempt.evidence_items);
  const triageMap = buildHydratedTriageMap(attempt.triage_decisions);

  for (const [evidenceId, draftText] of Object.entries(drafts.evidenceNotes) as Array<
    [EvidenceId, string]
  >) {
    const serverNotes = resolveEvidenceState(evidenceId, evidenceMap).notes ?? "";
    if (draftText !== serverNotes) {
      entries.push({
        id: `evidence-note-${evidenceId}`,
        label: `Evidence Vault analyst notes (${evidenceId})`,
        section: "evidence",
      });
    }
  }

  const sub = attempt.submission;
  const correlationDirty =
    (drafts.correlatedEvidenceIds !== undefined &&
      !arraysEqual(drafts.correlatedEvidenceIds, sub.correlated_evidence_ids)) ||
    (drafts.timelineNote !== undefined &&
      drafts.timelineNote !== sub.timeline_note);
  if (correlationDirty) {
    entries.push({
      id: "evidence-correlation-timeline",
      label: "Evidence Vault correlation & timeline narrative",
      section: "evidence",
    });
  }

  for (const [findingId, draft] of Object.entries(drafts.triageDecisions) as Array<
    [FindingId, TriageDraftValue]
  >) {
    const server = resolveTriageDecision(findingId, triageMap);
    if (
      draft.classification !== server.classification ||
      draft.severity !== server.severity ||
      draft.notes !== (server.notes ?? "")
    ) {
      entries.push({
        id: `triage-finding-${findingId}`,
        label: `Triage Workspace decision (${findingId})`,
        section: "triage",
      });
    }
  }

  if (
    drafts.dataSensitivity !== undefined &&
    drafts.dataSensitivity !== sub.data_sensitivity
  ) {
    entries.push({
      id: "triage-sensitivity",
      label: "Triage & Compliance data sensitivity tier",
      section: "triage",
    });
  }

  if (
    drafts.regulatoryPolicyIds !== undefined &&
    !arraysEqual(drafts.regulatoryPolicyIds, sub.regulatory_policy_ids)
  ) {
    entries.push({
      id: "triage-policies",
      label: "Triage & Compliance regulatory/policy mapping",
      section: "triage",
    });
  }

  if (
    drafts.notificationDecision !== undefined &&
    drafts.notificationDecision !== sub.notification_decision
  ) {
    entries.push({
      id: "triage-notification",
      label: "Triage & Compliance notification determination",
      section: "triage",
    });
  }

  if (
    (drafts.containmentActions !== undefined &&
      !arraysEqual(drafts.containmentActions, sub.containment_actions)) ||
    (drafts.containmentOrder !== undefined &&
      !arraysEqual(drafts.containmentOrder, sub.containment_order)) ||
    (drafts.containmentRationale !== undefined &&
      drafts.containmentRationale !== sub.containment_rationale)
  ) {
    entries.push({
      id: "triage-containment",
      label: "Triage & Compliance containment actions, order, or rationale",
      section: "triage",
    });
  }

  if (
    drafts.fva !== undefined &&
    !fvaMapsEqual(drafts.fva, sub.fact_vs_assumption)
  ) {
    entries.push({
      id: "summary-fva",
      label: "Fact-vs-Assumption classifications (FVA-1 to FVA-3)",
      section: "summary",
    });
  }

  for (const [threadId, replyText] of Object.entries(drafts.inboxReplies) as Array<
    [ThreadId, string]
  >) {
    if (replyText.length > 0) {
      entries.push({
        id: `inbox-reply-${threadId}`,
        label: `Stakeholder Inbox unsent reply (${threadId})`,
        section: "inbox",
      });
    }
  }

  return entries;
}

export function buildPreSubmissionReviewData(
  scenario: CandidateScenarioResponse,
  attempt: AttemptHydrationResponse,
): PreSubmissionReviewData {
  const evidenceMap = buildHydratedEvidenceMap(attempt.evidence_items);
  const triageMap = buildHydratedTriageMap(attempt.triage_decisions);
  const threadMap = buildHydratedThreadMap(attempt.inbox_threads);

  const policyOptionMap = new Map(
    scenario.regulatory_policy_options.map((o) => [o.id, o.label]),
  );
  const notificationOptionMap = new Map(
    scenario.notification_decision_options.map((o) => [o.id, o.label]),
  );
  const containmentOptionMap = new Map(
    scenario.containment_action_options.map((o) => [o.id, o.label]),
  );

  let openedEvidenceCount = 0;
  let flaggedCriticalCount = 0;
  let markedNoiseCount = 0;
  let evidenceNotesCount = 0;
  const evidenceItems: PreSubmissionEvidenceReviewItem[] = [];

  for (const item of scenario.evidence) {
    const resolved = resolveEvidenceState(item.id, evidenceMap);
    const opened = resolved.openedAt !== null;
    if (opened) {
      openedEvidenceCount += 1;
    }
    if (resolved.flagStatus === "flagged_critical") {
      flaggedCriticalCount += 1;
    } else if (resolved.flagStatus === "marked_noise") {
      markedNoiseCount += 1;
    }
    if (resolved.notes && resolved.notes.trim().length > 0) {
      evidenceNotesCount += 1;
    }
    evidenceItems.push({
      evidenceId: item.id,
      title: item.title,
      opened,
      flagStatus: resolved.flagStatus,
      notes: resolved.notes,
    });
  }

  const sub = attempt.submission;
  const fvaItems: PreSubmissionFvaReviewItem[] =
    scenario.fact_vs_assumption_statements.map((st) => ({
      id: st.id,
      statement: st.statement,
      classification: sub.fact_vs_assumption[st.id] ?? null,
    }));
  const fvaCompletedCount = fvaItems.filter(
    (item) => item.classification === "fact" || item.classification === "assumption",
  ).length;

  let triageCompleteCount = 0;
  let triagePartialCount = 0;
  const triageFindings: PreSubmissionTriageFindingReviewItem[] = [];
  for (const finding of scenario.triage_findings) {
    const decision = resolveTriageDecision(finding.id, triageMap);
    if (isFindingComplete(decision)) {
      triageCompleteCount += 1;
    } else if (
      decision.classification !== null ||
      decision.severity !== null ||
      (decision.notes && decision.notes.trim().length > 0)
    ) {
      triagePartialCount += 1;
    }
    triageFindings.push({
      findingId: finding.id,
      title: finding.title,
      classification: decision.classification,
      severity: decision.severity,
      notes: decision.notes,
    });
  }

  let repliedThreadCount = 0;
  let totalReplyCount = 0;
  const inboxThreads: PreSubmissionInboxReviewItem[] = [];
  for (const thread of scenario.inbox_threads) {
    const hydrated = threadMap.get(thread.thread_id);
    const replies = sortRepliesChronologically(hydrated?.replies ?? []);
    const status = hydrated?.status ?? "unread";
    totalReplyCount += replies.length;
    if (status === "replied" || replies.length > 0) {
      repliedThreadCount += 1;
    }
    const latestReply =
      replies.length > 0 ? replies[replies.length - 1] ?? null : null;
    inboxThreads.push({
      threadId: thread.thread_id,
      stakeholderName: thread.stakeholder_name,
      stakeholderRole: thread.stakeholder_role,
      status,
      replyCount: replies.length,
      latestReplyText: latestReply ? latestReply.reply_text : null,
      latestReplyAt: latestReply ? latestReply.submitted_at : null,
    });
  }

  const regulatoryPolicies: PreSubmissionLabeledValue[] =
    sub.regulatory_policy_ids.map((id) => ({
      id,
      label: policyOptionMap.get(id) ?? id,
    }));

  const notificationDecisionLabel = sub.notification_decision
    ? notificationOptionMap.get(sub.notification_decision) ??
      sub.notification_decision
    : null;

  const containmentActions: PreSubmissionLabeledValue[] =
    sub.containment_actions.map((id) => ({
      id,
      label: containmentOptionMap.get(id) ?? id,
    }));

  const containmentOrder: PreSubmissionLabeledValue[] =
    sub.containment_order.map((id) => ({
      id,
      label: containmentOptionMap.get(id) ?? id,
    }));

  const missingItems: Array<{ label: string; section: ActiveWorkspaceSection }> = [];

  if (openedEvidenceCount < scenario.evidence.length) {
    missingItems.push({
      label: `${scenario.evidence.length - openedEvidenceCount} evidence artifact(s) not yet opened`,
      section: "evidence",
    });
  }
  if (sub.correlated_evidence_ids.length === 0) {
    missingItems.push({
      label: "No correlated evidence artifacts selected",
      section: "evidence",
    });
  }
  if (sub.timeline_note.trim().length === 0) {
    missingItems.push({
      label: "Chronological timeline narrative is empty",
      section: "evidence",
    });
  }
  if (fvaCompletedCount < scenario.fact_vs_assumption_statements.length) {
    missingItems.push({
      label: `${scenario.fact_vs_assumption_statements.length - fvaCompletedCount} Fact-vs-Assumption statement(s) left Unset`,
      section: "summary",
    });
  }
  if (triageCompleteCount < scenario.triage_findings.length) {
    missingItems.push({
      label: `${scenario.triage_findings.length - triageCompleteCount} finding(s) missing classification or severity`,
      section: "triage",
    });
  }
  if (sub.data_sensitivity === null) {
    missingItems.push({
      label: "Incident data sensitivity tier not selected",
      section: "triage",
    });
  }
  if (sub.regulatory_policy_ids.length === 0) {
    missingItems.push({
      label: "No regulatory or policy mappings selected",
      section: "triage",
    });
  }
  if (sub.notification_decision === null) {
    missingItems.push({
      label: "Escalation and notification decision not selected",
      section: "triage",
    });
  }
  if (sub.containment_actions.length === 0) {
    missingItems.push({
      label: "No containment actions selected",
      section: "triage",
    });
  }
  if (sub.containment_rationale.trim().length === 0) {
    missingItems.push({
      label: "Containment priority rationale is empty",
      section: "triage",
    });
  }
  if (repliedThreadCount < scenario.inbox_threads.length) {
    missingItems.push({
      label: `${scenario.inbox_threads.length - repliedThreadCount} stakeholder inbox thread(s) have no sent reply`,
      section: "inbox",
    });
  }

  return {
    openedEvidenceCount,
    totalEvidenceCount: scenario.evidence.length,
    flaggedCriticalCount,
    markedNoiseCount,
    evidenceNotesCount,
    correlatedEvidenceCount: sub.correlated_evidence_ids.length,
    hasTimelineNote: sub.timeline_note.trim().length > 0,
    evidenceItems,
    correlatedEvidenceIds: sub.correlated_evidence_ids,
    timelineNote: sub.timeline_note,
    fvaCompletedCount,
    totalFvaCount: scenario.fact_vs_assumption_statements.length,
    fvaItems,
    triageCompleteCount,
    triagePartialCount,
    totalFindingCount: scenario.triage_findings.length,
    triageFindings,
    dataSensitivity: sub.data_sensitivity,
    regulatoryPolicyCount: sub.regulatory_policy_ids.length,
    regulatoryPolicyIds: sub.regulatory_policy_ids,
    regulatoryPolicies,
    notificationDecision: sub.notification_decision,
    notificationDecisionLabel,
    containmentActionsCount: sub.containment_actions.length,
    containmentOrderCount: sub.containment_order.length,
    containmentActions,
    containmentOrder,
    containmentRationale: sub.containment_rationale,
    hasContainmentRationale: sub.containment_rationale.trim().length > 0,
    repliedThreadCount,
    totalThreadCount: scenario.inbox_threads.length,
    totalReplyCount,
    inboxThreads,
    missingItems,
  };
}

export function formatGradingSummaryMode(mode: GradingSummaryMode): string {
  switch (mode) {
    case "deterministic_only":
      return "Deterministic evaluation only";
    case "deterministic_fallback":
      return "Deterministic fallback (all threads)";
    case "hybrid_partial_llm":
      return "Hybrid (partial LLM tone evaluation)";
    case "hybrid_all_llm":
      return "Hybrid (LLM tone evaluated for all threads)";
  }
}

export function formatEvaluationMode(mode: ToneEvaluationMode): string {
  return mode === "llm" ? "LLM tone evaluation" : "Deterministic fallback";
}

export function formatFallbackReason(reason: FallbackReason): string {
  return reason.replace(/_/g, " ");
}
