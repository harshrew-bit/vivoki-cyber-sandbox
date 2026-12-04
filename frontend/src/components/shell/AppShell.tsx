import React from "react";
import Link from "next/link";
import { Lock, Clock, FileCheck2 } from "lucide-react";
import type { AttemptStatus } from "@/lib/api/types";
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
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-muted)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/"
                className="text-sm font-semibold tracking-tight text-[var(--cv-ink-primary)] hover:opacity-80"
              >
                CloudVault
              </Link>
              <span className="text-[var(--cv-border-strong)]" aria-hidden="true">
                /
              </span>
              <span className="text-xs font-medium text-[var(--cv-ink-secondary)]">
                Incident Investigation &amp; Compliance Sandbox
              </span>
              {incidentId ? (
                <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2 py-0.5 font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                  {incidentId}
                </span>
              ) : null}
            </div>
            {assessmentTitle ? (
              <h1 className="text-lg font-medium tracking-tight text-[var(--cv-ink-primary)]">
                {assessmentTitle}
              </h1>
            ) : null}
            {candidateRole ? (
              <p className="text-xs text-[var(--cv-ink-secondary)]">
                Assigned Role: <span className="font-medium text-[var(--cv-ink-primary)]">{candidateRole}</span>
              </p>
            ) : null}
          </div>

          {attemptId ? (
            <div
              className="flex flex-wrap items-center gap-2.5 self-start lg:self-center"
              aria-label="Attempt telemetry"
            >
              <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-1 font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums">
                Attempt {attemptId}
              </span>

              {typeof revision === "number" ? (
                <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-1 font-mono text-xs text-[var(--cv-ink-primary)] tabular-nums">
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
                      <Clock className="h-3 w-3" />
                    ) : (
                      <FileCheck2 className="h-3 w-3" />
                    )
                  }
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
