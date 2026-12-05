import React from "react";
import { Save } from "lucide-react";
import type { FindingId } from "@/lib/api/types";
import { TriageSaveStatus } from "./TriageSaveStatus";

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
    <div className="cv-panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="cv-section-label">
          Analyst Triage Rationale ({findingId})
        </label>
        <div className="text-xs">
          <TriageSaveStatus
            isReadOnly={isReadOnly}
            isSaving={isSaving}
            isDirty={isDirty}
            lastSavedAt={lastSavedAt}
            savingLabel="Saving decision..."
            readOnlyLabel="Read-only (submitted)"
            emptyLabel="Not yet saved"
          />
        </div>
      </div>

      <textarea
        id={inputId}
        rows={4}
        value={notes}
        disabled={isReadOnly || isSaving}
        onChange={(event) => onChangeNotes(event.target.value)}
        placeholder="Explain your classification and severity rationale citing specific evidence artifacts..."
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-tertiary)] transition-colors focus:border-[var(--cv-accent-ink)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-70"
      />

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError} Your unsaved edits remain preserved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <p className="text-xs text-[var(--cv-ink-tertiary)]">
          Saves classification, severity, and notes atomically to{" "}
          <span className="font-mono text-[var(--cv-ink-secondary)]">{findingId}</span>.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSaveDecision}
          className="cv-btn-primary px-3.5 py-2 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : `Save Triage Decision (${findingId})`}</span>
        </button>
      </div>
    </div>
  );
}
