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
  ContainmentActionId,
  DataSensitivityTier,
  EvidenceId,
  EvidenceMutationResponse,
  FactOrAssumption,
  FactStatementId,
  FindingClassification,
  FindingId,
  FindingSeverity,
  InboxReplyMutationResponse,
  InboxThreadMutationResponse,
  InboxThreadStatus,
  NotificationDecisionId,
  RegulatoryPolicyId,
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

export interface TriageDraftValue {
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string;
}

export interface WorkspaceDraftState {
  evidenceNotes: Partial<Record<EvidenceId, string>>;
  correlatedEvidenceIds?: EvidenceId[];
  timelineNote?: string;
  fva?: Partial<Record<FactStatementId, FactOrAssumption | null>>;
  triageDecisions: Partial<Record<FindingId, TriageDraftValue>>;
  dataSensitivity?: DataSensitivityTier | null;
  regulatoryPolicyIds?: RegulatoryPolicyId[];
  notificationDecision?: NotificationDecisionId | null;
  containmentActions?: ContainmentActionId[];
  containmentOrder?: ContainmentActionId[];
  containmentRationale?: string;
  inboxReplies: Partial<Record<ThreadId, string>>;
}

export type SubmissionDraftKey = keyof AssessmentSubmissionPayload;

export const EMPTY_WORKSPACE_DRAFTS: WorkspaceDraftState = {
  evidenceNotes: {},
  triageDecisions: {},
  inboxReplies: {},
};

