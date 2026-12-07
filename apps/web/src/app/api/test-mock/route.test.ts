import { afterEach, describe, expect, it, vi } from "vitest";

import * as route from "./route";

const VALID_API_URL = "http://localhost:3001";
const VALID_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const VALID_ENDPOINT_ID = "22222222-2222-4222-8222-222222222222";
const AUTHORITATIVE_PUBLIC_ID = "ep_1234567890abcdef";
const SPOOFED_PUBLIC_ID = "ep_victim9999999999";
const VALID_COOKIE = "better-auth.session_token=valid_session_tok";

function createTestRequest({
  body = JSON.stringify({
    projectId: VALID_PROJECT_ID,
    endpointId: VALID_ENDPOINT_ID,
    path: "/test",
    method: "GET",
  }),
  cookie = VALID_COOKIE,
  headers,
  signal,
}: {
  body?: BodyInit | null;
  cookie?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
} = {}): Request {
  const mergedHeaders = new Headers(headers);
  if (cookie !== null && !mergedHeaders.has("cookie")) {
    mergedHeaders.set("cookie", cookie);
  }
  if (typeof body === "string" && !mergedHeaders.has("content-type")) {
    mergedHeaders.set("content-type", "application/json");
  }

  return new Request("http://localhost:3000/api/test-mock", {
    method: "POST",
    body,
    headers: mergedHeaders,
    signal,
    ...(body instanceof ReadableStream ? ({ duplex: "half" } as object) : {}),
  });
}

function createEndpointVerificationResponse(
  overrides: Partial<{
    id: string;
    projectId: string;
    name: string;
    publicId: string;
    isEnabled: boolean;
  }> = {},
): Response {
  return new Response(
    JSON.stringify({
      endpoint: {
        id: VALID_ENDPOINT_ID,
        projectId: VALID_PROJECT_ID,
        name: "Verified Endpoint",
        publicId: AUTHORITATIVE_PUBLIC_ID,
        isEnabled: true,
        ...overrides,
      },
    }),
    {
      status: 200,
      headers: { "content-type": "application/json" },
    },
  );
}

