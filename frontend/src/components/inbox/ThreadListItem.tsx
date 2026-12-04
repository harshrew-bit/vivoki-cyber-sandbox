import React from "react";
import { CheckCircle2, Mail, MessageSquare, FileEdit } from "lucide-react";
import { StatusBadge } from "@/components/shell/StatusBadge";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";
import {
  THREAD_STATUS_LABELS,
  urgencyBadgeTone,
  type MergedInboxThread,
} from "./inbox-helpers";

export interface ThreadListItemProps {
  thread: MergedInboxThread;
  isSelected: boolean;
  hasUnsavedDraft: boolean;
  onSelect: () => void;
}

export function ThreadListItem({
  thread,
  isSelected,
  hasUnsavedDraft,
  onSelect,
}: ThreadListItemProps) {
  const { scenario, status, replies } = thread;

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? "true" : undefined}
        className={`w-full border-l-2 px-3.5 py-3 text-left ${
          isSelected
            ? "border-l-[var(--cv-accent-ink)] bg-[var(--cv-surface-elevated)]"
            : "border-l-transparent bg-[var(--cv-surface-paper)] hover:bg-[var(--cv-surface-elevated)]/70"
        }`}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-ink-primary)]">
              {scenario.thread_id}
            </span>
            <StatusBadge
              label={`Urgency: ${scenario.urgency}`}
              tone={urgencyBadgeTone(scenario.urgency)}
            />
          </div>

          <p className="text-sm font-medium leading-snug text-[var(--cv-ink-primary)]">
            {scenario.stakeholder_name}
          </p>
          <p className="text-xs text-[var(--cv-ink-secondary)]">
            {scenario.stakeholder_role}
          </p>
          <p className="line-clamp-2 text-xs leading-relaxed text-[var(--cv-ink-muted)]">
            {scenario.subject}
          </p>
          <p className="font-mono text-[11px] text-[var(--cv-ink-muted)] tabular-nums">
            {formatUtcTimestamp(scenario.timestamp_utc)}
          </p>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <StatusBadge
            label={THREAD_STATUS_LABELS[status]}
            tone={status === "replied" ? "neutral" : "amber"}
            icon={
              status === "replied" ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <Mail className="h-3 w-3" />
              )
            }
          />
          {replies.length > 0 ? (
            <StatusBadge
              label={`${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
              tone="neutral"
              icon={<MessageSquare className="h-3 w-3" />}
            />
          ) : null}
          {hasUnsavedDraft ? (
            <StatusBadge
              label="Unsaved draft"
              tone="amber"
              icon={<FileEdit className="h-3 w-3" />}
            />
          ) : null}
        </div>
      </button>
    </li>
  );
}
