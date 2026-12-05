import React from "react";
import type { EvidenceFilterMode } from "./evidence-helpers";

export interface EvidenceFiltersProps {
  activeFilter: EvidenceFilterMode;
  counts: Record<EvidenceFilterMode, number>;
  onSelectFilter: (filter: EvidenceFilterMode) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{
  mode: EvidenceFilterMode;
  label: string;
  dotClass?: string;
}> = [
  { mode: "all", label: "All Evidence" },
  {
    mode: "unopened",
    label: "Not Yet Opened",
    dotClass: "bg-[var(--cv-accent-ink)]",
  },
  {
    mode: "flagged_critical",
    label: "Flagged Critical",
    dotClass: "bg-[var(--cv-crimson-ink)]",
  },
  {
    mode: "marked_noise",
    label: "Marked Noise",
    dotClass: "bg-[var(--cv-amber-ink)]",
  },
];

export function EvidenceFilters({
  activeFilter,
  counts,
  onSelectFilter,
}: EvidenceFiltersProps) {
  return (
    <div
      role="group"
      aria-label="Filter evidence catalogue"
      className="flex flex-wrap items-center gap-2"
    >
      {FILTER_OPTIONS.map((option) => {
        const isActive = activeFilter === option.mode;
        const count = counts[option.mode];
        return (
          <button
            key={option.mode}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectFilter(option.mode)}
            className={`group inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
              isActive
                ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_14%,var(--cv-surface-elevated))] text-[var(--cv-ink-primary)] shadow-[var(--cv-shadow-hairline)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-secondary)] hover:-translate-y-px hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            {option.dotClass ? (
              <span
                className={`h-1.5 w-1.5 rounded-full ${option.dotClass}`}
                aria-hidden="true"
              />
            ) : null}
            <span>{option.label}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                isActive
                  ? "bg-[color-mix(in_srgb,var(--cv-accent-ink)_22%,var(--cv-surface-muted))] text-[var(--cv-accent-ink)]"
                  : "bg-[var(--cv-surface-muted)] text-[var(--cv-ink-tertiary)] group-hover:text-[var(--cv-ink-secondary)]"
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
