import React from "react";

export type BadgeTone = "neutral" | "amber" | "crimson";

export interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
  icon?: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral:
    "bg-[var(--cv-surface-elevated)] border-[var(--cv-border-strong)] text-[var(--cv-ink-primary)]",
  amber:
    "bg-[var(--cv-amber-bg)] border-[var(--cv-amber-border)] text-[var(--cv-amber-ink)]",
  crimson:
    "bg-[var(--cv-crimson-bg)] border-[var(--cv-crimson-border)] text-[var(--cv-crimson-ink)]",
};

export function StatusBadge({
  label,
  tone = "neutral",
  icon,
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[var(--cv-radius-pill)] border px-2.5 py-0.5 text-xs font-medium tracking-tight shadow-[var(--cv-highlight-top)] ${TONE_STYLES[tone]} ${className}`}
    >
      {icon ? (
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span>{label}</span>
    </span>
  );
}
