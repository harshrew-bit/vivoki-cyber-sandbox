import React from "react";
import { Save } from "lucide-react";
import type { DataSensitivityTier } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface DataSensitivitySelectorProps {
  options: DataSensitivityTier[];
  value: DataSensitivityTier | null;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onChange: (next: DataSensitivityTier | null) => void;
  onSave: () => void;
}

export function DataSensitivitySelector({
  options,
  value,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onChange,
  onSave,
}: DataSensitivitySelectorProps) {
  return (
    <section
      aria-label="Data sensitivity classification"
      className="space-y-3 border-b border-[var(--cv-border)] pb-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
            Incident Data Sensitivity Tier
          </h3>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Classify the highest sensitivity tier of exposed or impacted data based
            on verified telemetry.
          </p>
        </div>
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

      <fieldset className="space-y-2">
        <legend className="sr-only">Select data sensitivity tier</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {options.map((tier) => {
            const checked = value === tier;
            return (
              <label
                key={tier}
                className={`flex cursor-pointer items-center gap-2.5 rounded-[var(--cv-radius-sm)] border px-3 py-2 text-xs ${
                  checked
                    ? "border-[var(--cv-accent-ink)] bg-[var(--cv-surface-elevated)] font-medium text-[var(--cv-ink-primary)]"
                    : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-secondary)] hover:border-[var(--cv-border-strong)]"
                } ${isReadOnly || isSaving ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <input
                  type="radio"
                  name="data-sensitivity-tier"
                  value={tier}
                  checked={checked}
                  disabled={isReadOnly || isSaving}
                  onChange={() => onChange(tier)}
                  className="accent-[var(--cv-accent-ink)]"
                />
                <span>{tier}</span>
              </label>
            );
          })}
          <label
            className={`flex cursor-pointer items-center gap-2.5 rounded-[var(--cv-radius-sm)] border px-3 py-2 text-xs ${
              value === null
                ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] font-medium text-[var(--cv-ink-primary)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-muted)] hover:border-[var(--cv-border-strong)]"
            } ${isReadOnly || isSaving ? "cursor-not-allowed opacity-60" : ""}`}
          >
            <input
              type="radio"
              name="data-sensitivity-tier"
              value=""
              checked={value === null}
              disabled={isReadOnly || isSaving}
              onChange={() => onChange(null)}
              className="accent-[var(--cv-accent-ink)]"
            />
            <span>Not selected</span>
          </label>
        </div>
      </fieldset>

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSave}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Sensitivity</span>
        </button>
      </div>
    </section>
  );
}
