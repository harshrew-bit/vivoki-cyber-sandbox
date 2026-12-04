import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type { EvidenceMutationResponse } from "@/lib/api/types";
import { AttemptStoreProvider } from "@/lib/state/attempt-store";
import { EvidenceVault } from "@/components/evidence/EvidenceVault";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
} from "@/test-utils/fixtures";

function renderVaultWithClient(
  client: CloudVaultApiClient,
  attemptId = "11111111-1111-4111-8111-111111111111",
) {
  return render(
    <AttemptStoreProvider attemptId={attemptId} client={client}>
      <EvidenceVault />
    </AttemptStoreProvider>,
  );
}

describe("Evidence Vault workspace", () => {
  it("renders all ten evidence artifacts with real IDs and filters dynamically with empty-state support", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 3,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:21:00Z",
          flag_status: "flagged_critical",
          notes: "Public read enabled",
          updated_at: "2026-11-18T09:22:00Z",
        },
        {
          evidence_id: "E9",
          opened_at: "2026-11-18T09:23:00Z",
          flag_status: "marked_noise",
          notes: null,
          updated_at: "2026-11-18T09:23:00Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    const catalogue = await screen.findByRole("list", {
      name: "Evidence artifacts",
    });
    expect(within(catalogue).getAllByRole("listitem")).toHaveLength(10);
    for (const ev of scenario.evidence) {
      expect(within(catalogue).getByText(ev.id)).toBeInTheDocument();
      expect(within(catalogue).getByText(ev.title)).toBeInTheDocument();
    }

    await user.click(
      screen.getByRole("button", { name: /not yet opened/i }),
    );
    expect(within(catalogue).getAllByRole("listitem")).toHaveLength(8);
    expect(within(catalogue).queryByText("E1")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /flagged critical/i }),
    );
    expect(within(catalogue).getAllByRole("listitem")).toHaveLength(1);
    expect(within(catalogue).getByText("E1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /marked noise/i }));
    expect(within(catalogue).getAllByRole("listitem")).toHaveLength(1);
    expect(within(catalogue).getByText("E9")).toBeInTheDocument();
  });

  it("shows empty filter state when no artifacts match and allows resetting filter", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture();

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    await screen.findByRole("list", { name: "Evidence artifacts" });
    await user.click(screen.getByRole("button", { name: /flagged critical/i }));

    expect(
      screen.getByText(/no evidence artifacts match the selected filter/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /show all evidence/i }));
    expect(
      within(screen.getByRole("list", { name: "Evidence artifacts" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(10);
  });

  it("enforces opening before flagging, omits opened_at, prevents redundant opens, and renders safe Markdown", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({ revision: 1 });

    let resolveOpen!: (value: EvidenceMutationResponse) => void;
    const openPromise = new Promise<EvidenceMutationResponse>((resolve) => {
      resolveOpen = resolve;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      openEvidence: vi.fn().mockReturnValueOnce(openPromise),
      flagEvidence: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 3,
        evidence_id: "E1",
        opened_at: "2026-11-18T09:24:00Z",
        flag_status: "flagged_critical",
        notes: null,
        updated_at: "2026-11-18T09:25:00Z",
      }),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    const list = await screen.findByRole("list", { name: "Evidence artifacts" });
    await user.click(within(list).getByRole("button", { name: /^E1\b/ }));

    expect(client.openEvidence).toHaveBeenCalledTimes(1);
    expect(client.openEvidence).toHaveBeenCalledWith(attempt.attempt_id, "E1", {
      expected_revision: 1,
      opened_at: undefined,
    });

    // While server open response is pending, flag controls MUST remain disabled and UI unopened
    const flagCriticalBtn = screen.getByRole("button", {
      name: /flag as critical/i,
    });
    expect(flagCriticalBtn).toBeDisabled();
    expect(
      screen.getByText(/evidence must be opened and confirmed by the server/i),
    ).toBeInTheDocument();

    // Verify Markdown formatting (headings, table, list, code block) and NO script execution
    const detail = screen.getByRole("article", { name: "Evidence detail E1" });
    expect(
      within(detail).getByText("Technical Details"),
    ).toBeInTheDocument();
    expect(within(detail).getByRole("table")).toBeInTheDocument();
    expect(
      within(detail).getByText(/arn:aws:s3:::acme-kyc-prod/),
    ).toBeInTheDocument();
    expect(detail.querySelector("script")).toBeNull();
    expect((window as unknown as { __xssExecuted?: boolean }).__xssExecuted).toBeUndefined();

    // Server confirms open
    resolveOpen({
      attempt_id: attempt.attempt_id,
      revision: 2,
      evidence_id: "E1",
      opened_at: "2026-11-18T09:24:00Z",
      flag_status: "unreviewed",
      notes: null,
      updated_at: "2026-11-18T09:24:00Z",
    });

    await waitFor(() => {
      expect(flagCriticalBtn).toBeEnabled();
      expect(
        within(detail).getByText(/opened: 2026-11-18 09:24:00 utc/i),
      ).toBeInTheDocument();
    });

    // Closing and re-selecting already-opened E1 MUST NOT trigger another open call
    await user.click(screen.getByRole("button", { name: /close detail/i }));
    await user.click(within(list).getByRole("button", { name: /^E1\b/ }));
    expect(client.openEvidence).toHaveBeenCalledTimes(1);

    // Flag as critical uses next confirmed revision (2) and updates only after server response
    const activeFlagCriticalBtn = screen.getByRole("button", {
      name: /flag as critical/i,
    });
    await user.click(activeFlagCriticalBtn);
    await waitFor(() => {
      expect(client.flagEvidence).toHaveBeenCalledWith(attempt.attempt_id, "E1", {
        expected_revision: 2,
        flag_status: "flagged_critical",
      });
      expect(activeFlagCriticalBtn).toHaveAttribute("aria-pressed", "true");
    });
  });

  it("handles open/flag API errors cleanly and preserves unsaved analyst notes across selection switches and save failures", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 2,
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:20:00Z",
          flag_status: "unreviewed",
          notes: "Initial saved note on E1",
          updated_at: "2026-11-18T09:20:30Z",
        },
        {
          evidence_id: "E2",
          opened_at: "2026-11-18T09:21:00Z",
          flag_status: "unreviewed",
          notes: null,
          updated_at: "2026-11-18T09:21:00Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      flagEvidence: vi.fn().mockRejectedValueOnce(
        new ApiClientError({
          status: 503,
          code: "service_unavailable",
          message: "Database temporarily unavailable",
          kind: "http",
        }),
      ),
      updateEvidenceNotes: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 500,
            code: "internal_error",
            message: "Disk full",
            kind: "http",
          }),
        )
        .mockResolvedValueOnce({
          attempt_id: attempt.attempt_id,
          revision: 3,
          evidence_id: "E1",
          opened_at: "2026-11-18T09:20:00Z",
          flag_status: "unreviewed",
          notes: "Initial saved note on E1 — updated",
          updated_at: "2026-11-18T09:30:00Z",
        })
        .mockResolvedValueOnce({
          attempt_id: attempt.attempt_id,
          revision: 4,
          evidence_id: "E1",
          opened_at: "2026-11-18T09:20:00Z",
          flag_status: "unreviewed",
          notes: null,
          updated_at: "2026-11-18T09:31:00Z",
        }),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    const list = await screen.findByRole("list", { name: "Evidence artifacts" });
    await user.click(within(list).getByRole("button", { name: /^E1\b/ }));

    // Failed flag mutation preserves confirmed unreviewed state
    await user.click(screen.getByRole("button", { name: /mark as noise/i }));
    expect(
      await screen.findByText(/database temporarily unavailable/i),
    ).toBeInTheDocument();
    const flagControls = screen.getByRole("region", {
      name: "Triage flag controls for E1",
    });
    expect(
      within(flagControls).getByRole("button", { name: /^unreviewed$/i }),
    ).toHaveAttribute("aria-pressed", "true");

    // Existing notes load into textarea
    const textarea = screen.getByLabelText(/analyst investigation notes \(E1\)/i);
    expect(textarea).toHaveValue("Initial saved note on E1");

    // Edit E1, switch to E2, and return to E1: unsaved draft MUST be preserved
    await user.type(textarea, " — updated");
    await user.click(within(list).getByRole("button", { name: /^E2\b/ }));
    expect(within(list).getByText("Unsaved note")).toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: /^E1\b/ }));
    expect(
      screen.getByLabelText(/analyst investigation notes \(E1\)/i),
    ).toHaveValue("Initial saved note on E1 — updated");

    // Failed save preserves unsaved editor text
    await user.click(screen.getByRole("button", { name: /save notes/i }));
    expect(await screen.findByText(/save failed: disk full/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/analyst investigation notes \(E1\)/i),
    ).toHaveValue("Initial saved note on E1 — updated");

    // Successful save uses confirmed revision 2
    await user.click(screen.getByRole("button", { name: /save notes/i }));
    await waitFor(() => {
      expect(client.updateEvidenceNotes).toHaveBeenNthCalledWith(
        2,
        attempt.attempt_id,
        "E1",
        {
          expected_revision: 2,
          notes: "Initial saved note on E1 — updated",
        },
      );
      expect(screen.getByText(/saved · 2026-11-18 09:30:00 utc/i)).toBeInTheDocument();
    });

    // Clear Note sends notes: null with revision 3
    await user.click(screen.getByRole("button", { name: /clear note/i }));
    await waitFor(() => {
      expect(client.updateEvidenceNotes).toHaveBeenNthCalledWith(
        3,
        attempt.attempt_id,
        "E1",
        {
          expected_revision: 3,
          notes: null,
        },
      );
      expect(
        screen.getByLabelText(/analyst investigation notes \(E1\)/i),
      ).toHaveValue("");
    });
  });

  it("renders timeline strictly in chronological UTC order, opens evidence on selection, and persists correlation & timeline_note", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture({
      revision: 1,
      submission: {
        ...EMPTY_SUBMISSION,
        data_sensitivity: "Restricted / KYC-PII",
      },
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      openEvidence: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 2,
        evidence_id: "E7",
        opened_at: "2026-11-18T09:40:00Z",
        flag_status: "unreviewed",
        notes: null,
        updated_at: "2026-11-18T09:40:00Z",
      }),
      saveSubmissionDraft: vi.fn().mockResolvedValueOnce({
        attempt_id: attempt.attempt_id,
        revision: 3,
        ...EMPTY_SUBMISSION,
        correlated_evidence_ids: ["E1"],
        timeline_note: "08:31:19 UTC bucket policy opened prior to external reads.",
        data_sensitivity: "Restricted / KYC-PII",
        updated_at: "2026-11-18T09:42:00Z",
      }),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    await screen.findByRole("list", { name: "Evidence artifacts" });
    await user.click(screen.getByRole("tab", { name: /chronological timeline/i }));

    const timeline = screen.getByRole("region", {
      name: "Chronological evidence timeline",
    });
    const timelineItems = within(timeline).getAllByRole("listitem");
    expect(timelineItems).toHaveLength(10);
    // Earliest artifact in scenario is E7 (2026-06-01), then E5 (2026-11-17), latest is E6 (09:15:00Z)
    expect(within(timelineItems[0]!).getByText("E7")).toBeInTheDocument();
    expect(
      within(timelineItems[0]!).getByText(/event: 2026-06-01 00:00:00 utc/i),
    ).toBeInTheDocument();
    expect(within(timelineItems[1]!).getByText("E5")).toBeInTheDocument();
    expect(within(timelineItems[9]!).getByText("E6")).toBeInTheDocument();

    // Selecting E7 from timeline navigates back to catalogue detail and records open
    await user.click(
      within(timelineItems[0]!).getByRole("button", { name: /open & inspect/i }),
    );
    await waitFor(() => {
      expect(client.openEvidence).toHaveBeenCalledWith(attempt.attempt_id, "E7", {
        expected_revision: 1,
        opened_at: undefined,
      });
      expect(
        screen.getByRole("article", { name: "Evidence detail E7" }),
      ).toBeInTheDocument();
    });

    // Correlation & narrative persistence uses existing saveSubmissionDraft without clobbering other fields
    await user.click(
      screen.getByRole("tab", { name: /correlation & narrative/i }),
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: /correlate E1: Cloud storage bucket policy change/i,
      }),
    );
    await user.type(
      screen.getByLabelText(/chronological timeline narrative/i),
      "08:31:19 UTC bucket policy opened prior to external reads.",
    );

    await user.click(
      screen.getByRole("button", {
        name: /save correlation & timeline note/i,
      }),
    );

    await waitFor(() => {
      expect(client.saveSubmissionDraft).toHaveBeenCalledWith(attempt.attempt_id, {
        expected_revision: 2,
        submission: {
          ...EMPTY_SUBMISSION,
          data_sensitivity: "Restricted / KYC-PII",
          correlated_evidence_ids: ["E1"],
          timeline_note:
            "08:31:19 UTC bucket policy opened prior to external reads.",
        },
      });
    });
  });

  it("enforces read-only behavior on submitted attempts across opening, flagging, notes, and correlation", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const submittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 5,
      submitted_at: "2026-11-18T10:00:00Z",
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:20:00Z",
          flag_status: "flagged_critical",
          notes: "Confirmed exposure",
          updated_at: "2026-11-18T09:22:00Z",
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(submittedAttempt),
      openEvidence: vi.fn(),
      flagEvidence: vi.fn(),
      updateEvidenceNotes: vi.fn(),
      saveSubmissionDraft: vi.fn(),
    } as unknown as CloudVaultApiClient;

    renderVaultWithClient(client);

    const list = await screen.findByRole("list", { name: "Evidence artifacts" });
    // Selecting unopened E3 must still let candidate read it, without calling openEvidence
    await user.click(within(list).getByRole("button", { name: /^E3\b/ }));
    expect(client.openEvidence).not.toHaveBeenCalled();

    // Opened E1 has disabled flag and note controls
    await user.click(within(list).getByRole("button", { name: /^E1\b/ }));
    expect(
      screen.getByRole("button", { name: /flag as critical/i }),
    ).toBeDisabled();
    expect(
      screen.getByLabelText(/analyst investigation notes \(E1\)/i),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: /save notes/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /clear note/i })).toBeDisabled();

    await user.click(
      screen.getByRole("tab", { name: /correlation & narrative/i }),
    );
    expect(
      screen.getByRole("checkbox", {
        name: /correlate E1: Cloud storage bucket policy change/i,
      }),
    ).toBeDisabled();
    expect(
      screen.getByLabelText(/chronological timeline narrative/i),
    ).toBeDisabled();
  });
});
