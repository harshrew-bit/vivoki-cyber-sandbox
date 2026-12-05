"use client";

import React from "react";
import { Ban, Flag, Lock, RotateCcw } from "lucide-react";
import {
  EVIDENCE_FLAG_STATUS_VALUES,
  type EvidenceFlagStatus,
  type EvidenceId,
} from "@/lib/api/types";
import { FLAG_ACTION_LABELS } from "./evidence-helpers";
import { useSlidingIndicator } from "@/components/shell/useSlidingIndicator";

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
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-primary)] font-medium";
  }
}

function slidingPillToneClasses(flag: EvidenceFlagStatus): string {
  switch (flag) {
    case "flagged_critical":
      return "border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)]";
    case "marked_noise":
      return "border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)]";
    case "unreviewed":
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]";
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
  const { containerRef, registerItem, indicator } =
    useSlidingIndicator(currentFlag);

  return (
    <section
      aria-label={`Triage flag controls for ${evidenceId}`}
      className="cv-panel space-y-3 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="cv-section-label">
          Evidence Assessment Flag
        </h3>
        {isUpdatingFlag ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--cv-accent-ink)]">
            <span
              className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]"
              aria-hidden="true"
            />
            Updating flag...
          </span>
        ) : isOpening ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--cv-accent-ink)]">
            <span
              className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]"
              aria-hidden="true"
            />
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

      <div
        ref={containerRef}
        className="relative inline-flex w-full flex-wrap items-center gap-1 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-1 sm:w-auto"
      >
        {indicator.ready ? (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 top-0 rounded-[var(--cv-radius-sm)] border shadow-[var(--cv-shadow-hairline)] transition-[transform,width,height,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${slidingPillToneClasses(currentFlag)}`}
            style={{
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
              width: indicator.width,
              height: indicator.height,
            }}
          />
        ) : null}

        {EVIDENCE_FLAG_STATUS_VALUES.map((flagOption) => {
          const isCurrent = currentFlag === flagOption;
          return (
            <button
              key={flagOption}
              ref={registerItem(flagOption)}
              type="button"
              disabled={controlsDisabled}
              aria-disabled={controlsDisabled}
              aria-pressed={isCurrent}
              onClick={() => {
                if (!controlsDisabled && !isCurrent) {
                  onChangeFlag(flagOption);
                }
              }}
              className={`relative z-10 inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--cv-radius-sm)] border border-transparent px-3 py-1.5 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-initial ${
                isCurrent
                  ? indicator.ready
                    ? flagOption === "flagged_critical"
                      ? "font-medium text-[var(--cv-crimson-ink)]"
                      : flagOption === "marked_noise"
                        ? "font-medium text-[var(--cv-amber-ink)]"
                        : "font-medium text-[var(--cv-ink-primary)]"
                    : activeButtonStyles(flagOption)
                  : "text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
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
