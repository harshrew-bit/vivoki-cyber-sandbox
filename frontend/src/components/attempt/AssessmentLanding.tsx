"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, AlertTriangle, RefreshCw, Shield, Lock } from "lucide-react";
import { apiClient, ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type {
  AttemptHydrationResponse,
  CandidateScenarioResponse,
} from "@/lib/api/types";
import {
  clearStoredAttemptId,
  getStoredAttemptId,
  setStoredAttemptId,
} from "@/lib/storage/attempt-storage";
import { AppShell } from "@/components/shell/AppShell";
import { StatusBadge } from "@/components/shell/StatusBadge";

export interface AssessmentLandingProps {
  client?: CloudVaultApiClient;
}

export function AssessmentLanding({ client = apiClient }: AssessmentLandingProps) {
  const router = useRouter();
  const [scenario, setScenario] = useState<CandidateScenarioResponse | null>(null);
  const [restoredAttempt, setRestoredAttempt] =
    useState<AttemptHydrationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const startLockRef = useRef(false);

  const loadLandingData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const scenarioData = await client.getScenario(signal);
        if (signal?.aborted) {
          return;
        }
        setScenario(scenarioData);

        const storedAttemptId = getStoredAttemptId();
        if (storedAttemptId) {
          try {
            const attemptData = await client.getAttempt(storedAttemptId, signal);
            if (!signal?.aborted) {
              setRestoredAttempt(attemptData);
            }
          } catch (attemptError) {
            if (attemptError instanceof ApiClientError && attemptError.isNotFound) {
              clearStoredAttemptId();
            }
            if (!signal?.aborted) {
              setRestoredAttempt(null);
            }
          }
        } else {
          setRestoredAttempt(null);
        }
      } catch (error) {
        if (error instanceof ApiClientError && error.kind === "aborted") {
          return;
        }
        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load the CloudVault assessment briefing.",
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadLandingData(controller.signal);
    return () => controller.abort();
  }, [loadLandingData]);

  const handleStartAssessment = async () => {
    if (startLockRef.current || isStarting) {
      return;
    }
    startLockRef.current = true;
    setIsStarting(true);
    setStartError(null);

    try {
      const created = await client.createAttempt();
      setStoredAttemptId(created.attempt_id);
      router.push(`/attempts/${created.attempt_id}`);
    } catch (error) {
      setStartError(
        error instanceof Error
          ? error.message
          : "Could not start a new assessment attempt. Please retry.",
      );
      startLockRef.current = false;
      setIsStarting(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div
          role="status"
          aria-live="polite"
          className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-8 text-sm text-[var(--cv-ink-secondary)]"
        >
          Loading assessment scenario and workspace metadata...
        </div>
      </AppShell>
    );
  }

  if (loadError || !scenario) {
    return (
      <AppShell>
        <section
          role="alert"
          className="max-w-2xl rounded-[var(--cv-radius-md)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] p-6 text-sm"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cv-crimson-ink)]"
              aria-hidden="true"
            />
            <div className="space-y-3">
              <div>
                <h1 className="text-base font-medium text-[var(--cv-ink-primary)]">
                  Unable to reach CloudVault scenario service
                </h1>
                <p className="mt-1 text-[var(--cv-ink-secondary)]">
                  {loadError ?? "Scenario metadata could not be retrieved."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadLandingData()}
                className="inline-flex items-center gap-2 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-paper)]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Connection</span>
              </button>
            </div>
          </div>
        </section>
      </AppShell>
    );
  }

  return (
    <AppShell
      assessmentTitle={scenario.title}
      incidentId={scenario.incident.incident_id}
      candidateRole={scenario.incident.candidate_role}
    >
      <div className="space-y-6">
        {restoredAttempt ? (
          <section
            aria-label="Previous attempt detected"
            className="flex flex-col gap-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] p-5 shadow-[var(--cv-shadow-hairline)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  {restoredAttempt.status === "submitted"
                    ? "Recent submitted attempt found in this browser"
                    : "Active attempt in progress"}
                </h2>
                <StatusBadge
                  tone={restoredAttempt.status === "submitted" ? "amber" : "neutral"}
                  icon={
                    restoredAttempt.status === "submitted" ? (
                      <Lock className="h-3 w-3" />
                    ) : undefined
                  }
                  label={
                    restoredAttempt.status === "submitted"
                      ? "Submitted (Read-Only)"
                      : `Rev ${restoredAttempt.revision}`
                  }
                />
              </div>
              <p className="text-xs text-[var(--cv-ink-secondary)]">
                Attempt <span className="font-mono">{restoredAttempt.attempt_id}</span> ·
                Started <span className="font-mono tabular-nums">{restoredAttempt.started_at}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Link
                href={`/attempts/${restoredAttempt.attempt_id}`}
                className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-3.5 py-2 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]"
              >
                <span>
                  {restoredAttempt.status === "submitted"
                    ? "View Submitted Archive"
                    : "Resume Active Attempt"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </section>
        ) : null}

        {startError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--cv-radius-md)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-4 py-3 text-sm text-[var(--cv-crimson-ink)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Unable to start assessment</p>
              <p className="mt-0.5 text-[var(--cv-ink-primary)]">{startError}</p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          <section className="space-y-6 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-6 shadow-[var(--cv-shadow-hairline)] sm:p-8">
            <div className="space-y-2 border-b border-[var(--cv-border)] pb-5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--cv-ink-muted)]">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Scenario Version {scenario.version}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {scenario.total_points} Total Points
                </span>
              </div>
              <h2 className="text-xl font-medium tracking-tight text-[var(--cv-ink-primary)]">
                Incident Briefing
              </h2>
              <p className="max-w-3xl text-sm leading-relaxed text-[var(--cv-ink-secondary)]">
                {scenario.incident.summary}
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
                Candidate Instructions
              </h3>
              <ol className="space-y-2 text-sm text-[var(--cv-ink-primary)]">
                {scenario.incident.instructions.map((instruction, index) => (
                  <li key={index} className="flex items-start gap-3">
                    <span className="mt-0.5 font-mono text-xs text-[var(--cv-ink-muted)] tabular-nums">
                      0{index + 1}.
                    </span>
                    <span className="leading-relaxed text-[var(--cv-ink-secondary)]">
                      {instruction}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-3 border-t border-[var(--cv-border)] pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
                Evaluated Competencies ({scenario.skills.length})
              </h3>
              <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
                {scenario.skills.map((skill) => (
                  <div
                    key={skill.id}
                    className="flex items-center justify-between gap-4 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-[var(--cv-ink-primary)]">
                        {skill.name}
                      </p>
                      <p className="font-mono text-xs text-[var(--cv-ink-muted)]">
                        {skill.id}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums">
                      {skill.max_points} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-[var(--cv-border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[var(--cv-ink-secondary)]">
                Starting creates an audited investigation attempt and initializes all
                stakeholder threads.
              </p>
              <button
                type="button"
                onClick={() => void handleStartAssessment()}
                disabled={isStarting}
                aria-busy={isStarting}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-5 py-2.5 text-sm font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{isStarting ? "Starting Assessment..." : "Start Assessment"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>

          <aside className="space-y-4">
            <div className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)]">
              <h3 className="border-b border-[var(--cv-border)] pb-2 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
                Organization Environment
              </h3>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div>
                  <dt className="text-[var(--cv-ink-muted)]">Organization</dt>
                  <dd className="mt-0.5 font-medium text-[var(--cv-ink-primary)]">
                    {scenario.organization.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--cv-ink-muted)]">EU Subsidiary</dt>
                  <dd className="mt-0.5 text-[var(--cv-ink-secondary)]">
                    {scenario.organization.eu_subsidiary}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--cv-ink-muted)]">US Office</dt>
                  <dd className="mt-0.5 text-[var(--cv-ink-secondary)]">
                    {scenario.organization.us_office}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <dt className="text-[var(--cv-ink-muted)]">Cloud Account</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                      {scenario.organization.cloud_account_id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cv-ink-muted)]">SIEM Correlation</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                      {scenario.incident.siem_correlation_id}
                    </dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[var(--cv-ink-muted)]">Primary Region</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-secondary)]">
                      {scenario.organization.primary_region}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cv-ink-muted)]">DR Region</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-secondary)]">
                      {scenario.organization.dr_region}
                    </dd>
                  </div>
                </div>
                <div>
                  <dt className="text-[var(--cv-ink-muted)]">Initial Detection (UTC)</dt>
                  <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.incident.initial_detection_time}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
                Workspace Scope
              </h3>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-2.5">
                  <dt className="text-[11px] text-[var(--cv-ink-muted)]">Evidence</dt>
                  <dd className="mt-0.5 font-mono text-base font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.evidence.length}
                  </dd>
                </div>
                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-2.5">
                  <dt className="text-[11px] text-[var(--cv-ink-muted)]">Findings</dt>
                  <dd className="mt-0.5 font-mono text-base font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.triage_findings.length}
                  </dd>
                </div>
                <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-2.5">
                  <dt className="text-[11px] text-[var(--cv-ink-muted)]">Threads</dt>
                  <dd className="mt-0.5 font-mono text-base font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.inbox_threads.length}
                  </dd>
                </div>
              </dl>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}
