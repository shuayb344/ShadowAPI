import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  encodePathSegment,
  isApiError,
  requestJson,
  requestVoid,
} from "../client";

describe("API core client", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("sends GET requests with same-origin credentials and Accept header without Content-Type", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await requestJson<{ ok: boolean }>("/api/projects");

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/projects");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers).toEqual({ Accept: "application/json" });
    expect(init.body).toBeUndefined();
  });

  it("serializes JSON request bodies and sets Content-Type", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: "1" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );

    await requestJson<{ id: string }>("/api/projects", {
      method: "POST",
      body: { name: "Shadow" },
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(init.body).toBe(JSON.stringify({ name: "Shadow" }));
  });

  it("serializes defined query parameters and omits undefined values", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await requestJson("/api/projects/p1/endpoints/e1/history", {
      query: {
        limit: 25,
        offset: 0,
        statusCode: 500,
        routeId: undefined,
        httpMethod: "GET",
      },
    });

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "/api/projects/p1/endpoints/e1/history?limit=25&offset=0&statusCode=500&httpMethod=GET",
    );
  });

  it("encodes dynamic path segments", () => {
    expect(encodePathSegment("a/b?c#d")).toBe("a%2Fb%3Fc%23d");
  });

  it("handles HTTP 204 in requestVoid and rejects 204 or empty 200 in requestJson", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      requestVoid("/api/projects/p1", { method: "DELETE" }),
    ).resolves.toBeUndefined();

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      requestJson("/api/projects/p1", { method: "POST" }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 204,
      message: "Expected JSON response body, received HTTP 204 No Content",
      isNetworkError: false,
    });

    fetchMock.mockResolvedValueOnce(
      new Response("", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      message: "Expected JSON response body, received empty response",
      isNetworkError: false,
    });
  });

  it("rejects invalid JSON in a successful 200 response with ApiError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("{invalid-json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      message: "Received invalid JSON response from server",
      isNetworkError: false,
    });
  });

  it("normalizes Express error payloads with errorType, message, and details", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "Bad Request",
          message: "Validation failed",
          details: [{ path: ["name"], message: "Required" }],
        }),
        {
          status: 400,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      errorType: "Bad Request",
      message: "Validation failed",
      details: [{ path: ["name"], message: "Required" }],
      isNetworkError: false,
    });
  });

  it("normalizes Next.js proxy error payloads without a message field", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "Backend request timed out" }), {
        status: 504,
        statusText: "Gateway Timeout",
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      name: "ApiError",
      status: 504,
      errorType: "Backend request timed out",
      message: "Backend request timed out",
      isNetworkError: false,
    });
  });

  it("handles empty, malformed JSON, and non-JSON error responses safely", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 405, statusText: "Method Not Allowed" }),
    );
    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      status: 405,
      message: "Method Not Allowed",
      isNetworkError: false,
    });

    fetchMock.mockResolvedValueOnce(
      new Response("{not-json", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      status: 502,
      message: "Bad Gateway",
      isNetworkError: false,
    });

    fetchMock.mockResolvedValueOnce(
      new Response("<html><body>502 Bad Gateway</body></html>", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "content-type": "text/html" },
      }),
    );
    await expect(requestJson("/api/projects")).rejects.toMatchObject({
      status: 502,
      message: "Bad Gateway",
      isNetworkError: false,
    });
  });

  it("distinguishes network failures from HTTP errors without inventing a status code", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    try {
      await requestJson("/api/projects");
      expect.unreachable("Expected requestJson to throw");
    } catch (error) {
      expect(isApiError(error)).toBe(true);
      if (isApiError(error)) {
        expect(error.status).toBeNull();
        expect(error.isNetworkError).toBe(true);
        expect(error.message).toBe("Failed to fetch");
      }
    }
  });

  it("propagates AbortError, already-aborted signals, and non-Error abort reasons without wrapping", async () => {
    const controller = new AbortController();
    const abortError = new DOMException("Aborted", "AbortError");
    fetchMock.mockRejectedValueOnce(abortError);
    controller.abort();

    await expect(
      requestJson("/api/projects", { signal: controller.signal }),
    ).rejects.toBe(abortError);

    const preAborted = new AbortController();
    preAborted.abort("user-cancelled");
    fetchMock.mockRejectedValueOnce("user-cancelled");

    try {
      await requestJson("/api/projects", { signal: preAborted.signal });
      expect.unreachable("Expected requestJson to throw");
    } catch (error) {
      expect(error).toBe("user-cancelled");
      expect(error instanceof ApiError).toBe(false);
    }
  });

  it("preserves cancellation when reading an unsuccessful response body aborts", async () => {
    const controller = new AbortController();
    const abortError = new DOMException("Aborted", "AbortError");
    const response = {
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      headers: new Headers({ "content-type": "application/json" }),
      text: vi.fn().mockImplementation(async () => {
        controller.abort();
        throw abortError;
      }),
    } as unknown as Response;

    fetchMock.mockResolvedValueOnce(response);

    try {
      await requestJson("/api/projects", { signal: controller.signal });
      expect.unreachable("Expected requestJson to throw");
    } catch (error) {
      expect(error).toBe(abortError);
      expect(error instanceof ApiError).toBe(false);
    }
  });
});
