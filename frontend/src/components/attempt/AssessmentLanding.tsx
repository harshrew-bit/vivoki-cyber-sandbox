"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  AlertTriangle,
  Lock,
  MessageSquareText,
  RefreshCw,
  SearchCheck,
  Shield,
  ShieldAlert,
} from "lucide-react";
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
          className="cv-card max-w-2xl border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] p-6 text-sm"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cv-critical-fg)]"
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
                className="cv-btn-secondary px-3.5 py-2 text-xs"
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
      <div className="cv-animate-enter space-y-6">
        {restoredAttempt ? (
          <section
            aria-label="Previous attempt detected"
            className="cv-card flex flex-col gap-4 border-[color-mix(in_srgb,var(--cv-accent-ink)_35%,var(--cv-border-strong))] bg-[color-mix(in_srgb,var(--cv-accent-ink)_7%,var(--cv-surface-elevated))] p-5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="cv-live-dot h-2 w-2 rounded-full bg-[var(--cv-accent-ink)]"
                />
                <h2 className="text-sm font-medium text-[var(--cv-ink-primary)]">
                  {restoredAttempt.status === "submitted"
                    ? "Recent submitted attempt found in this browser"
                    : "Active attempt in progress"}
                </h2>
                <StatusBadge
                  tone={restoredAttempt.status === "submitted" ? "amber" : "neutral"}
                  icon={
                    restoredAttempt.status === "submitted" ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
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
                Attempt{" "}
                <span className="rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[var(--cv-ink-primary)]">
                  {restoredAttempt.attempt_id}
                </span>{" "}
                · Started{" "}
                <span className="font-mono tabular-nums">
                  {restoredAttempt.started_at}
                </span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              <Link
                href={`/attempts/${restoredAttempt.attempt_id}`}
                className="cv-btn-primary px-4 py-2 text-xs"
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
            className="flex items-start gap-2.5 rounded-[var(--cv-radius-md)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-4 py-3 text-sm text-[var(--cv-critical-fg)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">Unable to start assessment</p>
              <p className="mt-0.5 text-[var(--cv-ink-primary)]">{startError}</p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(290px,1fr)] lg:items-start">
          <section className="cv-card space-y-6 p-6 sm:p-8">
            <div className="space-y-3 border-b border-[var(--cv-border)] pb-6">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--cv-ink-tertiary)]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--cv-crimson-ink)_35%,transparent)] bg-[var(--cv-crimson-bg)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-critical-fg)]">
                  <span className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-crimson-ink)]" aria-hidden="true" />
                  INCIDENT SIMULATION
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                  <Shield className="h-3.5 w-3.5 text-[var(--cv-accent-ink)]" aria-hidden="true" />
                  Scenario Version {scenario.version}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-[var(--cv-ink-secondary)] tabular-nums">
                  {scenario.total_points} Total Points
                </span>
              </div>
              <h2 className="text-2xl font-medium tracking-[-0.02em] text-[var(--cv-ink-primary)]">
                Incident Briefing
              </h2>
              <p className="max-w-3xl text-sm leading-relaxed text-[var(--cv-ink-secondary)]">
                {scenario.incident.summary}
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="cv-section-label">
                Candidate Instructions
              </h3>
              <ol className="space-y-2.5 text-sm text-[var(--cv-ink-primary)]">
                {scenario.incident.instructions.map((instruction, index) => (
                  <li
                    key={index}
                    className="cv-panel flex items-start gap-3 px-3.5 py-2.5"
                  >
                    <span className="mt-0.5 font-mono text-xs font-semibold text-[var(--cv-accent-ink)] tabular-nums">
                      0{index + 1}.
                    </span>
                    <span className="leading-relaxed text-[var(--cv-ink-secondary)]">
                      {instruction}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-3 border-t border-[var(--cv-border)] pt-6">
              <h3 className="cv-section-label">
                Evaluated Competencies ({scenario.skills.length})
              </h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {scenario.skills.map((skill, idx) => {
                  const Icon =
                    idx === 0
                      ? SearchCheck
                      : idx === 1
                        ? ShieldAlert
                        : MessageSquareText;
                  return (
                    <div
                      key={skill.id}
                      className="cv-card-interactive flex flex-col justify-between gap-3 p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]">
                          <Icon
                            className="h-3.5 w-3.5 text-[var(--cv-accent-ink)]"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-ink-primary)] tabular-nums">
                          {skill.max_points} pts
                        </span>
                      </div>
                      <div>
                        <p className="text-xs font-medium leading-snug text-[var(--cv-ink-primary)]">
                          {skill.name}
                        </p>
                        <p className="mt-1 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                          {skill.id}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-[var(--cv-border)] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
                Starting creates an audited investigation attempt and initializes all
                stakeholder threads.
              </p>
              <button
                type="button"
                onClick={() => void handleStartAssessment()}
                disabled={isStarting}
                aria-busy={isStarting}
                className="cv-btn-primary shrink-0 px-5 py-2.5 text-sm shadow-[0_0_28px_color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)]"
              >
                <span>{isStarting ? "Starting Assessment..." : "Start Assessment"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>

          <aside className="space-y-4">
            <div className="cv-card p-5">
              <h3 className="cv-section-label border-b border-[var(--cv-border)] pb-2.5">
                Organization Environment
              </h3>
              <dl className="mt-3.5 space-y-3 text-xs">
                <div>
                  <dt className="text-[var(--cv-ink-tertiary)]">Organization</dt>
                  <dd className="mt-0.5 font-medium text-[var(--cv-ink-primary)]">
                    {scenario.organization.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--cv-ink-tertiary)]">EU Subsidiary</dt>
                  <dd className="mt-0.5 text-[var(--cv-ink-secondary)]">
                    {scenario.organization.eu_subsidiary}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--cv-ink-tertiary)]">US Office</dt>
                  <dd className="mt-0.5 text-[var(--cv-ink-secondary)]">
                    {scenario.organization.us_office}
                  </dd>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <dt className="text-[var(--cv-ink-tertiary)]">Cloud Account</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                      {scenario.organization.cloud_account_id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cv-ink-tertiary)]">SIEM Correlation</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                      {scenario.incident.siem_correlation_id}
                    </dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[var(--cv-ink-tertiary)]">Primary Region</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-secondary)]">
                      {scenario.organization.primary_region}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cv-ink-tertiary)]">DR Region</dt>
                    <dd className="mt-0.5 font-mono text-[var(--cv-ink-secondary)]">
                      {scenario.organization.dr_region}
                    </dd>
                  </div>
                </div>
                <div className="border-t border-[var(--cv-border)] pt-2.5">
                  <dt className="text-[var(--cv-ink-tertiary)]">Initial Detection (UTC)</dt>
                  <dd className="mt-0.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.incident.initial_detection_time}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="cv-card p-5">
              <h3 className="cv-section-label">
                Workspace Scope
              </h3>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="cv-panel p-3">
                  <dt className="text-[11px] text-[var(--cv-ink-tertiary)]">Evidence</dt>
                  <dd className="mt-0.5 font-mono text-lg font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.evidence.length}
                  </dd>
                </div>
                <div className="cv-panel p-3">
                  <dt className="text-[11px] text-[var(--cv-ink-tertiary)]">Findings</dt>
                  <dd className="mt-0.5 font-mono text-lg font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {scenario.triage_findings.length}
                  </dd>
                </div>
                <div className="cv-panel p-3">
                  <dt className="text-[11px] text-[var(--cv-ink-tertiary)]">Threads</dt>
                  <dd className="mt-0.5 font-mono text-lg font-medium text-[var(--cv-ink-primary)] tabular-nums">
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
