import React from "react";
import { Save } from "lucide-react";
import { TriageSaveStatus } from "./TriageSaveStatus";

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
    <div className="cv-card space-y-3.5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="containment-rationale-input"
          className="cv-section-label"
        >
          Containment Sequence &amp; Trade-Off Rationale
        </label>
        <div className="text-xs">
          <TriageSaveStatus
            isReadOnly={isReadOnly}
            isSaving={isSaving}
            isDirty={isDirty}
            lastSavedAt={lastSavedAt}
          />
        </div>
      </div>

      <textarea
        id="containment-rationale-input"
        rows={4}
        value={rationale}
        disabled={isReadOnly || isSaving}
        onChange={(event) => onChangeRationale(event.target.value)}
        placeholder="Explain the reasoning behind your priority order and operational/forensic trade-offs..."
        className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-tertiary)] transition-colors focus:border-[var(--cv-accent-ink)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-70"
      />

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex justify-end border-t border-[var(--cv-border)] pt-4">
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSaveOrderAndRationale}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Order &amp; Rationale</span>
        </button>
      </div>
    </div>
  );
}
