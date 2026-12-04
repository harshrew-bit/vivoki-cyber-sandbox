import React from "react";
import { CheckCircle2, CircleDashed, FileText } from "lucide-react";
import type {
  CandidateTriageFindingSchema,
  FindingId,
  HydratedTriageDecisionSchema,
} from "@/lib/api/types";
import { StatusBadge, type BadgeTone } from "@/components/shell/StatusBadge";
import {
  isFindingComplete,
  resolveTriageDecision,
} from "./triage-helpers";

export interface FindingListProps {
  findings: CandidateTriageFindingSchema[];
  hydratedMap: Map<FindingId, HydratedTriageDecisionSchema>;
  selectedFindingId: FindingId;
  dirtyFindingIds: ReadonlySet<FindingId>;
  onSelectFinding: (findingId: FindingId) => void;
}

function severityTone(severity: HydratedTriageDecisionSchema["severity"]): BadgeTone {
  switch (severity) {
    case "Critical":
    case "High":
      return "crimson";
    case "Medium":
      return "amber";
    default:
      return "neutral";
  }
}

export function FindingList({
  findings,
  hydratedMap,
  selectedFindingId,
  dirtyFindingIds,
  onSelectFinding,
}: FindingListProps) {
  return (
    <ul
      aria-label="Triage findings"
      className="divide-y divide-[var(--cv-border)] overflow-hidden rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] shadow-[var(--cv-shadow-hairline)]"
    >
      {findings.map((finding) => {
        const decision = resolveTriageDecision(finding.id, hydratedMap);
        const isSelected = selectedFindingId === finding.id;
        const complete = isFindingComplete(decision);
        const isDirty = dirtyFindingIds.has(finding.id);
        const hasNotes = Boolean(decision.notes && decision.notes.trim().length > 0);

        return (
          <li key={finding.id}>
            <button
              type="button"
              onClick={() => onSelectFinding(finding.id)}
              aria-current={isSelected ? "true" : undefined}
              className={`w-full border-l-2 px-3.5 py-3 text-left ${
                isSelected
                  ? "border-l-[var(--cv-accent-ink)] bg-[var(--cv-surface-elevated)]"
                  : "border-l-transparent bg-[var(--cv-surface-paper)] hover:bg-[var(--cv-surface-elevated)]/70"
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums">
                    {finding.id}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cv-ink-secondary)]">
                    {complete ? (
                      <>
                        <CheckCircle2
                          className="h-3 w-3 text-[var(--cv-ink-primary)]"
                          aria-hidden="true"
                        />
                        <span>Classified</span>
                      </>
                    ) : (
                      <>
                        <CircleDashed
                          className="h-3 w-3 text-[var(--cv-ink-muted)]"
                          aria-hidden="true"
                        />
                        <span>Needs Triage</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="text-sm font-medium leading-snug text-[var(--cv-ink-primary)]">
                  {finding.title}
                </p>
                <p className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
                  Evidence refs: {finding.related_evidence.join(", ")}
                </p>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <StatusBadge
                  label={decision.classification ?? "Unclassified"}
                  tone="neutral"
                />
                <StatusBadge
                  label={decision.severity ?? "Unset Severity"}
                  tone={severityTone(decision.severity)}
                />
                {isDirty ? (
                  <StatusBadge label="Unsaved edits" tone="amber" />
                ) : hasNotes ? (
                  <StatusBadge
                    label="Rationale saved"
                    tone="neutral"
                    icon={<FileText className="h-3 w-3" />}
                  />
                ) : null}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
