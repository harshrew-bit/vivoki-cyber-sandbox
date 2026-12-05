import React from "react";
import { Save, Trash2 } from "lucide-react";
import type { EvidenceId } from "@/lib/api/types";
import { formatUtcTimestamp } from "./evidence-helpers";

export interface EvidenceNotesEditorProps {
  evidenceId: EvidenceId;
  persistedNotes: string | null;
  draftNotes: string;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChangeDraft: (nextText: string) => void;
  onSaveNotes: () => void;
  onClearNotes: () => void;
}

export function EvidenceNotesEditor({
  evidenceId,
  persistedNotes,
  draftNotes,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChangeDraft,
  onSaveNotes,
  onClearNotes,
}: EvidenceNotesEditorProps) {
  const hasPersisted = Boolean(persistedNotes && persistedNotes.length > 0);
  const canClear = !isReadOnly && !isSaving && (draftNotes.length > 0 || hasPersisted);
  const canSave = !isReadOnly && !isSaving && isDirty;
  const inputId = `evidence-notes-${evidenceId}`;

  return (
    <section
      aria-label={`Analyst notes for ${evidenceId}`}
      className="cv-panel space-y-3 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="cv-section-label"
        >
          Analyst Investigation Notes ({evidenceId})
        </label>
        <div className="text-xs text-[var(--cv-ink-secondary)]">
          {isReadOnly ? (
            <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
              Read-only (submitted)
            </span>
          ) : isSaving ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,transparent)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-accent-ink)]">
              <span className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]" aria-hidden="true" />
              Saving notes...
            </span>
          ) : isDirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cv-amber-ink)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--cv-amber-ink)]" aria-hidden="true" />
              Unsaved edits
            </span>
          ) : lastSavedAt ? (
            <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : (
            <span className="text-[11px] text-[var(--cv-ink-tertiary)]">No saved notes</span>
          )}
        </div>
      </div>

      <textarea
        id={inputId}
        rows={4}
        value={draftNotes}
        disabled={isReadOnly || isSaving}
        onChange={(event) => onChangeDraft(event.target.value)}
        placeholder="Document verified observations, correlated timestamps, or open questions for this artifact..."
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-tertiary)] transition-colors focus:border-[var(--cv-accent-ink)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-70"
      />

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-crimson-ink)]"
        >
          Save failed: {saveError} Unsaved draft text has been preserved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <p className="text-xs text-[var(--cv-ink-tertiary)]">
          Notes persist explicitly via the revision-checked workspace queue.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canClear}
            onClick={onClearNotes}
            className="cv-btn-secondary px-3 py-1.5 text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Note</span>
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={onSaveNotes}
            className="cv-btn-primary px-3.5 py-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Notes</span>
          </button>
        </div>
      </div>
    </section>
  );
}
