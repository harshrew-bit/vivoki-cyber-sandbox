import React, { useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type { EvidenceMutationResponse } from "@/lib/api/types";
import {
  AttemptStoreProvider,
  AttemptStoreContextValue,
  useAttemptStore,
} from "@/lib/state/attempt-store";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
  makeSubmitResultFixture,
} from "@/test-utils/fixtures";

function StoreHarness({
  onReady,
}: {
  onReady: (ctx: AttemptStoreContextValue) => void;
}) {
  const ctx = useAttemptStore();
  useEffect(() => {
    onReady(ctx);
  }, [ctx, onReady]);

  return (
    <div>
      <span data-testid="load-status">{ctx.state.loadStatus}</span>
      <span data-testid="revision">{ctx.state.attempt?.revision ?? "none"}</span>
      <span data-testid="readonly">{String(ctx.isReadOnly)}</span>
      <span data-testid="conflict">{ctx.state.conflict?.message ?? ""}</span>
      <span data-testid="mutation-error">{ctx.state.mutationError ?? ""}</span>
    </div>
  );
}

describe("AttemptStore & SerializedRevisionQueue", () => {
  it("serializes concurrent mutations FIFO with sequential expected_revision and updates state only on server confirmation", async () => {
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 1 });
    const observedRevisions: number[] = [];

    let resolveOpen!: (val: EvidenceMutationResponse) => void;
    const openPromise = new Promise<EvidenceMutationResponse>((resolve) => {
      resolveOpen = resolve;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      openEvidence: vi.fn().mockImplementation((_id, _ev, body) => {
        observedRevisions.push(body.expected_revision);
        return openPromise;
      }),
      flagEvidence: vi.fn().mockImplementation(async (_id, evidenceId, body) => {
        observedRevisions.push(body.expected_revision);
        return {
          attempt_id: attempt.attempt_id,
          revision: 3,
          evidence_id: evidenceId,
          opened_at: "2026-11-18T09:25:00Z",
          flag_status: body.flag_status,
          notes: null,
          updated_at: "2026-11-18T09:26:00Z",
        };
      }),
    } as unknown as CloudVaultApiClient;

    let latestCtx!: AttemptStoreContextValue;
    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <StoreHarness
          onReady={(ctx) => {
            latestCtx = ctx;
          }}
        />
      </AttemptStoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-status")).toHaveTextContent("ready");
    });

    let p1!: Promise<EvidenceMutationResponse>;
    let p2!: Promise<EvidenceMutationResponse>;

    act(() => {
      p1 = latestCtx.openEvidence("E1", "2026-11-18T09:25:00Z");
      p2 = latestCtx.flagEvidence("E1", "flagged_critical");
    });

    // While first mutation is still pending, local state & revision must remain untouched
    expect(screen.getByTestId("revision")).toHaveTextContent("1");
    expect(latestCtx.state.attempt?.evidence_items).toHaveLength(0);
    expect(client.flagEvidence).not.toHaveBeenCalled();

    await act(async () => {
      resolveOpen({
        attempt_id: attempt.attempt_id,
        revision: 2,
        evidence_id: "E1",
        opened_at: "2026-11-18T09:25:00Z",
        flag_status: "unreviewed",
        notes: null,
        updated_at: "2026-11-18T09:25:00Z",
      });
      await Promise.all([p1, p2]);
    });

    expect(observedRevisions).toEqual([1, 2]);
    expect(screen.getByTestId("revision")).toHaveTextContent("3");
    expect(latestCtx.state.attempt?.evidence_items[0]).toMatchObject({
      evidence_id: "E1",
      flag_status: "flagged_critical",
    });
  });

  it("handles 409 revision_conflict by aborting queued mutations without blind replay and rehydrating from server", async () => {
    const scenario = makeScenarioFixture();
    const initialAttempt = makeAttemptFixture({ revision: 1 });
    const rehydratedAttempt = makeAttemptFixture({
      revision: 4,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:22:00Z",
          flag_status: "flagged_critical",
          notes: "Server saved note",
          updated_at: "2026-11-18T09:23:00Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi
        .fn()
        .mockResolvedValueOnce(initialAttempt)
        .mockResolvedValueOnce(rehydratedAttempt),
      flagEvidence: vi.fn().mockRejectedValueOnce(
        new ApiClientError({
          status: 409,
          code: "revision_conflict",
          message: "Revision mismatch",
          kind: "http",
        }),
      ),
      updateEvidenceNotes: vi.fn(),
    } as unknown as CloudVaultApiClient;

    let latestCtx!: AttemptStoreContextValue;
    render(
      <AttemptStoreProvider attemptId={initialAttempt.attempt_id} client={client}>
        <StoreHarness
          onReady={(ctx) => {
            latestCtx = ctx;
          }}
        />
      </AttemptStoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-status")).toHaveTextContent("ready");
    });

    let firstPromise!: Promise<unknown>;
    let queuedPromise!: Promise<unknown>;

    await act(async () => {
      firstPromise = latestCtx.flagEvidence("E1", "flagged_critical");
      queuedPromise = latestCtx.updateEvidenceNotes("E1", "Stale draft note");
      await expect(firstPromise).rejects.toMatchObject({
        code: "revision_conflict",
      });
      await expect(queuedPromise).rejects.toThrow(/conflict/i);
    });

    // Queued mutation must NOT have been replayed blindly
    expect(client.updateEvidenceNotes).not.toHaveBeenCalled();

    // Local state must be rehydrated to authoritative server revision 4
    await waitFor(() => {
      expect(screen.getByTestId("revision")).toHaveTextContent("4");
      expect(screen.getByTestId("conflict")).not.toHaveTextContent("");
    });
    expect(latestCtx.state.attempt?.evidence_items[0]?.notes).toBe(
      "Server saved note",
    );
  });

  it("handles nullable triage fields, backend InboxReplyMutationResponse, and top-level SubmissionDraftMutationResponse", async () => {
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 1 });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      upsertTriageDecision: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 2,
        finding_id: "F1",
        classification: null,
        severity: "Critical",
        notes: "Pending full log check",
        updated_at: "2026-11-18T09:30:00Z",
      }),
      createInboxReply: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 3,
        reply_id: "22222222-2222-4222-8222-222222222222",
        thread_id: "dpo_legal",
        reply_text: "Bucket policy exposure is confirmed; legal escalation underway.",
        submitted_at: "2026-11-18T09:32:00Z",
      }),
      saveSubmissionDraft: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 4,
        ...EMPTY_SUBMISSION,
        correlated_evidence_ids: ["E1", "E2"],
        timeline_note: "Verified 08:31 UTC bucket policy mutation.",
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33"],
        notification_decision: "escalate_dpo_assess_72h",
        containment_actions: ["restrict_public_bucket_access"],
        containment_order: ["restrict_public_bucket_access"],
        containment_rationale: "Stop external public reads first.",
        updated_at: "2026-11-18T09:35:00Z",
      }),
    } as unknown as CloudVaultApiClient;

    let latestCtx!: AttemptStoreContextValue;
    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <StoreHarness
          onReady={(ctx) => {
            latestCtx = ctx;
          }}
        />
      </AttemptStoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-status")).toHaveTextContent("ready");
    });

    await act(async () => {
      await latestCtx.upsertTriageDecision("F1", {
        classification: null,
        severity: "Critical",
        notes: "Pending full log check",
      });
      await latestCtx.createInboxReply(
        "dpo_legal",
        "Bucket policy exposure is confirmed; legal escalation underway.",
      );
      await latestCtx.saveSubmissionDraft({
        ...EMPTY_SUBMISSION,
        correlated_evidence_ids: ["E1", "E2"],
        timeline_note: "Verified 08:31 UTC bucket policy mutation.",
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33"],
        notification_decision: "escalate_dpo_assess_72h",
        containment_actions: ["restrict_public_bucket_access"],
        containment_order: ["restrict_public_bucket_access"],
        containment_rationale: "Stop external public reads first.",
      });
    });

    expect(screen.getByTestId("revision")).toHaveTextContent("4");
    expect(latestCtx.state.attempt?.triage_decisions[0]).toMatchObject({
      finding_id: "F1",
      classification: null,
      severity: "Critical",
    });

    const dpoThread = latestCtx.state.attempt?.inbox_threads.find(
      (t) => t.thread_id === "dpo_legal",
    );
    expect(dpoThread?.status).toBe("replied");
    expect(dpoThread?.replies).toHaveLength(1);

    expect(latestCtx.state.attempt?.submission).toMatchObject({
      correlated_evidence_ids: ["E1", "E2"],
      data_sensitivity: "Restricted / KYC-PII",
      notification_decision: "escalate_dpo_assess_72h",
    });
    expect(latestCtx.state.attempt?.submission_updated_at).toBe(
      "2026-11-18T09:35:00Z",
    );
  });

  it("does not corrupt state on failed mutation and locks workspace after submission", async () => {
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 1 });
    const submittedResult = makeSubmitResultFixture(2);

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      updateEvidenceNotes: vi.fn().mockRejectedValueOnce(
        new ApiClientError({
          status: 500,
          code: "internal_error",
          message: "Database write failed",
          kind: "http",
        }),
      ),
      submitAttempt: vi.fn().mockResolvedValueOnce(submittedResult),
      flagEvidence: vi.fn(),
    } as unknown as CloudVaultApiClient;

    let latestCtx!: AttemptStoreContextValue;
    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <StoreHarness
          onReady={(ctx) => {
            latestCtx = ctx;
          }}
        />
      </AttemptStoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("load-status")).toHaveTextContent("ready");
    });

    await act(async () => {
      await expect(
        latestCtx.updateEvidenceNotes("E1", "Unsaved note"),
      ).rejects.toThrow("Database write failed");
    });

    expect(screen.getByTestId("revision")).toHaveTextContent("1");
    expect(screen.getByTestId("mutation-error")).toHaveTextContent(
      "Database write failed",
    );
    expect(latestCtx.state.attempt?.evidence_items).toHaveLength(0);

    await act(async () => {
      await latestCtx.submitAttempt();
    });

    expect(screen.getByTestId("revision")).toHaveTextContent("2");
    expect(screen.getByTestId("readonly")).toHaveTextContent("true");

    await act(async () => {
      await expect(
        latestCtx.flagEvidence("E1", "flagged_critical"),
      ).rejects.toThrow(/read-only/i);
    });
    expect(client.flagEvidence).not.toHaveBeenCalled();
  });
});
