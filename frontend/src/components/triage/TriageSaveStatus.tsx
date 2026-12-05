import React from "react";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface TriageSaveStatusProps {
  isReadOnly: boolean;
  isSaving: boolean;
  isDirty: boolean;
  lastSavedAt: string | null;
  savingLabel?: string;
  readOnlyLabel?: string;
  emptyLabel?: string | null;
}

export function TriageSaveStatus({
  isReadOnly,
  isSaving,
  isDirty,
  lastSavedAt,
  savingLabel = "Saving...",
  readOnlyLabel = "Read-only",
  emptyLabel = null,
}: TriageSaveStatusProps) {
  if (isReadOnly) {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
        {readOnlyLabel}
      </span>
    );
  }
  if (isSaving) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,transparent)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-accent-ink)]">
        <span
          className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]"
          aria-hidden="true"
        />
        {savingLabel}
      </span>
    );
  }
  if (isDirty) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cv-amber-ink)]">
        <span
          className="h-1.5 w-1.5 rounded-full bg-[var(--cv-amber-ink)]"
          aria-hidden="true"
        />
        Unsaved edits
      </span>
    );
  }
  if (lastSavedAt) {
    return (
      <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
        Saved · {formatUtcTimestamp(lastSavedAt)}
      </span>
    );
  }
  if (emptyLabel) {
    return (
      <span className="text-[11px] text-[var(--cv-ink-tertiary)]">
        {emptyLabel}
      </span>
    );
  }
  return null;
}
