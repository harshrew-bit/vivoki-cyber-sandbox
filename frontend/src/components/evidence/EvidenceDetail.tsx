import React from "react";
import { X, CheckCircle2, CircleDashed, Clock } from "lucide-react";
import type {
  CandidateEvidenceItemSchema,
  EvidenceFlagStatus,
} from "@/lib/api/types";
import { formatUtcTimestamp, type ResolvedEvidenceState } from "./evidence-helpers";
import { EvidenceFlagControl } from "./EvidenceFlagControl";
import { EvidenceMarkdown } from "./EvidenceMarkdown";
import { EvidenceNotesEditor } from "./EvidenceNotesEditor";

export interface EvidenceDetailProps {
  evidence: CandidateEvidenceItemSchema;
  evidenceState: ResolvedEvidenceState;
  isOpening: boolean;
  openError: string | null;
  isUpdatingFlag: boolean;
  flagError: string | null;
  draftNotes: string;
  isNoteDirty: boolean;
  isSavingNotes: boolean;
  noteSaveError: string | null;
  isReadOnly: boolean;
  onClose: () => void;
  onRetryOpen: () => void;
  onChangeFlag: (flagStatus: EvidenceFlagStatus) => void;
  onChangeDraftNotes: (nextText: string) => void;
  onSaveNotes: () => void;
  onClearNotes: () => void;
}

export function EvidenceDetail({
  evidence,
  evidenceState,
  isOpening,
  openError,
  isUpdatingFlag,
  flagError,
  draftNotes,
  isNoteDirty,
  isSavingNotes,
  noteSaveError,
  isReadOnly,
  onClose,
  onRetryOpen,
  onChangeFlag,
  onChangeDraftNotes,
  onSaveNotes,
  onClearNotes,
}: EvidenceDetailProps) {
  const isOpened = evidenceState.openedAt !== null;

  return (
    <article
      aria-label={`Evidence detail ${evidence.id}`}
      className="cv-card cv-animate-enter overflow-hidden"
    >
      <header className="flex flex-col gap-3 border-b border-[var(--cv-border)] bg-[color-mix(in_srgb,var(--cv-surface-elevated)_90%,var(--cv-surface-paper))] px-5 py-4 backdrop-blur-md sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-[var(--cv-surface-muted)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border-strong)] tabular-nums">
              {evidence.id}
            </span>
            <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-secondary)]">
              {evidence.source_system}
            </span>
          </div>
          <h2 className="text-lg font-medium tracking-[-0.015em] text-[var(--cv-ink-primary)]">
            {evidence.title}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--cv-ink-tertiary)]">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Scenario time: {formatUtcTimestamp(evidence.timestamp_utc)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              {isOpened ? (
                <>
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-[var(--cv-accent-ink)]"
                    aria-hidden="true"
                  />
                  <span className="text-[var(--cv-ink-secondary)]">
                    Opened: {formatUtcTimestamp(evidenceState.openedAt!)}
                  </span>
                </>
              ) : (
                <>
                  <CircleDashed
                    className="h-3.5 w-3.5 shrink-0 text-[var(--cv-accent-ink)]"
                    aria-hidden="true"
                  />
                  <span className="text-[var(--cv-accent-ink)]">
                    {isOpening ? "Recording open..." : "Not yet opened on server"}
                  </span>
                </>
              )}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="cv-btn-secondary shrink-0 self-start px-3 py-1.5 text-xs"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Close Detail</span>
        </button>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        {openError ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-[var(--cv-radius-sm)] border border-[var(--cv-crimson-border)] bg-[var(--cv-crimson-bg)] px-3.5 py-2.5 text-xs text-[var(--cv-crimson-ink)] sm:flex-row sm:items-center sm:justify-between"
          >
            <p>Failed to record evidence open: {openError}</p>
            {!isReadOnly ? (
              <button
                type="button"
                onClick={onRetryOpen}
                className="cv-btn-secondary self-start px-2.5 py-1 text-xs sm:self-center"
              >
                Retry Open
              </button>
            ) : null}
          </div>
        ) : null}

        <EvidenceFlagControl
          evidenceId={evidence.id}
          currentFlag={evidenceState.flagStatus}
          isOpened={isOpened}
          isOpening={isOpening}
          isUpdatingFlag={isUpdatingFlag}
          isReadOnly={isReadOnly}
          flagError={flagError}
          onChangeFlag={onChangeFlag}
        />

        <section
          aria-label={`Artifact content for ${evidence.id}`}
          className="cv-terminal overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] px-4 py-2">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-[var(--cv-border-strong)]" />
                <span className="h-2 w-2 rounded-full bg-[var(--cv-border-strong)]" />
                <span className="h-2 w-2 rounded-full bg-[var(--cv-border-strong)]" />
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[var(--cv-ink-tertiary)]">
                Telemetry Artifact · {evidence.id}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
              {evidence.source_system}
            </span>
          </div>
          <div className="p-4 sm:p-5">
            <EvidenceMarkdown content={evidence.content_markdown} />
          </div>
        </section>

        <EvidenceNotesEditor
          evidenceId={evidence.id}
          persistedNotes={evidenceState.notes}
          draftNotes={draftNotes}
          isDirty={isNoteDirty}
          isSaving={isSavingNotes}
          isReadOnly={isReadOnly}
          lastSavedAt={evidenceState.updatedAt}
          saveError={noteSaveError}
          onChangeDraft={onChangeDraftNotes}
          onSaveNotes={onSaveNotes}
          onClearNotes={onClearNotes}
        />
      </div>
    </article>
  );
}
