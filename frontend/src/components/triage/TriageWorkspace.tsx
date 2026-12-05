"use client";

import React, { useMemo, useState } from "react";
import type {
  ContainmentActionId,
  FindingClassification,
  FindingId,
  FindingSeverity,
  RegulatoryPolicyId,
} from "@/lib/api/types";
import { useAttemptStore, type TriageDraftValue } from "@/lib/state/attempt-store";
import { ContainmentActionSelector } from "./ContainmentActionSelector";
import { ContainmentPriorityEditor } from "./ContainmentPriorityEditor";
import { ContainmentRationaleEditor } from "./ContainmentRationaleEditor";
import { DataSensitivitySelector } from "./DataSensitivitySelector";
import { FindingDetail } from "./FindingDetail";
import { FindingList } from "./FindingList";
import { NotificationDecisionSelector } from "./NotificationDecisionSelector";
import { PolicyMappingSelector } from "./PolicyMappingSelector";
import { useSlidingIndicator } from "@/components/shell/useSlidingIndicator";
import {
  arraysEqual,
  buildHydratedTriageMap,
  countCompletedFindings,
  moveActionInOrder,
  resolveTriageDecision,
  sanitizeContainmentOrder,
} from "./triage-helpers";

type TriageSubView = "findings" | "compliance";

