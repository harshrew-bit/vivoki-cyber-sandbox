"use client";

import React, { useMemo, useState } from "react";
import type {
  ContainmentActionId,
  DataSensitivityTier,
  FindingClassification,
  FindingId,
  FindingSeverity,
  NotificationDecisionId,
  RegulatoryPolicyId,
} from "@/lib/api/types";
import { useAttemptStore } from "@/lib/state/attempt-store";
import { ContainmentActionSelector } from "./ContainmentActionSelector";
import { ContainmentPriorityEditor } from "./ContainmentPriorityEditor";
import { ContainmentRationaleEditor } from "./ContainmentRationaleEditor";
import { DataSensitivitySelector } from "./DataSensitivitySelector";
import { FindingDetail } from "./FindingDetail";
import { FindingList } from "./FindingList";
import { NotificationDecisionSelector } from "./NotificationDecisionSelector";
import { PolicyMappingSelector } from "./PolicyMappingSelector";
import {
  arraysEqual,
  buildHydratedTriageMap,
  countCompletedFindings,
  moveActionInOrder,
  resolveTriageDecision,
  sanitizeContainmentOrder,
} from "./triage-helpers";

type TriageSubView = "findings" | "compliance";

interface FindingDraft {
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string;
}

export function TriageWorkspace() {
  const { state, isReadOnly, upsertTriageDecision, patchSubmissionDraft } =
    useAttemptStore();
  const { scenario, attempt } = state;

  const [subView, setSubView] = useState<TriageSubView>("findings");
  const [selectedFindingId, setSelectedFindingId] = useState<FindingId>("F1");

  // Finding triage drafts lifted per FindingId
  const [findingDrafts, setFindingDrafts] = useState<
    Partial<Record<FindingId, FindingDraft>>
  >({});
  const [savingFindingId, setSavingFindingId] = useState<FindingId | null>(null);
  const [findingErrors, setFindingErrors] = useState<
    Partial<Record<FindingId, string>>
  >({});

  // Independent dirty overrides for incident-level compliance & containment submission fields
  const [sensitivityDraft, setSensitivityDraft] = useState<
    DataSensitivityTier | null | undefined
  >(undefined);
  const [savingSensitivity, setSavingSensitivity] = useState(false);
  const [sensitivityError, setSensitivityError] = useState<string | null>(null);

  const [policyDraft, setPolicyDraft] = useState<
    RegulatoryPolicyId[] | undefined
  >(undefined);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [notificationDraft, setNotificationDraft] = useState<
    NotificationDecisionId | null | undefined
  >(undefined);
  const [savingNotification, setSavingNotification] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(
    null,
  );

  const [containmentActionsDraft, setContainmentActionsDraft] = useState<
    ContainmentActionId[] | undefined
  >(undefined);
  const [savingActions, setSavingActions] = useState(false);
  const [actionsError, setActionsError] = useState<string | null>(null);

  const [containmentOrderDraft, setContainmentOrderDraft] = useState<
    ContainmentActionId[] | undefined
  >(undefined);
  const [rationaleDraft, setRationaleDraft] = useState<string | undefined>(
    undefined,
  );
  const [savingOrderRationale, setSavingOrderRationale] = useState(false);
  const [orderRationaleError, setOrderRationaleError] = useState<string | null>(
    null,
  );

  const hydratedMap = useMemo(
    () => buildHydratedTriageMap(attempt?.triage_decisions ?? []),
    [attempt?.triage_decisions],
  );

  const dirtyFindingIds = useMemo(() => {
    const dirty = new Set<FindingId>();
    for (const [id, draft] of Object.entries(findingDrafts) as Array<
      [FindingId, FindingDraft]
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
    updater: (current: FindingDraft) => FindingDraft,
  ) => {
    setFindingErrors((prev) => {
      const next = { ...prev };
      delete next[findingId];
      return next;
    });
    setFindingDrafts((prev) => {
      const server = resolveTriageDecision(findingId, hydratedMap);
      const current = prev[findingId] ?? {
        classification: server.classification,
        severity: server.severity,
        notes: server.notes ?? "",
      };
      return { ...prev, [findingId]: updater(current) };
    });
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
      setFindingDrafts((prev) => {
        const next = { ...prev };
        delete next[findingId];
        return next;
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

  // Resolved compliance & containment working values
  const submission = attempt.submission;
  const currentSensitivity =
    sensitivityDraft !== undefined
      ? sensitivityDraft
      : submission.data_sensitivity;
  const isSensitivityDirty = currentSensitivity !== submission.data_sensitivity;

  const currentPolicies = policyDraft ?? submission.regulatory_policy_ids;
  const isPolicyDirty = !arraysEqual(
    currentPolicies,
    submission.regulatory_policy_ids,
  );

  const currentNotification =
    notificationDraft !== undefined
      ? notificationDraft
      : submission.notification_decision;
  const isNotificationDirty =
    currentNotification !== submission.notification_decision;

  const currentActions =
    containmentActionsDraft ?? submission.containment_actions;
  const currentOrder = sanitizeContainmentOrder(
    containmentOrderDraft ?? submission.containment_order,
    currentActions,
  );
  const areActionsDirty = !arraysEqual(
    currentActions,
    submission.containment_actions,
  );

  const currentRationale =
    rationaleDraft !== undefined
      ? rationaleDraft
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
      setSensitivityDraft(undefined);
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
    setPolicyDraft(next);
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
      setPolicyDraft(undefined);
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
      setNotificationDraft(undefined);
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
    setContainmentActionsDraft(nextActions);
    setContainmentOrderDraft(nextOrder);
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
      setContainmentActionsDraft(undefined);
      setContainmentOrderDraft(undefined);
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
    setContainmentOrderDraft(
      moveActionInOrder(currentOrder, index, direction),
    );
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
      setContainmentActionsDraft(undefined);
      setContainmentOrderDraft(undefined);
      setRationaleDraft(undefined);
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
      <div className="flex flex-col gap-3 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-4 shadow-[var(--cv-shadow-hairline)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Triage &amp; Compliance Workspace
          </p>
          <p className="mt-0.5 text-xs text-[var(--cv-ink-secondary)]">
            Assess all {findings.length} SIEM/DLP findings ({completedCount}/
            {findings.length} classified &amp; prioritized) and determine
            compliance and containment posture.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Triage workspace views"
          className="flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === "findings"}
            onClick={() => setSubView("findings")}
            className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs font-medium ${
              subView === "findings"
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Findings Triage (F1–F5)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === "compliance"}
            onClick={() => setSubView("compliance")}
            className={`rounded-[var(--cv-radius-sm)] border px-3 py-1.5 text-xs font-medium ${
              subView === "compliance"
                ? "border-[var(--cv-accent-ink)] bg-[var(--cv-accent-ink)] text-[var(--cv-ink-inverse)]"
                : "border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink-secondary)] hover:text-[var(--cv-ink-primary)]"
            }`}
          >
            Compliance &amp; Containment
          </button>
        </div>
      </div>

      {subView === "findings" ? (
        <div className="grid gap-5 lg:grid-cols-[310px_minmax(0,1fr)] lg:items-start">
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
            onChangeClassification={(next) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                classification: next,
              }))
            }
            onChangeSeverity={(next) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                severity: next,
              }))
            }
            onChangeNotes={(next) =>
              updateFindingDraft(activeFinding.id, (cur) => ({
                ...cur,
                notes: next,
              }))
            }
            onSaveDecision={() => void handleSaveFinding(activeFinding.id)}
          />
        </div>
      ) : (
        <div className="space-y-6 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6">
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
              setSensitivityDraft(next);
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
              setNotificationDraft(next);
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
                setRationaleDraft(next);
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
