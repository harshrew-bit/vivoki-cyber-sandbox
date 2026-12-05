import React from "react";
import { Mail } from "lucide-react";
import type { CandidateInboxThreadSchema } from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";
import { urgencyBadgeTone } from "./inbox-helpers";

export interface StakeholderMessageProps {
  message: CandidateInboxThreadSchema;
}

export function StakeholderMessage({ message }: StakeholderMessageProps) {
  return (
    <section
      aria-label={`Stakeholder inquiry from ${message.stakeholder_name}`}
      className="cv-panel overflow-hidden"
    >
      <div className="space-y-3 border-b border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="cv-section-label inline-flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-[var(--cv-accent-ink)]" aria-hidden="true" />
              <span>Stakeholder Message</span>
            </span>
            <span className="rounded bg-[var(--cv-surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-secondary)] ring-1 ring-inset ring-[var(--cv-border)]">
              {message.thread_id}
            </span>
          </div>
          <StatusBadge
            label={`Urgency: ${message.urgency}`}
            tone={urgencyBadgeTone(message.urgency)}
          />
        </div>

        <h3 className="text-base font-medium leading-snug text-[var(--cv-ink-primary)]">
          {message.subject}
        </h3>

        <dl className="grid gap-x-6 gap-y-1.5 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-3.5 py-2.5 text-xs sm:grid-cols-2">
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-tertiary)]">From:</dt>
            <dd className="font-medium text-[var(--cv-ink-primary)]">
              {message.stakeholder_name}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-tertiary)]">Email:</dt>
            <dd className="font-mono text-[var(--cv-ink-secondary)]">
              {message.stakeholder_email}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-tertiary)]">Role:</dt>
            <dd className="text-[var(--cv-ink-secondary)]">
              {message.stakeholder_role}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-tertiary)]">Organization:</dt>
            <dd className="text-[var(--cv-ink-secondary)]">
              {message.organization}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5 sm:col-span-2">
            <dt className="text-[var(--cv-ink-tertiary)]">Received (UTC):</dt>
            <dd className="font-mono text-[var(--cv-ink-secondary)] tabular-nums">
              {formatUtcTimestamp(message.timestamp_utc)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="p-4 sm:p-5">
        <div className="border-l-2 border-[var(--cv-border-strong)] pl-4 whitespace-pre-wrap text-sm leading-relaxed text-[var(--cv-ink-primary)]">
          {message.message_body}
        </div>
      </div>
    </section>
  );
}
