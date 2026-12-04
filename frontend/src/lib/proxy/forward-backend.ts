import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const DEFAULT_BACKEND_API_URL = "http://127.0.0.1:8000";
const DEFAULT_PROXY_TIMEOUT_MS = 15_000;

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "expect",
]);

const ALLOWED_BACKEND_PATH_PATTERNS: RegExp[] = [
  /^\/health$/,
  /^\/api\/scenario$/,
  /^\/api\/attempts$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/submit$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/workspace\/evidence\/[A-Za-z0-9._-]+\/(open|flag|notes)$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/workspace\/triage\/[A-Za-z0-9._-]+$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/workspace\/inbox\/[A-Za-z0-9._-]+\/replies$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/workspace\/inbox\/[A-Za-z0-9._-]+\/status$/,
  /^\/api\/attempts\/[A-Za-z0-9._-]+\/workspace\/submission$/,
];

export function resolveBackendBaseUrl(): URL {
  const configured = process.env.BACKEND_API_URL?.trim() || DEFAULT_BACKEND_API_URL;
  const parsed = new URL(configured);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Unsupported BACKEND_API_URL protocol");
  }
  return parsed;
}

export function resolveBackendTimeoutMs(): number {
  const raw = process.env.BACKEND_API_TIMEOUT_MS?.trim();
  if (!raw) {
    return DEFAULT_PROXY_TIMEOUT_MS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_PROXY_TIMEOUT_MS;
  }
  return Math.min(Math.floor(parsed), 120_000);
}

export function mapProxyPathToBackendPath(pathSegments: string[]): string | null {
  if (pathSegments.length === 0) {
    return null;
  }

  for (const segment of pathSegments) {
    if (
      !segment ||
      segment === "." ||
      segment === ".." ||
      segment.includes("\\") ||
      segment.includes("/") ||
      segment.includes("\0")
    ) {
      return null;
    }
  }

  const normalized = pathSegments.join("/");
  const candidatePath = normalized === "health" ? "/health" : `/api/${normalized}`;

  const allowed = ALLOWED_BACKEND_PATH_PATTERNS.some((pattern) =>
    pattern.test(candidatePath),
  );
  return allowed ? candidatePath : null;
}

function buildForwardRequestHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  incoming.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) {
      return;
    }
    if (
      lower === "accept" ||
      lower === "content-type" ||
      lower === "x-request-id"
    ) {
      headers.set(lower, value);
    }
  });
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  return headers;
}

function buildForwardResponseHeaders(upstream: Headers): Headers {
  const headers = new Headers();
  upstream.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP_HEADERS.has(lower)) {
      return;
    }
    if (
      lower === "content-type" ||
      lower === "cache-control" ||
      lower === "x-request-id"
    ) {
      headers.set(lower, value);
    }
  });
  return headers;
}

function proxyErrorResponse(
  status: number,
  code: string,
  message: string,
): NextResponse {
  return NextResponse.json(
    {
      code,
      message,
      details: {},
    },
    { status },
  );
}

export async function forwardApiRequest(
  request: NextRequest,
  pathSegments: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const backendPath = mapProxyPathToBackendPath(pathSegments);
  if (!backendPath) {
    return proxyErrorResponse(404, "not_found", "Requested API route does not exist.");
  }

  let baseUrl: URL;
  try {
    baseUrl = resolveBackendBaseUrl();
  } catch {
    return proxyErrorResponse(
      500,
      "proxy_configuration_error",
      "Assessment backend service configuration is invalid.",
    );
  }

  const targetUrl = new URL(backendPath, baseUrl);
  targetUrl.search = request.nextUrl.search;

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const timeoutMs = resolveBackendTimeoutMs();
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const upstreamResponse = await fetchImpl(targetUrl, {
      method,
      headers: buildForwardRequestHeaders(request.headers),
      body: hasBody && body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });

    const responseBuffer = await upstreamResponse.arrayBuffer();
    return new Response(responseBuffer, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: buildForwardResponseHeaders(upstreamResponse.headers),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "AbortError" || error.name === "TimeoutError");
    if (isTimeout) {
      return proxyErrorResponse(
        504,
        "upstream_timeout",
        "The assessment backend did not respond in time.",
      );
    }
    return proxyErrorResponse(
      502,
      "upstream_unavailable",
      "Unable to reach the assessment backend service.",
    );
  } finally {
    clearTimeout(timeoutHandle);
  }
}
