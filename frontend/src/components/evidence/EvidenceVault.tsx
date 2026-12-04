"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileSearch } from "lucide-react";
import type { EvidenceFlagStatus, EvidenceId } from "@/lib/api/types";
import { useAttemptStore } from "@/lib/state/attempt-store";
import {
  buildHydratedEvidenceMap,
  countEvidenceFilters,
  filterEvidenceCatalogue,
  resolveEvidenceState,
  type EvidenceFilterMode,
} from "./evidence-helpers";
import { EvidenceDetail } from "./EvidenceDetail";
import { EvidenceFilters } from "./EvidenceFilters";
import { EvidenceList } from "./EvidenceList";
import { InvestigationTimeline } from "./InvestigationTimeline";
import { InvestigationWorkspace } from "./InvestigationWorkspace";

type VaultSubView = "catalogue" | "timeline" | "investigation";

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((val, index) => val === b[index]);
}

export function EvidenceVault() {
  const {
    state,
    isReadOnly,
    openEvidence,
    flagEvidence,
    updateEvidenceNotes,
    patchSubmissionDraft,
  } = useAttemptStore();

  const { scenario, attempt } = state;

  const [subView, setSubView] = useState<VaultSubView>("catalogue");
  const [activeFilter, setActiveFilter] = useState<EvidenceFilterMode>("all");
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<EvidenceId | null>(
    null,
  );

  // Opening / Flagging async indicators keyed by EvidenceId (prevents duplicate calls)
  const [openingMap, setOpeningMap] = useState<Partial<Record<EvidenceId, boolean>>>(
    {},
  );
  const openingLockRef = useRef<Partial<Record<EvidenceId, boolean>>>({});
  const [openErrors, setOpenErrors] = useState<Partial<Record<EvidenceId, string>>>(
    {},
  );
  const [updatingFlagId, setUpdatingFlagId] = useState<EvidenceId | null>(null);
  const [flagErrors, setFlagErrors] = useState<Partial<Record<EvidenceId, string>>>(
    {},
  );

  // Analyst notes state lifted above selection switching so unsaved edits never vanish silently
  const [unsavedNoteDrafts, setUnsavedNoteDrafts] = useState<
    Partial<Record<EvidenceId, string>>
  >({});
  const [savingNotesId, setSavingNotesId] = useState<EvidenceId | null>(null);
  const [noteErrors, setNoteErrors] = useState<Partial<Record<EvidenceId, string>>>(
    {},
  );

  // Correlation & narrative working draft synced safely from persisted submission
  const [draftCorrelatedIds, setDraftCorrelatedIds] = useState<EvidenceId[]>(
    () => attempt?.submission.correlated_evidence_ids ?? [],
  );
  const [draftTimelineNote, setDraftTimelineNote] = useState<string>(
    () => attempt?.submission.timeline_note ?? "",
  );
  const [investigationDirty, setInvestigationDirty] = useState(false);
  const [savingInvestigation, setSavingInvestigation] = useState(false);
  const [investigationError, setInvestigationError] = useState<string | null>(null);
  const lastAttemptIdRef = useRef<string | null>(attempt?.attempt_id ?? null);
  const lastSubmissionSyncKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!attempt) {
      return;
    }
    const attemptChanged = lastAttemptIdRef.current !== attempt.attempt_id;
    const syncKey = JSON.stringify({
      ids: attempt.submission.correlated_evidence_ids,
      note: attempt.submission.timeline_note,
      updatedAt: attempt.submission_updated_at,
    });

    if (attemptChanged) {
      lastAttemptIdRef.current = attempt.attempt_id;
      lastSubmissionSyncKeyRef.current = syncKey;
      setDraftCorrelatedIds(attempt.submission.correlated_evidence_ids);
      setDraftTimelineNote(attempt.submission.timeline_note);
      setInvestigationDirty(false);
      setInvestigationError(null);
      return;
    }

    if (!investigationDirty && lastSubmissionSyncKeyRef.current !== syncKey) {
      lastSubmissionSyncKeyRef.current = syncKey;
      setDraftCorrelatedIds(attempt.submission.correlated_evidence_ids);
      setDraftTimelineNote(attempt.submission.timeline_note);
    }
  }, [attempt, investigationDirty]);

  const hydratedMap = useMemo(
    () => buildHydratedEvidenceMap(attempt?.evidence_items ?? []),
    [attempt?.evidence_items],
  );

  const filterCounts = useMemo(
    () => countEvidenceFilters(scenario?.evidence ?? [], hydratedMap),
    [scenario?.evidence, hydratedMap],
  );

  const filteredEvidence = useMemo(
    () => filterEvidenceCatalogue(scenario?.evidence ?? [], hydratedMap, activeFilter),
    [scenario?.evidence, hydratedMap, activeFilter],
  );

  const selectedEvidence = useMemo(() => {
    if (!selectedEvidenceId || !scenario) {
      return null;
    }
    return scenario.evidence.find((item) => item.id === selectedEvidenceId) ?? null;
  }, [scenario, selectedEvidenceId]);

  const triggerOpenIfNeeded = useCallback(
    async (evidenceId: EvidenceId) => {
      const currentState = resolveEvidenceState(evidenceId, hydratedMap);
      if (currentState.openedAt !== null || isReadOnly) {
        return;
      }
      if (openingLockRef.current[evidenceId]) {
        return;
      }

      openingLockRef.current[evidenceId] = true;
      setOpeningMap((prev) => ({ ...prev, [evidenceId]: true }));
      setOpenErrors((prev) => {
        const next = { ...prev };
        delete next[evidenceId];
        return next;
      });

      try {
        await openEvidence(evidenceId);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to record open.";
        setOpenErrors((prev) => ({ ...prev, [evidenceId]: message }));
      } finally {
        openingLockRef.current[evidenceId] = false;
        setOpeningMap((prev) => ({ ...prev, [evidenceId]: false }));
      }
    },
    [hydratedMap, isReadOnly, openEvidence],
  );

  const handleSelectEvidence = useCallback(
    (evidenceId: EvidenceId) => {
      setSelectedEvidenceId(evidenceId);
      setSubView("catalogue");
      void triggerOpenIfNeeded(evidenceId);
    },
    [triggerOpenIfNeeded],
  );

  const handleChangeFlag = useCallback(
    async (evidenceId: EvidenceId, flagStatus: EvidenceFlagStatus) => {
      const resolved = resolveEvidenceState(evidenceId, hydratedMap);
      if (resolved.openedAt === null || isReadOnly) {
        return;
      }
      setUpdatingFlagId(evidenceId);
      setFlagErrors((prev) => {
        const next = { ...prev };
        delete next[evidenceId];
        return next;
      });
      try {
        await flagEvidence(evidenceId, flagStatus);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to update flag.";
        setFlagErrors((prev) => ({ ...prev, [evidenceId]: message }));
      } finally {
        setUpdatingFlagId((current) => (current === evidenceId ? null : current));
      }
    },
    [flagEvidence, hydratedMap, isReadOnly],
  );

  const handleChangeDraftNotes = useCallback(
    (evidenceId: EvidenceId, persistedNotes: string | null, nextText: string) => {
      setNoteErrors((prev) => {
        const next = { ...prev };
        delete next[evidenceId];
        return next;
      });
      const baseline = persistedNotes ?? "";
      setUnsavedNoteDrafts((prev) => {
        const next = { ...prev };
        if (nextText === baseline) {
          delete next[evidenceId];
        } else {
          next[evidenceId] = nextText;
        }
        return next;
      });
    },
    [],
  );

  const handleSaveNotes = useCallback(
    async (evidenceId: EvidenceId, nextNotes: string | null) => {
      if (isReadOnly) {
        return;
      }
      setSavingNotesId(evidenceId);
      setNoteErrors((prev) => {
        const next = { ...prev };
        delete next[evidenceId];
        return next;
      });
      try {
        await updateEvidenceNotes(evidenceId, nextNotes);
        setUnsavedNoteDrafts((prev) => {
          const next = { ...prev };
          delete next[evidenceId];
          return next;
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unable to save notes.";
        setNoteErrors((prev) => ({ ...prev, [evidenceId]: message }));
      } finally {
        setSavingNotesId((current) => (current === evidenceId ? null : current));
      }
    },
    [isReadOnly, updateEvidenceNotes],
  );

  const handleToggleCorrelatedId = useCallback(
    (evidenceId: EvidenceId) => {
      if (isReadOnly) {
        return;
      }
      setInvestigationError(null);
      setInvestigationDirty(true);
      setDraftCorrelatedIds((prev) => {
        if (prev.includes(evidenceId)) {
          return prev.filter((id) => id !== evidenceId);
        }
        return [...prev, evidenceId];
      });
    },
    [isReadOnly],
  );

  const handleChangeTimelineNote = useCallback(
    (nextNote: string) => {
      if (isReadOnly) {
        return;
      }
      setInvestigationError(null);
      setInvestigationDirty(true);
      setDraftTimelineNote(nextNote);
    },
    [isReadOnly],
  );

  const handleSaveInvestigationDraft = useCallback(async () => {
    if (!attempt || isReadOnly) {
      return;
    }
    setSavingInvestigation(true);
    setInvestigationError(null);
    try {
      const updated = await patchSubmissionDraft(
        {
          correlated_evidence_ids: draftCorrelatedIds,
          timeline_note: draftTimelineNote,
        },
        "Save correlation and timeline note",
      );
      lastSubmissionSyncKeyRef.current = JSON.stringify({
        ids: updated.correlated_evidence_ids,
        note: updated.timeline_note,
        updatedAt: updated.updated_at,
      });
      setDraftCorrelatedIds(updated.correlated_evidence_ids);
      setDraftTimelineNote(updated.timeline_note);
      setInvestigationDirty(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to save correlation and timeline note.";
      setInvestigationError(message);
    } finally {
      setSavingInvestigation(false);
    }
  }, [attempt, draftCorrelatedIds, draftTimelineNote, isReadOnly, patchSubmissionDraft]);

  if (!scenario || !attempt) {
    return null;
  }

  const selectedState = selectedEvidence
    ? resolveEvidenceState(selectedEvidence.id, hydratedMap)
    : null;
  const selectedPersistedNotes = selectedState?.notes ?? null;
  const selectedDraftNotes = selectedEvidence
    ? unsavedNoteDrafts[selectedEvidence.id] ?? selectedPersistedNotes ?? ""
    : "";
  const isSelectedNoteDirty = selectedEvidence
    ? unsavedNoteDrafts[selectedEvidence.id] !== undefined
    : false;

  const isComputedInvestigationDirty =
    investigationDirty &&
    (!arraysEqual(draftCorrelatedIds, attempt.submission.correlated_evidence_ids) ||
      draftTimelineNote !== attempt.submission.timeline_note);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4 shadow-[var(--cv-shadow-hairline)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Evidence Vault Workspace
          </p>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Review all {scenario.evidence.length} telemetry artifacts, verify
            opening state before flagging, record notes, and synthesize chronology.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Evidence vault views"
          className="flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === "catalogue"}
            onClick={() => setSubView("catalogue")}
            className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs font-medium ${
              subView === "catalogue"
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Catalogue &amp; Inspection
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === "timeline"}
            onClick={() => setSubView("timeline")}
            className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs font-medium ${
              subView === "timeline"
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Chronological Timeline
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === "investigation"}
            onClick={() => setSubView("investigation")}
            className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs font-medium ${
              subView === "investigation"
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Correlation &amp; Narrative
          </button>
        </div>
      </div>

      {subView === "catalogue" ? (
        <div className="space-y-4">
          <EvidenceFilters
            activeFilter={activeFilter}
            counts={filterCounts}
            onSelectFilter={setActiveFilter}
          />

          <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
            <div className={selectedEvidence ? "hidden lg:block" : "block"}>
              <EvidenceList
                items={filteredEvidence}
                hydratedMap={hydratedMap}
                selectedEvidenceId={selectedEvidenceId}
                unsavedNoteDrafts={unsavedNoteDrafts}
                activeFilter={activeFilter}
                onSelectEvidence={handleSelectEvidence}
                onResetFilter={() => setActiveFilter("all")}
              />
            </div>

            <div>
              {selectedEvidence && selectedState ? (
                <EvidenceDetail
                  evidence={selectedEvidence}
                  evidenceState={selectedState}
                  isOpening={Boolean(openingMap[selectedEvidence.id])}
                  openError={openErrors[selectedEvidence.id] ?? null}
                  isUpdatingFlag={updatingFlagId === selectedEvidence.id}
                  flagError={flagErrors[selectedEvidence.id] ?? null}
                  draftNotes={selectedDraftNotes}
                  isNoteDirty={isSelectedNoteDirty}
                  isSavingNotes={savingNotesId === selectedEvidence.id}
                  noteSaveError={noteErrors[selectedEvidence.id] ?? null}
                  isReadOnly={isReadOnly}
                  onClose={() => setSelectedEvidenceId(null)}
                  onRetryOpen={() => void triggerOpenIfNeeded(selectedEvidence.id)}
                  onChangeFlag={(flag) =>
                    void handleChangeFlag(selectedEvidence.id, flag)
                  }
                  onChangeDraftNotes={(nextText) =>
                    handleChangeDraftNotes(
                      selectedEvidence.id,
                      selectedPersistedNotes,
                      nextText,
                    )
                  }
                  onSaveNotes={() => {
                    const normalized =
                      selectedDraftNotes.trim() === "" ? null : selectedDraftNotes;
                    void handleSaveNotes(selectedEvidence.id, normalized);
                  }}
                  onClearNotes={() =>
                    void handleSaveNotes(selectedEvidence.id, null)
                  }
                />
              ) : (
                <div className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-8 text-center shadow-[var(--cv-shadow-hairline)]">
                  <FileSearch
                    className="mx-auto h-6 w-6 text-[var(--cv-ink-muted)]"
                    aria-hidden="true"
                  />
                  <h2 className="mt-3 text-sm font-medium text-[var(--cv-ink-primary)]">
                    Select an evidence artifact to begin review
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
                    Opening an artifact records an audited review timestamp on the
                    server and unlocks classification flagging and analyst note
                    persistence.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : subView === "timeline" ? (
        <InvestigationTimeline
          evidence={scenario.evidence}
          hydratedMap={hydratedMap}
          selectedEvidenceId={selectedEvidenceId}
          onInspectEvidence={handleSelectEvidence}
        />
      ) : (
        <InvestigationWorkspace
          evidence={scenario.evidence}
          hydratedMap={hydratedMap}
          selectedCorrelatedIds={draftCorrelatedIds}
          timelineNote={draftTimelineNote}
          isDirty={isComputedInvestigationDirty}
          isSaving={savingInvestigation}
          isReadOnly={isReadOnly}
          lastSavedAt={attempt.submission_updated_at}
          saveError={investigationError}
          onToggleCorrelatedId={handleToggleCorrelatedId}
          onChangeTimelineNote={handleChangeTimelineNote}
          onInspectEvidence={handleSelectEvidence}
          onSaveInvestigationDraft={() => void handleSaveInvestigationDraft()}
        />
      )}
    </div>
  );
}
