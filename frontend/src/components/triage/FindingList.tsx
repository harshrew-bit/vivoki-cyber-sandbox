import React from "react";
import { CheckCircle2, CircleDashed, FileText } from "lucide-react";
import type {
  CandidateTriageFindingSchema,
  FindingId,
  FindingSeverity,
  HydratedTriageDecisionSchema,
} from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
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

function severityChipClasses(severity: FindingSeverity | null): string {
  switch (severity) {
    case "Critical":
      return "border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] text-[var(--cv-critical-fg)]";
    case "High":
      return "border-[color-mix(in_srgb,var(--cv-crimson-ink)_45%,var(--cv-amber-ink)_55%)] bg-[color-mix(in_srgb,var(--cv-crimson-ink)_10%,var(--cv-amber-bg))] text-[color-mix(in_srgb,var(--cv-critical-fg)_40%,var(--cv-amber-ink)_60%)]";
    case "Medium":
      return "border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] text-[var(--cv-amber-ink)]";
    case "Low":
      return "border-[color-mix(in_srgb,var(--cv-accent-ink)_40%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_12%,transparent)] text-[var(--cv-accent-ink)]";
    case "Informational":
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] text-[var(--cv-ink-secondary)]";
    default:
      return "border-[var(--cv-border)] bg-[var(--cv-surface-muted)] text-[var(--cv-ink-tertiary)]";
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
    <ul aria-label="Triage findings" className="space-y-2.5">
      {findings.map((finding, index) => {
        const decision = resolveTriageDecision(finding.id, hydratedMap);
        const isSelected = selectedFindingId === finding.id;
        const complete = isFindingComplete(decision);
        const isDirty = dirtyFindingIds.has(finding.id);
        const hasNotes = Boolean(decision.notes && decision.notes.trim().length > 0);

        return (
          <li
            key={finding.id}
            className="cv-stagger-item"
            style={{ "--cv-stagger-idx": Math.min(index, 7) } as React.CSSProperties}
          >
            <button
              type="button"
              onClick={() => onSelectFinding(finding.id)}
              aria-current={isSelected ? "true" : undefined}
              className={`cv-card-interactive relative w-full p-3.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
                isSelected
                  ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_8%,var(--cv-surface-elevated))] ring-1 ring-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)]"
                  : ""
              }`}
            >
              {isSelected ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2.5 left-0 w-0.5 rounded-r bg-[var(--cv-accent-ink)]"
                />
              ) : null}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border)] tabular-nums">
                    {finding.id}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                    {complete ? (
                      <>
                        <CheckCircle2
                          className="h-3 w-3 text-[var(--cv-accent-ink)]"
                          aria-hidden="true"
                        />
                        <span className="text-[var(--cv-ink-secondary)]">Classified</span>
                      </>
                    ) : (
                      <>
                        <CircleDashed
                          className="h-3 w-3 text-[var(--cv-ink-tertiary)]"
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

                <p className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                  Evidence refs: {finding.related_evidence.join(", ")}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--cv-border)] pt-2.5">
                <StatusBadge
                  label={decision.classification ?? "Unclassified"}
                  tone="neutral"
                />
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium ${severityChipClasses(decision.severity)}`}
                >
                  {decision.severity ?? "Unset Severity"}
                </span>
                {isDirty ? (
                  <StatusBadge label="Unsaved edits" tone="amber" />
                ) : hasNotes ? (
                  <StatusBadge
                    label="Rationale saved"
                    tone="neutral"
                    icon={<FileText className="h-3 w-3" aria-hidden="true" />}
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
