import React from "react";
import { ArrowRight, Clock, Eye } from "lucide-react";
import type {
  CandidateEvidenceItemSchema,
  EvidenceId,
  HydratedEvidenceItemSchema,
} from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
import {
  FLAG_DISPLAY_LABELS,
  formatUtcTimestamp,
  resolveEvidenceState,
  sortEvidenceChronologically,
} from "./evidence-helpers";

export interface InvestigationTimelineProps {
  evidence: CandidateEvidenceItemSchema[];
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>;
  selectedEvidenceId: EvidenceId | null;
  onInspectEvidence: (evidenceId: EvidenceId) => void;
}

export function InvestigationTimeline({
  evidence,
  hydratedMap,
  selectedEvidenceId,
  onInspectEvidence,
}: InvestigationTimelineProps) {
  const chronological = sortEvidenceChronologically(evidence);

  return (
    <section
      aria-label="Chronological evidence timeline"
      className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <div className="space-y-1 border-b border-[var(--cv-border)] pb-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--cv-ink-muted)]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>All scenario artifact timestamps shown strictly in UTC</span>
        </div>
        <h2 className="text-base font-medium text-[var(--cv-ink-primary)]">
          Scenario Artifact Chronology
        </h2>
        <p className="text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
          Ordered by each artifact&apos;s recorded scenario timestamp (UTC). Analyst
          review timestamps are tracked separately from incident event times.
        </p>
      </div>

      <ol className="space-y-2.5">
        {chronological.map((item) => {
          const state = resolveEvidenceState(item.id, hydratedMap);
          const isSelected = selectedEvidenceId === item.id;
          return (
            <li
              key={item.id}
              className={`rounded-[var(--cv-radius-sm)] border px-4 py-3 ${
                isSelected
                  ? "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]"
                  : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]/60"
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--cv-ink-primary)] tabular-nums">
                      {item.id}
                    </span>
                    <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2 py-0.5 font-mono text-xs text-[var(--cv-ink-primary)] tabular-nums">
                      Event: {formatUtcTimestamp(item.timestamp_utc)}
                    </span>
                    <StatusBadge
                      label={FLAG_DISPLAY_LABELS[state.flagStatus]}
                      tone={
                        state.flagStatus === "flagged_critical"
                          ? "crimson"
                          : state.flagStatus === "marked_noise"
                            ? "amber"
                            : "neutral"
                      }
                    />
                  </div>
                  <p className="text-sm font-medium text-[var(--cv-ink-primary)]">
                    {item.title}
                  </p>
                  <p className="text-xs text-[var(--cv-ink-secondary)]">
                    {item.source_system}
                  </p>
                  <p className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--cv-ink-muted)] tabular-nums">
                    <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      {state.openedAt
                        ? `Analyst opened: ${formatUtcTimestamp(state.openedAt)}`
                        : "Analyst opened: Not yet opened"}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectEvidence(item.id)}
                  className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-3 py-1.5 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] sm:self-center"
                >
                  <span>{state.openedAt ? "Inspect Artifact" : "Open & Inspect"}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
