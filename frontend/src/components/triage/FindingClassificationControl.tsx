"use client";

import React from "react";
import type { FindingClassification } from "@/lib/api/types";
import { useSlidingIndicator } from "@/components/shell/useSlidingIndicator";

export interface FindingClassificationControlProps {
  options: FindingClassification[];
  value: FindingClassification | null;
  disabled: boolean;
  onChange: (next: FindingClassification | null) => void;
}

export function FindingClassificationControl({
  options,
  value,
  disabled,
  onChange,
}: FindingClassificationControlProps) {
  const activeKey = value ?? "__unset__";
  const { containerRef, registerItem, indicator } =
    useSlidingIndicator(activeKey);

  return (
    <fieldset className="space-y-2.5">
      <legend className="cv-section-label">
        Finding Classification
      </legend>
      <div
        ref={containerRef}
        className="relative inline-flex w-full flex-wrap items-center gap-1 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-1 sm:w-auto"
      >
        {indicator.ready ? (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 top-0 rounded-[var(--cv-radius-sm)] border shadow-[var(--cv-shadow-hairline)] transition-[transform,width,height,background-color,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              value !== null
                ? "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_16%,var(--cv-surface-elevated))]"
                : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]"
            }`}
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
                    ? "font-medium text-[var(--cv-ink-primary)]"
                    : "border-[var(--cv-accent-ink)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_16%,var(--cv-surface-elevated))] font-medium text-[var(--cv-ink-primary)]"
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
                : "border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] font-medium text-[var(--cv-ink-primary)]"
              : "text-[var(--cv-ink-tertiary)] hover:text-[var(--cv-ink-primary)]"
          }`}
        >
          Unset
        </button>
      </div>
    </fieldset>
  );
}
