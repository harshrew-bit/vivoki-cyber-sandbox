import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import { AssessmentLanding } from "@/components/attempt/AssessmentLanding";
import { AttemptWorkspaceShell } from "@/components/attempt/AttemptWorkspaceShell";
import { getStoredAttemptId, setStoredAttemptId } from "@/lib/storage/attempt-storage";
import {
  makeAttemptFixture,
  makeScenarioFixture,
  makeSubmitResultFixture,
} from "@/test-utils/fixtures";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

describe("Attempt lifecycle & shell integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
  });

  it("loads scenario briefing and prevents duplicate attempt creation on double click", async () => {
    const user = userEvent.setup();
    const scenario = makeScenarioFixture();
    const createdAttempt = makeAttemptFixture({
      attempt_id: "22222222-2222-4222-8222-222222222222",
    });

    let resolveCreate!: (value: typeof createdAttempt) => void;
    const createPromise = new Promise<typeof createdAttempt>((resolve) => {
      resolveCreate = resolve;
    });

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn(),
      createAttempt: vi.fn().mockReturnValue(createPromise),
    } as unknown as CloudVaultApiClient;

    render(<AssessmentLanding client={client} />);

    expect(
      await screen.findByText(
        "CloudVault: PII Exposure & Security Incident Response Sandbox",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("INC-2026-0142")).toBeInTheDocument();
    expect(screen.getByText("30 pts")).toBeInTheDocument();

    const startButton = screen.getByRole("button", { name: /start assessment/i });
    await user.click(startButton);
    await user.click(startButton);

    expect(client.createAttempt).toHaveBeenCalledTimes(1);
    expect(startButton).toBeDisabled();

    resolveCreate(createdAttempt);

    await waitFor(() => {
      expect(getStoredAttemptId()).toBe(createdAttempt.attempt_id);
      expect(mockPush).toHaveBeenCalledWith(
        `/attempts/${createdAttempt.attempt_id}`,
      );
    });
  });

  it("restores stored active attempt on landing load and clears stale 404 stored attempts", async () => {
    const scenario = makeScenarioFixture();
    const activeAttempt = makeAttemptFixture({
      attempt_id: "33333333-3333-4333-8333-333333333333",
      revision: 4,
    });

    setStoredAttemptId(activeAttempt.attempt_id);

    const client = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(activeAttempt),
    } as unknown as CloudVaultApiClient;

    const { unmount } = render(<AssessmentLanding client={client} />);

    expect(
      await screen.findByText("Active attempt in progress"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /resume active attempt/i }),
    ).toHaveAttribute("href", `/attempts/${activeAttempt.attempt_id}`);

    unmount();

    const missingClient = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 404,
          code: "attempt_not_found",
          message: "Missing",
          kind: "http",
        }),
      ),
    } as unknown as CloudVaultApiClient;

    render(<AssessmentLanding client={missingClient} />);
    await waitFor(() => {
      expect(getStoredAttemptId()).toBeNull();
    });
  });

  it("renders AttemptWorkspaceShell cleanly across active, submitted read-only, and not-found states", async () => {
    const scenario = makeScenarioFixture();
    const submittedAttempt = makeAttemptFixture({
      status: "submitted",
      revision: 6,
      submitted_at: "2026-11-18T10:05:00Z",
      result: makeSubmitResultFixture(6),
    });

    const submittedClient = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockResolvedValue(submittedAttempt),
    } as unknown as CloudVaultApiClient;

    const { unmount } = render(
      <AttemptWorkspaceShell
        attemptId={submittedAttempt.attempt_id}
        client={submittedClient}
      />,
    );

    expect(
      await screen.findByText(/workspace locked in read-only mode/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Rev 6")).toBeInTheDocument();
    expect(
      screen.getByText(/Score: 84\/100 \(deterministic_only\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("Evidence Vault")).toBeInTheDocument();

    unmount();

    const missingClient = {
      getScenario: vi.fn().mockResolvedValue(scenario),
      getAttempt: vi.fn().mockRejectedValue(
        new ApiClientError({
          status: 404,
          code: "attempt_not_found",
          message: "Attempt does not exist.",
          kind: "http",
        }),
      ),
    } as unknown as CloudVaultApiClient;

    render(
      <AttemptWorkspaceShell attemptId="missing_id" client={missingClient} />,
    );
    expect(
      await screen.findByText("Assessment attempt not found"),
    ).toBeInTheDocument();
  });
});
