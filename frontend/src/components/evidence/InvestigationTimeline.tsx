import React from "react";
import { Eye, Clock } from "lucide-react";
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
  const sorted = sortEvidenceChronologically(evidence);

  return (
    <section
      aria-label="Chronological evidence timeline"
      className="cv-card cv-animate-enter space-y-6 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--cv-border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="cv-section-label">Telemetry Reconstruction</p>
          <h2 className="mt-1 text-base font-medium tracking-[-0.01em] text-[var(--cv-ink-primary)]">
            Chronological Telemetry Timeline (UTC)
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Artifacts are ordered strictly by scenario event timestamp to support
            factual breach reconstruction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full bg-[var(--cv-crimson-ink)] shadow-[0_0_8px_color-mix(in_srgb,var(--cv-crimson-ink)_65%,transparent)]"
              aria-hidden="true"
            />
            Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full bg-[var(--cv-accent-ink)] shadow-[0_0_8px_color-mix(in_srgb,var(--cv-accent-ink)_55%,transparent)]"
              aria-hidden="true"
            />
            Opened
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)]"
              aria-hidden="true"
            />
            Unopened
          </span>
        </div>
      </div>

      <ol className="relative space-y-3.5 before:absolute before:bottom-6 before:left-[15px] before:top-6 before:w-px before:bg-gradient-to-b before:from-[var(--cv-border-strong)] before:via-[var(--cv-border)] before:to-transparent">
        {sorted.map((item, index) => {
          const state = resolveEvidenceState(item.id, hydratedMap);
          const isOpened = state.openedAt !== null;
          const isSelected = item.id === selectedEvidenceId;
          const isCritical = state.flagStatus === "flagged_critical";
          const isNoise = state.flagStatus === "marked_noise";

          const nodeClasses = isCritical
            ? "border-[var(--cv-surface-paper)] bg-[var(--cv-crimson-ink)] shadow-[0_0_12px_color-mix(in_srgb,var(--cv-crimson-ink)_70%,transparent)]"
            : isNoise
              ? "border-[var(--cv-surface-paper)] bg-[var(--cv-amber-ink)] shadow-[0_0_10px_color-mix(in_srgb,var(--cv-amber-ink)_55%,transparent)]"
              : isOpened
                ? "border-[var(--cv-surface-paper)] bg-[var(--cv-accent-ink)] shadow-[0_0_10px_color-mix(in_srgb,var(--cv-accent-ink)_55%,transparent)]"
                : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)]";

          return (
            <li
              key={item.id}
              className="cv-stagger-item relative pl-10"
              style={{ "--cv-stagger-idx": Math.min(index, 7) } as React.CSSProperties}
            >
              <span
                aria-hidden="true"
                className={`absolute left-[8px] top-5 z-10 h-3.5 w-3.5 rounded-full border-2 transition-shadow duration-200 ${nodeClasses}`}
              />

              <div
                className={`cv-card-interactive flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between ${
                  isSelected
                    ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_7%,var(--cv-surface-elevated))]"
                    : ""
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border)]">
                      {item.id}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Event: {formatUtcTimestamp(item.timestamp_utc)}
                    </span>
                    <StatusBadge
                      label={FLAG_DISPLAY_LABELS[state.flagStatus]}
                      tone={isCritical ? "crimson" : isNoise ? "amber" : "neutral"}
                    />
                  </div>

                  <p className="text-sm font-medium text-[var(--cv-ink-primary)]">
                    {item.title}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--cv-ink-tertiary)]">
                    <span className="font-mono text-[11px]">{item.source_system}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] tabular-nums">
                      Analyst opened:{" "}
                      {state.openedAt !== null
                        ? formatUtcTimestamp(state.openedAt)
                        : "Not yet opened"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectEvidence(item.id)}
                  className={
                    isOpened
                      ? "cv-btn-secondary shrink-0 px-3 py-1.5 text-xs"
                      : "cv-btn-primary shrink-0 px-3.5 py-1.5 text-xs"
                  }
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isOpened ? "Inspect Artifact" : "Open & Inspect"}</span>
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