describe("POST /api/test-mock Route Handler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("exports Node.js runtime, dynamic configuration, and maxDuration = 60", () => {
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.maxDuration).toBe(60);
    expect(typeof route.POST).toBe("function");

    const exportedKeys = Object.keys(route);
    expect(exportedKeys).not.toContain("GET");
    expect(exportedKeys).not.toContain("PUT");
    expect(exportedKeys).not.toContain("PATCH");
    expect(exportedKeys).not.toContain("DELETE");
  });

  it("returns HTTP 401 immediately when session cookie is missing or whitespace-only", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const missingCookie of [null, "", "   "]) {
      const response = await route.POST(
        createTestRequest({ cookie: missingCookie }),
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns HTTP 400 when request body is empty, malformed JSON, or non-object JSON", async () => {
    const emptyRes = await route.POST(createTestRequest({ body: null }));
    expect(emptyRes.status).toBe(400);
    expect((await emptyRes.json()).message).toContain("empty");

    const badJsonRes = await route.POST(
      createTestRequest({ body: "{ invalid: json" }),
    );
    expect(badJsonRes.status).toBe(400);
    expect((await badJsonRes.json()).message).toBe("Invalid JSON payload");

    const arrayRes = await route.POST(
      createTestRequest({ body: JSON.stringify(["item1", "item2"]) }),
    );
    expect(arrayRes.status).toBe(400);
    expect((await arrayRes.json()).message).toBe(
      "Request payload must be a JSON object",
    );
  });

  it("returns HTTP 413 when incoming envelope exceeds 8 MiB", async () => {
    const oversizedChunk = new Uint8Array(1024 * 1024); // 1 MiB
    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 9; i++) {
          controller.enqueue(oversizedChunk); // 9 MiB > 8 MiB limit
        }
        controller.close();
      },
    });

    const response = await route.POST(createTestRequest({ body: stream }));
    expect(response.status).toBe(413);

    const json = await response.json();
    expect(json.error).toBe("Payload Too Large");
    expect(json.message).toContain("exceeds maximum allowed size of 8388608 bytes");
  });

  it("returns HTTP 400 without upstream calls on missing/malformed projectId, endpointId, or path traversal", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const invalidCases = [
      {
        payload: { endpointId: VALID_ENDPOINT_ID, path: "/users", method: "GET" },
        expectedText: "projectId",
      },
      {
        payload: {
          projectId: "not-a-uuid",
          endpointId: VALID_ENDPOINT_ID,
          path: "/users",
          method: "GET",
        },
        expectedText: "projectId",
      },
      {
        payload: { projectId: VALID_PROJECT_ID, path: "/users", method: "GET" },
        expectedText: "endpointId",
      },
      {
        payload: {
          projectId: VALID_PROJECT_ID,
          endpointId: "bad-endpoint-id",
          path: "/users",
          method: "GET",
        },
        expectedText: "endpointId",
      },
      {
        payload: {
          projectId: VALID_PROJECT_ID,
          endpointId: VALID_ENDPOINT_ID,
          path: "/../secret",
          method: "GET",
        },
        expectedText: "Path traversal segments are not permitted",
      },
    ];

    for (const testCase of invalidCases) {
      const res = await route.POST(
        createTestRequest({ body: JSON.stringify(testCase.payload) }),
      );
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.message).toContain(testCase.expectedText);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns HTTP 413 when decoded request body exceeds 1 MiB without calling Express", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const oversizedBody = "x".repeat(1024 * 1024 + 1);
    const response = await route.POST(
      createTestRequest({
        body: JSON.stringify({
          projectId: VALID_PROJECT_ID,
          endpointId: VALID_ENDPOINT_ID,
          path: "/upload",
          method: "POST",
          body: oversizedBody,
        }),
      }),
    );
    expect(response.status).toBe(413);

    const json = await response.json();
    expect(json.error).toBe("Payload Too Large");
    expect(json.message).toContain("1 MiB");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns HTTP 500 when API_BASE_URL is unconfigured", async () => {
    vi.stubEnv("API_BASE_URL", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await route.POST(createTestRequest());
    expect(response.status).toBe(500);

    const json = await response.json();
    expect(json.error).toBe("Internal Server Error");
    expect(json.message).toBe("Test runner is not configured");
  });

  it("rejects invalid or expired sessions (Express 401) and never executes /mock", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "Unauthorized", message: "Authentication required" }),
        { status: 401, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(
      createTestRequest({ cookie: "better-auth.session_token=expired_or_invalid" }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(
      `${VALID_API_URL}/api/projects/${VALID_PROJECT_ID}/endpoints/${VALID_ENDPOINT_ID}`,
    );
  });

  it("returns generic 404 for nonexistent, foreign-owned, or cross-project endpoints and never executes /mock", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "Not Found", message: "Resource not found" }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(createTestRequest());
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Not Found",
      message: "Resource not found",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("verifies ownership via Express, ignores spoofed endpointPublicId, and executes /mock with authoritative publicId", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createEndpointVerificationResponse())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "mocked" }), {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(
      createTestRequest({
        headers: {
          "x-custom-client-header": "should-not-forward-to-ownership",
        },
        body: JSON.stringify({
          projectId: VALID_PROJECT_ID,
          endpointId: VALID_ENDPOINT_ID,
          endpointPublicId: SPOOFED_PUBLIC_ID,
          path: "/test",
          method: "GET",
        }),
      }),
    );

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.outcome).toBe("success");
    expect(result.statusCode).toBe(200);
    expect(result.statusText).toBe("OK");
    expect(result.body).toBe(JSON.stringify({ status: "mocked" }));

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [verifyUrl, verifyInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(verifyUrl).toBe(
      `${VALID_API_URL}/api/projects/${VALID_PROJECT_ID}/endpoints/${VALID_ENDPOINT_ID}`,
    );
    expect(verifyInit.method).toBe("GET");
    expect(verifyInit.redirect).toBe("manual");
    expect(verifyInit.cache).toBe("no-store");
    expect(verifyInit.headers).toEqual({
      accept: "application/json",
      cookie: VALID_COOKIE,
    });

    const [mockUrl] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(mockUrl).toBe(`${VALID_API_URL}/mock/${AUTHORITATIVE_PUBLIC_ID}/test`);
    expect(mockUrl).not.toContain(SPOOFED_PUBLIC_ID);
  });

  it("handles upstream verification timeouts, failures, unexpected statuses, malformed JSON, and mismatched payloads without leaking API_BASE_URL", async () => {
    vi.stubEnv("API_BASE_URL", "http://internal-express-host:3001");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    // 1. Timeout during verification -> 504
    const timeoutErr = new DOMException("The operation timed out", "TimeoutError");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw timeoutErr;
      }),
    );
    const timeoutRes = await route.POST(createTestRequest());
    expect(timeoutRes.status).toBe(504);
    const timeoutText = await timeoutRes.text();
    expect(timeoutText).not.toContain("internal-express-host");
    expect(JSON.parse(timeoutText)).toEqual({
      error: "Gateway Timeout",
      message: "Endpoint verification timed out",
    });

    // 2. Network error containing internal URL -> 502 generic, no internal URL leak
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNREFUSED http://internal-express-host:3001");
      }),
    );
    const netRes = await route.POST(createTestRequest());
    expect(netRes.status).toBe(502);
    const netText = await netRes.text();
    expect(netText).not.toContain("internal-express-host");
    expect(netText).not.toContain("ECONNREFUSED");
    expect(JSON.parse(netText)).toEqual({
      error: "Bad Gateway",
      message: "Failed to verify endpoint ownership",
    });

    // 3. Unexpected status (e.g., 302 redirect or 500 from Express) -> 502
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 302 })),
    );
    const redirectRes = await route.POST(createTestRequest());
    expect(redirectRes.status).toBe(502);

    // 4. Malformed JSON from Express 200 -> 502 without calling /mock
    const malformedFetch = vi.fn(
      async () =>
        new Response("{bad json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", malformedFetch);
    const malformedRes = await route.POST(createTestRequest());
    expect(malformedRes.status).toBe(502);
    expect(malformedFetch).toHaveBeenCalledTimes(1);

    // 5. Mismatched endpoint identifiers or invalid publicId in Express 200 -> 502
    const mismatchFetch = vi.fn(async () =>
      createEndpointVerificationResponse({
        projectId: "99999999-9999-4999-8999-999999999999",
      }),
    );
    vi.stubGlobal("fetch", mismatchFetch);
    const mismatchRes = await route.POST(createTestRequest());
    expect(mismatchRes.status).toBe(502);
    expect(mismatchFetch).toHaveBeenCalledTimes(1);
  });

  it("returns HTTP 499 with structured result if client aborts before or during verification/execution", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    // Already aborted before request processing
    const preAborted = new AbortController();
    preAborted.abort();

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(
      createTestRequest({ signal: preAborted.signal }),
    );
    expect(response.status).toBe(499);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const result = await response.json();
    expect(result.outcome).toBe("aborted");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.error).toContain("cancelled");
    expect(result.body).toBeNull();
    expect(result.statusCode).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Aborted mid-ownership check
    const inFlightController = new AbortController();
    const abortingVerifyFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
          inFlightController.abort();
        }),
    );
    vi.stubGlobal("fetch", abortingVerifyFetch);

    const abortedDuringVerify = await route.POST(
      createTestRequest({ signal: inFlightController.signal }),
    );
    expect(abortedDuringVerify.status).toBe(499);
    const abortJson = await abortedDuringVerify.json();
    expect(abortJson.outcome).toBe("aborted");
    expect(abortingVerifyFetch).toHaveBeenCalledTimes(1);
  });

  it("rejects empty, malformed, mismatched-endpointId, and invalid-publicId Express ownership responses without calling /mock", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const badOwnershipResponses = [
      () =>
        new Response("", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      () =>
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      () =>
        new Response(JSON.stringify({ endpoint: null }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      () =>
        createEndpointVerificationResponse({
          id: "99999999-9999-4999-8999-999999999999",
        }),
      () =>
        createEndpointVerificationResponse({
          publicId: "invalid-public-id",
        }),
    ];

    for (const makeResponse of badOwnershipResponses) {
      const fetchMock = vi.fn(async () => makeResponse());
      vi.stubGlobal("fetch", fetchMock);

      const response = await route.POST(createTestRequest());
      expect(response.status).toBe(502);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: "Bad Gateway",
        message: "Invalid endpoint verification response",
      });
      // Only the Express verification call occurred; /mock was never invoked.
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("distinguishes client cancellation (499), timeout (504), and dual-signal precedence (499) during ownership JSON parsing", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    // 1. Client abort during upstreamResponse.json() -> 499 without calling /mock
    const parseAbortController = new AbortController();
    const parseAbortFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        start() {
          parseAbortController.abort();
        },
        pull(controller) {
          controller.error(new DOMException("Client cancelled stream", "AbortError"));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", parseAbortFetch);

    const abortDuringJsonRes = await route.POST(
      createTestRequest({ signal: parseAbortController.signal }),
    );
    expect(abortDuringJsonRes.status).toBe(499);
    expect((await abortDuringJsonRes.json()).outcome).toBe("aborted");
    expect(parseAbortFetch).toHaveBeenCalledTimes(1);

    // 2. Timeout during upstreamResponse.json() -> 504 without calling /mock
    const parseTimeoutFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new DOMException("Timed out reading JSON", "TimeoutError"));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", parseTimeoutFetch);

    const timeoutDuringJsonRes = await route.POST(createTestRequest());
    expect(timeoutDuringJsonRes.status).toBe(504);
    expect(await timeoutDuringJsonRes.json()).toEqual({
      error: "Gateway Timeout",
      message: "Endpoint verification timed out",
    });
    expect(parseTimeoutFetch).toHaveBeenCalledTimes(1);

    // 3. When both client signal and timeout error are present, client cancellation (499) takes precedence
    const dualAbortController = new AbortController();
    const dualAbortFetch = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          dualAbortController.abort();
          controller.error(new DOMException("Timed out reading JSON", "TimeoutError"));
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", dualAbortFetch);

    const dualAbortRes = await route.POST(
      createTestRequest({ signal: dualAbortController.signal }),
    );
    expect(dualAbortRes.status).toBe(499);
    expect((await dualAbortRes.json()).outcome).toBe("aborted");
    expect(dualAbortFetch).toHaveBeenCalledTimes(1);
  });

  it("aborts after ownership verification completes and before calling /mock", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      // Simulate client cancelling right as Express returns 200
      const res = createEndpointVerificationResponse();
      controller.abort();
      return res;
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(createTestRequest({ signal: controller.signal }));
    expect(response.status).toBe(499);
    expect((await response.json()).outcome).toBe("aborted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("normalizes uppercase UUIDs and forwards POST body, query parameters, and filtered headers to /mock", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const uppercaseProjectId = VALID_PROJECT_ID.toUpperCase();
    const uppercaseEndpointId = VALID_ENDPOINT_ID.toUpperCase();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createEndpointVerificationResponse())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ created: true }), {
          status: 201,
          statusText: "Created",
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const response = await route.POST(
      createTestRequest({
        body: JSON.stringify({
          projectId: uppercaseProjectId,
          endpointId: uppercaseEndpointId,
          path: "orders/",
          method: "POST",
          query: {
            expand: "items",
            tag: ["alpha", "beta"],
          },
          headers: {
            "X-API-Key": "sh_live_secret123",
            "Content-Type": "application/json",
            Cookie: "should-be-stripped=1",
          },
          body: '{"amount":42}',
        }),
      }),
    );

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.outcome).toBe("success");
    expect(result.statusCode).toBe(201);
    expect(result.body).toBe('{"created":true}');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [verifyUrl] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(verifyUrl).toBe(
      `${VALID_API_URL}/api/projects/${VALID_PROJECT_ID}/endpoints/${VALID_ENDPOINT_ID}`,
    );

    const [mockUrl, mockInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(mockUrl).toBe(
      `${VALID_API_URL}/mock/${AUTHORITATIVE_PUBLIC_ID}/orders?expand=items&tag=alpha&tag=beta`,
    );
    expect(mockInit.method).toBe("POST");
    expect(mockInit.body).toBe('{"amount":42}');
    expect(mockInit.headers).toEqual({
      "x-api-key": "sh_live_secret123",
      "content-type": "application/json",
    });
  });
});
