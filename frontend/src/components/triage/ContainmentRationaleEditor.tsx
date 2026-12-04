import React from "react";
import { Save } from "lucide-react";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface ContainmentRationaleEditorProps {
  rationale: string;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChangeRationale: (next: string) => void;
  onSaveOrderAndRationale: () => void;
}

export function ContainmentRationaleEditor({
  rationale,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChangeRationale,
  onSaveOrderAndRationale,
}: ContainmentRationaleEditorProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="containment-rationale-input"
          className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]"
        >
          Containment Sequence &amp; Trade-Off Rationale
        </label>
        <div className="text-xs">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">Read-only</span>
          ) : isSaving ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">Saving...</span>
          ) : isDirty ? (
            <span className="font-medium text-[var(--cv-amber-ink)]">
              Unsaved edits
            </span>
          ) : lastSavedAt ? (
            <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : null}
        </div>
      </div>

      <textarea
        id="containment-rationale-input"
        rows={4}
        value={rationale}
        disabled={isReadOnly || isSaving}
        onChange={(event) => onChangeRationale(event.target.value)}
        placeholder="Explain the reasoning behind your priority order and operational/forensic trade-offs..."
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-2 text-sm text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-muted)] disabled:cursor-not-allowed disabled:bg-[var(--cv-surface-muted)] disabled:opacity-75"
      />

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSaveOrderAndRationale}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Order &amp; Rationale</span>
        </button>
      </div>
    </div>
  );
}
