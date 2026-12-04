import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type {
  AssessmentSubmissionPayload,
  SubmissionDraftMutationResponse,
  SubmitAttemptResponse,
} from "@/lib/api/types";
import { AttemptStoreProvider, useAttemptStore } from "@/lib/state/attempt-store";
import { ReadOnlyAttemptError } from "@/lib/state/mutation-queue";
import { AttemptWorkspaceShell } from "@/components/attempt/AttemptWorkspaceShell";
import { AssessmentSummary } from "@/components/summary/AssessmentSummary";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
  makeSubmitResultFixture,
} from "@/test-utils/fixtures";

function makePenaltyAndClampedResultFixture(
  revision = 5,
): SubmitAttemptResponse {
  const base = makeSubmitResultFixture(revision);
  const s2WithPenalty = {
    ...base.skill_scores[1]!,
    raw_score: -3,
    score: 0,
    max_score: 35,
    items: base.skill_scores[1]!.items.map((item) => {
      if (item.criterion_id === "S2-P1") {
        return {
          ...item,
          awarded_points: -3,
          max_points: 0,
          passed: false,
          explanation: "Penalty applied (-3): Selecting delete_bucket destroys forensic state.",
          evaluation_rule: "harmful_action_penalty",
        };
      }
      if (item.criterion_id === "S2-A1") {
        return {
          ...item,
          awarded_points: 0,
          passed: false,
          explanation: "Incorrect classification on F1.",
        };
      }
      return { ...item, awarded_points: 0, passed: false };
    }),
  };

  return {
    ...base,
    total_score: 54,
    max_total_score: 100,
    grading_summary_mode: "hybrid_partial_llm",
    llm_points_awarded: 2,
    fallback_points_awarded: 2,
    skill_scores: [base.skill_scores[0]!, s2WithPenalty, base.skill_scores[2]!],
    tone_provenance: [
      {
        thread_id: "dpo_legal",
        criterion_id: "S3-DPO-TONE",
        evaluation_mode: "llm",
        awarded_points: 2,
        max_points: 2,
        llm_attempted: true,
        fallback_triggered: false,
        fallback_reason: "none",
      },
      {
        thread_id: "client_security",
        criterion_id: "S3-CLI-TONE",
        evaluation_mode: "deterministic_fallback",
        awarded_points: 1,
        max_points: 2,
        llm_attempted: true,
        fallback_triggered: true,
        fallback_reason: "timeout",
      },
      {
        thread_id: "marketing_manager",
        criterion_id: "S3-MKT-TONE",
        evaluation_mode: "deterministic_fallback",
        awarded_points: 1,
        max_points: 2,
        llm_attempted: false,
        fallback_triggered: true,
        fallback_reason: "empty_reply",
      },
    ],
  };
}

