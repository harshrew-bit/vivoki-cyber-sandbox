"use client";

import React, { useMemo, useState } from "react";
import type { FactOrAssumption, FactStatementId } from "@/lib/api/types";
import { useAttemptStore } from "@/lib/state/attempt-store";
import type { ActiveWorkspaceSection } from "@/components/shell/WorkspaceNav";
import { FactVsAssumptionPanel } from "./FactVsAssumptionPanel";
import { PostSubmissionResults } from "./PostSubmissionResults";
import { PreSubmissionReview } from "./PreSubmissionReview";
import { SubmitConfirmationPanel } from "./SubmitConfirmationPanel";
import {
  buildPreSubmissionReviewData,
  collectUnsavedDraftEntries,
  fvaMapsEqual,
} from "./summary-helpers";

export interface AssessmentSummaryProps {
  onNavigateSection?: (section: ActiveWorkspaceSection) => void;
}

export function AssessmentSummary({
  onNavigateSection = () => {},
}: AssessmentSummaryProps) {
  const {
    state,
    isReadOnly,
    isMutating,
    patchSubmissionDraft,
    patchSubmissionDraftState,
    submitAttempt,
  } = useAttemptStore();

  const { scenario, attempt, drafts } = state;

  const [savingFva, setSavingFva] = useState(false);
  const [fvaError, setFvaError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const reviewData = useMemo(() => {
    if (!scenario || !attempt) {
      return null;
    }
    return buildPreSubmissionReviewData(scenario, attempt);
  }, [scenario, attempt]);

  const unsavedDrafts = useMemo(() => {
    if (!attempt) {
      return [];
    }
    return collectUnsavedDraftEntries(drafts, attempt);
  }, [drafts, attempt]);

  if (!scenario || !attempt || !reviewData) {
    return null;
  }

  const currentFva = drafts.fva ?? attempt.submission.fact_vs_assumption;
  const isFvaDirty =
    drafts.fva !== undefined &&
    !fvaMapsEqual(drafts.fva, attempt.submission.fact_vs_assumption);

  const handleChangeFvaStatement = (
    statementId: FactStatementId,
    choice: FactOrAssumption | null,
  ) => {
    if (isReadOnly) {
      return;
    }
    setFvaError(null);
    patchSubmissionDraftState({
      fact_vs_assumption: {
        ...currentFva,
        [statementId]: choice,
      },
    });
  };

  const handleSaveFva = async () => {
    if (isReadOnly) {
      return;
    }
    setSavingFva(true);
    setFvaError(null);
    try {
      await patchSubmissionDraft(
        { fact_vs_assumption: currentFva },
        "Save fact-vs-assumption classifications",
      );
    } catch (error) {
      setFvaError(
        error instanceof Error
          ? error.message
          : "Unable to save Fact-vs-Assumption classifications.",
      );
    } finally {
      setSavingFva(false);
    }
  };

  const handleConfirmSubmit = async () => {
    setSubmitError(null);
    try {
      await submitAttempt();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "Submission failed. Please review your state and retry.",
      );
      throw error;
    }
  };

  if (attempt.status === "submitted" && attempt.result) {
    return (
      <div className="space-y-6">
        <PostSubmissionResults result={attempt.result} />
        <FactVsAssumptionPanel
          statements={scenario.fact_vs_assumption_statements}
          values={attempt.submission.fact_vs_assumption}
          isDirty={false}
          isSaving={false}
          isReadOnly={true}
          lastSavedAt={attempt.submission_updated_at}
          saveError={null}
          onChangeStatement={() => {}}
          onSave={() => {}}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <FactVsAssumptionPanel
        statements={scenario.fact_vs_assumption_statements}
        values={currentFva}
        isDirty={isFvaDirty}
        isSaving={savingFva}
        isReadOnly={isReadOnly}
        lastSavedAt={attempt.submission_updated_at}
        saveError={fvaError}
        onChangeStatement={handleChangeFvaStatement}
        onSave={() => void handleSaveFva()}
      />

      <PreSubmissionReview
        review={reviewData}
        unsavedDrafts={unsavedDrafts}
        onNavigateSection={onNavigateSection}
      />

      <SubmitConfirmationPanel
        unsavedDrafts={unsavedDrafts}
        isMutating={isMutating}
        isReadOnly={isReadOnly}
        submitError={submitError}
        onNavigateSection={onNavigateSection}
        onConfirmSubmit={handleConfirmSubmit}
      />
    </div>
  );
}
