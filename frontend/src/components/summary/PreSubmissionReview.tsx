import React from "react";
import { AlertCircle, ArrowRight, ChevronDown } from "lucide-react";
import type { ActiveWorkspaceSection } from "@/components/shell/WorkspaceNav";
import { StatusBadge } from "@/components/shell/StatusBadge";
import {
  FLAG_DISPLAY_LABELS,
  formatUtcTimestamp,
} from "@/components/evidence/evidence-helpers";
import { THREAD_STATUS_LABELS } from "@/components/inbox/inbox-helpers";
import type {
  PreSubmissionReviewData,
  UnsavedDraftEntry,
} from "./summary-helpers";

export interface PreSubmissionReviewProps {
  review: PreSubmissionReviewData;
  unsavedDrafts: UnsavedDraftEntry[];
  onNavigateSection: (section: ActiveWorkspaceSection) => void;
}

export function PreSubmissionReview({
  review,
  unsavedDrafts,
  onNavigateSection,
}: PreSubmissionReviewProps) {
  const unsavedBySection = new Set(unsavedDrafts.map((d) => d.section));

  return (
    <section
      aria-label="Pre-submission assessment review"
      className="space-y-5 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--cv-border)] pb-3.5">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Completeness &amp; Persisted Record Check
          </p>
          <h2 className="text-base font-medium text-[var(--cv-ink-primary)]">
            Pre-Submission Workspace Review
          </h2>
          <p className="text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Inspect your server-confirmed responses across every assessment area
            prior to final submission. Completeness indicators do not evaluate
            correctness.
          </p>
        </div>
        <StatusBadge label="Server-Confirmed State" tone="neutral" />
      </div>

      {unsavedDrafts.length > 0 ? (
        <div
          role="note"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-3.5 py-2.5 text-xs text-[var(--cv-amber-ink)]"
        >
          Only server-confirmed responses are displayed in the review sections
          below. Sections marked with an amber badge have unsaved local edits in
          your browser that will not be submitted until saved.
        </div>
      ) : null}

      <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
        {/* 1. Evidence Vault */}
        <div className="space-y-3 px-4 py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  Evidence Vault &amp; Root-Cause Correlation
                </h3>
                {unsavedBySection.has("evidence") ? (
                  <StatusBadge label="Unsaved edits (not yet saved)" tone="amber" />
                ) : null}
              </div>
              <p className="font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                Opened: {review.openedEvidenceCount}/{review.totalEvidenceCount} ·
                Flagged Critical: {review.flaggedCriticalCount} · Marked Noise:{" "}
                {review.markedNoiseCount} · Notes: {review.evidenceNotesCount} ·
                Correlated IDs: {review.correlatedEvidenceCount} · Timeline note:{" "}
                {review.hasTimelineNote ? "Saved" : "Empty"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection("evidence")}
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] sm:self-center"
            >
              <span>Review Evidence</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <details open className="group rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]">
              <span>Persisted evidence flags, notes &amp; timeline</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--cv-ink-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-3 border-t border-[var(--cv-border)] p-3 text-xs">
              <ul
                aria-label="Persisted evidence statuses"
                className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]"
              >
                {review.evidenceItems.map((item) => (
                  <li key={item.evidenceId} className="space-y-1 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--cv-ink-primary)]">
                          {item.evidenceId}
                        </span>
                        <span className="text-[var(--cv-ink-secondary)]">
                          {item.title}
                        </span>
                      </div>
                      <StatusBadge
                        label={FLAG_DISPLAY_LABELS[item.flagStatus]}
                        tone={
                          item.flagStatus === "flagged_critical"
                            ? "amber"
                            : "neutral"
                        }
                      />
                    </div>
                    {item.notes && item.notes.trim().length > 0 ? (
                      <p className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-[var(--cv-ink-secondary)]">
                        <span className="font-medium text-[var(--cv-ink-primary)]">
                          Saved note:{" "}
                        </span>
                        {item.notes}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Correlated Evidence IDs
                  </p>
                  {review.correlatedEvidenceIds.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {review.correlatedEvidenceIds.map((id) => (
                        <span
                          key={id}
                          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-ink-primary)]"
                        >
                          {id}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-[var(--cv-ink-muted)]">None selected</p>
                  )}
                </div>

                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Saved Timeline Narrative
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-[var(--cv-ink-secondary)]">
                    {review.timelineNote.trim().length > 0
                      ? review.timelineNote
                      : "Empty"}
                  </p>
                </div>
              </div>
            </div>
          </details>
        </div>

        {/* 2. Fact vs. Assumption */}
        <div className="space-y-3 px-4 py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  Fact vs. Assumption Statements
                </h3>
                {unsavedBySection.has("summary") ? (
                  <StatusBadge label="Unsaved edits (not yet saved)" tone="amber" />
                ) : null}
              </div>
              <p className="font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                Classified: {review.fvaCompletedCount}/{review.totalFvaCount} statements
              </p>
            </div>
            <span className="font-mono text-xs text-[var(--cv-ink-muted)]">
              Above
            </span>
          </div>

          <details open className="group rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]">
              <span>Persisted FVA classifications</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--cv-ink-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="border-t border-[var(--cv-border)] p-3 text-xs">
              <ul
                aria-label="Persisted FVA classifications"
                className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]"
              >
                {review.fvaItems.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0 flex items-baseline gap-2">
                      <span className="shrink-0 font-mono font-semibold text-[var(--cv-ink-primary)]">
                        {item.id}
                      </span>
                      <span className="truncate text-[var(--cv-ink-secondary)]">
                        {item.statement}
                      </span>
                    </div>
                    <span className="shrink-0 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-ink-primary)]">
                      {item.classification ?? "Unset"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>

        {/* 3. Triage & Compliance */}
        <div className="space-y-3 px-4 py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  Triage Decisions, Compliance &amp; Containment
                </h3>
                {unsavedBySection.has("triage") ? (
                  <StatusBadge label="Unsaved edits (not yet saved)" tone="amber" />
                ) : null}
              </div>
              <p className="font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                Findings complete: {review.triageCompleteCount}/
                {review.totalFindingCount}
                {review.triagePartialCount > 0
                  ? ` (${review.triagePartialCount} partial)`
                  : ""}{" "}
                · Sensitivity: {review.dataSensitivity ?? "Unset"} · Policies:{" "}
                {review.regulatoryPolicyCount} · Notification:{" "}
                {review.notificationDecision ?? "Unset"} · Actions:{" "}
                {review.containmentActionsCount} (Ranked:{" "}
                {review.containmentOrderCount}) · Rationale:{" "}
                {review.hasContainmentRationale ? "Saved" : "Empty"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection("triage")}
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] sm:self-center"
            >
              <span>Review Triage</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <details open className="group rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]">
              <span>Persisted triage findings, compliance &amp; containment</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--cv-ink-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="space-y-3 border-t border-[var(--cv-border)] p-3 text-xs">
              <ul
                aria-label="Persisted triage findings"
                className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]"
              >
                {review.triageFindings.map((finding) => (
                  <li key={finding.findingId} className="space-y-1 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--cv-ink-primary)]">
                          {finding.findingId}
                        </span>
                        <span className="text-[var(--cv-ink-secondary)]">
                          {finding.title}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                        <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-0.5 text-[var(--cv-ink-primary)]">
                          {finding.classification ?? "Unset"}
                        </span>
                        <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2 py-0.5 text-[var(--cv-ink-primary)]">
                          {finding.severity ?? "Unset"}
                        </span>
                      </div>
                    </div>
                    {finding.notes && finding.notes.trim().length > 0 ? (
                      <p className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-[var(--cv-ink-secondary)]">
                        <span className="font-medium text-[var(--cv-ink-primary)]">
                          Saved rationale:{" "}
                        </span>
                        {finding.notes}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>

              <dl className="grid gap-2.5 sm:grid-cols-2">
                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Data Sensitivity Tier
                  </dt>
                  <dd className="mt-1 font-medium text-[var(--cv-ink-primary)]">
                    {review.dataSensitivity ?? "Unset"}
                  </dd>
                </div>

                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Notification Decision
                  </dt>
                  <dd className="mt-1 text-[var(--cv-ink-primary)]">
                    {review.notificationDecision ? (
                      <span>
                        <span className="font-medium">
                          {review.notificationDecisionLabel}
                        </span>{" "}
                        <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                          ({review.notificationDecision})
                        </span>
                      </span>
                    ) : (
                      "Unset"
                    )}
                  </dd>
                </div>

                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Regulatory &amp; Policy Mappings
                  </dt>
                  <dd className="mt-1 text-[var(--cv-ink-primary)]">
                    {review.regulatoryPolicies.length > 0 ? (
                      <ul className="space-y-1">
                        {review.regulatoryPolicies.map((pol) => (
                          <li key={pol.id}>
                            <span className="font-medium">{pol.label}</span>{" "}
                            <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                              ({pol.id})
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-[var(--cv-ink-muted)]">
                        None selected
                      </span>
                    )}
                  </dd>
                </div>

                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Containment Actions &amp; Saved Order
                  </dt>
                  <dd className="mt-1 text-[var(--cv-ink-primary)]">
                    {review.containmentOrder.length > 0 ? (
                      <ol className="list-decimal space-y-1 pl-4">
                        {review.containmentOrder.map((action) => (
                          <li key={action.id}>
                            <span className="font-medium">{action.label}</span>{" "}
                            <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                              ({action.id})
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : review.containmentActions.length > 0 ? (
                      <ul className="space-y-1">
                        {review.containmentActions.map((action) => (
                          <li key={action.id}>
                            <span className="font-medium">{action.label}</span>{" "}
                            <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                              ({action.id})
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-[var(--cv-ink-muted)]">
                        None selected
                      </span>
                    )}
                  </dd>
                </div>

                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-2.5 sm:col-span-2">
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--cv-ink-muted)]">
                    Containment Rationale
                  </dt>
                  <dd className="mt-1 whitespace-pre-wrap text-[var(--cv-ink-secondary)]">
                    {review.containmentRationale.trim().length > 0
                      ? review.containmentRationale
                      : "Empty"}
                  </dd>
                </div>
              </dl>
            </div>
          </details>
        </div>

        {/* 4. Stakeholder Inbox */}
        <div className="space-y-3 px-4 py-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  Stakeholder Inbox
                </h3>
                {unsavedBySection.has("inbox") ? (
                  <StatusBadge label="Unsaved draft (not yet sent)" tone="amber" />
                ) : null}
              </div>
              <p className="font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                Replied threads: {review.repliedThreadCount}/
                {review.totalThreadCount} · Total sent replies:{" "}
                {review.totalReplyCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection("inbox")}
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] sm:self-center"
            >
              <span>Review Inbox</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <details open className="group rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]">
              <span>Persisted stakeholder thread statuses &amp; replies</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--cv-ink-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="border-t border-[var(--cv-border)] p-3 text-xs">
              <ul
                aria-label="Persisted stakeholder inbox threads"
                className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]"
              >
                {review.inboxThreads.map((thread) => (
                  <li key={thread.threadId} className="space-y-1.5 px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[var(--cv-ink-primary)]">
                          {thread.stakeholderName}
                        </span>
                        <span className="text-[var(--cv-ink-muted)]">
                          ({thread.stakeholderRole})
                        </span>
                        <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                          {thread.threadId}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--cv-ink-secondary)] tabular-nums">
                          {thread.replyCount}{" "}
                          {thread.replyCount === 1 ? "reply" : "replies"}
                        </span>
                        <StatusBadge
                          label={THREAD_STATUS_LABELS[thread.status]}
                          tone="neutral"
                        />
                      </div>
                    </div>
                    {thread.latestReplyText !== null ? (
                      <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-1.5 text-[var(--cv-ink-secondary)]">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cv-ink-muted)]">
                          <span className="font-medium text-[var(--cv-ink-primary)]">
                            Latest persisted reply
                          </span>
                          <span className="font-mono tabular-nums">
                            {thread.latestReplyAt
                              ? formatUtcTimestamp(thread.latestReplyAt)
                              : "Timestamp pending"}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[var(--cv-ink-secondary)]">
                          {thread.latestReplyText}
                        </p>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </div>

      {review.missingItems.length > 0 ? (
        <div
          aria-label="Incomplete items list"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]/60 p-4 text-xs"
        >
          <div className="flex items-center gap-1.5 font-medium text-[var(--cv-ink-primary)]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Uncompleted fields on server ({review.missingItems.length})</span>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--cv-ink-secondary)]">
            {review.missingItems.map((item, idx) => (
              <li key={idx}>{item.label}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] px-4 py-2.5 text-xs font-medium text-[var(--cv-ink-primary)]">
          All evidence artifacts opened, FVA statements classified, findings
          triaged, compliance choices saved, and stakeholder threads replied.
        </p>
      )}
    </section>
  );
}
