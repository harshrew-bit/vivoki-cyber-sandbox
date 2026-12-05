import React from "react";
import {
  CheckCircle2,
  Database,
  FileCode2,
  FileText,
  Mail,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type { CandidateEvidenceItemSchema } from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
import {
  FLAG_DISPLAY_LABELS,
  formatUtcTimestamp,
  type ResolvedEvidenceState,
} from "./evidence-helpers";

export interface EvidenceListItemProps {
  item: CandidateEvidenceItemSchema;
  evidenceState: ResolvedEvidenceState;
  isSelected: boolean;
  hasUnsavedNote: boolean;
  onSelect: () => void;
}

function ArtifactSourceIcon({ sourceSystem }: { sourceSystem: string }) {
  const s = sourceSystem.toLowerCase();
  const iconClass = "h-3.5 w-3.5 shrink-0 text-[var(--cv-ink-tertiary)]";
  if (s.includes("cloudtrail") || s.includes("iam") || s.includes("guard") || s.includes("security")) {
    return <ShieldAlert className={iconClass} aria-hidden="true" />;
  }
  if (s.includes("s3") || s.includes("storage") || s.includes("bucket") || s.includes("db")) {
    return <Database className={iconClass} aria-hidden="true" />;
  }
  if (s.includes("log") || s.includes("siem") || s.includes("cli") || s.includes("access")) {
    return <Terminal className={iconClass} aria-hidden="true" />;
  }
  if (s.includes("mail") || s.includes("slack") || s.includes("chat") || s.includes("ticket")) {
    return <Mail className={iconClass} aria-hidden="true" />;
  }
  if (s.includes("terraform") || s.includes("policy") || s.includes("config") || s.includes("json")) {
    return <FileCode2 className={iconClass} aria-hidden="true" />;
  }
  return <FileText className={iconClass} aria-hidden="true" />;
}

export function EvidenceListItem({
  item,
  evidenceState,
  isSelected,
  hasUnsavedNote,
  onSelect,
}: EvidenceListItemProps) {
  const isOpened = evidenceState.openedAt !== null;
  const flagTone =
    evidenceState.flagStatus === "flagged_critical"
      ? "crimson"
      : evidenceState.flagStatus === "marked_noise"
        ? "amber"
        : "neutral";

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isSelected ? "true" : undefined}
      className={`cv-card-interactive group relative w-full p-3.5 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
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

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ArtifactSourceIcon sourceSystem={item.source_system} />
          <span className="rounded bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border)]">
            {item.id}
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${
            isOpened ? "text-[var(--cv-ink-tertiary)]" : "text-[var(--cv-accent-ink)]"
          }`}
        >
          {isOpened ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-[var(--cv-ink-tertiary)]" aria-hidden="true" />
              <span>Opened</span>
            </>
          ) : (
            <>
              <span
                className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]"
                aria-hidden="true"
              />
              <span>Unopened</span>
            </>
          )}
        </span>
      </div>

      <p className="mt-2 text-sm font-medium leading-snug text-[var(--cv-ink-primary)] group-hover:text-[var(--cv-ink-primary)]">
        {item.title}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
        <span className="truncate">{item.source_system}</span>
        <span aria-hidden="true">·</span>
        <span>{formatUtcTimestamp(item.timestamp_utc)}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cv-border)] pt-2.5">
        <StatusBadge
          label={FLAG_DISPLAY_LABELS[evidenceState.flagStatus]}
          tone={flagTone}
        />

        {hasUnsavedNote ? (
          <StatusBadge label="Unsaved note" tone="amber" />
        ) : evidenceState.notes ? (
          <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
            Notes saved
          </span>
        ) : null}
      </div>
    </button>
  );
}
