import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import type { InboxReplyMutationResponse } from "@/lib/api/types";
import { AttemptStoreProvider } from "@/lib/state/attempt-store";
import { AttemptWorkspaceShell } from "@/components/attempt/AttemptWorkspaceShell";
import { StakeholderInbox } from "@/components/inbox/StakeholderInbox";
import { makeAttemptFixture, makeScenarioFixture } from "@/test-utils/fixtures";

function renderInboxWithClient(
  client: CloudVaultApiClient,
  attemptId = "11111111-1111-4111-8111-111111111111",
) {
  return render(
    <AttemptStoreProvider attemptId={attemptId} client={client}>
      <StakeholderInbox />
    </AttemptStoreProvider>,
  );
}

describe("Stakeholder Inbox workspace", () => {
  it("renders all three stakeholder threads with scenario identities/messages and accessible selection", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture();

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
    } as unknown as CloudVaultApiClient;

    renderInboxWithClient(client);

    const threadList = await screen.findByRole("list", {
      name: "Stakeholder threads",
    });
    expect(within(threadList).getAllByRole("listitem")).toHaveLength(3);

    expect(within(threadList).getByText("Claire Moreau")).toBeInTheDocument();
    expect(within(threadList).getByText("Henrik Lindqvist")).toBeInTheDocument();
    expect(within(threadList).getByText("Jason Mercer")).toBeInTheDocument();

    const dpoButton = within(threadList).getByRole("button", {
      name: /dpo_legal/i,
    });
    expect(dpoButton).toHaveAttribute("aria-current", "true");
    expect(
      screen.getByText(/severity-1 escalation page for INC-2026-0142/i),
    ).toBeInTheDocument();

    // Switch to client_security
    const clientButton = within(threadList).getByRole("button", {
      name: /client_security/i,
    });
    await user.click(clientButton);
    expect(clientButton).toHaveAttribute("aria-current", "true");
    expect(
      screen.getByText(
        /third-party external attack-surface monitoring feed flagged/i,
      ),
    ).toBeInTheDocument();

    // Switch to marketing_manager
    const marketingButton = within(threadList).getByRole("button", {
      name: /marketing_manager/i,
    });
    await user.click(marketingButton);
    expect(marketingButton).toHaveAttribute("aria-current", "true");
    expect(
      screen.getByText(/keep this quiet between Marketing and SecOps/i),
    ).toBeInTheDocument();

    // Ensure zero grading expectations leak into DOM
    expect(
      screen.queryByText(/assessment_expectations|prohibited_claims/i),
    ).not.toBeInTheDocument();
  });

  it("maintains independent per-thread drafts, tracks character count, and blocks whitespace-only replies", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture();

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(attempt),
      createInboxReply: vi.fn(),
    } as unknown as CloudVaultApiClient;

    renderInboxWithClient(client);

    const threadList = await screen.findByRole("list", {
      name: "Stakeholder threads",
    });

    const dpoTextarea = screen.getByLabelText(
      /compose response to claire moreau/i,
    );
    await user.type(dpoTextarea, "Verified bucket exposure at 08:31:19Z.");
    expect(screen.getByText("38 characters")).toBeInTheDocument();

    // Whitespace check on client_security
    await user.click(
      within(threadList).getByRole("button", { name: /client_security/i }),
    );
    const clientTextarea = screen.getByLabelText(
      /compose response to henrik lindqvist/i,
    );
    expect(clientTextarea).toHaveValue("");
    await user.type(clientTextarea, "   ");
    expect(
      screen.getByText(/reply cannot be empty or whitespace-only/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send response/i })).toBeDisabled();

    // Returning to dpo_legal preserves its draft verbatim
    await user.click(
      within(threadList).getByRole("button", { name: /dpo_legal/i }),
    );
    expect(
      screen.getByLabelText(/compose response to claire moreau/i),
    ).toHaveValue("Verified bucket exposure at 08:31:19Z.");
    expect(within(threadList).getAllByText("Unsaved draft")).toHaveLength(2);
    expect(client.createInboxReply).not.toHaveBeenCalled();
  });

  it("sends replies via FIFO queue, prevents double submit, appends chronological reply history, and recovers from errors/409", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const initialAttempt = makeAttemptFixture({
      revision: 1,
      inbox_threads: [
        {
          thread_id: "dpo_legal",
          stakeholder_role: "Data Protection Officer (DPO) & Head of Legal Compliance",
          subject: scenario.inbox_threads[0]!.subject,
          status: "open",
          replies: [
            {
              reply_id: "00000000-0000-4000-8000-000000000001",
              thread_id: "dpo_legal",
              reply_text: "Initial acknowledgment logged (timestamp missing test).",
              submitted_at: null,
            },
          ],
        },
        {
          thread_id: "client_security",
          stakeholder_role: "Head of Information Security (CISO), Enterprise Client",
          subject: scenario.inbox_threads[1]!.subject,
          status: "unread",
          replies: [],
        },
        {
          thread_id: "marketing_manager",
          stakeholder_role: "VP / Manager, Growth Marketing",
          subject: scenario.inbox_threads[2]!.subject,
          status: "unread",
          replies: [],
        },
      ],
    });

    let resolveSend!: (val: InboxReplyMutationResponse) => void;
    const sendPromise = new Promise<InboxReplyMutationResponse>((resolve) => {
      resolveSend = resolve;
    });

    const rehydratedAfterConflict = makeAttemptFixture({
      revision: 4,
      inbox_threads: [
        {
          thread_id: "dpo_legal",
          stakeholder_role: "Data Protection Officer (DPO) & Head of Legal Compliance",
          subject: scenario.inbox_threads[0]!.subject,
          status: "replied",
          replies: [
            {
              reply_id: "00000000-0000-4000-8000-000000000002",
              thread_id: "dpo_legal",
              reply_text: "Verified initial DPO summary.",
              submitted_at: "2026-11-18T09:40:00Z",
            },
          ],
        },
        {
          thread_id: "client_security",
          stakeholder_role: "Head of Information Security (CISO), Enterprise Client",
          subject: scenario.inbox_threads[1]!.subject,
          status: "unread",
          replies: [],
        },
        {
          thread_id: "marketing_manager",
          stakeholder_role: "VP / Manager, Growth Marketing",
          subject: scenario.inbox_threads[2]!.subject,
          status: "unread",
          replies: [],
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi
        .fn()
        .mockResolvedValueOnce(initialAttempt)
        .mockResolvedValueOnce(rehydratedAfterConflict),
      createInboxReply: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 503,
            code: "service_unavailable",
            message: "Upstream store busy",
            kind: "http",
          }),
        )
        .mockReturnValueOnce(sendPromise)
        .mockRejectedValueOnce(
          new ApiClientError({
            status: 409,
            code: "revision_conflict",
            message: "Revision mismatch",
            kind: "http",
          }),
        ),
    } as unknown as CloudVaultApiClient;

    renderInboxWithClient(client);

    // Hydrated reply with null timestamp displays explicit fallback text instead of fabricated time
    expect(
      await screen.findByText("Sent: Timestamp unavailable"),
    ).toBeInTheDocument();

    const dpoTextarea = screen.getByLabelText(
      /compose response to claire moreau/i,
    );
    await user.type(dpoTextarea, "Verified initial DPO summary.");

    const sendButton = screen.getByRole("button", { name: /send response/i });

    // 1. Failed 503 preserves draft text intact
    await user.click(sendButton);
    expect(
      await screen.findByText(/failed to send reply: upstream store busy/i),
    ).toBeInTheDocument();
    expect(dpoTextarea).toHaveValue("Verified initial DPO summary.");

    // 2. Retry prevents duplicate submit while pending and waits for server response
    await user.click(sendButton);
    await user.click(sendButton);
    expect(client.createInboxReply).toHaveBeenCalledTimes(2);
    expect(client.createInboxReply).toHaveBeenNthCalledWith(
      2,
      initialAttempt.attempt_id,
      "dpo_legal",
      {
        expected_revision: 1,
        reply_text: "Verified initial DPO summary.",
        submitted_at: undefined,
      },
    );
    expect(sendButton).toBeDisabled();

    resolveSend({
      attempt_id: initialAttempt.attempt_id,
      revision: 2,
      reply_id: "00000000-0000-4000-8000-000000000002",
      thread_id: "dpo_legal",
      reply_text: "Verified initial DPO summary.",
      submitted_at: "2026-11-18T09:40:00Z",
    });

    await waitFor(() => {
      expect(
        screen.getByText(/sent: 2026-11-18 09:40:00 utc/i),
      ).toBeInTheDocument();
      expect(dpoTextarea).toHaveValue("");
      expect(screen.getByText("1 / 3 threads replied")).toBeInTheDocument();
    });

    // 3. Multiple reply with 409 triggers rehydration without wiping unsent draft
    const threadList = screen.getByRole("list", {
      name: "Stakeholder threads",
    });
    await user.click(
      within(threadList).getByRole("button", { name: /marketing_manager/i }),
    );
    const marketingTextarea = screen.getByLabelText(
      /compose response to jason mercer/i,
    );
    await user.type(
      marketingTextarea,
      "Do not delete browser history or endpoints logs; escalating per POL-IR-004.",
    );
    await user.click(screen.getByRole("button", { name: /send response/i }));

    await waitFor(() => {
      expect(client.getAttempt).toHaveBeenCalledTimes(2);
      expect(marketingTextarea).toHaveValue(
        "Do not delete browser history or endpoints logs; escalating per POL-IR-004.",
      );
      expect(
        screen.getByText(/failed to send reply: revision mismatch/i),
      ).toBeInTheDocument();
    });
  });

  it("integrates into AttemptWorkspaceShell navigation and enforces read-only mode after submission", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const submittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 8,
      submitted_at: "2026-11-18T10:15:00Z",
      inbox_threads: [
        {
          thread_id: "dpo_legal",
          stakeholder_role: "Data Protection Officer (DPO) & Head of Legal Compliance",
          subject: scenario.inbox_threads[0]!.subject,
          status: "replied",
          replies: [
            {
              reply_id: "00000000-0000-4000-8000-000000000010",
              thread_id: "dpo_legal",
              reply_text: "Final DPO briefing delivered.",
              submitted_at: "2026-11-18T09:50:00Z",
            },
          ],
        },
        {
          thread_id: "client_security",
          stakeholder_role: "Head of Information Security (CISO), Enterprise Client",
          subject: scenario.inbox_threads[1]!.subject,
          status: "unread",
          replies: [],
        },
        {
          thread_id: "marketing_manager",
          stakeholder_role: "VP / Manager, Growth Marketing",
          subject: scenario.inbox_threads[2]!.subject,
          status: "unread",
          replies: [],
        },
      ],
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(submittedAttempt),
      createInboxReply: vi.fn(),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell
        attemptId={submittedAttempt.attempt_id}
        client={client}
      />,
    );

    await user.click(
      await screen.findByRole("button", { name: /stakeholder inbox/i }),
    );

    expect(
      await screen.findByText("Final DPO briefing delivered."),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/compose response to claire moreau/i),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: /send response/i })).toBeDisabled();
    expect(screen.getByText("Assessment Summary")).toBeInTheDocument();
    expect(client.createInboxReply).not.toHaveBeenCalled();
  });
});
