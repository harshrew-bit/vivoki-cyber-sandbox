import React from "react";
import { Save } from "lucide-react";
import type { FindingId } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface FindingNotesEditorProps {
  findingId: FindingId;
  notes: string;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChangeNotes: (next: string) => void;
  onSaveDecision: () => void;
}

export function FindingNotesEditor({
  findingId,
  notes,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChangeNotes,
  onSaveDecision,
}: FindingNotesEditorProps) {
  const inputId = `triage-notes-${findingId}`;

  return (
    <div className="space-y-3 border-t border-[var(--cv-border)] pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]"
        >
          Analyst Triage Rationale ({findingId})
        </label>
        <div className="text-xs">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">
              Read-only (submitted)
            </span>
          ) : isSaving ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">
              Saving decision...
            </span>
          ) : isDirty ? (
            <span className="font-medium text-[var(--cv-amber-ink)]">
              Unsaved edits
            </span>
          ) : lastSavedAt ? (
            <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : (
            <span className="text-[var(--cv-ink-muted)]">Not yet saved</span>
          )}
        </div>
      </div>

      <textarea
        id={inputId}
        rows={4}
        value={notes}
        disabled={isReadOnly || isSaving}
        onChange={(event) => onChangeNotes(event.target.value)}
        placeholder="Explain your classification and severity rationale citing specific evidence artifacts..."
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-2 text-sm text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-muted)] disabled:cursor-not-allowed disabled:bg-[var(--cv-surface-muted)] disabled:opacity-75"
      />

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError} Your unsaved edits remain preserved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--cv-ink-secondary)]">
          Saves classification, severity, and notes atomically to{" "}
          <span className="font-mono">{findingId}</span>.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSaveDecision}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-2 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : `Save Triage Decision (${findingId})`}</span>
        </button>
      </div>
    </div>
  );
}
