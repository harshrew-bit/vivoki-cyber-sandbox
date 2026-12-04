"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { apiClient, ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type {
  AssessmentSubmissionPayload,
  AttemptHydrationResponse,
  CandidateScenarioResponse,
  EvidenceId,
  EvidenceMutationResponse,
  FindingClassification,
  FindingId,
  FindingSeverity,
  InboxReplyMutationResponse,
  InboxThreadMutationResponse,
  InboxThreadStatus,
  SubmissionDraftMutationResponse,
  SubmitAttemptResponse,
  ThreadId,
  TriageMutationResponse,
} from "@/lib/api/types";
import {
  clearStoredAttemptId,
  setStoredAttemptId,
} from "@/lib/storage/attempt-storage";
import {
  ConflictAbortedQueueError,
  ReadOnlyAttemptError,
  SerializedRevisionQueue,
} from "./mutation-queue";

export interface ConflictNotice {
  message: string;
  actionLabel: string;
  previousRevision: number;
  serverRevision: number | null;
}

export interface AttemptStoreState {
  attemptId: string;
  scenario: CandidateScenarioResponse | null;
  attempt: AttemptHydrationResponse | null;
  loadStatus: "idle" | "loading" | "ready" | "not_found" | "error";
  loadError: string | null;
  inFlightCount: number;
  mutationError: string | null;
  conflict: ConflictNotice | null;
}

type AttemptStoreAction =
  | { type: "HYDRATE_START"; attemptId: string }
  | {
      type: "HYDRATE_SUCCESS";
      scenario: CandidateScenarioResponse;
      attempt: AttemptHydrationResponse;
      clearConflict?: boolean;
    }
  | { type: "HYDRATE_NOT_FOUND"; message: string }
  | { type: "HYDRATE_ERROR"; message: string }
  | { type: "MUTATION_START" }
  | { type: "MUTATION_END" }
  | { type: "MUTATION_ERROR"; message: string }
  | { type: "CLEAR_MUTATION_ERROR" }
  | { type: "SET_CONFLICT"; conflict: ConflictNotice }
  | { type: "CLEAR_CONFLICT" }
  | { type: "APPLY_EVIDENCE_MUTATION"; payload: EvidenceMutationResponse }
  | { type: "APPLY_TRIAGE_MUTATION"; payload: TriageMutationResponse }
  | { type: "APPLY_INBOX_REPLY_MUTATION"; payload: InboxReplyMutationResponse }
  | { type: "APPLY_INBOX_STATUS_MUTATION"; payload: InboxThreadMutationResponse }
  | { type: "APPLY_SUBMISSION_DRAFT_MUTATION"; payload: SubmissionDraftMutationResponse }
  | { type: "APPLY_SUBMIT_ATTEMPT"; payload: SubmitAttemptResponse };

function upsertByKey<T>(
  items: T[],
  matches: (item: T) => boolean,
  nextItem: T,
): T[] {
  const index = items.findIndex(matches);
  if (index === -1) {
    return [...items, nextItem];
  }
  const updated = [...items];
  updated[index] = nextItem;
  return updated;
}