export function TriageWorkspace() {
  const {
    state,
    isReadOnly,
    upsertTriageDecision,
    patchSubmissionDraft,
    setTriageDraft,
    patchSubmissionDraftState,
  } = useAttemptStore();
  const { scenario, attempt, drafts } = state;

  const [subView, setSubView] = useState<TriageSubView>("findings");
  const [selectedFindingId, setSelectedFindingId] = useState<FindingId>("F1");

  const [savingFindingId, setSavingFindingId] = useState<FindingId | null>(null);
  const [findingErrors, setFindingErrors] = useState<
    Partial<Record<FindingId, string>>
  >({});

  const [savingSensitivity, setSavingSensitivity] = useState(false);
  const [sensitivityError, setSensitivityError] = useState<string | null>(null);

  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [savingNotification, setSavingNotification] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(
    null,
  );

  const [savingActions, setSavingActions] = useState(false);
  const [actionsError, setActionsError] = useState<string | null>(null);

  const [savingOrderRationale, setSavingOrderRationale] = useState(false);
  const [orderRationaleError, setOrderRationaleError] = useState<string | null>(
    null,
  );

  const hydratedMap = useMemo(
    () => buildHydratedTriageMap(attempt?.triage_decisions ?? []),
    [attempt?.triage_decisions],
  );

  const findingDrafts = drafts.triageDecisions;

  const dirtyFindingIds = useMemo(() => {
    const dirty = new Set<FindingId>();
    for (const [id, draft] of Object.entries(findingDrafts) as Array<
      [FindingId, TriageDraftValue]
    >) {
      const server = resolveTriageDecision(id, hydratedMap);
      if (
        draft.classification !== server.classification ||
        draft.severity !== server.severity ||
        draft.notes !== (server.notes ?? "")
      ) {
        dirty.add(id);
      }
    }
    return dirty;
  }, [findingDrafts, hydratedMap]);

  const { containerRef: tablistRef, registerItem: registerTab, indicator: tabIndicator } =
    useSlidingIndicator(subView);

  if (!scenario || !attempt) {
    return null;
  }

  const findings = scenario.triage_findings;
  const activeFinding =
    findings.find((f) => f.id === selectedFindingId) ?? findings[0];
  if (!activeFinding) {
    return null;
  }

  const completedCount = countCompletedFindings(findings, hydratedMap);
  const activeServerDecision = resolveTriageDecision(
    activeFinding.id,
    hydratedMap,
  );
  const activeDraft = findingDrafts[activeFinding.id] ?? {
    classification: activeServerDecision.classification,
    severity: activeServerDecision.severity,
    notes: activeServerDecision.notes ?? "",
  };
  const isActiveFindingDirty = dirtyFindingIds.has(activeFinding.id);

  const updateFindingDraft = (
    findingId: FindingId,
    updater: (current: TriageDraftValue) => TriageDraftValue,
  ) => {
    setFindingErrors((prev) => {
      const next = { ...prev };
      delete next[findingId];
      return next;
    });
    const server = resolveTriageDecision(findingId, hydratedMap);
    const current = findingDrafts[findingId] ?? {
      classification: server.classification,
      severity: server.severity,
      notes: server.notes ?? "",
    };
    setTriageDraft(findingId, updater(current));
  };

  const handleSaveFinding = async (findingId: FindingId) => {
    if (isReadOnly) {
      return;
    }
    const server = resolveTriageDecision(findingId, hydratedMap);
    const current = findingDrafts[findingId] ?? {
      classification: server.classification,
      severity: server.severity,
      notes: server.notes ?? "",
    };
    const normalizedNotes =
      current.notes.trim() === "" ? null : current.notes;

    setSavingFindingId(findingId);
    setFindingErrors((prev) => {
      const next = { ...prev };
      delete next[findingId];
      return next;
    });
    try {
      await upsertTriageDecision(findingId, {
        classification: current.classification,
        severity: current.severity,
        notes: normalizedNotes,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to save finding triage decision.";
      setFindingErrors((prev) => ({ ...prev, [findingId]: message }));
    } finally {
      setSavingFindingId((cur) => (cur === findingId ? null : cur));
    }
  };

  const submission = attempt.submission;
  const currentSensitivity =
    drafts.dataSensitivity !== undefined
      ? drafts.dataSensitivity
      : submission.data_sensitivity;
  const isSensitivityDirty = currentSensitivity !== submission.data_sensitivity;

  const currentPolicies =
    drafts.regulatoryPolicyIds ?? submission.regulatory_policy_ids;
  const isPolicyDirty = !arraysEqual(
    currentPolicies,
    submission.regulatory_policy_ids,
  );

  const currentNotification =
    drafts.notificationDecision !== undefined
      ? drafts.notificationDecision
      : submission.notification_decision;
  const isNotificationDirty =
    currentNotification !== submission.notification_decision;

  const currentActions =
    drafts.containmentActions ?? submission.containment_actions;
  const currentOrder = sanitizeContainmentOrder(
    drafts.containmentOrder ?? submission.containment_order,
    currentActions,
  );
  const areActionsDirty = !arraysEqual(
    currentActions,
    submission.containment_actions,
  );

  const currentRationale =
    drafts.containmentRationale !== undefined
      ? drafts.containmentRationale
      : submission.containment_rationale;
  const isOrderOrRationaleDirty =
    !arraysEqual(currentOrder, submission.containment_order) ||
    currentRationale !== submission.containment_rationale;

  const handleSaveSensitivity = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingSensitivity(true);
    setSensitivityError(null);
    try {
      await patchSubmissionDraft(
        { data_sensitivity: currentSensitivity },
        "Save data sensitivity tier",
      );
    } catch (error) {
      setSensitivityError(
        error instanceof Error
          ? error.message
          : "Unable to save data sensitivity.",
      );
    } finally {
      setSavingSensitivity(false);
    }
  };

  const handleTogglePolicy = (policyId: RegulatoryPolicyId) => {
    if (isReadOnly) {
      return;
    }
    setPolicyError(null);
    const next = currentPolicies.includes(policyId)
      ? currentPolicies.filter((id) => id !== policyId)
      : [...currentPolicies, policyId];
    patchSubmissionDraftState({ regulatory_policy_ids: next });
  };

  const handleSavePolicies = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingPolicy(true);
    setPolicyError(null);
    try {
      await patchSubmissionDraft(
        { regulatory_policy_ids: currentPolicies },
        "Save regulatory and policy mapping",
      );
    } catch (error) {
      setPolicyError(
        error instanceof Error
          ? error.message
          : "Unable to save policy mapping.",
      );
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveNotification = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingNotification(true);
    setNotificationError(null);
    try {
      await patchSubmissionDraft(
        { notification_decision: currentNotification },
        "Save notification decision",
      );
    } catch (error) {
      setNotificationError(
        error instanceof Error
          ? error.message
          : "Unable to save notification decision.",
      );
    } finally {
      setSavingNotification(false);
    }
  };

  const handleToggleContainmentAction = (actionId: ContainmentActionId) => {
    if (isReadOnly) {
      return;
    }
    setActionsError(null);
    setOrderRationaleError(null);
    const nextActions = currentActions.includes(actionId)
      ? currentActions.filter((id) => id !== actionId)
      : [...currentActions, actionId];
    const nextOrder = sanitizeContainmentOrder(currentOrder, nextActions);
    patchSubmissionDraftState({
      containment_actions: nextActions,
      containment_order: nextOrder,
    });
  };

  const handleSaveActions = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingActions(true);
    setActionsError(null);
    try {
      const sanitizedOrder = sanitizeContainmentOrder(
        currentOrder,
        currentActions,
      );
      await patchSubmissionDraft(
        {
          containment_actions: currentActions,
          containment_order: sanitizedOrder,
        },
        "Save containment actions",
      );
    } catch (error) {
      setActionsError(
        error instanceof Error
          ? error.message
          : "Unable to save containment actions.",
      );
    } finally {
      setSavingActions(false);
    }
  };

  const handleMoveContainmentOrder = (
    index: number,
    direction: "up" | "down",
  ) => {
    if (isReadOnly) {
      return;
    }
    setOrderRationaleError(null);
    patchSubmissionDraftState({
      containment_order: moveActionInOrder(currentOrder, index, direction),
    });
  };

  const handleSaveOrderAndRationale = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingOrderRationale(true);
    setOrderRationaleError(null);
    try {
      const sanitizedOrder = sanitizeContainmentOrder(
        currentOrder,
        currentActions,
      );
      await patchSubmissionDraft(
        {
          containment_actions: currentActions,
          containment_order: sanitizedOrder,
          containment_rationale: currentRationale,
        },
        "Save containment order and rationale",
      );
    } catch (error) {
      setOrderRationaleError(
        error instanceof Error
          ? error.message
          : "Unable to save containment order and rationale.",
      );
    } finally {
      setSavingOrderRationale(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="cv-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <p className="cv-section-label">
            Triage &amp; Compliance Workspace
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
            Assess all {findings.length} SIEM/DLP findings ({completedCount}/
            {findings.length} classified &amp; prioritized) and determine
            compliance and containment posture.
          </p>
        </div>

        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Triage workspace views"
          className="relative inline-flex flex-wrap items-center gap-1 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] p-1"
        >
          {tabIndicator.ready ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 rounded-[var(--cv-radius-sm)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-[var(--cv-shadow-hairline)] transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={{
                transform: `translate3d(${tabIndicator.left}px, ${tabIndicator.top}px, 0)`,
                width: tabIndicator.width,
                height: tabIndicator.height,
              }}
            />
          ) : null}
          <button
            ref={registerTab("findings")}
            type="button"
            role="tab"
            aria-selected={subView === "findings"}
            onClick={() => setSubView("findings")}
            className={`relative z-10 rounded-[var(--cv-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
              subView === "findings"
                ? `${tabIndicator.ready ? "" : "border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] "}text-[var(--cv-ink-primary)]`
                : "text-[var(--cv-ink-tertiary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Findings Triage (F1–F5)
          </button>
          <button
            ref={registerTab("compliance")}
            type="button"
            role="tab"
            aria-selected={subView === "compliance"}
            onClick={() => setSubView("compliance")}
            className={`relative z-10 rounded-[var(--cv-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cv-accent-ink)] ${
              subView === "compliance"
                ? `${tabIndicator.ready ? "" : "border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] "}text-[var(--cv-ink-primary)]`
                : "text-[var(--cv-ink-tertiary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Compliance &amp; Containment
          </button>
        </div>
      </div>

      {subView === "findings" ? (
        <div className="grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)] lg:items-start">
          <FindingList
            findings={findings}
            hydratedMap={hydratedMap}
            selectedFindingId={activeFinding.id}
            dirtyFindingIds={dirtyFindingIds}
            onSelectFinding={setSelectedFindingId}
          />

          <FindingDetail
            finding={activeFinding}
            classificationOptions={scenario.classification_options}
            severityOptions={scenario.severity_options}
            classification={activeDraft.classification}
            severity={activeDraft.severity}
            notes={activeDraft.notes}
            isDirty={isActiveFindingDirty}
            isSaving={savingFindingId === activeFinding.id}
            isReadOnly={isReadOnly}
            lastSavedAt={activeServerDecision.updatedAt}
            saveError={findingErrors[activeFinding.id] ?? null}
            onChangeClassification={(next: FindingClassification | null) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                classification: next,
              }))
            }
            onChangeSeverity={(next: FindingSeverity | null) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                severity: next,
              }))
            }
            onChangeNotes={(next: string) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                notes: next,
              }))
            }
            onSaveDecision={() => void handleSaveFinding(activeFinding.id)}
          />
        </div>
      ) : (
        <div className="cv-animate-enter space-y-5">
          <DataSensitivitySelector
            options={scenario.data_sensitivity_options}
            value={currentSensitivity}
            isDirty={isSensitivityDirty}
            isSaving={savingSensitivity}
            isReadOnly={isReadOnly}
            lastSavedAt={attempt.submission_updated_at}
            saveError={sensitivityError}
            onChange={(next) => {
              setSensitivityError(null);
              patchSubmissionDraftState({ data_sensitivity: next });
            }}
            onSave={() => void handleSaveSensitivity()}
          />

          <PolicyMappingSelector
            options={scenario.regulatory_policy_options}
            selectedIds={currentPolicies}
            isDirty={isPolicyDirty}
            isSaving={savingPolicy}
            isReadOnly={isReadOnly}
            lastSavedAt={attempt.submission_updated_at}
            saveError={policyError}
            onToggle={handleTogglePolicy}
            onSave={() => void handleSavePolicies()}
          />

          <NotificationDecisionSelector
            options={scenario.notification_decision_options}
            value={currentNotification}
            isDirty={isNotificationDirty}
            isSaving={savingNotification}
            isReadOnly={isReadOnly}
            lastSavedAt={attempt.submission_updated_at}
            saveError={notificationError}
            onChange={(next) => {
              setNotificationError(null);
              patchSubmissionDraftState({ notification_decision: next });
            }}
            onSave={() => void handleSaveNotification()}
          />

          <ContainmentActionSelector
            options={scenario.containment_action_options}
            selectedIds={currentActions}
            isDirty={areActionsDirty}
            isSaving={savingActions}
            isReadOnly={isReadOnly}
            lastSavedAt={attempt.submission_updated_at}
            saveError={actionsError}
            onToggle={handleToggleContainmentAction}
            onSave={() => void handleSaveActions()}
          />

          <section
            aria-label="Containment priority order and rationale"
            className="space-y-5"
          >
            <ContainmentPriorityEditor
              options={scenario.containment_action_options}
              orderedIds={currentOrder}
              disabled={isReadOnly || savingOrderRationale || savingActions}
              onMove={handleMoveContainmentOrder}
              onRemoveAction={handleToggleContainmentAction}
            />

            <ContainmentRationaleEditor
              rationale={currentRationale}
              isDirty={isOrderOrRationaleDirty}
              isSaving={savingOrderRationale}
              isReadOnly={isReadOnly}
              lastSavedAt={attempt.submission_updated_at}
              saveError={orderRationaleError}
              onChangeRationale={(next) => {
                setOrderRationaleError(null);
                patchSubmissionDraftState({ containment_rationale: next });
              }}
              onSaveOrderAndRationale={() =>
                void handleSaveOrderAndRationale()
              }
            />
          </section>
        </div>
      )}
    </div>
  );
}
