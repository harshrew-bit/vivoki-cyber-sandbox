"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Lock,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { CloudVaultApiClient, apiClient } from "@/lib/api/client";
import type { CandidateScenarioResponse } from "@/lib/api/types";
import {
  AttemptStoreProvider,
  useAttemptStore,
} from "@/lib/state/attempt-store";
import { AppShell } from "@/components/shell/AppShell";
import { ConflictBanner } from "@/components/shell/ConflictBanner";
import { ModuleNavRail } from "@/components/shell/ModuleNavRail";
import type { ActiveWorkspaceSection } from "@/components/shell/WorkspaceNav";
import { EvidenceVault } from "@/components/evidence/EvidenceVault";
import { TriageWorkspace } from "@/components/triage/TriageWorkspace";
import { StakeholderInbox } from "@/components/inbox/StakeholderInbox";
import { AssessmentSummary } from "@/components/summary/AssessmentSummary";

export interface AttemptWorkspaceShellProps {
  attemptId: string;
  client?: CloudVaultApiClient;
  initialScenario?: CandidateScenarioResponse | null;
  initialSection?: ActiveWorkspaceSection;
}

function AttemptWorkspaceView({
  initialSection = "evidence",
}: {
  initialSection?: ActiveWorkspaceSection;
}) {
  const {
    state,
    isReadOnly,
    isMutating,
    rehydrate,
    dismissConflict,
    dismissMutationError,
  } = useAttemptStore();

  const { scenario, attempt, loadStatus, loadError, conflict, mutationError } =
    state;

  const [activeSection, setActiveSection] =
    useState<ActiveWorkspaceSection | null>(null);
  const resolvedSection: ActiveWorkspaceSection =
    activeSection ?? (attempt?.status === "submitted" ? "summary" : initialSection);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.getAttribute("role") === "textbox")
      ) {
        return;
      }

      const keyMap: Record<string, ActiveWorkspaceSection> = {
        "1": "evidence",
        "2": "triage",
        "3": "inbox",
        "4": "summary",
      };
      const next = keyMap[event.key];
      if (next) {
        event.preventDefault();
        setActiveSection(next);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (loadStatus === "loading" || loadStatus === "idle") {
    return (
      <AppShell attemptId={state.attemptId}>
        <div
          role="status"
          aria-live="polite"
          className="cv-card space-y-5 p-6 sm:p-8"
        >
          <div className="flex items-center gap-3 text-sm text-[var(--cv-ink-secondary)]">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--cv-accent)] cv-live-dot" />
            <span>Hydrating attempt state and revision history...</span>
          </div>
          <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]" aria-hidden="true">
            <div className="space-y-2.5">
              <div className="cv-shimmer h-10 rounded-[var(--cv-radius-sm)]" />
              <div className="cv-shimmer h-10 rounded-[var(--cv-radius-sm)]" />
              <div className="cv-shimmer h-10 rounded-[var(--cv-radius-sm)]" />
              <div className="cv-shimmer h-10 rounded-[var(--cv-radius-sm)]" />
            </div>
            <div className="space-y-3">
              <div className="cv-shimmer h-16 rounded-[var(--cv-radius-md)]" />
              <div className="cv-shimmer h-56 rounded-[var(--cv-radius-md)]" />
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  if (loadStatus === "not_found") {
    return (
      <AppShell attemptId={state.attemptId}>
        <section
          role="alert"
          className="cv-card max-w-xl space-y-4 p-6 text-sm"
        >
          <div className="space-y-1.5">
            <p className="cv-section-label text-[var(--cv-critical-fg)]">404 Not Found</p>
            <h1 className="text-base font-semibold text-[var(--cv-ink-primary)]">
              Assessment attempt not found
            </h1>
            <p className="text-[var(--cv-ink-secondary)]">
              {loadError ??
                "The requested attempt identifier does not exist or is no longer available."}
            </p>
          </div>
          <Link
            href="/"
            className="cv-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Scenario Briefing</span>
          </Link>
        </section>
      </AppShell>
    );
  }

  if (loadStatus === "error" || !attempt || !scenario) {
    return (
      <AppShell attemptId={state.attemptId}>
        <section
          role="alert"
          className="cv-card max-w-xl space-y-4 border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] p-6 text-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cv-crimson-ink)]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h1 className="font-semibold text-[var(--cv-ink-primary)]">
                Could not load attempt workspace
              </h1>
              <p className="text-[var(--cv-ink-secondary)]">
                {loadError ?? "An unexpected error prevented workspace hydration."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void rehydrate()}
              className="cv-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry Hydration</span>
            </button>
            <Link
              href="/"
              className="text-xs font-medium text-[var(--cv-ink-secondary)] underline underline-offset-2 hover:text-[var(--cv-ink-primary)]"
            >
              Back to Briefing
            </Link>
          </div>
        </section>
      </AppShell>
    );
  }

  const openedCount = attempt.evidence_items.filter(
    (item) => item.opened_at !== null,
  ).length;
  const flaggedCount = attempt.evidence_items.filter(
    (item) => item.flag_status === "flagged_critical",
  ).length;
  const repliedThreadCount = attempt.inbox_threads.filter(
    (thread) => thread.status === "replied",
  ).length;
  const fvaTotal = scenario.fact_vs_assumption_statements.length;
  const fvaCompletedCount = scenario.fact_vs_assumption_statements.filter(
    (stmt) =>
      attempt.submission.fact_vs_assumption[stmt.id] === "fact" ||
      attempt.submission.fact_vs_assumption[stmt.id] === "assumption",
  ).length;

  const evidenceTotal = Math.max(1, scenario.evidence.length);
  const triageTotal = Math.max(1, scenario.triage_findings.length);
  const threadTotal = Math.max(1, attempt.inbox_threads.length);
  const fvaDenom = Math.max(1, fvaTotal);

  const overallRatio =
    attempt.status === "submitted"
      ? 1
      : (openedCount / evidenceTotal +
          attempt.triage_decisions.length / triageTotal +
          repliedThreadCount / threadTotal +
          fvaCompletedCount / fvaDenom) /
        4;
  const overallPercent = Math.round(Math.max(0, Math.min(1, overallRatio)) * 100);

  return (
    <AppShell
      assessmentTitle={scenario.title}
      incidentId={scenario.incident.incident_id}
      candidateRole={scenario.incident.candidate_role}
      attemptId={attempt.attempt_id}
      attemptStatus={attempt.status}
      revision={attempt.revision}
      isMutating={isMutating}
    >
      <div className="space-y-6">
        <div
          aria-label="Overall workspace completion"
          className="cv-panel flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5">
            <span className="cv-section-label">Assessment Completion</span>
            <span className="font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums">
              {overallPercent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Assessment completion progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={overallPercent}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cv-surface-terminal)] sm:max-w-md"
          >
            <div
              className="h-full rounded-full bg-[var(--cv-accent)] transition-[width] duration-[320ms] ease-[var(--cv-ease-out)]"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
        </div>

        <ConflictBanner
          conflict={conflict}
          mutationError={mutationError}
          onRefresh={() => void rehydrate()}
          onDismissConflict={dismissConflict}
          onDismissMutationError={dismissMutationError}
          isBusy={isMutating}
        />

        {isReadOnly ? (
          <section
            aria-label="Read-only submitted notice"
            className="cv-panel border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-4 py-3 text-sm"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Lock
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cv-amber-ink)]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium text-[var(--cv-ink-primary)]">
                    Attempt submitted — workspace locked in read-only mode
                  </p>
                  <p className="text-xs text-[var(--cv-ink-secondary)]">
                    Submitted at{" "}
                    <span className="font-mono tabular-nums">
                      {attempt.submitted_at ?? "recorded timestamp"}
                    </span>
                    . Further mutations are disabled.
                  </p>
                </div>
              </div>
              {attempt.result ? (
                <div className="rounded-[var(--cv-radius-xs)] border border-[var(--cv-amber-border)] bg-[var(--cv-surface-terminal)] px-3 py-1.5 font-mono text-xs text-[var(--cv-ink-primary)] tabular-nums">
                  Score: {attempt.result.total_score}/
                  {attempt.result.max_total_score} (
                  {attempt.result.grading_summary_mode})
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        <div className="grid gap-6 min-[900px]:grid-cols-[272px_minmax(0,1fr)]">
          <aside className="space-y-4">
            <ModuleNavRail
              activeSection={resolvedSection}
              onSelectSection={setActiveSection}
              progressBySection={{
                overview: {
                  summary: attempt.status === "submitted" ? "Submitted" : "Active",
                  ratio: attempt.status === "submitted" ? 1 : 0.5,
                },
                evidence: {
                  summary: `${openedCount}/${scenario.evidence.length} · ${flaggedCount} critical`,
                  ratio: openedCount / evidenceTotal,
                },
                triage: {
                  summary: `${attempt.triage_decisions.length}/${scenario.triage_findings.length} triaged`,
                  ratio: attempt.triage_decisions.length / triageTotal,
                },
                inbox: {
                  summary: `${repliedThreadCount}/${attempt.inbox_threads.length} replied`,
                  ratio: repliedThreadCount / threadTotal,
                },
                summary: {
                  summary:
                    attempt.status === "submitted"
                      ? "Evaluated"
                      : `${fvaCompletedCount}/${fvaTotal} FVA`,
                  ratio:
                    attempt.status === "submitted"
                      ? 1
                      : fvaCompletedCount / fvaDenom,
                },
              }}
            />

            <section className="cv-card hidden p-4 min-[900px]:block">
              <h2 className="cv-section-label border-b border-[var(--cv-border)] pb-2">
                Hydrated State Snapshot
              </h2>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--cv-ink-secondary)]">
                    Confirmed Revision
                  </dt>
                  <dd className="font-mono font-semibold text-[var(--cv-accent)] tabular-nums">
                    {attempt.revision}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--cv-ink-secondary)]">
                    Opened Evidence
                  </dt>
                  <dd className="font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {openedCount} / {scenario.evidence.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--cv-ink-secondary)]">
                    Flagged Critical
                  </dt>
                  <dd className="font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {flaggedCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--cv-ink-secondary)]">
                    Triage Decisions
                  </dt>
                  <dd className="font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {attempt.triage_decisions.length} /{" "}
                    {scenario.triage_findings.length}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--cv-ink-secondary)]">
                    Inbox Threads Replied
                  </dt>
                  <dd className="font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {repliedThreadCount} / {attempt.inbox_threads.length}
                  </dd>
                </div>
              </dl>
            </section>
          </aside>

          <div key={resolvedSection} className="cv-animate-enter min-w-0">
            {resolvedSection === "evidence" ? (
              <EvidenceVault />
            ) : resolvedSection === "triage" ? (
              <TriageWorkspace />
            ) : resolvedSection === "inbox" ? (
              <StakeholderInbox />
            ) : resolvedSection === "summary" ? (
              <AssessmentSummary onNavigateSection={setActiveSection} />
            ) : (
              <section className="cv-card space-y-6 p-6 sm:p-8">
                <div className="flex flex-col gap-3 border-b border-[var(--cv-border)] pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="cv-section-label">Incident Briefing Overview</p>
                    <h2 className="mt-1 text-lg font-semibold tracking-tight text-[var(--cv-ink-primary)]">
                      {scenario.incident.incident_id} — {scenario.organization.name}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveSection("evidence")}
                      className="cv-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
                    >
                      <span>Open Evidence Vault</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void rehydrate()}
                      className="cv-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sync State</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="cv-section-label">Incident Context</h3>
                  <p className="text-sm leading-relaxed text-[var(--cv-ink-secondary)]">
                    {scenario.incident.summary}
                  </p>
                </div>

                <div className="space-y-3 border-t border-[var(--cv-border)] pt-5">
                  <h3 className="cv-section-label">
                    Stakeholder Queue ({attempt.inbox_threads.length})
                  </h3>
                  <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-terminal)]">
                    {attempt.inbox_threads.map((thread) => (
                      <div
                        key={thread.thread_id}
                        className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium text-[var(--cv-ink-primary)]">
                            {thread.subject}
                          </p>
                          <p className="text-xs text-[var(--cv-ink-secondary)]">
                            <span className="font-mono">{thread.thread_id}</span>{" "}
                            · {thread.stakeholder_role}
                          </p>
                        </div>
                        <span className="self-start rounded-[var(--cv-radius-pill)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-2.5 py-0.5 font-mono text-xs text-[var(--cv-ink-secondary)] sm:self-center">
                          {thread.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export function AttemptWorkspaceShell({
  attemptId,
  client = apiClient,
  initialScenario = null,
  initialSection = "evidence",
}: AttemptWorkspaceShellProps) {
  return (
    <AttemptStoreProvider
      attemptId={attemptId}
      client={client}
      initialScenario={initialScenario}
    >
      <AttemptWorkspaceView initialSection={initialSection} />
    </AttemptStoreProvider>
  );
}
