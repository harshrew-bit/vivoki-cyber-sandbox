import React from "react";
import { FilterX } from "lucide-react";
import type {
  CandidateEvidenceItemSchema,
  EvidenceId,
  HydratedEvidenceItemSchema,
} from "@/lib/api/types";
import {
  resolveEvidenceState,
  type EvidenceFilterMode,
} from "./evidence-helpers";
import { EvidenceListItem } from "./EvidenceListItem";

export interface EvidenceListProps {
  items: CandidateEvidenceItemSchema[];
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>;
  selectedEvidenceId: EvidenceId | null;
  unsavedNoteDrafts: Partial<Record<EvidenceId, string>>;
  activeFilter: EvidenceFilterMode;
  onSelectEvidence: (evidenceId: EvidenceId) => void;
  onResetFilter: () => void;
}

export function EvidenceList({
  items,
  hydratedMap,
  selectedEvidenceId,
  unsavedNoteDrafts,
  activeFilter,
  onSelectEvidence,
  onResetFilter,
}: EvidenceListProps) {
  if (items.length === 0) {
    return (
      <div
        role="status"
        className="cv-card flex flex-col items-center justify-center px-5 py-10 text-center"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]">
          <FilterX className="h-4 w-4 text-[var(--cv-ink-tertiary)]" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-medium text-[var(--cv-ink-primary)]">
          No evidence artifacts match the selected filter.
        </p>
        <p className="mt-1 text-xs text-[var(--cv-ink-secondary)]">
          Active filter: {activeFilter.replace(/_/g, " ")}
        </p>
        <button
          type="button"
          onClick={onResetFilter}
          className="cv-btn-secondary mt-4 px-3.5 py-1.5 text-xs"
        >
          Show All Evidence
        </button>
      </div>
    );
  }

  return (
    <ul
      aria-label="Evidence artifacts"
      className="space-y-2.5 lg:max-h-[calc(100vh-14.5rem)] lg:overflow-y-auto lg:pr-1"
    >
      {items.map((item, index) => {
        const evidenceState = resolveEvidenceState(item.id, hydratedMap);
        const hasUnsavedNote = unsavedNoteDrafts[item.id] !== undefined;
        return (
          <li
            key={item.id}
            className="cv-stagger-item"
            style={{ "--cv-stagger-idx": Math.min(index, 7) } as React.CSSProperties}
          >
            <EvidenceListItem
              item={item}
              evidenceState={evidenceState}
              isSelected={item.id === selectedEvidenceId}
              hasUnsavedNote={hasUnsavedNote}
              onSelect={() => onSelectEvidence(item.id)}
            />
          </li>
        );
      })}
    </ul>
  );
}
