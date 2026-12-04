import React from "react";
import { CheckSquare, Square, Save, Eye } from "lucide-react";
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

export interface InvestigationWorkspaceProps {
  evidence: CandidateEvidenceItemSchema[];
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>;
  selectedCorrelatedIds: EvidenceId[];
  timelineNote: string;
  isDirty: boolean;
  isSaving: boolean;
  isReadOnly: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onToggleCorrelatedId: (evidenceId: EvidenceId) => void;
  onChangeTimelineNote: (nextNote: string) => void;
  onInspectEvidence: (evidenceId: EvidenceId) => void;
  onSaveInvestigationDraft: () => void;
}

export function InvestigationWorkspace({
  evidence,
  hydratedMap,
  selectedCorrelatedIds,
  timelineNote,
  isDirty,
  isSaving,
  isReadOnly,
  lastSavedAt,
  saveError,
  onToggleCorrelatedId,
  onChangeTimelineNote,
  onInspectEvidence,
  onSaveInvestigationDraft,
}: InvestigationWorkspaceProps) {
  const chronological = sortEvidenceChronologically(evidence);
  const selectedSet = new Set(selectedCorrelatedIds);

  return (
    <section
      aria-label="Evidence correlation and timeline investigation"
      className="space-y-6 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <div className="flex flex-col gap-2 border-b border-[var(--cv-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-base font-medium text-[var(--cv-ink-primary)]">
            Evidence Correlation &amp; Incident Timeline Narrative
          </h2>
          <p className="max-w-2xl text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Select artifacts directly relevant to the security incident and document
            your chronological factual synthesis using UTC timestamps. Changes save to
            your persisted submission draft.
          </p>
        </div>
        <div className="shrink-0 text-xs">
          {isReadOnly ? (
            <span className="font-mono text-[var(--cv-ink-muted)]">
              Read-only (submitted)
            </span>
          ) : isSaving ? (
            <span className="font-mono text-[var(--cv-ink-primary)]">
              Saving draft...
            </span>
          ) : isDirty ? (
            <span className="font-medium text-[var(--cv-amber-ink)]">
              Unsaved changes
            </span>
          ) : lastSavedAt ? (
            <span className="font-mono text-[var(--cv-ink-muted)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : (
            <span className="text-[var(--cv-ink-muted)]">Not yet saved</span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Correlated Evidence Selection ({selectedCorrelatedIds.length} selected)
          </h3>
        </div>

        <div className="divide-y divide-[var(--cv-border)] rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
          {chronological.map((item) => {
            const checked = selectedSet.has(item.id);
            const state = resolveEvidenceState(item.id, hydratedMap);
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={`Correlate ${item.id}: ${item.title}`}
                    disabled={isReadOnly || isSaving}
                    onClick={() => onToggleCorrelatedId(item.id)}
                    className="mt-0.5 rounded-[var(--cv-radius-sm)] p-0.5 text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Square
                        className="h-4 w-4 text-[var(--cv-ink-muted)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-medium text-[var(--cv-ink-primary)]">
                        {item.id}
                      </span>
                      <span className="text-sm font-medium text-[var(--cv-ink-primary)]">
                        {item.title}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[var(--cv-ink-muted)] tabular-nums">
                      Event: {formatUtcTimestamp(item.timestamp_utc)} ·{" "}
                      {item.source_system}
                    </p>
                    {state.notes ? (
                      <p className="text-xs text-[var(--cv-ink-secondary)]">
                        Note: {state.notes}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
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
                  <button
                    type="button"
                    onClick={() => onInspectEvidence(item.id)}
                    className="inline-flex items-center gap-1 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-paper)] px-2.5 py-1 text-xs font-medium text-[var(--cv-ink-primary)] hover:bg-[var(--cv-surface-subtle)]"
                  >
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    <span>Review</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-2.5">
        <label
          htmlFor="investigation-timeline-note"
          className="block text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]"
        >
          Chronological Timeline Narrative (UTC)
        </label>
        <textarea
          id="investigation-timeline-note"
          rows={5}
          value={timelineNote}
          disabled={isReadOnly || isSaving}
          onChange={(event) => onChangeTimelineNote(event.target.value)}
          placeholder="Summarize verified factual sequence with UTC timestamps, noting any unconfirmed gaps separately..."
          className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] px-3 py-2 text-sm text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-muted)] disabled:cursor-not-allowed disabled:bg-[var(--cv-surface-muted)] disabled:opacity-75"
        />
      </div>

      {saveError ? (
        <p role="alert" className="text-xs text-[var(--cv-crimson-ink)]">
          Save failed: {saveError} Your draft selections and note remain in the editor.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--cv-border)] pt-4">
        <p className="text-xs text-[var(--cv-ink-secondary)]">
          Saves directly into the persisted workspace submission draft without
          overwriting other workspace fields.
        </p>
        <button
          type="button"
          disabled={isReadOnly || isSaving || !isDirty}
          onClick={onSaveInvestigationDraft}
          className="inline-flex items-center gap-1.5 rounded-[var(--cv-radius-sm)] bg-[var(--cv-accent-ink)] px-4 py-2 text-xs font-medium text-[var(--cv-ink-inverse)] hover:bg-[var(--cv-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : "Save Correlation & Timeline Note"}</span>
        </button>
      </div>
    </section>
  );
}
