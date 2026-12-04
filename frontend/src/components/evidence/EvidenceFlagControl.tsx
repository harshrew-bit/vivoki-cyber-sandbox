import React from "react";
import { Ban, Flag, Lock, RotateCcw } from "lucide-react";
import {
  EVIDENCE_FLAG_STATUS_VALUES,
  type EvidenceFlagStatus,
  type EvidenceId,
} from "@/lib/api/types";
import { FLAG_ACTION_LABELS } from "./evidence-helpers";

export interface EvidenceFlagControlProps {
  evidenceId: EvidenceId;
  currentFlag: EvidenceFlagStatus;
  isOpened: boolean;
  isOpening: boolean;
  isUpdatingFlag: boolean;
  isReadOnly: boolean;
  flagError: string | null;
  onChangeFlag: (flagStatus: EvidenceFlagStatus) => void;
}

function renderFlagIcon(flag: EvidenceFlagStatus) {
  switch (flag) {
    case "unreviewed":
      return <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "flagged_critical":
      return <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case "marked_noise":
      return <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

function activeButtonStyles(flag: EvidenceFlagStatus): string {
  switch (flag) {
    case "flagged_critical":
      return "border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] text-[var(--cv-crimson-ink)] font-medium";
    case "marked_noise":
      return "border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] text-[var(--cv-amber-ink)] font-medium";
    case "unreviewed":
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] text-[var(--cv-ink-primary)] font-medium";
  }
}

export function EvidenceFlagControl({
  evidenceId,
  currentFlag,
  isOpened,
  isOpening,
  isUpdatingFlag,
  isReadOnly,
  flagError,
  onChangeFlag,
}: EvidenceFlagControlProps) {
  const controlsDisabled = !isOpened || isOpening || isUpdatingFlag || isReadOnly;

  return (
    <section
      aria-label={`Triage flag controls for ${evidenceId}`}
      className="space-y-2.5 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]/60 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
          Evidence Assessment Flag
        </h3>
        {isUpdatingFlag ? (
          <span className="font-mono text-xs text-[var(--cv-ink-secondary)]">
            Updating flag...
          </span>
        ) : isOpening ? (
          <span className="font-mono text-xs text-[var(--cv-ink-secondary)]">
            Recording evidence open...
          </span>
        ) : null}
      </div>

      {!isOpened ? (
        <div className="flex items-start gap-2 rounded-[var(--cv-radius-sm)] border border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] px-3 py-2 text-xs text-[var(--cv-amber-ink)]">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>
            Evidence must be opened and confirmed by the server before a triage
            flag can be assigned.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {EVIDENCE_FLAG_STATUS_VALUES.map((flagOption) => {
          const isCurrent = currentFlag === flagOption;
          return (
            <button
              key={flagOption}
              type="button"
              disabled={controlsDisabled}
              aria-disabled={controlsDisabled}
              aria-pressed={isCurrent}
              onClick={() => {
                if (!controlsDisabled && !isCurrent) {
                  onChangeFlag(flagOption);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 ${
                isCurrent
                  ? activeButtonStyles(flagOption)
                  : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:bg-[var(--cv-surface-paper)] hover:text-[var(--cv-ink-primary)]"
              }`}
            >
              {renderFlagIcon(flagOption)}
              <span>{FLAG_ACTION_LABELS[flagOption]}</span>
            </button>
          );
        })}
      </div>

      {flagError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          {flagError}
        </p>
      ) : null}
    </section>
  );
}
