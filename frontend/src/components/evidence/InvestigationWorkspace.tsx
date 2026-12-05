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
      className="cv-card cv-animate-enter space-y-6 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-3 border-b border-[var(--cv-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="cv-section-label">Synthesis &amp; Chronology</p>
          <h2 className="text-base font-medium tracking-[-0.01em] text-[var(--cv-ink-primary)]">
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
            <span className="inline-flex items-center rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-1 font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
              Read-only (submitted)
            </span>
          ) : isSaving ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--cv-accent-ink)_35%,transparent)] bg-[color-mix(in_srgb,var(--cv-accent-ink)_10%,transparent)] px-2.5 py-1 font-mono text-[11px] text-[var(--cv-accent-ink)]">
              <span className="cv-live-dot h-1.5 w-1.5 rounded-full bg-[var(--cv-accent-ink)]" aria-hidden="true" />
              Saving draft...
            </span>
          ) : isDirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--cv-amber-ink)_35%,transparent)] bg-[color-mix(in_srgb,var(--cv-amber-ink)_10%,transparent)] px-2.5 py-1 text-[11px] font-medium text-[var(--cv-amber-ink)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--cv-amber-ink)]" aria-hidden="true" />
              Unsaved changes
            </span>
          ) : lastSavedAt ? (
            <span className="inline-flex items-center rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-1 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
              Saved · {formatUtcTimestamp(lastSavedAt)}
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-1 text-[11px] text-[var(--cv-ink-tertiary)]">
              Not yet saved
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="cv-section-label">
            Correlated Evidence Selection ({selectedCorrelatedIds.length} selected)
          </h3>
        </div>

        <div className="divide-y divide-[var(--cv-border)] overflow-hidden rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]">
          {chronological.map((item) => {
            const checked = selectedSet.has(item.id);
            const state = resolveEvidenceState(item.id, hydratedMap);
            return (
              <div
                key={item.id}
                className={`flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 sm:flex-row sm:items-center sm:justify-between ${
                  checked
                    ? "bg-[color-mix(in_srgb,var(--cv-accent-ink)_7%,var(--cv-surface-elevated))]"
                    : "hover:bg-[var(--cv-surface-subtle)]"
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={`Correlate ${item.id}: ${item.title}`}
                    disabled={isReadOnly || isSaving}
                    onClick={() => onToggleCorrelatedId(item.id)}
                    className={`mt-0.5 rounded-[var(--cv-radius-sm)] p-1 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] disabled:cursor-not-allowed disabled:opacity-50 ${
                      checked
                        ? "text-[var(--cv-accent-ink)] hover:bg-[color-mix(in_srgb,var(--cv-accent-ink)_15%,transparent)]"
                        : "text-[var(--cv-ink-tertiary)] hover:bg-[var(--cv-surface-subtle)] hover:text-[var(--cv-ink-primary)]"
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4 transition-transform duration-150 scale-105" aria-hidden="true" />
                    ) : (
                      <Square
                        className="h-4 w-4 text-[var(--cv-ink-tertiary)]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[var(--cv-surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--cv-ink-primary)] ring-1 ring-inset ring-[var(--cv-border)]">
                        {item.id}
                      </span>
                      <span className="text-sm font-medium text-[var(--cv-ink-primary)]">
                        {item.title}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
                      Event: {formatUtcTimestamp(item.timestamp_utc)} ·{" "}
                      {item.source_system}
                    </p>
                    {state.notes ? (
                      <p className="border-l-2 border-[var(--cv-border-strong)] pl-2.5 text-xs text-[var(--cv-ink-secondary)]">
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
                    className="cv-btn-secondary px-2.5 py-1 text-xs"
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
          className="cv-section-label block"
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
          className="w-full rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-muted)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--cv-ink-primary)] placeholder:text-[var(--cv-ink-tertiary)] transition-colors focus:border-[var(--cv-accent-ink)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cv-accent-ink)_25%,transparent)] disabled:cursor-not-allowed disabled:opacity-70"
        />
      </div>

      {saveError ? (
        <p
          role="alert"
          className="rounded-[var(--cv-radius-sm)] border border-[color-mix(in_srgb,var(--cv-crimson-ink)_35%,transparent)] bg-[color-mix(in_srgb,var(--cv-crimson-ink)_10%,transparent)] px-3 py-2 text-xs text-[var(--cv-critical-fg)]"
        >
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
          className="cv-btn-primary px-4 py-2 text-xs"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isSaving ? "Saving..." : "Save Correlation & Timeline Note"}</span>
        </button>
      </div>
    </section>
  );
}
