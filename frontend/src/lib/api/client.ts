import type {
  AttemptHydrationResponse,
  CandidateScenarioResponse,
  CreateInboxReplyRequest,
  EvidenceId,
  EvidenceMutationResponse,
  FindingId,
  HealthResponse,
  InboxReplyMutationResponse,
  InboxThreadMutationResponse,
  OpenEvidenceRequest,
  SaveSubmissionDraftRequest,
  SetEvidenceFlagRequest,
  SubmissionDraftMutationResponse,
  SubmitAttemptRequest,
  SubmitAttemptResponse,
  ThreadId,
  TriageMutationResponse,
  UpdateEvidenceNotesRequest,
  UpdateInboxThreadStatusRequest,
  UpsertTriageDecisionRequest,
} from "./types";

export type ApiErrorKind =
  | "http"
  | "network"
  | "timeout"
  | "invalid_json"
  | "aborted";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly kind: ApiErrorKind;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: Record<string, unknown>;
    kind: ApiErrorKind;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? {};
    this.kind = params.kind;
  }

  get isRevisionConflict(): boolean {
    return this.status === 409 && this.code === "revision_conflict";
  }

  get isAlreadySubmitted(): boolean {
    return this.status === 409 && this.code === "attempt_already_submitted";
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function sanitizeIdentifier(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    throw new ApiClientError({
      status: 400,
      code: "invalid_request",
      message: `Invalid ${label}.`,
      kind: "http",
    });
  }
  return encodeURIComponent(trimmed);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseErrorPayload(
  status: number,
  rawText: string,
): { code: string; message: string; details: Record<string, unknown> } {
  const fallbackMessage =
    status >= 500
      ? "The assessment service is temporarily unavailable. Please try again."
      : `Request failed with status ${status}.`;

  if (!rawText) {
    return {
      code: status >= 500 ? "internal_error" : "request_failed",
      message: fallbackMessage,
      details: {},
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (isPlainRecord(parsed)) {
      if (typeof parsed.code === "string" && typeof parsed.message === "string") {
        return {
          code: parsed.code,
          message: parsed.message,
          details: isPlainRecord(parsed.details) ? parsed.details : {},
        };
      }

      if (status === 422 && Array.isArray(parsed.detail)) {
        const firstIssue = parsed.detail[0];
        const detailMessage =
          isPlainRecord(firstIssue) && typeof firstIssue.msg === "string"
            ? firstIssue.msg
            : "Submitted request data failed validation.";
        return {
          code: "validation_error",
          message: detailMessage,
          details: { issues: parsed.detail },
        };
      }

      if (typeof parsed.detail === "string") {
        return {
          code: "request_failed",
          message: parsed.detail,
          details: {},
        };
      }
    }
  } catch {
    // Non-JSON upstream error body; never leak raw upstream HTML/stack text.
  }

  return {
    code: status >= 500 ? "internal_error" : "request_failed",
    message: fallbackMessage,
    details: {},
  };
}

export class CloudVaultApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "/api").replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  private async request<TResponse>(
    path: string,
    init: {
      method?: "GET" | "POST" | "PUT" | "PATCH";
      body?: unknown;
      signal?: AbortSignal;
    } = {},
  ): Promise<TResponse> {
    const method = init.method ?? "GET";
    const url = `${this.baseUrl}${path}`;

    const headers: Record<string, string> = {
      Accept: "application/json",
    };

    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(init.body);
    }

    const controller = new AbortController();
    let timedOut = false;

    const externalSignal = init.signal;
    const onExternalAbort = () => controller.abort();

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: serializedBody,
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw new ApiClientError({
          status: 504,
          code: "request_timeout",
          message: "The request timed out before the server responded.",
          kind: "timeout",
        });
      }
      if (
        externalSignal?.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        throw new ApiClientError({
          status: 0,
          code: "request_aborted",
          message: "The request was cancelled.",
          kind: "aborted",
        });
      }
      throw new ApiClientError({
        status: 0,
        code: "network_error",
        message: "Unable to connect to the CloudVault service. Check your connection and retry.",
        kind: "network",
      });
    } finally {
      clearTimeout(timeoutHandle);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }

    const rawText = await response.text();
    if (!response.ok) {
      const normalized = parseErrorPayload(response.status, rawText);
      throw new ApiClientError({
        status: response.status,
        code: normalized.code,
        message: normalized.message,
        details: normalized.details,
        kind: "http",
      });
    }

    if (!rawText) {
      throw new ApiClientError({
        status: response.status,
        code: "invalid_json",
        message: "Received an empty response from the server.",
        kind: "invalid_json",
      });
    }

    try {
      return JSON.parse(rawText) as TResponse;
    } catch {
      throw new ApiClientError({
        status: response.status,
        code: "invalid_json",
        message: "Received malformed JSON from the server.",
        kind: "invalid_json",
      });
    }
  }

  getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request<HealthResponse>("/health", { method: "GET", signal });
  }

  getScenario(signal?: AbortSignal): Promise<CandidateScenarioResponse> {
    return this.request<CandidateScenarioResponse>("/scenario", {
      method: "GET",
      signal,
    });
  }

  createAttempt(signal?: AbortSignal): Promise<AttemptHydrationResponse> {
    return this.request<AttemptHydrationResponse>("/attempts", {
      method: "POST",
      signal,
    });
  }

  async getAttempt(
    attemptId: string,
    signal?: AbortSignal,
  ): Promise<AttemptHydrationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    return this.request<AttemptHydrationResponse>(`/attempts/${safeAttemptId}`, {
      method: "GET",
      signal,
    });
  }

  async openEvidence(
    attemptId: string,
    evidenceId: EvidenceId,
    body: OpenEvidenceRequest,
  ): Promise<EvidenceMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeEvidenceId = sanitizeIdentifier(evidenceId, "evidence identifier");
    return this.request<EvidenceMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/evidence/${safeEvidenceId}/open`,
      { method: "POST", body },
    );
  }

  async flagEvidence(
    attemptId: string,
    evidenceId: EvidenceId,
    body: SetEvidenceFlagRequest,
  ): Promise<EvidenceMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeEvidenceId = sanitizeIdentifier(evidenceId, "evidence identifier");
    return this.request<EvidenceMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/evidence/${safeEvidenceId}/flag`,
      { method: "PUT", body },
    );
  }

  async updateEvidenceNotes(
    attemptId: string,
    evidenceId: EvidenceId,
    body: UpdateEvidenceNotesRequest,
  ): Promise<EvidenceMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeEvidenceId = sanitizeIdentifier(evidenceId, "evidence identifier");
    return this.request<EvidenceMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/evidence/${safeEvidenceId}/notes`,
      { method: "PUT", body },
    );
  }

  async upsertTriageDecision(
    attemptId: string,
    findingId: FindingId,
    body: UpsertTriageDecisionRequest,
  ): Promise<TriageMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeFindingId = sanitizeIdentifier(findingId, "finding identifier");
    return this.request<TriageMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/triage/${safeFindingId}`,
      { method: "PUT", body },
    );
  }

  async createInboxReply(
    attemptId: string,
    threadId: ThreadId,
    body: CreateInboxReplyRequest,
  ): Promise<InboxReplyMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeThreadId = sanitizeIdentifier(threadId, "thread identifier");
    return this.request<InboxReplyMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/inbox/${safeThreadId}/replies`,
      { method: "POST", body },
    );
  }

  async updateInboxThreadStatus(
    attemptId: string,
    threadId: ThreadId,
    body: UpdateInboxThreadStatusRequest,
  ): Promise<InboxThreadMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    const safeThreadId = sanitizeIdentifier(threadId, "thread identifier");
    return this.request<InboxThreadMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/inbox/${safeThreadId}/status`,
      { method: "PATCH", body },
    );
  }

  async saveSubmissionDraft(
    attemptId: string,
    body: SaveSubmissionDraftRequest,
  ): Promise<SubmissionDraftMutationResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    return this.request<SubmissionDraftMutationResponse>(
      `/attempts/${safeAttemptId}/workspace/submission`,
      { method: "PUT", body },
    );
  }

  async submitAttempt(
    attemptId: string,
    body: SubmitAttemptRequest,
  ): Promise<SubmitAttemptResponse> {
    const safeAttemptId = sanitizeIdentifier(attemptId, "attempt identifier");
    return this.request<SubmitAttemptResponse>(
      `/attempts/${safeAttemptId}/submit`,
      { method: "POST", body },
    );
  }
}

export const apiClient = new CloudVaultApiClient();
