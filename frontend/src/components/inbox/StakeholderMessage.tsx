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
      className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4 sm:p-5"
    >
      <div className="space-y-2 border-b border-[var(--cv-border)] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Stakeholder Message</span>
            </span>
            <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-secondary)]">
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

        <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-muted)]">From:</dt>
            <dd className="font-medium text-[var(--cv-ink-primary)]">
              {message.stakeholder_name}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-muted)]">Email:</dt>
            <dd className="font-mono text-[var(--cv-ink-secondary)]">
              {message.stakeholder_email}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-muted)]">Role:</dt>
            <dd className="text-[var(--cv-ink-secondary)]">
              {message.stakeholder_role}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <dt className="text-[var(--cv-ink-muted)]">Organization:</dt>
            <dd className="text-[var(--cv-ink-secondary)]">
              {message.organization}
            </dd>
          </div>
          <div className="flex flex-wrap gap-1.5 sm:col-span-2">
            <dt className="text-[var(--cv-ink-muted)]">Received (UTC):</dt>
            <dd className="font-mono text-[var(--cv-ink-secondary)] tabular-nums">
              {formatUtcTimestamp(message.timestamp_utc)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--cv-ink-primary)]">
        {message.message_body}
      </div>
    </section>
  );
}
