import React from "react";
import Link from "next/link";
import { Lock, Shield, RefreshCw } from "lucide-react";
import type { AttemptStatus } from "@/lib/api/types";
import { PointerAtmosphere } from "./PointerAtmosphere";
import { StatusBadge } from "./StatusBadge";

export interface AppShellProps {
  assessmentTitle?: string | null;
  incidentId?: string | null;
  candidateRole?: string | null;
  attemptId?: string | null;
  attemptStatus?: AttemptStatus | null;
  revision?: number | null;
  isMutating?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  assessmentTitle,
  incidentId,
  candidateRole,
  attemptId,
  attemptStatus,
  revision,
  isMutating = false,
  children,
}: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <PointerAtmosphere />
      <header className="sticky top-0 z-30 border-b border-[var(--cv-border)] bg-[var(--cv-surface-glass)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/"
                className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-[var(--cv-ink-primary)] hover:text-[var(--cv-accent)]"
              >
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--cv-radius-xs)] border border-[var(--cv-accent-border)] bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] shadow-[var(--cv-highlight-top)]">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span>CloudVault</span>
              </Link>
              <span className="text-[var(--cv-border-strong)]" aria-hidden="true">
                /
              </span>
              <span className="text-xs font-medium text-[var(--cv-ink-secondary)]">
                Incident Investigation &amp; Compliance Sandbox
              </span>
              {incidentId ? (
                <span className="rounded-[var(--cv-radius-xs)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-terminal)] px-2 py-0.5 font-mono text-xs text-[var(--cv-accent)] tabular-nums shadow-[var(--cv-highlight-top)]">
                  {incidentId}
                </span>
              ) : null}
            </div>
            {assessmentTitle ? (
              <h1 className="truncate text-base font-semibold tracking-tight text-[var(--cv-ink-primary)] sm:text-lg">
                {assessmentTitle}
              </h1>
            ) : null}
            {candidateRole ? (
              <p className="text-xs text-[var(--cv-ink-secondary)]">
                Assigned Role:{" "}
                <span className="font-medium text-[var(--cv-ink-primary)]">
                  {candidateRole}
                </span>
              </p>
            ) : null}
          </div>

          {attemptId ? (
            <div
              className="flex flex-wrap items-center gap-2 self-start lg:self-center"
              aria-label="Attempt telemetry"
            >
              <span
                title={attemptId}
                className="max-w-full truncate rounded-[var(--cv-radius-xs)] border border-[var(--cv-border)] bg-[var(--cv-surface-terminal)] px-2.5 py-1 font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums"
              >
                Attempt {attemptId}
              </span>

              {typeof revision === "number" ? (
                <span className="rounded-[var(--cv-radius-xs)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums shadow-[var(--cv-highlight-top)]">
                  Rev {revision}
                </span>
              ) : null}

              {attemptStatus === "submitted" ? (
                <StatusBadge
                  label="Submitted (Read-Only)"
                  tone="amber"
                  icon={<Lock className="h-3 w-3" />}
                />
              ) : attemptStatus === "in_progress" ? (
                <StatusBadge
                  label={isMutating ? "Saving Change" : "In Progress"}
                  tone="neutral"
                  icon={
                    isMutating ? (
                      <RefreshCw className="h-3 w-3 animate-spin text-[var(--cv-accent)]" />
                    ) : (
                      <span className="cv-live-dot inline-block h-2 w-2 rounded-full bg-[var(--cv-pass)]" />
                    )
                  }
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-8 min-[900px]:pb-10">
        {children}
      </main>
    </div>
  );
}
