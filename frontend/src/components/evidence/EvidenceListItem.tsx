import React from "react";
import { CheckCircle2, CircleDashed, Flag, FileText, Ban } from "lucide-react";
import type { CandidateEvidenceItemSchema } from "@/lib/api/types";
import { StatusBadge, type BadgeTone } from "@/components/shell/StatusBadge";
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

function flagBadgeProps(flagStatus: ResolvedEvidenceState["flagStatus"]): {
  tone: BadgeTone;
  icon?: React.ReactNode;
} {
  switch (flagStatus) {
    case "flagged_critical":
      return { tone: "crimson", icon: <Flag className="h-3 w-3" /> };
    case "marked_noise":
      return { tone: "amber", icon: <Ban className="h-3 w-3" /> };
    case "unreviewed":
      return { tone: "neutral" };
  }
}

export function EvidenceListItem({
  item,
  evidenceState,
  isSelected,
  hasUnsavedNote,
  onSelect,
}: EvidenceListItemProps) {
  const isOpened = evidenceState.openedAt !== null;
  const flagProps = flagBadgeProps(evidenceState.flagStatus);
  const hasSavedNote = Boolean(evidenceState.notes && evidenceState.notes.trim().length > 0);

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? "true" : undefined}
        className={`w-full border-l-2 px-3.5 py-3 text-left ${
          isSelected
            ? "border-l-[var(--cv-accent-ink)] bg-[var(--cv-surface-elevated)]"
            : "border-l-transparent bg-[var(--cv-surface-paper)] hover:bg-[var(--cv-surface-elevated)]/70"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--cv-ink-primary)] tabular-nums">
                {item.id}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cv-ink-secondary)]">
                {isOpened ? (
                  <>
                    <CheckCircle2
                      className="h-3 w-3 text-[var(--cv-ink-primary)]"
                      aria-hidden="true"
                    />
                    <span>Opened</span>
                  </>
                ) : (
                  <>
                    <CircleDashed
                      className="h-3 w-3 text-[var(--cv-ink-muted)]"
                      aria-hidden="true"
                    />
                    <span>Unopened</span>
                  </>
                )}
              </span>
            </div>
            <p className="text-sm font-medium leading-snug text-[var(--cv-ink-primary)]">
              {item.title}
            </p>
            <p className="text-xs text-[var(--cv-ink-secondary)]">
              {item.source_system}
            </p>
            <p className="font-mono text-[11px] text-[var(--cv-ink-muted)] tabular-nums">
              {formatUtcTimestamp(item.timestamp_utc)}
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <StatusBadge
            label={FLAG_DISPLAY_LABELS[evidenceState.flagStatus]}
            tone={flagProps.tone}
            icon={flagProps.icon}
          />
          {hasUnsavedNote ? (
            <StatusBadge
              label="Unsaved note"
              tone="amber"
              icon={<FileText className="h-3 w-3" />}
            />
          ) : hasSavedNote ? (
            <StatusBadge
              label="Notes saved"
              tone="neutral"
              icon={<FileText className="h-3 w-3" />}
            />
          ) : null}
        </div>
      </button>
    </li>
  );
}
