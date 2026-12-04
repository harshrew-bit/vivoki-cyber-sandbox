import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type {
  AssessmentSubmissionPayload,
  SubmissionDraftMutationResponse,
} from "@/lib/api/types";
import { AttemptStoreProvider, useAttemptStore } from "@/lib/state/attempt-store";
import { AttemptWorkspaceShell } from "@/components/attempt/AttemptWorkspaceShell";
import { TriageWorkspace } from "@/components/triage/TriageWorkspace";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
} from "@/test-utils/fixtures";

function renderTriageWithClient(
  client: CloudVaultApiClient,
  attemptId = "11111111-1111-4111-8111-111111111111",
) {
  return render(
    <AttemptStoreProvider attemptId={attemptId} client={client}>
      <TriageWorkspace />
    </AttemptStoreProvider>,
  );
}

describe("Triage & Compliance Workspace", () => {
  it("renders all five findings F1–F5, supports nullable triage decisions, preserves unsaved notes, and saves atomically", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 1,
      triage_decisions: [
        {
          finding_id: "F1",
          classification: "True Positive",
          severity: "Critical",
          notes: "Hydrated F1 rationale",
          updated_at: "2026-11-18T09:22:00Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      upsertTriageDecision: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 503,
            code: "service_unavailable",
            message: "Database busy",
            kind: "http",
          }),
        )
        .mockResolvedValueOnce({
          attempt_id: attempt.attempt_id,
          revision: 2,
          finding_id: "F2",
          classification: "True Positive",
          severity: null,
          notes: "Confirmed reads from external IP",
          updated_at: "2026-11-18T09:30:00Z",
        }),
    } as unknown as CloudVaultApiClient;

    renderTriageWithClient(client);

    const findingList = await screen.findByRole("list", {
      name: "Triage findings",
    });
    expect(within(findingList).getAllByRole("listitem")).toHaveLength(5);
    for (const f of scenario.triage_findings) {
      expect(within(findingList).getByText(f.id)).toBeInTheDocument();
      expect(within(findingList).getByText(f.title)).toBeInTheDocument();
    }

    // Hydrated F1 displays saved classification, severity, and notes
    const notesInput = screen.getByLabelText(/analyst triage rationale \(F1\)/i);
    expect(notesInput).toHaveValue("Hydrated F1 rationale");

    // Edit F1 without saving, switch to F2, return to F1 -> unsaved edits preserved
    await user.type(notesInput, " — draft edit");
    await user.click(within(findingList).getByRole("button", { name: /^F2\b/ }));
    expect(within(findingList).getByText("Unsaved edits")).toBeInTheDocument();

    // Configure F2 with True Positive classification and nullable severity = Unset
    await user.click(screen.getByRole("button", { name: "True Positive" }));
    const severityGroup = screen
      .getByText("Severity Level")
      .closest("fieldset")!;
    await user.click(within(severityGroup).getByRole("button", { name: "Unset" }));
    const f2Notes = screen.getByLabelText(/analyst triage rationale \(F2\)/i);
    await user.type(f2Notes, "Confirmed reads from external IP");

    // Failed save preserves unsaved F2 inputs
    await user.click(
      screen.getByRole("button", { name: /save triage decision \(F2\)/i }),
    );
    expect(await screen.findByText(/save failed: database busy/i)).toBeInTheDocument();
    expect(f2Notes).toHaveValue("Confirmed reads from external IP");

    // Retry save succeeds cleanly with nullable severity preserved
    await user.click(
      screen.getByRole("button", { name: /save triage decision \(F2\)/i }),
    );
    await waitFor(() => {
      expect(client.upsertTriageDecision).toHaveBeenNthCalledWith(
        2,
        attempt.attempt_id,
        "F2",
        {
          expected_revision: 1,
          classification: "True Positive",
          severity: null,
          notes: "Confirmed reads from external IP",
        },
      );
      expect(
        screen.getByText(/saved · 2026-11-18 09:30:00 utc/i),
      ).toBeInTheDocument();
    });

    // F1 unsaved draft is still intact when switching back
    await user.click(within(findingList).getByRole("button", { name: /^F1\b/ }));
    expect(
      screen.getByLabelText(/analyst triage rationale \(F1\)/i),
    ).toHaveValue("Hydrated F1 rationale — draft edit");
  });

  it("renders all sensitivity, policy, notification, and containment options neutrally and preserves unrelated submission fields on partial updates", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const baseSubmission: AssessmentSubmissionPayload = {
      ...EMPTY_SUBMISSION,
      correlated_evidence_ids: ["E1", "E2", "E3"],
      timeline_note: "Preserved Evidence Vault narrative",
    };
    const attempt = makeAttemptFixture({
      revision: 3,
      submission: baseSubmission,
    });

    const sentSubmissions: Array<{
      expected_revision: number;
      submission: AssessmentSubmissionPayload;
    }> = [];

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      saveSubmissionDraft: vi
        .fn()
        .mockImplementation(
          async (
            _id: string,
            req: {
              expected_revision: number;
              submission: AssessmentSubmissionPayload;
            },
          ): Promise<SubmissionDraftMutationResponse> => {
            sentSubmissions.push(req);
            return {
              attempt_id: attempt.attempt_id,
              revision: req.expected_revision + 1,
              ...req.submission,
              updated_at: "2026-11-18T09:45:00Z",
            };
          },
        ),
    } as unknown as CloudVaultApiClient;

    renderTriageWithClient(client);

    await user.click(
      await screen.findByRole("tab", { name: /compliance & containment/i }),
    );

    // Data sensitivity (5 tiers)
    for (const tier of scenario.data_sensitivity_options) {
      expect(screen.getByLabelText(tier)).toBeInTheDocument();
    }
    await user.click(screen.getByLabelText("Restricted / KYC-PII"));
    await user.click(screen.getByRole("button", { name: /save sensitivity/i }));

    await waitFor(() => {
      expect(sentSubmissions).toHaveLength(1);
      expect(sentSubmissions[0]).toEqual({
        expected_revision: 3,
        submission: {
          ...baseSubmission,
          data_sensitivity: "Restricted / KYC-PII",
        },
      });
    });

    // Multi-select regulatory & policy mapping (all 5 IDs)
    const policySection = screen.getByRole("region", {
      name: "Regulatory and policy mapping",
    });
    for (const policy of scenario.regulatory_policy_options) {
      expect(within(policySection).getByText(policy.id)).toBeInTheDocument();
    }
    await user.click(within(policySection).getByLabelText(/GDPR Article 33/i));
    await user.click(within(policySection).getByLabelText(/SOC 2 CC6\.1/i));
    await user.click(
      within(policySection).getByRole("button", { name: /save policy mapping/i }),
    );

    await waitFor(() => {
      expect(sentSubmissions).toHaveLength(2);
      expect(sentSubmissions[1]!.expected_revision).toBe(4);
      expect(sentSubmissions[1]!.submission).toEqual({
        ...baseSubmission,
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33", "SOC2_CC6_1"],
      });
    });

    // Notification decision (all 4 options)
    for (const decision of scenario.notification_decision_options) {
      expect(screen.getByText(decision.id)).toBeInTheDocument();
    }
    await user.click(
      screen.getByLabelText(
        /Escalate immediately to the DPO\/Legal to assess/i,
      ),
    );
    await user.click(
      screen.getByRole("button", { name: /save notification decision/i }),
    );

    await waitFor(() => {
      expect(sentSubmissions).toHaveLength(3);
      expect(sentSubmissions[2]!.expected_revision).toBe(5);
      expect(sentSubmissions[2]!.submission.notification_decision).toBe(
        "escalate_dpo_assess_72h",
      );
      expect(sentSubmissions[2]!.submission.correlated_evidence_ids).toEqual([
        "E1",
        "E2",
        "E3",
      ]);
      expect(sentSubmissions[2]!.submission.timeline_note).toBe(
        "Preserved Evidence Vault narrative",
      );
    });
  });

  it("supports containment multi-select, action removal, deduplicated keyboard priority ordering, and rationale persistence", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 1 });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      saveSubmissionDraft: vi
        .fn()
        .mockImplementation(
          async (
            _id: string,
            req: {
              expected_revision: number;
              submission: AssessmentSubmissionPayload;
            },
          ): Promise<SubmissionDraftMutationResponse> => ({
            attempt_id: attempt.attempt_id,
            revision: req.expected_revision + 1,
            ...req.submission,
            updated_at: "2026-11-18T09:50:00Z",
          }),
        ),
    } as unknown as CloudVaultApiClient;

    renderTriageWithClient(client);

    await user.click(
      await screen.findByRole("tab", { name: /compliance & containment/i }),
    );

    for (const action of scenario.containment_action_options) {
      expect(screen.getByText(action.id)).toBeInTheDocument();
    }

    // Select 3 actions, save
    await user.click(
      screen.getByLabelText(/Remove the public-read bucket policy/i),
    );
    await user.click(
      screen.getByLabelText(/Preserve CloudAudit logs/i),
    );
    await user.click(
      screen.getByLabelText(/Delete the acme-kyc-prod storage bucket/i),
    );

    const priorityList = screen.getByRole("list", {
      name: "Containment priority order",
    });
    expect(within(priorityList).getAllByRole("listitem")).toHaveLength(3);

    // Remove one action using priority list remove button -> removed cleanly from both actions and order
    await user.click(
      screen.getByRole("button", {
        name: "Remove delete_bucket from containment actions",
      }),
    );
    expect(within(priorityList).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(priorityList).queryByText("delete_bucket"),
    ).not.toBeInTheDocument();

    // Move second item ("preserve_logs_and_evidence") up via accessible keyboard button
    await user.click(
      screen.getByRole("button", { name: "Move preserve_logs_and_evidence up" }),
    );

    // Add rationale and save order & rationale
    await user.type(
      screen.getByLabelText(/containment sequence & trade-off rationale/i),
      "Preserve forensic logs while stopping public access immediately.",
    );
    await user.click(
      screen.getByRole("button", { name: /save order & rationale/i }),
    );

    await waitFor(() => {
      expect(client.saveSubmissionDraft).toHaveBeenCalledWith(attempt.attempt_id, {
        expected_revision: 1,
        submission: {
          ...EMPTY_SUBMISSION,
          containment_actions: [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
          ],
          containment_order: [
            "preserve_logs_and_evidence",
            "restrict_public_bucket_access",
          ],
          containment_rationale:
            "Preserve forensic logs while stopping public access immediately.",
        },
      });
    });
  });

  it("serializes rapid patchSubmissionDraft calls without losing fields from other workspaces and locks submitted attempts read-only", async () => {
    const scenario = makeScenarioFixture();
    const activeAttempt = makeAttemptFixture({ revision: 1 });

    const seenCalls: Array<{
      expected_revision: number;
      submission: AssessmentSubmissionPayload;
    }> = [];

    let resolveFirst!: (val: SubmissionDraftMutationResponse) => void;
    const firstPromise = new Promise<SubmissionDraftMutationResponse>((r) => {
      resolveFirst = r;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(activeAttempt),
      saveSubmissionDraft: vi.fn().mockImplementation((_id, req) => {
        seenCalls.push(req);
        if (seenCalls.length === 1) {
          return firstPromise;
        }
        return Promise.resolve({
          attempt_id: activeAttempt.attempt_id,
          revision: req.expected_revision + 1,
          ...req.submission,
          updated_at: "2026-11-18T09:55:00Z",
        });
      }),
    } as unknown as CloudVaultApiClient;

    let storeCtx!: ReturnType<typeof useAttemptStore>;
    function StoreProbe() {
      const ctx = useAttemptStore();
      storeCtx = ctx;
      return <span data-testid="rev">{ctx.state.attempt?.revision ?? 0}</span>;
    }

    const { unmount } = render(
      <AttemptStoreProvider attemptId={activeAttempt.attempt_id} client={client}>
        <StoreProbe />
      </AttemptStoreProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("rev")).toHaveTextContent("1");
    });

    // Fire rapid patches across Evidence Vault fields and Triage fields simultaneously
    let p1!: Promise<SubmissionDraftMutationResponse>;
    let p2!: Promise<SubmissionDraftMutationResponse>;
    act(() => {
      p1 = storeCtx.patchSubmissionDraft({
        correlated_evidence_ids: ["E1", "E3"],
        timeline_note: "Evidence Vault timeline note",
      });
      p2 = storeCtx.patchSubmissionDraft({
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33"],
      });
    });

    expect(seenCalls).toHaveLength(1);
    expect(seenCalls[0]!.expected_revision).toBe(1);

    await act(async () => {
      resolveFirst({
        attempt_id: activeAttempt.attempt_id,
        revision: 2,
        ...EMPTY_SUBMISSION,
        correlated_evidence_ids: ["E1", "E3"],
        timeline_note: "Evidence Vault timeline note",
        updated_at: "2026-11-18T09:54:00Z",
      });
      await Promise.all([p1, p2]);
    });

    expect(seenCalls).toHaveLength(2);
    expect(seenCalls[1]).toEqual({
      expected_revision: 2,
      submission: {
        ...EMPTY_SUBMISSION,
        correlated_evidence_ids: ["E1", "E3"],
        timeline_note: "Evidence Vault timeline note",
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33"],
      },
    });
    expect(screen.getByTestId("rev")).toHaveTextContent("3");

    unmount();

    // Submitted attempt renders Triage Workspace controls disabled and integrates inside shell nav
    const submittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 6,
      submitted_at: "2026-11-18T10:00:00Z",
      submission: {
        ...EMPTY_SUBMISSION,
        data_sensitivity: "Restricted / KYC-PII",
      },
    });
    const submittedClient = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(submittedAttempt),
    } as unknown as CloudVaultApiClient;

    const user = userEvent.setup();
    render(
      <AttemptWorkspaceShell
        attemptId={submittedAttempt.attempt_id}
        client={submittedClient}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: /triage workspace/i }),
    );
    expect(
      await screen.findByLabelText(/analyst triage rationale \(F1\)/i),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "True Positive" })).toBeDisabled();
  });
});