export function attemptStoreReducer(
  state: AttemptStoreState,
  action: AttemptStoreAction,
): AttemptStoreState {
  switch (action.type) {
    case "HYDRATE_START":
      return {
        ...state,
        attemptId: action.attemptId,
        loadStatus: "loading",
        loadError: null,
        mutationError: null,
      };
    case "HYDRATE_SUCCESS":
      return {
        ...state,
        attemptId: action.attempt.attempt_id,
        scenario: action.scenario,
        attempt: action.attempt,
        loadStatus: "ready",
        loadError: null,
        conflict: action.clearConflict === false ? state.conflict : null,
      };
    case "HYDRATE_NOT_FOUND":
      return {
        ...state,
        attempt: null,
        loadStatus: "not_found",
        loadError: action.message,
      };
    case "HYDRATE_ERROR":
      return {
        ...state,
        loadStatus: "error",
        loadError: action.message,
      };
    case "MUTATION_START":
      return {
        ...state,
        inFlightCount: state.inFlightCount + 1,
        mutationError: null,
      };
    case "MUTATION_END":
      return {
        ...state,
        inFlightCount: Math.max(0, state.inFlightCount - 1),
      };
    case "MUTATION_ERROR":
      return {
        ...state,
        mutationError: action.message,
      };
    case "CLEAR_MUTATION_ERROR":
      return {
        ...state,
        mutationError: null,
      };
    case "SET_CONFLICT":
      return {
        ...state,
        conflict: action.conflict,
      };
    case "CLEAR_CONFLICT":
      return {
        ...state,
        conflict: null,
      };
    case "APPLY_EVIDENCE_MUTATION": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          revision: p.revision,
          evidence_items: upsertByKey(
            state.attempt.evidence_items,
            (item) => item.evidence_id === p.evidence_id,
            {
              evidence_id: p.evidence_id,
              opened_at: p.opened_at,
              flag_status: p.flag_status,
              notes: p.notes,
              updated_at: p.updated_at,
            },
          ),
        },
      };
    }
    case "APPLY_TRIAGE_MUTATION": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          revision: p.revision,
          triage_decisions: upsertByKey(
            state.attempt.triage_decisions,
            (item) => item.finding_id === p.finding_id,
            {
              finding_id: p.finding_id,
              classification: p.classification,
              severity: p.severity,
              notes: p.notes,
              updated_at: p.updated_at,
            },
          ),
        },
      };
    }
    case "APPLY_INBOX_REPLY_MUTATION": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          revision: p.revision,
          inbox_threads: state.attempt.inbox_threads.map((thread) =>
            thread.thread_id === p.thread_id
              ? {
                  ...thread,
                  // Backend repository transitions thread.status to "replied" on reply persistence.
                  status: "replied",
                  replies: [
                    ...thread.replies,
                    {
                      reply_id: p.reply_id,
                      thread_id: p.thread_id,
                      reply_text: p.reply_text,
                      submitted_at: p.submitted_at,
                    },
                  ],
                }
              : thread,
          ),
        },
      };
    }
    case "APPLY_INBOX_STATUS_MUTATION": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          revision: p.revision,
          inbox_threads: state.attempt.inbox_threads.map((thread) =>
            thread.thread_id === p.thread_id
              ? { ...thread, status: p.status }
              : thread,
          ),
        },
      };
    }
    case "APPLY_SUBMISSION_DRAFT_MUTATION": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          revision: p.revision,
          submission: {
            correlated_evidence_ids: p.correlated_evidence_ids,
            timeline_note: p.timeline_note,
            fact_vs_assumption: p.fact_vs_assumption,
            data_sensitivity: p.data_sensitivity,
            regulatory_policy_ids: p.regulatory_policy_ids,
            notification_decision: p.notification_decision,
            containment_actions: p.containment_actions,
            containment_order: p.containment_order,
            containment_rationale: p.containment_rationale,
          },
          submission_updated_at: p.updated_at,
        },
      };
    }
    case "APPLY_SUBMIT_ATTEMPT": {
      if (!state.attempt) {
        return state;
      }
      const p = action.payload;
      return {
        ...state,
        attempt: {
          ...state.attempt,
          status: p.status,
          revision: p.revision,
          submitted_at: p.submitted_at,
          result: p,
        },
      };
    }
    default:
      return state;
  }
}

