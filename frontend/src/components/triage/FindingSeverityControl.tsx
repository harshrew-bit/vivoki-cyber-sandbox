"use client";

import React from "react";
import type { FindingSeverity } from "@/lib/api/types";
import { useSlidingIndicator } from "@/components/shell/useSlidingIndicator";

export interface FindingSeverityControlProps {
  options: FindingSeverity[];
  value: FindingSeverity | null;
  disabled: boolean;
  onChange: (next: FindingSeverity | null) => void;
}

function selectedSeverityClass(severity: FindingSeverity | null): string {
  switch (severity) {
    case "Critical":
      return "border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] text-[var(--cv-critical-fg)] font-medium";
    case "High":
      return "border-[color-mix(in_srgb,var(--cv-crimson-ink)_45%,var(--cv-amber-ink)_55%)] bg-[color-mix(in_srgb,var(--cv-crimson-ink)_10%,var(--cv-amber-bg))] text-[color-mix(in_srgb,var(--cv-critical-fg)_40%,var(--cv-amber-ink)_60%)] font-medium";
    case "Medium":
      return "border-[var(--cv-amber-border)] bg-[var(--cv-amber-bg)] text-[var(--cv-amber-ink)] font-medium";
    case "Low":
      return "border-[color-mix(in_srgb,var(--cv-accent-ink)_50%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_14%,var(--cv-surface-elevated))] text-[var(--cv-accent-ink)] font-medium";
    case "Informational":
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-subtle)] text-[var(--cv-ink-primary)] font-medium";
    default:
      return "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-primary)] font-medium";
  }
}

function severityTextClass(severity: FindingSeverity | null): string {
  switch (severity) {
    case "Critical":
      return "font-medium text-[var(--cv-critical-fg)]";
    case "High":
      return "font-medium text-[color-mix(in_srgb,var(--cv-critical-fg)_40%,var(--cv-amber-ink)_60%)]";
    case "Medium":
      return "font-medium text-[var(--cv-amber-ink)]";
    case "Low":
      return "font-medium text-[var(--cv-accent-ink)]";
    default:
      return "font-medium text-[var(--cv-ink-primary)]";
  }
}

export function FindingSeverityControl({
  options,
  value,
  disabled,
  onChange,
}: FindingSeverityControlProps) {
  const activeKey = value ?? "__unset__";
  const { containerRef, registerItem, indicator } =
    useSlidingIndicator(activeKey);

  return (
    <fieldset className="space-y-2.5">
      <legend className="cv-section-label">
        Severity Level
      </legend>
      <div
        ref={containerRef}
        className="relative inline-flex w-full flex-wrap items-center gap-1 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-1 sm:w-auto"
      >
        {indicator.ready ? (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 top-0 rounded-[var(--cv-radius-sm)] border shadow-[var(--cv-shadow-hairline)] transition-[transform,width,height,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${selectedSeverityClass(value)}`}
            style={{
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
              width: indicator.width,
              height: indicator.height,
            }}
          />
        ) : null}

        {options.map((option) => {
          const selected = value === option;
          return (
            <button
              key={option}
              ref={registerItem(option)}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onChange(option)}
              className={`relative z-10 rounded-[var(--cv-radius-sm)] border border-transparent px-3 py-1.5 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50 ${
                selected
                  ? indicator.ready
                    ? severityTextClass(option)
                    : selectedSeverityClass(option)
                  : "text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
              }`}
            >
              {option}
            </button>
          );
        })}

        <button
          ref={registerItem("__unset__")}
          type="button"
          disabled={disabled}
          aria-pressed={value === null}
          onClick={() => onChange(null)}
          className={`relative z-10 rounded-[var(--cv-radius-sm)] border border-transparent px-3 py-1.5 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50 ${
            value === null
              ? indicator.ready
                ? "font-medium text-[var(--cv-ink-primary)]"
                : selectedSeverityClass(null)
              : "text-[var(--cv-ink-tertiary)] hover:text-[var(--cv-ink-primary)]"
          }`}
        >
          Unset
        </button>
      </div>
    </fieldset>
  );
}
