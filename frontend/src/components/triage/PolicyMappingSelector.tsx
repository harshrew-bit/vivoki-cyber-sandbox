import React from "react";
import { Check, Save } from "lucide-react";
import type { LabeledOption, RegulatoryPolicyId } from "@/lib/api/types";
import { TriageSaveStatus } from "./TriageSaveStatus";

export interface PolicyMappingSelectorProps {
  options: LabeledOption<RegulatoryPolicyId>[];
  selectedIds: RegulatoryPolicyId[];
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onToggle: (policyId: RegulatoryPolicyId) => void;
  onSave: () => void;
}

export function PolicyMappingSelector({
  options,
  selectedIds,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onToggle,
  onSave,
}: PolicyMappingSelectorProps) {
  const selectedSet = new Set(selectedIds);
  const locked = isReadOnly || isSaving;

  return (
    <section
      aria-label="Regulatory and policy mapping"
      className="cv-card space-y-4 p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cv-border)] pb-4">
        <div>
          <p className="cv-section-label">Governance &amp; Frameworks</p>
          <h3 className="mt-1 text-sm font-medium text-[var(--cv-ink-primary)]">
            Applicable Regulatory &amp; Internal Policy Mapping
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Select all frameworks and internal policies triggered by verified
            incident scope and obligations.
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

      <div className="grid gap-2.5 sm:grid-cols-2">
        {options.map((option) => {
          const checked = selectedSet.has(option.id);
          return (
            <label
              key={option.id}
              className={`cv-card-interactive group flex cursor-pointer items-start gap-3 p-3.5 text-xs transition-all duration-150 ${
                checked
                  ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_30%,transparent)]"
                  : ""
              } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={locked}
                onChange={() => onToggle(option.id)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-all duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cv-accent-ink)] ${
                  checked
                    ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)] scale-105"
                    : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
                }`}
              >
                {checked ? <Check className="h-3 w-3 stroke-[2.75]" /> : null}
              </span>
              <span className="min-w-0 space-y-1">
                <span className="block font-medium leading-snug text-[var(--cv-ink-primary)]">
                  {option.label}
                </span>
                <span className="inline-block rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)] ring-1 ring-inset ring-[var(--cv-border)]">
                  {option.id}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cv-border)] pt-4">
        <span className="font-mono text-xs text-[var(--cv-ink-tertiary)] tabular-nums">
          {selectedIds.length} policies selected
        </span>
        <button
          type="button"
          disabled={locked || !isDirty}
          onClick={onSave}
          className="cv-btn-primary px-4 py-1.5 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Policy Mapping</span>
        </button>
      </div>
    </section>
  );
}