export interface AttemptStoreContextValue {
  state: AttemptStoreState;
  isReadOnly: boolean;
  isMutating: boolean;
  rehydrate: () => Promise<void>;
  dismissConflict: () => void;
  dismissMutationError: () => void;
  openEvidence: (
    evidenceId: EvidenceId,
    openedAt?: string | null,
  ) => Promise<EvidenceMutationResponse>;
  flagEvidence: (
    evidenceId: EvidenceId,
    flagStatus: EvidenceMutationResponse["flag_status"],
  ) => Promise<EvidenceMutationResponse>;
  updateEvidenceNotes: (
    evidenceId: EvidenceId,
    notes: string | null,
  ) => Promise<EvidenceMutationResponse>;
  upsertTriageDecision: (
    findingId: FindingId,
    input: {
      classification: FindingClassification | null;
      severity: FindingSeverity | null;
      notes?: string | null;
    },
  ) => Promise<TriageMutationResponse>;
  createInboxReply: (
    threadId: ThreadId,
    replyText: string,
    submittedAt?: string | null,
  ) => Promise<InboxReplyMutationResponse>;
  updateInboxThreadStatus: (
    threadId: ThreadId,
    status: InboxThreadStatus,
  ) => Promise<InboxThreadMutationResponse>;
  saveSubmissionDraft: (
    submission: AssessmentSubmissionPayload,
  ) => Promise<SubmissionDraftMutationResponse>;
  patchSubmissionDraft: (
    patch: Partial<AssessmentSubmissionPayload>,
    actionLabel?: string,
  ) => Promise<SubmissionDraftMutationResponse>;
  submitAttempt: (
    submission?: AssessmentSubmissionPayload | null,
  ) => Promise<SubmitAttemptResponse>;
}

const AttemptStoreContext = createContext<AttemptStoreContextValue | null>(null);

export interface AttemptStoreProviderProps {
  attemptId: string;
  client?: CloudVaultApiClient;
  initialScenario?: CandidateScenarioResponse | null;
  children: React.ReactNode;
}

