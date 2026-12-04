import React from "react";
import type { FindingClassification } from "@/lib/api/types";

export interface FindingClassificationControlProps {
  options: FindingClassification[];
  value: FindingClassification | null;
  disabled: boolean;
  onChange: (next: FindingClassification | null) => void;
}

export function FindingClassificationControl({
  options,
  value,
  disabled,
  onChange,
}: FindingClassificationControlProps) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
        Finding Classification
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const selected = value === option;
          return (
            <button
              key={option}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onChange(option)}
              className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                selected
                  ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] font-medium text-[var(--cv-ink-inverse)]"
                  : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:bg-[var(--cv-surface-paper)] hover:text-[var(--cv-ink-primary)]"
              }`}
            >
              {option}
            </button>
          );
        })}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={value === null}
          onClick={() => onChange(null)}
          className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
            value === null
              ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] font-medium text-[var(--cv-ink-primary)]"
              : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink-primary)]"
          }`}
        >
          Unset
        </button>
      </div>
    </fieldset>
  );
}
