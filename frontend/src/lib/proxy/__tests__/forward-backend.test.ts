import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  forwardApiRequest,
  mapProxyPathToBackendPath,
} from "@/lib/proxy/forward-backend";

describe("Next.js backend proxy", () => {
  afterEach(() => {
    delete process.env.BACKEND_API_URL;
    delete process.env.BACKEND_API_TIMEOUT_MS;
  });

  it("maps only explicit allowlisted CloudVault backend routes", () => {
    expect(mapProxyPathToBackendPath(["health"])).toBe("/health");
    expect(mapProxyPathToBackendPath(["scenario"])).toBe("/api/scenario");
    expect(mapProxyPathToBackendPath(["attempts"])).toBe("/api/attempts");
    expect(mapProxyPathToBackendPath(["attempts", "att_123"])).toBe(
      "/api/attempts/att_123",
    );
    expect(
      mapProxyPathToBackendPath([
        "attempts",
        "att_123",
        "workspace",
        "evidence",
        "E1",
        "flag",
      ]),
    ).toBe("/api/attempts/att_123/workspace/evidence/E1/flag");

    expect(mapProxyPathToBackendPath(["..", "etc", "passwd"])).toBeNull();
    expect(mapProxyPathToBackendPath(["internal", "debug"])).toBeNull();
  });

  it("forwards method, body, headers, and status codes while stripping hop-by-hop headers", async () => {
    process.env.BACKEND_API_URL = "http://127.0.0.1:8000";

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ attempt_id: "att_9", revision: 1 }), {
        status: 201,
        headers: {
          "content-type": "application/json",
          connection: "keep-alive",
        },
      }),
    );

    const req = new NextRequest("http://localhost:3000/api/attempts", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        connection: "keep-alive",
        host: "localhost:3000",
      },
      body: JSON.stringify({ expected_revision: 1 }),
    });

    const response = await forwardApiRequest(req, ["attempts"], fetchMock);
    expect(response.status).toBe(201);
    expect(response.headers.get("connection")).toBeNull();
    expect(await response.json()).toEqual({ attempt_id: "att_9", revision: 1 });

    const [targetUrl, init] = fetchMock.mock.calls[0]!;
    expect(String(targetUrl)).toBe("http://127.0.0.1:8000/api/attempts");
    expect(init?.method).toBe("POST");
    const forwardedHeaders = init?.headers as Headers;
    expect(forwardedHeaders.get("host")).toBeNull();
    expect(forwardedHeaders.get("connection")).toBeNull();
    expect(forwardedHeaders.get("content-type")).toBe("application/json");
  });

  it("returns 502 and 504 JSON ErrorResponse when upstream fails or times out", async () => {
    const req = new NextRequest("http://localhost:3000/api/scenario", {
      method: "GET",
    });

    const unavailableFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"));

    const unavailableResponse = await forwardApiRequest(
      req,
      ["scenario"],
      unavailableFetch,
    );
    expect(unavailableResponse.status).toBe(502);
    expect(await unavailableResponse.json()).toMatchObject({
      code: "upstream_unavailable",
    });

    const abortError = new Error("Timed out");
    abortError.name = "AbortError";
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValueOnce(abortError);

    const timeoutResponse = await forwardApiRequest(
      req,
      ["scenario"],
      timeoutFetch,
    );
    expect(timeoutResponse.status).toBe(504);
    expect(await timeoutResponse.json()).toMatchObject({
      code: "upstream_timeout",
    });
  });
});
