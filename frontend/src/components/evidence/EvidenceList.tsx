import React from "react";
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
        className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 text-sm"
      >
        <p className="font-medium text-[var(--cv-ink-primary)]">
          No evidence artifacts match the selected filter.
        </p>
        <p className="mt-1 text-xs text-[var(--cv-ink-secondary)]">
          Filter &ldquo;{activeFilter.replace("_", " ")}&rdquo; currently has 0 items
          in the hydrated workspace state.
        </p>
        <button
          type="button"
          onClick={onResetFilter}
          className="mt-3 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]"
        >
          Show All Evidence
        </button>
      </div>
    );
  }

  return (
    <ul
      aria-label="Evidence artifacts"
      className="divide-y divide-[var(--cv-border)] overflow-hidden rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] shadow-[var(--cv-shadow-hairline)]"
    >
      {items.map((item) => (
        <EvidenceListItem
          key={item.id}
          item={item}
          evidenceState={resolveEvidenceState(item.id, hydratedMap)}
          isSelected={selectedEvidenceId === item.id}
          hasUnsavedNote={unsavedNoteDrafts[item.id] !== undefined}
          onSelect={() => onSelectEvidence(item.id)}
        />
      ))}
    </ul>
  );
}
