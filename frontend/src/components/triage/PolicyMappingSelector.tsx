import React from "react";
import { Save } from "lucide-react";
import type { LabeledOption, RegulatoryPolicyId } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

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

  return (
    <section
      aria-label="Regulatory and policy mapping"
      className="space-y-3 border-b border-[var(--cv-border)] pb-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-[var(--cv-ink-primary)]">
            Applicable Regulatory &amp; Internal Policy Mapping
          </h3>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Select all frameworks and internal policies triggered by verified
            incident scope and obligations.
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

      <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
        {options.map((option) => {
          const checked = selectedSet.has(option.id);
          return (
            <label
              key={option.id}
              className={`flex cursor-pointer items-start gap-3 px-3.5 py-2.5 text-xs ${
                isReadOnly || isSaving
                  ? "cursor-not-allowed opacity-70"
                  : "hover:bg-[var(--cv-surface-paper)]"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={isReadOnly || isSaving}
                onChange={() => onToggle(option.id)}
                className="mt-0.5 accent-[var(--cv-accent-ink)]"
              />
              <span className="space-y-0.5">
                <span className="block font-medium text-[var(--cv-ink-primary)]">
                  {option.label}
                </span>
                <span className="block font-mono text-[11px] text-[var(--cv-ink-muted)]">
                  {option.id}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError}
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-xs text-[var(--cv-ink-muted)] tabular-nums">
          {selectedIds.length} policies selected
        </span>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSave}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Policy Mapping</span>
        </button>
      </div>
    </section>
  );
}