describe("Assessment Summary, Draft Persistence & Final Submission", () => {
  it("renders all three FVA statements, saves valid values while preserving other submission fields, and handles save errors", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const initialSubmission: AssessmentSubmissionPayload = {
      ...EMPTY_SUBMISSION,
      correlated_evidence_ids: ["E1", "E3"],
      timeline_note: "Preserved timeline note",
      data_sensitivity: "Restricted / KYC-PII",
      regulatory_policy_ids: ["GDPR_ART_33"],
      notification_decision: "escalate_dpo_assess_72h",
      containment_actions: ["restrict_public_bucket_access"],
      containment_order: ["restrict_public_bucket_access"],
      containment_rationale: "Preserved containment rationale",
    };
    const attempt = makeAttemptFixture({
      revision: 3,
      submission: initialSubmission,
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      saveSubmissionDraft: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 503,
            code: "service_unavailable",
            message: "Database busy",
            kind: "http",
          }),
        )
        .mockImplementationOnce(
          async (
            _id: string,
            req: { expected_revision: number; submission: AssessmentSubmissionPayload },
          ): Promise<SubmissionDraftMutationResponse> => ({
            attempt_id: attempt.attempt_id,
            revision: req.expected_revision + 1,
            ...req.submission,
            updated_at: "2026-11-18T10:00:00Z",
          }),
        ),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <AssessmentSummary />
      </AttemptStoreProvider>,
    );

    const fvaSection = await screen.findByRole("region", {
      name: "Fact versus assumption classification",
    });
    expect(within(fvaSection).getAllByRole("listitem")).toHaveLength(3);
    expect(within(fvaSection).getByText("FVA-1")).toBeInTheDocument();
    expect(within(fvaSection).getByText("FVA-2")).toBeInTheDocument();
    expect(within(fvaSection).getByText("FVA-3")).toBeInTheDocument();

    const fva1Group = within(fvaSection).getByRole("group", {
      name: "Classification for FVA-1",
    });
    const fva2Group = within(fvaSection).getByRole("group", {
      name: "Classification for FVA-2",
    });

    await user.click(within(fva1Group).getByRole("button", { name: "Fact" }));
    await user.click(within(fva2Group).getByRole("button", { name: "Assumption" }));

    // Failed save preserves FVA edits
    await user.click(
      within(fvaSection).getByRole("button", { name: /save classifications/i }),
    );
    expect(
      await within(fvaSection).findByText(/save failed: database busy/i),
    ).toBeInTheDocument();
    expect(within(fva1Group).getByRole("button", { name: "Fact" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Retry save succeeds and preserves all other 8 submission fields
    await user.click(
      within(fvaSection).getByRole("button", { name: /save classifications/i }),
    );
    await waitFor(() => {
      expect(client.saveSubmissionDraft).toHaveBeenNthCalledWith(
        2,
        attempt.attempt_id,
        {
          expected_revision: 3,
          submission: {
            ...initialSubmission,
            fact_vs_assumption: {
              "FVA-1": "fact",
              "FVA-2": "assumption",
            },
          },
        },
      );
    });

    // Zero answer-key or correctness feedback exposed
    expect(
      screen.queryByText(
        /expected answer|answer key|rubric criteria|is correct|incorrect classification/i,
      ),
    ).not.toBeInTheDocument();
  });

  it("preserves unsaved drafts across Evidence Vault, Triage, Inbox, and Summary navigation and blocks submit until resolved", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 1,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:21:00Z",
          flag_status: "flagged_critical",
          notes: "Initial saved note",
          updated_at: "2026-11-18T09:21:30Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      submitAttempt: vi.fn(),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell attemptId={attempt.attempt_id} client={client} />,
    );

    // 1. Edit E1 analyst note in Evidence Vault WITHOUT saving
    const evList = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    await user.click(within(evList).getByRole("button", { name: /^E1\b/ }));
    const evNotes = screen.getByLabelText(/analyst investigation notes \(E1\)/i);
    await user.type(evNotes, " — cross-tab draft");

    // 2. Switch to Triage Workspace & edit F1 rationale WITHOUT saving
    await user.click(screen.getByRole("button", { name: /triage workspace/i }));
    const f1Notes = await screen.findByLabelText(/analyst triage rationale \(F1\)/i);
    await user.type(f1Notes, "Unsaved triage draft note");

    // 3. Switch to Stakeholder Inbox & draft a reply WITHOUT sending
    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    const dpoComposer = await screen.findByLabelText(
      /compose response to claire moreau/i,
    );
    await user.type(dpoComposer, "Unsaved DPO briefing draft");

    // 4. Navigate to Assessment Summary: pre-submission review shows unsaved edits & blocks submit
    await user.click(screen.getByRole("button", { name: /assessment summary/i }));
    expect(
      await screen.findByText(/save unresolved local drafts before submitting/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Evidence Vault analyst notes \(E1\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Triage Workspace decision \(F1\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Stakeholder Inbox unsent reply \(dpo_legal\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^submit assessment$/i }),
    ).toBeDisabled();
    expect(client.submitAttempt).not.toHaveBeenCalled();

    // 5. Navigate back to every previous workspace -> EVERY unsaved draft survived unmount/remount!
    await user.click(screen.getByRole("button", { name: /evidence vault/i }));
    const reloadedEvList = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    await user.click(within(reloadedEvList).getByRole("button", { name: /^E1\b/ }));
    expect(
      screen.getByLabelText(/analyst investigation notes \(E1\)/i),
    ).toHaveValue("Initial saved note — cross-tab draft");

    await user.click(screen.getByRole("button", { name: /triage workspace/i }));
    expect(
      await screen.findByLabelText(/analyst triage rationale \(F1\)/i),
    ).toHaveValue("Unsaved triage draft note");

    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    expect(
      await screen.findByLabelText(/compose response to claire moreau/i),
    ).toHaveValue("Unsaved DPO briefing draft");
  });

  it("handles explicit confirmation, duplicate-submit guard, 409/409-already-submitted recovery, and atomic queue read-only locking", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 2 });
    const submittedResult = makePenaltyAndClampedResultFixture(5);

    let resolveSubmit!: (val: SubmitAttemptResponse) => void;
    const submitPromise = new Promise<SubmitAttemptResponse>((resolve) => {
      resolveSubmit = resolve;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi
        .fn()
        .mockResolvedValueOnce(attempt)
        .mockResolvedValueOnce(
          makeAttemptFixture({ revision: 4 }),
        ),
      submitAttempt: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 409,
            code: "revision_conflict",
            message: "Revision mismatch",
            kind: "http",
          }),
        )
        .mockReturnValueOnce(submitPromise),
      flagEvidence: vi.fn(),
    } as unknown as CloudVaultApiClient;

    let storeCtx!: ReturnType<typeof useAttemptStore>;
    function Probe({ onNav }: { onNav?: () => void }) {
      storeCtx = useAttemptStore();
      return (
        <div>
          <span data-testid="rev">{storeCtx.state.attempt?.revision ?? 0}</span>
          <AssessmentSummary onNavigateSection={onNav} />
        </div>
      );
    }

    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <Probe />
      </AttemptStoreProvider>,
    );

    expect(
      await screen.findByText(/Uncompleted fields on server \(11\)/i),
    ).toBeInTheDocument();

    // 1. Open confirmation step -> cancel -> no API call
    await user.click(screen.getByRole("button", { name: /submit assessment/i }));
    expect(
      screen.getByRole("region", { name: "Final submission confirmation" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(client.submitAttempt).not.toHaveBeenCalled();

    // 2. Confirm -> 409 triggers rehydrate to rev 4 cleanly
    await user.click(screen.getByRole("button", { name: /submit assessment/i }));
    await user.click(
      screen.getByRole("button", { name: /confirm & submit permanently/i }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("rev")).toHaveTextContent("4");
      expect(
        screen.getByText(/submission could not be completed/i),
      ).toBeInTheDocument();
    });

    // 3. Retry at rev 4 -> prevents double submit AND rejects queued workspace mutations behind submit
    const confirmBtn = screen.getByRole("button", {
      name: /confirm & submit permanently/i,
    });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(client.submitAttempt).toHaveBeenCalledTimes(2);
    expect(client.submitAttempt).toHaveBeenNthCalledWith(2, attempt.attempt_id, {
      expected_revision: 4,
      submission: undefined,
    });

    // Queue a flag mutation right behind in-flight submitAttempt: MUST reject once submit finishes without hitting backend
    let queuedFlagPromise!: Promise<unknown>;
    act(() => {
      queuedFlagPromise = storeCtx.flagEvidence("E1", "flagged_critical");
    });

    await act(async () => {
      resolveSubmit(submittedResult);
      await expect(queuedFlagPromise).rejects.toThrow(/read-only/i);
    });
    expect(client.flagEvidence).not.toHaveBeenCalled();

    // Transitions automatically to PostSubmissionResults showing all 38 items, clamped score, penalty, and provenance
    expect(
      await screen.findByText("Total Score: 54 / 100"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/raw score: -3 \(clamped to 0\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Penalty Applied")).toBeInTheDocument();
    expect(screen.getByText("Hybrid (partial LLM tone evaluation)")).toBeInTheDocument();
    expect(screen.getByText("empty reply")).toBeInTheDocument();
    expect(screen.getByText("timeout")).toBeInTheDocument();
    // 38 criterion rows rendered across 3 skill tables + 3 provenance rows
    const skillBreakdowns = screen.getByRole("region", {
      name: "Skill score breakdowns",
    });
    expect(within(skillBreakdowns).getAllByText(/^S[123]-/)).toHaveLength(38);
    const provenanceSection = screen.getByRole("region", {
      name: "Communication tone provenance",
    });
    expect(within(provenanceSection).getAllByText(/^S3-.*-TONE$/)).toHaveLength(3);
  });

  it("opens submitted reload directly into read-only results across workspaces", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const submittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 9,
      submitted_at: "2026-11-18T10:30:00Z",
      submission: {
        ...EMPTY_SUBMISSION,
        fact_vs_assumption: { "FVA-1": "fact", "FVA-2": "assumption" },
      },
      result: makePenaltyAndClampedResultFixture(9),
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(submittedAttempt),
      saveSubmissionDraft: vi.fn(),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell
        attemptId={submittedAttempt.attempt_id}
        client={client}
      />,
    );

    // Reloading a submitted attempt opens directly onto Assessment Summary results
    expect(
      await screen.findByText("Total Score: 54 / 100"),
    ).toBeInTheDocument();
    const fvaSection = screen.getByRole("region", {
      name: "Fact versus assumption classification",
    });
    const fva1Group = within(fvaSection).getByRole("group", {
      name: "Classification for FVA-1",
    });
    expect(within(fva1Group).getByRole("button", { name: "Fact" })).toBeDisabled();

    // Navigating across workspaces keeps everything read-only
    await user.click(screen.getByRole("button", { name: /triage workspace/i }));
    expect(
      await screen.findByLabelText(/analyst triage rationale \(F1\)/i),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    expect(
      await screen.findByLabelText(/compose response to claire moreau/i),
    ).toBeDisabled();
  });

  it("displays full persisted responses across all workspaces in PreSubmissionReview while keeping unsaved local drafts separate", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 6,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:20:00Z",
          flag_status: "flagged_critical",
          notes: "Confirmed public read bucket ACL",
          updated_at: "2026-11-18T09:21:00Z",
        },
        {
          evidence_id: "E2",
          opened_at: "2026-11-18T09:22:00Z",
          flag_status: "marked_noise",
          notes: null,
          updated_at: "2026-11-18T09:22:30Z",
        },
      ],
      triage_decisions: [
        {
          finding_id: "F1",
          classification: "True Positive",
          severity: "Critical",
          notes: "External IP read 1,284 objects",
          updated_at: "2026-11-18T09:30:00Z",
        },
        {
          finding_id: "F2",
          classification: "False Positive",
          severity: "Informational",
          notes: null,
          updated_at: "2026-11-18T09:31:00Z",
        },
      ],
      inbox_threads: [
        {
          thread_id: "dpo_legal",
          stakeholder_role: "Data Protection Officer",
          subject: "GDPR Notification Assessment",
          status: "replied",
          replies: [
            {
              reply_id: "reply-1",
              thread_id: "dpo_legal",
              reply_text: "Initial DPO acknowledgement",
              submitted_at: "2026-11-18T09:40:00Z",
            },
            {
              reply_id: "reply-2",
              thread_id: "dpo_legal",
              reply_text: "Updated 72h GDPR assessment brief",
              submitted_at: "2026-11-18T10:15:00Z",
            },
          ],
        },
        {
          thread_id: "client_security",
          stakeholder_role: "Enterprise Client CISO",
          subject: "Potential Exposure of Our KYC Documents",
          status: "open",
          replies: [],
        },
        {
          thread_id: "marketing_manager",
          stakeholder_role: "Growth & Marketing Manager",
          subject: "Need Customer Data CSV for Campaign",
          status: "unread",
          replies: [],
        },
      ],
      submission: {
        correlated_evidence_ids: ["E1", "E3"],
        timeline_note: "08:31 ACL widened -> 08:47 external reads",
        fact_vs_assumption: {
          "FVA-1": "fact",
          "FVA-2": "assumption",
        },
        data_sensitivity: "Restricted / KYC-PII",
        regulatory_policy_ids: ["GDPR_ART_33", "INTERNAL_IR_POLICY"],
        notification_decision: "escalate_dpo_assess_72h",
        containment_actions: [
          "restrict_public_bucket_access",
          "preserve_logs_and_evidence",
        ],
        containment_order: [
          "preserve_logs_and_evidence",
          "restrict_public_bucket_access",
        ],
        containment_rationale: "Preserve volatile evidence logs prior to ACL changes.",
      },
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell attemptId={attempt.attempt_id} client={client} />,
    );

    // Create unsaved local drafts in Evidence Vault (E2, already opened) and Inbox (dpo_legal)
    const evList = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    await user.click(within(evList).getByRole("button", { name: /^E2\b/ }));
    const e2Notes = screen.getByLabelText(/analyst investigation notes \(E2\)/i);
    await user.type(e2Notes, "UNSAVED_LOCAL_E2_DRAFT");

    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    const dpoComposer = await screen.findByLabelText(
      /compose response to claire moreau/i,
    );
    await user.type(dpoComposer, "UNSAVED_LOCAL_INBOX_DRAFT");

    // Open Assessment Summary -> check persisted details inside PreSubmissionReview
    await user.click(screen.getByRole("button", { name: /assessment summary/i }));
    const review = await screen.findByRole("region", {
      name: "Pre-submission assessment review",
    });

    // Evidence Vault persisted responses
    const evidenceStatusList = within(review).getByRole("list", {
      name: "Persisted evidence statuses",
    });
    expect(within(evidenceStatusList).getByText("E1")).toBeInTheDocument();
    expect(within(evidenceStatusList).getByText("Flagged Critical")).toBeInTheDocument();
    expect(within(evidenceStatusList).getByText("Confirmed public read bucket ACL")).toBeInTheDocument();
    expect(within(evidenceStatusList).getByText("E2")).toBeInTheDocument();
    expect(within(evidenceStatusList).getByText("Marked Noise")).toBeInTheDocument();
    expect(within(evidenceStatusList).getByText("E10")).toBeInTheDocument();
    expect(within(review).getByText("08:31 ACL widened -> 08:47 external reads")).toBeInTheDocument();

    // Fact vs Assumption persisted responses (fact, assumption, Unset)
    const fvaReviewList = within(review).getByRole("list", {
      name: "Persisted FVA classifications",
    });
    expect(within(fvaReviewList).getByText("FVA-1")).toBeInTheDocument();
    expect(within(fvaReviewList).getByText("fact")).toBeInTheDocument();
    expect(within(fvaReviewList).getByText("FVA-2")).toBeInTheDocument();
    expect(within(fvaReviewList).getByText("assumption")).toBeInTheDocument();
    expect(within(fvaReviewList).getByText("FVA-3")).toBeInTheDocument();
    expect(within(fvaReviewList).getByText("Unset")).toBeInTheDocument();

    // Triage & Compliance persisted responses
    const triageReviewList = within(review).getByRole("list", {
      name: "Persisted triage findings",
    });
    expect(within(triageReviewList).getByText("F1")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("True Positive")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("Critical")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("External IP read 1,284 objects")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("F2")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("False Positive")).toBeInTheDocument();
    expect(within(triageReviewList).getByText("Informational")).toBeInTheDocument();

    expect(within(review).getByText("Restricted / KYC-PII")).toBeInTheDocument();
    expect(within(review).getByText("(GDPR_ART_33)")).toBeInTheDocument();
    expect(within(review).getByText("(INTERNAL_IR_POLICY)")).toBeInTheDocument();
    expect(within(review).getByText("(escalate_dpo_assess_72h)")).toBeInTheDocument();
    expect(
      within(review).getByText("(preserve_logs_and_evidence)"),
    ).toBeInTheDocument();
    expect(
      within(review).getByText("(restrict_public_bucket_access)"),
    ).toBeInTheDocument();
    expect(
      within(review).getByText("Preserve volatile evidence logs prior to ACL changes."),
    ).toBeInTheDocument();

    // Stakeholder Inbox persisted threads & latest reply
    const inboxReviewList = within(review).getByRole("list", {
      name: "Persisted stakeholder inbox threads",
    });
    expect(within(inboxReviewList).getByText("dpo_legal")).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("Replied")).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("2 replies")).toBeInTheDocument();
    expect(
      within(inboxReviewList).getByText("Updated 72h GDPR assessment brief"),
    ).toBeInTheDocument();
    expect(
      within(inboxReviewList).getByText("2026-11-18 10:15:00 UTC"),
    ).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("client_security")).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("Open")).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("marketing_manager")).toBeInTheDocument();
    expect(within(inboxReviewList).getByText("Unread")).toBeInTheDocument();
    expect(within(inboxReviewList).getAllByText("0 replies")).toHaveLength(2);

    // Unsaved local drafts must be distinguished and never shown as server-confirmed
    expect(within(review).getByText("Unsaved edits (not yet saved)")).toBeInTheDocument();
    expect(within(review).getByText("Unsaved draft (not yet sent)")).toBeInTheDocument();
    expect(
      within(review).queryByText(/UNSAVED_LOCAL_E2_DRAFT/),
    ).not.toBeInTheDocument();
    expect(
      within(review).queryByText(/UNSAVED_LOCAL_INBOX_DRAFT/),
    ).not.toBeInTheDocument();
  });

  it("handles 409 attempt_already_submitted by rehydrating into read-only results and blocking further API mutations", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const initialAttempt = makeAttemptFixture({ revision: 2, status: "in_progress" });
    const serverSubmittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 7,
      submitted_at: "2026-11-18T10:30:00Z",
      result: makePenaltyAndClampedResultFixture(7),
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi
        .fn()
        .mockResolvedValueOnce(initialAttempt)
        .mockResolvedValueOnce(serverSubmittedAttempt),
      submitAttempt: vi.fn().mockRejectedValueOnce(
        new ApiClientError({
          status: 409,
          code: "attempt_already_submitted",
          message: "Attempt has already been submitted.",
          kind: "http",
        }),
      ),
      flagEvidence: vi.fn(),
      upsertTriageDecision: vi.fn(),
      createInboxReply: vi.fn(),
      saveSubmissionDraft: vi.fn(),
    } as unknown as CloudVaultApiClient;

    let storeCtx!: ReturnType<typeof useAttemptStore>;
    function StoreProbe() {
      storeCtx = useAttemptStore();
      return (
        <div>
          <span data-testid="ro-flag">{String(storeCtx.isReadOnly)}</span>
          <AssessmentSummary />
        </div>
      );
    }

    render(
      <AttemptStoreProvider attemptId={initialAttempt.attempt_id} client={client}>
        <StoreProbe />
      </AttemptStoreProvider>,
    );

    await user.click(await screen.findByRole("button", { name: /submit assessment/i }));
    await user.click(
      screen.getByRole("button", { name: /confirm & submit permanently/i }),
    );

    // Rehydrates attempt, transitions to read-only, and displays persisted results
    await waitFor(() => {
      expect(client.getAttempt).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("ro-flag")).toHaveTextContent("true");
    });
    expect(
      await screen.findByText("Total Score: 54 / 100"),
    ).toBeInTheDocument();

    // No further workspace mutation reaches the API
    await act(async () => {
      await expect(
        storeCtx.flagEvidence("E1", "flagged_critical"),
      ).rejects.toBeInstanceOf(ReadOnlyAttemptError);
      await expect(
        storeCtx.upsertTriageDecision("F1", {
          classification: "True Positive",
          severity: "Critical",
        }),
      ).rejects.toBeInstanceOf(ReadOnlyAttemptError);
      await expect(
        storeCtx.createInboxReply("dpo_legal", "Late reply"),
      ).rejects.toBeInstanceOf(ReadOnlyAttemptError);
      await expect(
        storeCtx.saveSubmissionDraft(EMPTY_SUBMISSION),
      ).rejects.toBeInstanceOf(ReadOnlyAttemptError);
    });

    expect(client.flagEvidence).not.toHaveBeenCalled();
    expect(client.upsertTriageDecision).not.toHaveBeenCalled();
    expect(client.createInboxReply).not.toHaveBeenCalled();
    expect(client.saveSubmissionDraft).not.toHaveBeenCalled();
  });

  it("preserves unsaved drafts in Evidence, Triage, and Inbox through 409 revision_conflict rehydration without replaying stale mutations", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const initialAttempt = makeAttemptFixture({
      revision: 2,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:16:00Z",
          flag_status: "unreviewed",
          notes: "Initial E1 server note",
          updated_at: "2026-11-18T09:16:00Z",
        },
      ],
    });
    const rehydratedAttempt = makeAttemptFixture({
      revision: 5,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:16:00Z",
          flag_status: "marked_noise",
          notes: "Server updated E1 note",
          updated_at: "2026-11-18T09:20:00Z",
        },
      ],
    });

    let rejectFlag!: (reason?: unknown) => void;
    const pendingFlag = new Promise<never>((_resolve, reject) => {
      rejectFlag = reject;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi
        .fn()
        .mockResolvedValueOnce(initialAttempt)
        .mockResolvedValueOnce(rehydratedAttempt),
      flagEvidence: vi.fn().mockReturnValueOnce(pendingFlag),
      openEvidence: vi.fn(),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell
        attemptId={initialAttempt.attempt_id}
        client={client}
      />,
    );

    // 1. Create unsaved drafts in Evidence Vault, Triage Workspace, and Stakeholder Inbox
    const evList = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    await user.click(within(evList).getByRole("button", { name: /^E1\b/ }));
    const evNotes = screen.getByLabelText(/analyst investigation notes \(E1\)/i);
    await user.type(evNotes, " — Unsaved E1 note draft");

    await user.click(screen.getByRole("button", { name: /triage workspace/i }));
    const f1Notes = await screen.findByLabelText(/analyst triage rationale \(F1\)/i);
    await user.type(f1Notes, "Unsaved F1 triage draft");

    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    const dpoComposer = await screen.findByLabelText(
      /compose response to claire moreau/i,
    );
    await user.type(dpoComposer, "Unsaved DPO reply draft");

    // 2. Return to Evidence Vault (E1 already opened) and trigger a 409 conflict + queued stale openEvidence(E3)
    await user.click(screen.getByRole("button", { name: /evidence vault/i }));
    const reloadedEvList = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    await user.click(within(reloadedEvList).getByRole("button", { name: /^E1\b/ }));

    await user.click(screen.getByRole("button", { name: /flag as critical/i }));
    // Queue a second mutation while the first is in flight
    await user.click(within(reloadedEvList).getByRole("button", { name: /^E3\b/ }));

    // Reject the in-flight mutation with 409 revision_conflict
    await act(async () => {
      rejectFlag(
        new ApiClientError({
          status: 409,
          code: "revision_conflict",
          message: "Expected revision 2 does not match server revision 5.",
          kind: "http",
        }),
      );
    });

    // 3. Rehydrated to rev 5, conflict banner shown, and neither the failed flag nor queued open was replayed
    expect(
      await screen.findByText(/A newer revision exists on the server/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(client.getAttempt).toHaveBeenCalledTimes(2);
    });
    expect(client.flagEvidence).toHaveBeenCalledTimes(1);
    expect(client.openEvidence).not.toHaveBeenCalled();

    // 4. Verify all three unsaved drafts remain intact across workspaces
    await user.click(within(reloadedEvList).getByRole("button", { name: /^E1\b/ }));
    expect(
      screen.getByLabelText(/analyst investigation notes \(E1\)/i),
    ).toHaveValue("Initial E1 server note — Unsaved E1 note draft");

    await user.click(screen.getByRole("button", { name: /triage workspace/i }));
    expect(
      await screen.findByLabelText(/analyst triage rationale \(F1\)/i),
    ).toHaveValue("Unsaved F1 triage draft");

    await user.click(screen.getByRole("button", { name: /stakeholder inbox/i }));
    expect(
      await screen.findByLabelText(/compose response to claire moreau/i),
    ).toHaveValue("Unsaved DPO reply draft");
  });

  it("keeps submission confirmation recoverable after a network failure and transitions to results on retry", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 2 });
    const submittedResult = makePenaltyAndClampedResultFixture(3);

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      submitAttempt: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 0,
            code: "network_error",
            message: "Network request failed while contacting the assessment service.",
            kind: "network",
          }),
        )
        .mockResolvedValueOnce(submittedResult),
    } as unknown as CloudVaultApiClient;

    let storeCtx!: ReturnType<typeof useAttemptStore>;
    function Probe() {
      storeCtx = useAttemptStore();
      return (
        <div>
          <span data-testid="rev">{storeCtx.state.attempt?.revision ?? 0}</span>
          <span data-testid="ro">{String(storeCtx.isReadOnly)}</span>
          <AssessmentSummary />
        </div>
      );
    }

    render(
      <AttemptStoreProvider attemptId={attempt.attempt_id} client={client}>
        <Probe />
      </AttemptStoreProvider>,
    );

    await user.click(await screen.findByRole("button", { name: /submit assessment/i }));
    await user.click(
      screen.getByRole("button", { name: /confirm & submit permanently/i }),
    );

    // Network error keeps confirmation available, displays recoverable error, and does not lock attempt
    expect(
      await screen.findByText(
        /Network request failed while contacting the assessment service/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Final submission confirmation" }),
    ).toBeInTheDocument();
    const retryBtn = screen.getByRole("button", {
      name: /confirm & submit permanently/i,
    });
    expect(retryBtn).toBeEnabled();
    expect(screen.getByTestId("rev")).toHaveTextContent("2");
    expect(screen.getByTestId("ro")).toHaveTextContent("false");

    // Retry succeeds cleanly and transitions to PostSubmissionResults
    await user.click(retryBtn);
    await waitFor(() => {
      expect(client.submitAttempt).toHaveBeenCalledTimes(2);
      expect(client.submitAttempt).toHaveBeenNthCalledWith(2, attempt.attempt_id, {
        expected_revision: 2,
        submission: undefined,
      });
    });
    expect(
      await screen.findByText("Total Score: 54 / 100"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("ro")).toHaveTextContent("true");
  });
});
