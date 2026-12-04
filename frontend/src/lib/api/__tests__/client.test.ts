import { describe, expect, it, vi } from "vitest";
import { ApiClientError, CloudVaultApiClient } from "@/lib/api/client";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
} from "@/test-utils/fixtures";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("CloudVaultApiClient", () => {
  it("loads candidate scenario and creates/hydrates attempts using exact paths", async () => {
    const scenario = makeScenarioFixture();
    const attempt = makeAttemptFixture();

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(scenario, 200))
      .mockResolvedValueOnce(jsonResponse(attempt, 201))
      .mockResolvedValueOnce(jsonResponse(attempt, 200));

    const client = new CloudVaultApiClient({
      baseUrl: "/api",
      fetchImpl: fetchMock,
    });

    const loadedScenario = await client.getScenario();
    expect(loadedScenario.title).toBe(scenario.title);

    const created = await client.createAttempt();
    expect(created.attempt_id).toBe(attempt.attempt_id);

    const hydrated = await client.getAttempt(attempt.attempt_id);
    expect(hydrated.revision).toBe(1);

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/scenario",
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/attempts",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      `/api/attempts/${attempt.attempt_id}`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("sends exact workspace mutation endpoints and expected_revision payloads", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(() => Promise.resolve(jsonResponse({ ok: true }, 200)));

    const client = new CloudVaultApiClient({
      baseUrl: "/api",
      fetchImpl: fetchMock,
    });

    await client.openEvidence("att_1", "E1", { expected_revision: 1 });
    await client.flagEvidence("att_1", "E1", {
      expected_revision: 2,
      flag_status: "flagged_critical",
    });
    await client.updateEvidenceNotes("att_1", "E1", {
      expected_revision: 3,
      notes: "Correlated public policy change",
    });
    await client.upsertTriageDecision("att_1", "F1", {
      expected_revision: 4,
      classification: "True Positive",
      severity: "Critical",
      notes: "Confirmed exposure",
    });
    await client.createInboxReply("att_1", "dpo_legal", {
      expected_revision: 5,
      reply_text: "Sharing verified timeline.",
    });
    await client.updateInboxThreadStatus("att_1", "dpo_legal", {
      expected_revision: 6,
      status: "open",
    });
    await client.saveSubmissionDraft("att_1", {
      expected_revision: 7,
      submission: EMPTY_SUBMISSION,
    });
    await client.submitAttempt("att_1", { expected_revision: 8 });

    expect(fetchMock.mock.calls.map((c) => [c[0], c[1]?.method])).toEqual([
      ["/api/attempts/att_1/workspace/evidence/E1/open", "POST"],
      ["/api/attempts/att_1/workspace/evidence/E1/flag", "PUT"],
      ["/api/attempts/att_1/workspace/evidence/E1/notes", "PUT"],
      ["/api/attempts/att_1/workspace/triage/F1", "PUT"],
      ["/api/attempts/att_1/workspace/inbox/dpo_legal/replies", "POST"],
      ["/api/attempts/att_1/workspace/inbox/dpo_legal/status", "PATCH"],
      ["/api/attempts/att_1/workspace/submission", "PUT"],
      ["/api/attempts/att_1/submit", "POST"],
    ]);

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      expected_revision: 1,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body))).toEqual({
      expected_revision: 5,
      reply_text: "Sharing verified timeline.",
    });
  });

  it("maps structured ErrorResponse codes for 404, 409, and 503", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "revision_conflict",
            message: "Expected revision 1 does not match current revision 2",
            details: { expected_revision: 1, actual_revision: 2 },
          },
          409,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "attempt_not_found",
            message: "Attempt missing",
            details: {},
          },
          404,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "service_unavailable",
            message: "Database temporarily busy",
            details: {},
          },
          503,
        ),
      );

    const client = new CloudVaultApiClient({ fetchImpl: fetchMock });

    await expect(
      client.flagEvidence("att_1", "E1", {
        expected_revision: 1,
        flag_status: "flagged_critical",
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "revision_conflict",
      isRevisionConflict: true,
    });

    await expect(client.getAttempt("missing")).rejects.toMatchObject({
      status: 404,
      code: "attempt_not_found",
      isNotFound: true,
    });

    await expect(client.getScenario()).rejects.toMatchObject({
      status: 503,
      code: "service_unavailable",
    });
  });

  it("normalizes FastAPI 422 validation errors, malformed JSON, network failure, and invalid identifiers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          { detail: [{ msg: "String should have at least 1 character" }] },
          422,
        ),
      )
      .mockResolvedValueOnce(new Response("not-valid-json", { status: 200 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const client = new CloudVaultApiClient({ fetchImpl: fetchMock });

    await expect(
      client.createInboxReply("att_1", "dpo_legal", {
        expected_revision: 1,
        reply_text: "",
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: "validation_error",
      message: "String should have at least 1 character",
    });

    await expect(client.getScenario()).rejects.toMatchObject({
      kind: "invalid_json",
      code: "invalid_json",
    });

    await expect(client.getScenario()).rejects.toMatchObject({
      kind: "network",
      code: "network_error",
    });

    await expect(client.getAttempt("../etc/passwd")).rejects.toBeInstanceOf(
      ApiClientError,
    );
  });
});
