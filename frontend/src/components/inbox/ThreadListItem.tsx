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
  staggerIndex?: number;
  onSelect: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "ST";
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function avatarToneClasses(urgency: string): string {
  const normalized = urgency.trim().toLowerCase();
  if (normalized === "critical") {
    return "border-[var(--cv-crimson-border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--cv-crimson-ink)_28%,var(--cv-surface-elevated)),var(--cv-surface-muted))] text-[var(--cv-critical-fg)]";
  }
  if (normalized === "high") {
    return "border-[var(--cv-amber-border)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--cv-amber-ink)_25%,var(--cv-surface-elevated)),var(--cv-surface-muted))] text-[var(--cv-amber-ink)]";
  }
  return "border-[color-mix(in_srgb,var(--cv-accent-ink)_40%,transparent)] bg-[linear-gradient(135deg,color-mix(in_srgb,var(--cv-accent-ink)_24%,var(--cv-surface-elevated)),var(--cv-surface-muted))] text-[var(--cv-accent-ink)]";
}

export function ThreadListItem({
  thread,
  isSelected,
  hasUnsavedDraft,
  staggerIndex = 0,
  onSelect,
}: ThreadListItemProps) {
  const { scenario, status, replies } = thread;
  const initials = getInitials(scenario.stakeholder_name);
  const isUnread = status === "unread";

  return (
    <li
      className="cv-stagger-item"
      style={{ "--cv-stagger-idx": Math.min(staggerIndex, 7) } as React.CSSProperties}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? "true" : undefined}
        className={`cv-card-interactive relative w-full p-3.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
          isSelected
            ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_8%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)]"
            : ""
        }`}
      >
        {isSelected ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-2.5 left-0 w-0.5 rounded-r bg-[var(--cv-accent-ink)]"
          />
        ) : null}

        <div className="flex items-start gap-3">
          <div className="relative shrink-0">
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 items-center justify-center rounded-full border font-mono text-xs font-semibold shadow-[var(--cv-shadow-hairline)] ${avatarToneClasses(scenario.urgency)}`}
            >
              {initials}
            </span>
            {isUnread ? (
              <span
                aria-hidden="true"
                className="cv-live-dot absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--cv-surface-paper)] bg-[var(--cv-accent-ink)]"
              />
            ) : null}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--cv-ink-secondary)] ring-1 ring-inset ring-[var(--cv-border)]">
                {scenario.thread_id}
              </span>
              <StatusBadge
                label={`Urgency: ${scenario.urgency}`}
                tone={urgencyBadgeTone(scenario.urgency)}
              />
            </div>

            <p className="truncate text-sm font-medium text-[var(--cv-ink-primary)]">
              {scenario.stakeholder_name}
            </p>
            <p className="truncate text-xs text-[var(--cv-ink-secondary)]">
              {scenario.stakeholder_role}
            </p>
            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--cv-ink-tertiary)]">
              {scenario.subject}
            </p>
            <p className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
              {formatUtcTimestamp(scenario.timestamp_utc)}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--cv-border)] pt-2.5">
          <StatusBadge
            label={THREAD_STATUS_LABELS[status]}
            tone={status === "replied" ? "neutral" : "amber"}
            icon={
              status === "replied" ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Mail className="h-3 w-3" aria-hidden="true" />
              )
            }
          />
          {replies.length > 0 ? (
            <StatusBadge
              label={`${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
              tone="neutral"
              icon={<MessageSquare className="h-3 w-3" aria-hidden="true" />}
            />
          ) : null}
          {hasUnsavedDraft ? (
            <StatusBadge
              label="Unsaved draft"
              tone="amber"
              icon={<FileEdit className="h-3 w-3" aria-hidden="true" />}
            />
          ) : null}
        </div>
      </button>
    </li>
  );
}
