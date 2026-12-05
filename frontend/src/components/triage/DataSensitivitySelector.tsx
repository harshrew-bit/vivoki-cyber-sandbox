import React from "react";
import { Check, Save } from "lucide-react";
import type { DataSensitivityTier } from "@/lib/api/types";
import { TriageSaveStatus } from "./TriageSaveStatus";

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
  const locked = isReadOnly || isSaving;

  return (
    <section
      aria-label="Data sensitivity classification"
      className="cv-card space-y-4 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cv-border)] pb-4">
        <div>
          <p className="cv-section-label">Classification</p>
          <h3 className="mt-1 text-sm font-medium text-[var(--cv-ink-primary)]">
            Incident Data Sensitivity Tier
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Classify the highest sensitivity tier of exposed or impacted data based
            on verified telemetry.
          </p>
        </div>
        <div className="text-xs">
          <TriageSaveStatus
            isReadOnly={isReadOnly}
            isSaving={isSaving}
            isDirty={isDirty}
            lastSavedAt={lastSavedAt}
          />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="sr-only">Select data sensitivity tier</legend>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {options.map((tier) => {
            const checked = value === tier;
            return (
              <label
                key={tier}
                className={`cv-card-interactive group relative flex cursor-pointer items-center gap-3 px-3.5 py-3 text-xs transition-all duration-150 ${
                  checked
                    ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,var(--cv-surface-elevated))] font-medium text-[var(--cv-ink-primary)] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)]"
                    : "text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
                } ${locked ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <input
                  type="radio"
                  name="data-sensitivity-tier"
                  value={tier}
                  checked={checked}
                  disabled={locked}
                  onChange={() => onChange(tier)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[var(--cv-surface-paper)] ${
                    checked
                      ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                      : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
                  }`}
                >
                  {checked ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                </span>
                <span>{tier}</span>
              </label>
            );
          })}

          <label
            className={`cv-card-interactive group relative flex cursor-pointer items-center gap-3 px-3.5 py-3 text-xs transition-all duration-150 ${
              value === null
                ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] font-medium text-[var(--cv-ink-primary)]"
                : "text-[var(--cv-ink-tertiary)] hover:text-[var(--cv-ink-primary)]"
            } ${locked ? "cursor-not-allowed opacity-60" : ""}`}
          >
            <input
              type="radio"
              name="data-sensitivity-tier"
              value=""
              checked={value === null}
              disabled={locked}
              onChange={() => onChange(null)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] ${
                value === null
                  ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-primary)]"
                  : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
              }`}
            >
              {value === null ? (
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--cv-ink-secondary)]" />
              ) : null}
            </span>
            <span>Not selected</span>
          </label>
        </div>
      </fieldset>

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
          disabled={locked || !isDirty}
          onClick={onSave}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Sensitivity</span>
        </button>
      </div>
    </section>
  );
}