export function AttemptStoreProvider({
  attemptId,
  client = apiClient,
  initialScenario = null,
  children,
}: AttemptStoreProviderProps) {
  const [state, dispatch] = useReducer(attemptStoreReducer, {
    attemptId,
    scenario: initialScenario,
    attempt: null,
    loadStatus: "idle",
    loadError: null,
    inFlightCount: 0,
    mutationError: null,
    conflict: null,
  });

  const queueRef = useRef<SerializedRevisionQueue>(new SerializedRevisionQueue());
  const scenarioRef = useRef<CandidateScenarioResponse | null>(initialScenario);
  const submissionRef = useRef<AssessmentSubmissionPayload | null>(null);

  useEffect(() => {
    scenarioRef.current = state.scenario;
  }, [state.scenario]);

  const hydrateAttempt = useCallback(
    async (
      targetAttemptId: string,
      options: { preserveConflict?: boolean; signal?: AbortSignal } = {},
    ) => {
      if (!options.preserveConflict) {
        dispatch({ type: "HYDRATE_START", attemptId: targetAttemptId });
      }
      try {
        const [scenario, attempt] = await Promise.all([
          scenarioRef.current
            ? Promise.resolve(scenarioRef.current)
            : client.getScenario(options.signal),
          client.getAttempt(targetAttemptId, options.signal),
        ]);

        if (options.signal?.aborted) {
          return;
        }

        queueRef.current.syncState(attempt.revision, attempt.status === "submitted");
        submissionRef.current = attempt.submission;
        if (attempt.status === "in_progress") {
          setStoredAttemptId(attempt.attempt_id);
        }

        dispatch({
          type: "HYDRATE_SUCCESS",
          scenario,
          attempt,
          clearConflict: !options.preserveConflict,
        });
      } catch (error) {
        if (error instanceof ApiClientError && error.kind === "aborted") {
          return;
        }
        if (error instanceof ApiClientError && error.isNotFound) {
          clearStoredAttemptId();
          dispatch({
            type: "HYDRATE_NOT_FOUND",
            message: error.message || "Assessment attempt not found.",
          });
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : "Unable to load assessment attempt.";
        dispatch({ type: "HYDRATE_ERROR", message });
      }
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    queueRef.current = new SerializedRevisionQueue();
    void hydrateAttempt(attemptId, { signal: controller.signal });
    return () => {
      controller.abort();
    };
  }, [attemptId, hydrateAttempt]);

  const runMutation = useCallback(
    async <TResult,>(
      actionLabel: string,
      execute: (expectedRevision: number) => Promise<{
        result: TResult;
        nextRevision: number;
      }>,
      applyAction: (result: TResult) => AttemptStoreAction,
    ): Promise<TResult> => {
      dispatch({ type: "MUTATION_START" });
      try {
        const result = await queueRef.current.enqueue(actionLabel, execute);
        dispatch(applyAction(result));
        if (applyAction(result).type === "APPLY_SUBMIT_ATTEMPT") {
          queueRef.current.syncState(
            (result as unknown as SubmitAttemptResponse).revision,
            true,
          );
        }
        return result;
      } catch (error) {
        if (error instanceof ReadOnlyAttemptError) {
          dispatch({ type: "MUTATION_ERROR", message: error.message });
          throw error;
        }
        if (error instanceof ConflictAbortedQueueError) {
          throw error;
        }
        if (
          error instanceof ApiClientError &&
          (error.isRevisionConflict || error.isAlreadySubmitted)
        ) {
          const previousRevision = queueRef.current.getConfirmedRevision();
          await hydrateAttempt(attemptId, { preserveConflict: true });
          const refreshedRevision = queueRef.current.getConfirmedRevision();
          dispatch({
            type: "SET_CONFLICT",
            conflict: {
              actionLabel,
              previousRevision,
              serverRevision: refreshedRevision > 0 ? refreshedRevision : null,
              message: error.isAlreadySubmitted
                ? "This attempt has already been submitted. The workspace has been refreshed into read-only mode."
                : "A newer revision exists on the server. Your workspace has been rehydrated to the latest saved state without replaying conflicting edits.",
            },
          });
          throw error;
        }
        const message =
          error instanceof Error
            ? error.message
            : "Unable to save workspace change.";
        dispatch({ type: "MUTATION_ERROR", message });
        throw error;
      } finally {
        dispatch({ type: "MUTATION_END" });
      }
    },
    [attemptId, hydrateAttempt],
  );

  const openEvidence = useCallback(
    (evidenceId: EvidenceId, openedAt?: string | null) =>
      runMutation(
        `Open evidence ${evidenceId}`,
        async (expectedRevision) => {
          const result = await client.openEvidence(attemptId, evidenceId, {
            expected_revision: expectedRevision,
            opened_at: openedAt,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_EVIDENCE_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const flagEvidence = useCallback(
    (
      evidenceId: EvidenceId,
      flagStatus: EvidenceMutationResponse["flag_status"],
    ) =>
      runMutation(
        `Flag evidence ${evidenceId}`,
        async (expectedRevision) => {
          const result = await client.flagEvidence(attemptId, evidenceId, {
            expected_revision: expectedRevision,
            flag_status: flagStatus,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_EVIDENCE_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const updateEvidenceNotes = useCallback(
    (evidenceId: EvidenceId, notes: string | null) =>
      runMutation(
        `Save notes for ${evidenceId}`,
        async (expectedRevision) => {
          const result = await client.updateEvidenceNotes(attemptId, evidenceId, {
            expected_revision: expectedRevision,
            notes,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_EVIDENCE_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const upsertTriageDecision = useCallback(
    (
      findingId: FindingId,
      input: {
        classification: FindingClassification | null;
        severity: FindingSeverity | null;
        notes?: string | null;
      },
    ) =>
      runMutation(
        `Save triage for ${findingId}`,
        async (expectedRevision) => {
          const result = await client.upsertTriageDecision(attemptId, findingId, {
            expected_revision: expectedRevision,
            classification: input.classification,
            severity: input.severity,
            notes: input.notes,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_TRIAGE_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const createInboxReply = useCallback(
    (threadId: ThreadId, replyText: string, submittedAt?: string | null) =>
      runMutation(
        `Reply to thread ${threadId}`,
        async (expectedRevision) => {
          const result = await client.createInboxReply(attemptId, threadId, {
            expected_revision: expectedRevision,
            reply_text: replyText,
            submitted_at: submittedAt,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_INBOX_REPLY_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const updateInboxThreadStatus = useCallback(
    (threadId: ThreadId, status: InboxThreadStatus) =>
      runMutation(
        `Update thread ${threadId} status`,
        async (expectedRevision) => {
          const result = await client.updateInboxThreadStatus(attemptId, threadId, {
            expected_revision: expectedRevision,
            status,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_INBOX_STATUS_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const extractSubmissionPayload = (
    p: SubmissionDraftMutationResponse,
  ): AssessmentSubmissionPayload => ({
    correlated_evidence_ids: p.correlated_evidence_ids,
    timeline_note: p.timeline_note,
    fact_vs_assumption: p.fact_vs_assumption,
    data_sensitivity: p.data_sensitivity,
    regulatory_policy_ids: p.regulatory_policy_ids,
    notification_decision: p.notification_decision,
    containment_actions: p.containment_actions,
    containment_order: p.containment_order,
    containment_rationale: p.containment_rationale,
  });

  const saveSubmissionDraft = useCallback(
    (submission: AssessmentSubmissionPayload) =>
      runMutation(
        "Save submission draft",
        async (expectedRevision) => {
          const result = await client.saveSubmissionDraft(attemptId, {
            expected_revision: expectedRevision,
            submission,
          });
          submissionRef.current = extractSubmissionPayload(result);
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_SUBMISSION_DRAFT_MUTATION", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const patchSubmissionDraft = useCallback(
    (
      patch: Partial<AssessmentSubmissionPayload>,
      actionLabel = "Update submission draft",
    ) =>
      runMutation(
        actionLabel,
        async (expectedRevision) => {
          const base = submissionRef.current ?? state.attempt?.submission;
          if (!base) {
            throw new Error("Cannot update submission draft before hydration.");
          }
          const nextSubmission: AssessmentSubmissionPayload = {
            ...base,
            ...patch,
          };
          const result = await client.saveSubmissionDraft(attemptId, {
            expected_revision: expectedRevision,
            submission: nextSubmission,
          });
          submissionRef.current = extractSubmissionPayload(result);
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_SUBMISSION_DRAFT_MUTATION", payload }),
      ),
    [attemptId, client, runMutation, state.attempt?.submission],
  );

  const submitAttempt = useCallback(
    (submission?: AssessmentSubmissionPayload | null) =>
      runMutation(
        "Submit assessment",
        async (expectedRevision) => {
          const result = await client.submitAttempt(attemptId, {
            expected_revision: expectedRevision,
            submission,
          });
          return { result, nextRevision: result.revision };
        },
        (payload) => ({ type: "APPLY_SUBMIT_ATTEMPT", payload }),
      ),
    [attemptId, client, runMutation],
  );

  const rehydrate = useCallback(async () => {
    await hydrateAttempt(attemptId, { preserveConflict: false });
  }, [attemptId, hydrateAttempt]);

  const dismissConflict = useCallback(() => {
    dispatch({ type: "CLEAR_CONFLICT" });
  }, []);

  const dismissMutationError = useCallback(() => {
    dispatch({ type: "CLEAR_MUTATION_ERROR" });
  }, []);

  const value = useMemo<AttemptStoreContextValue>(
    () => ({
      state,
      isReadOnly: state.attempt?.status === "submitted",
      isMutating: state.inFlightCount > 0,
      rehydrate,
      dismissConflict,
      dismissMutationError,
      openEvidence,
      flagEvidence,
      updateEvidenceNotes,
      upsertTriageDecision,
      createInboxReply,
      updateInboxThreadStatus,
      saveSubmissionDraft,
      patchSubmissionDraft,
      submitAttempt,
    }),
    [
      state,
      rehydrate,
      dismissConflict,
      dismissMutationError,
      openEvidence,
      flagEvidence,
      updateEvidenceNotes,
      upsertTriageDecision,
      createInboxReply,
      updateInboxThreadStatus,
      saveSubmissionDraft,
      patchSubmissionDraft,
      submitAttempt,
    ],
  );

  return (
    <AttemptStoreContext.Provider value={value}>
      {children}
    </AttemptStoreContext.Provider>
  );
}

export function useAttemptStore(): AttemptStoreContextValue {
  const ctx = useContext(AttemptStoreContext);
  if (!ctx) {
    throw new Error("useAttemptStore must be used inside an AttemptStoreProvider.");
  }
  return ctx;
}