export interface AttemptStoreState {
  attemptId: string;
  scenario: CandidateScenarioResponse | null;
  attempt: AttemptHydrationResponse | null;
  drafts: WorkspaceDraftState;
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
  | { type: "SET_EVIDENCE_NOTE_DRAFT"; evidenceId: EvidenceId; notes?: string }
  | { type: "CLEAR_EVIDENCE_NOTE_DRAFT"; evidenceId: EvidenceId }
  | { type: "SET_TRIAGE_DRAFT"; findingId: FindingId; draft: TriageDraftValue }
  | { type: "CLEAR_TRIAGE_DRAFT"; findingId: FindingId }
  | { type: "SET_INBOX_REPLY_DRAFT"; threadId: ThreadId; replyText: string }
  | { type: "CLEAR_INBOX_REPLY_DRAFT"; threadId: ThreadId }
  | { type: "PATCH_SUBMISSION_DRAFTS"; patch: Partial<AssessmentSubmissionPayload> }
  | { type: "CLEAR_SUBMISSION_DRAFT_KEYS"; keys: SubmissionDraftKey[] }
  | { type: "APPLY_EVIDENCE_MUTATION"; payload: EvidenceMutationResponse }
  | { type: "APPLY_TRIAGE_MUTATION"; payload: TriageMutationResponse }
  | { type: "APPLY_INBOX_REPLY_MUTATION"; payload: InboxReplyMutationResponse }
  | { type: "APPLY_INBOX_STATUS_MUTATION"; payload: InboxThreadMutationResponse }
  | { type: "APPLY_SUBMISSION_DRAFT_MUTATION"; payload: SubmissionDraftMutationResponse }
  | {
      type: "APPLY_SUBMIT_ATTEMPT";
      payload: SubmitAttemptResponse;
      submissionOverride?: AssessmentSubmissionPayload | null;
    };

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

function clearSubmissionDraftKeys(
  drafts: WorkspaceDraftState,
  keys: SubmissionDraftKey[],
): WorkspaceDraftState {
  const next = { ...drafts };
  for (const key of keys) {
    switch (key) {
      case "correlated_evidence_ids":
        delete next.correlatedEvidenceIds;
        break;
      case "timeline_note":
        delete next.timelineNote;
        break;
      case "fact_vs_assumption":
        delete next.fva;
        break;
      case "data_sensitivity":
        delete next.dataSensitivity;
        break;
      case "regulatory_policy_ids":
        delete next.regulatoryPolicyIds;
        break;
      case "notification_decision":
        delete next.notificationDecision;
        break;
      case "containment_actions":
        delete next.containmentActions;
        break;
      case "containment_order":
        delete next.containmentOrder;
        break;
      case "containment_rationale":
        delete next.containmentRationale;
        break;
    }
  }
  return next;
}

export function attemptStoreReducer(
  state: AttemptStoreState,
  action: AttemptStoreAction,
): AttemptStoreState {
  switch (action.type) {
    case "HYDRATE_START": {
      const switchedAttempt = state.attemptId !== action.attemptId;
      return {
        ...state,
        attemptId: action.attemptId,
        drafts: switchedAttempt
          ? { evidenceNotes: {}, triageDecisions: {}, inboxReplies: {} }
          : state.drafts,
        loadStatus: "loading",
        loadError: null,
        mutationError: null,
      };
    }
    case "HYDRATE_SUCCESS": {
      const switchedAttempt =
        state.attempt !== null &&
        state.attempt.attempt_id !== action.attempt.attempt_id;
      return {
        ...state,
        attemptId: action.attempt.attempt_id,
        scenario: action.scenario,
        attempt: action.attempt,
        drafts: switchedAttempt
          ? { evidenceNotes: {}, triageDecisions: {}, inboxReplies: {} }
          : state.drafts,
        loadStatus: "ready",
        loadError: null,
        conflict: action.clearConflict === false ? state.conflict : null,
      };
    }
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
    case "SET_EVIDENCE_NOTE_DRAFT": {
      const nextNotes = { ...state.drafts.evidenceNotes };
      if (action.notes === undefined) {
        delete nextNotes[action.evidenceId];
      } else {
        nextNotes[action.evidenceId] = action.notes;
      }
      return {
        ...state,
        drafts: { ...state.drafts, evidenceNotes: nextNotes },
      };
    }
    case "CLEAR_EVIDENCE_NOTE_DRAFT": {
      const nextNotes = { ...state.drafts.evidenceNotes };
      delete nextNotes[action.evidenceId];
      return {
        ...state,
        drafts: { ...state.drafts, evidenceNotes: nextNotes },
      };
    }
    case "SET_TRIAGE_DRAFT":
      return {
        ...state,
        drafts: {
          ...state.drafts,
          triageDecisions: {
            ...state.drafts.triageDecisions,
            [action.findingId]: action.draft,
          },
        },
      };
    case "CLEAR_TRIAGE_DRAFT": {
      const nextTriage = { ...state.drafts.triageDecisions };
      delete nextTriage[action.findingId];
      return {
        ...state,
        drafts: { ...state.drafts, triageDecisions: nextTriage },
      };
    }
    case "SET_INBOX_REPLY_DRAFT": {
      const nextReplies = { ...state.drafts.inboxReplies };
      if (action.replyText === "") {
        delete nextReplies[action.threadId];
      } else {
        nextReplies[action.threadId] = action.replyText;
      }
      return {
        ...state,
        drafts: { ...state.drafts, inboxReplies: nextReplies },
      };
    }
    case "CLEAR_INBOX_REPLY_DRAFT": {
      const nextReplies = { ...state.drafts.inboxReplies };
      delete nextReplies[action.threadId];
      return {
        ...state,
        drafts: { ...state.drafts, inboxReplies: nextReplies },
      };
    }
    case "PATCH_SUBMISSION_DRAFTS": {
      const nextDrafts = { ...state.drafts };
      if ("correlated_evidence_ids" in action.patch) {
        nextDrafts.correlatedEvidenceIds = action.patch.correlated_evidence_ids;
      }
      if ("timeline_note" in action.patch) {
        nextDrafts.timelineNote = action.patch.timeline_note;
      }
      if ("fact_vs_assumption" in action.patch) {
        nextDrafts.fva = action.patch.fact_vs_assumption;
      }
      if ("data_sensitivity" in action.patch) {
        nextDrafts.dataSensitivity = action.patch.data_sensitivity;
      }
      if ("regulatory_policy_ids" in action.patch) {
        nextDrafts.regulatoryPolicyIds = action.patch.regulatory_policy_ids;
      }
      if ("notification_decision" in action.patch) {
        nextDrafts.notificationDecision = action.patch.notification_decision;
      }
      if ("containment_actions" in action.patch) {
        nextDrafts.containmentActions = action.patch.containment_actions;
      }
      if ("containment_order" in action.patch) {
        nextDrafts.containmentOrder = action.patch.containment_order;
      }
      if ("containment_rationale" in action.patch) {
        nextDrafts.containmentRationale = action.patch.containment_rationale;
      }
      return {
        ...state,
        drafts: nextDrafts,
      };
    }
    case "CLEAR_SUBMISSION_DRAFT_KEYS":
      return {
        ...state,
        drafts: clearSubmissionDraftKeys(state.drafts, action.keys),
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
          submission: action.submissionOverride ?? state.attempt.submission,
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
  setEvidenceNoteDraft: (evidenceId: EvidenceId, notes?: string) => void;
  clearEvidenceNoteDraft: (evidenceId: EvidenceId) => void;
  setTriageDraft: (findingId: FindingId, draft: TriageDraftValue) => void;
  clearTriageDraft: (findingId: FindingId) => void;
  setInboxReplyDraft: (threadId: ThreadId, replyText: string) => void;
  clearInboxReplyDraft: (threadId: ThreadId) => void;
  patchSubmissionDraftState: (patch: Partial<AssessmentSubmissionPayload>) => void;
  clearSubmissionDraftFields: (keys: SubmissionDraftKey[]) => void;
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
    drafts: { ...EMPTY_WORKSPACE_DRAFTS },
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
        markReadOnly?: boolean;
      }>,
      applyAction: (result: TResult) => AttemptStoreAction,
    ): Promise<TResult> => {
      dispatch({ type: "MUTATION_START" });
      try {
        const result = await queueRef.current.enqueue(actionLabel, execute);
        dispatch(applyAction(result));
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

  const setEvidenceNoteDraft = useCallback(
    (evidenceId: EvidenceId, notes?: string) => {
      dispatch({ type: "SET_EVIDENCE_NOTE_DRAFT", evidenceId, notes });
    },
    [],
  );

  const clearEvidenceNoteDraft = useCallback((evidenceId: EvidenceId) => {
    dispatch({ type: "CLEAR_EVIDENCE_NOTE_DRAFT", evidenceId });
  }, []);

  const setTriageDraft = useCallback(
    (findingId: FindingId, draft: TriageDraftValue) => {
      dispatch({ type: "SET_TRIAGE_DRAFT", findingId, draft });
    },
    [],
  );

  const clearTriageDraft = useCallback((findingId: FindingId) => {
    dispatch({ type: "CLEAR_TRIAGE_DRAFT", findingId });
  }, []);

  const setInboxReplyDraft = useCallback(
    (threadId: ThreadId, replyText: string) => {
      dispatch({ type: "SET_INBOX_REPLY_DRAFT", threadId, replyText });
    },
    [],
  );

  const clearInboxReplyDraft = useCallback((threadId: ThreadId) => {
    dispatch({ type: "CLEAR_INBOX_REPLY_DRAFT", threadId });
  }, []);

  const patchSubmissionDraftState = useCallback(
    (patch: Partial<AssessmentSubmissionPayload>) => {
      dispatch({ type: "PATCH_SUBMISSION_DRAFTS", patch });
    },
    [],
  );

  const clearSubmissionDraftFields = useCallback((keys: SubmissionDraftKey[]) => {
    dispatch({ type: "CLEAR_SUBMISSION_DRAFT_KEYS", keys });
  }, []);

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
    async (evidenceId: EvidenceId, notes: string | null) => {
      const result = await runMutation(
        `Save notes for ${evidenceId}`,
        async (expectedRevision) => {
          const response = await client.updateEvidenceNotes(attemptId, evidenceId, {
            expected_revision: expectedRevision,
            notes,
          });
          return { result: response, nextRevision: response.revision };
        },
        (payload) => ({ type: "APPLY_EVIDENCE_MUTATION", payload }),
      );
      dispatch({ type: "CLEAR_EVIDENCE_NOTE_DRAFT", evidenceId });
      return result;
    },
    [attemptId, client, runMutation],
  );

  const upsertTriageDecision = useCallback(
    async (
      findingId: FindingId,
      input: {
        classification: FindingClassification | null;
        severity: FindingSeverity | null;
        notes?: string | null;
      },
    ) => {
      const result = await runMutation(
        `Save triage for ${findingId}`,
        async (expectedRevision) => {
          const response = await client.upsertTriageDecision(attemptId, findingId, {
            expected_revision: expectedRevision,
            classification: input.classification,
            severity: input.severity,
            notes: input.notes,
          });
          return { result: response, nextRevision: response.revision };
        },
        (payload) => ({ type: "APPLY_TRIAGE_MUTATION", payload }),
      );
      dispatch({ type: "CLEAR_TRIAGE_DRAFT", findingId });
      return result;
    },
    [attemptId, client, runMutation],
  );

  const createInboxReply = useCallback(
    async (threadId: ThreadId, replyText: string, submittedAt?: string | null) => {
      const result = await runMutation(
        `Reply to thread ${threadId}`,
        async (expectedRevision) => {
          const response = await client.createInboxReply(attemptId, threadId, {
            expected_revision: expectedRevision,
            reply_text: replyText,
            submitted_at: submittedAt,
          });
          return { result: response, nextRevision: response.revision };
        },
        (payload) => ({ type: "APPLY_INBOX_REPLY_MUTATION", payload }),
      );
      dispatch({ type: "CLEAR_INBOX_REPLY_DRAFT", threadId });
      return result;
    },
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
    async (submission: AssessmentSubmissionPayload) => {
      const result = await runMutation(
        "Save submission draft",
        async (expectedRevision) => {
          const response = await client.saveSubmissionDraft(attemptId, {
            expected_revision: expectedRevision,
            submission,
          });
          submissionRef.current = extractSubmissionPayload(response);
          return { result: response, nextRevision: response.revision };
        },
        (payload) => ({ type: "APPLY_SUBMISSION_DRAFT_MUTATION", payload }),
      );
      dispatch({
        type: "CLEAR_SUBMISSION_DRAFT_KEYS",
        keys: [
          "correlated_evidence_ids",
          "timeline_note",
          "fact_vs_assumption",
          "data_sensitivity",
          "regulatory_policy_ids",
          "notification_decision",
          "containment_actions",
          "containment_order",
          "containment_rationale",
        ],
      });
      return result;
    },
    [attemptId, client, runMutation],
  );

  const patchSubmissionDraft = useCallback(
    async (
      patch: Partial<AssessmentSubmissionPayload>,
      actionLabel = "Update submission draft",
    ) => {
      const result = await runMutation(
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
          const response = await client.saveSubmissionDraft(attemptId, {
            expected_revision: expectedRevision,
            submission: nextSubmission,
          });
          submissionRef.current = extractSubmissionPayload(response);
          return { result: response, nextRevision: response.revision };
        },
        (payload) => ({ type: "APPLY_SUBMISSION_DRAFT_MUTATION", payload }),
      );
      dispatch({
        type: "CLEAR_SUBMISSION_DRAFT_KEYS",
        keys: Object.keys(patch) as SubmissionDraftKey[],
      });
      return result;
    },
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
          if (submission) {
            submissionRef.current = submission;
          }
          return { result, nextRevision: result.revision, markReadOnly: true };
        },
        (payload) => ({
          type: "APPLY_SUBMIT_ATTEMPT",
          payload,
          submissionOverride: submission,
        }),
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
      setEvidenceNoteDraft,
      clearEvidenceNoteDraft,
      setTriageDraft,
      clearTriageDraft,
      setInboxReplyDraft,
      clearInboxReplyDraft,
      patchSubmissionDraftState,
      clearSubmissionDraftFields,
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
      setEvidenceNoteDraft,
      clearEvidenceNoteDraft,
      setTriageDraft,
      clearTriageDraft,
      setInboxReplyDraft,
      clearInboxReplyDraft,
      patchSubmissionDraftState,
      clearSubmissionDraftFields,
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
