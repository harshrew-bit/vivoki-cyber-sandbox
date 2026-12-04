import React from "react";
import type { EvidenceFilterMode } from "./evidence-helpers";

export interface EvidenceFiltersProps {
  activeFilter: EvidenceFilterMode;
  counts: Record<EvidenceFilterMode, number>;
  onSelectFilter: (filter: EvidenceFilterMode) => void;
}

const FILTER_OPTIONS: Array<{ id: EvidenceFilterMode; label: string }> = [
  { id: "all", label: "All Evidence" },
  { id: "unopened", label: "Not Yet Opened" },
  { id: "flagged_critical", label: "Flagged Critical" },
  { id: "marked_noise", label: "Marked Noise" },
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
      className="flex flex-wrap gap-1.5"
    >
      {FILTER_OPTIONS.map((option) => {
        const isActive = activeFilter === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectFilter(option.id)}
            className={`inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] border px-2.5 py-1.5 text-xs font-medium ${
              isActive
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-paper)] text-[var(--cv-ink-secondary)] hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            <span>{option.label}</span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isActive ? "text-[var(--cv-ink-inverse)]/80" : "text-[var(--cv-ink-muted)]"
              }`}
            >
              {counts[option.id]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
