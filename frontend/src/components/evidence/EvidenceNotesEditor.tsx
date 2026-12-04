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
      className="space-y-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]"
        >
          Analyst Investigation Notes ({evidenceId})
        </label>
        <div className="text-xs text-[var(--cv-ink-secondary)]">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">
              Read-only (submitted)
            </span>
          ) : isSaving ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">
              Saving notes...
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
            <span className="text-[var(--cv-ink-muted)]">No saved notes</span>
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
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-2 text-sm text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-muted)] disabled:cursor-not-allowed disabled:bg-[var(--cv-surface-muted)] disabled:opacity-75"
      />

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError} Unsaved draft text has been preserved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--cv-ink-muted)]">
          Notes persist explicitly via the revision-checked workspace queue.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canClear}
            onClick={onClearNotes}
            className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--cv-ink-secondary)] hover:bg-[var(--cv-surface-subtle)] hover:text-[var(--cv-ink-primary)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Note</span>
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={onSaveNotes}
            className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Notes</span>
          </button>
        </div>
      </div>
    </section>
  );
}
