import { afterEach, describe, expect, it, vi } from "vitest";

import * as route from "./route";

const VALID_API_URL = "http://localhost:3001";
const VALID_PUBLIC_ID = "ep_1234567890abcdef";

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

  it("returns HTTP 400 when request body is empty or null", async () => {
    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: null,
    });

    const response = await route.POST(request);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe("Bad Request");
    expect(json.message).toContain("empty");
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

    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as any);

    const response = await route.POST(request);
    expect(response.status).toBe(413);

    const json = await response.json();
    expect(json.error).toBe("Payload Too Large");
    expect(json.message).toContain("exceeds maximum allowed size of 8388608 bytes");
  });

  it("returns HTTP 400 for malformed JSON payloads", async () => {
    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: "{ invalid: json",
      headers: { "content-type": "application/json" },
    });

    const response = await route.POST(request);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe("Bad Request");
    expect(json.message).toBe("Invalid JSON payload");
  });

  it("returns HTTP 400 when JSON payload is not an object", async () => {
    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify(["item1", "item2"]),
      headers: { "content-type": "application/json" },
    });

    const response = await route.POST(request);
    expect(response.status).toBe(400);

    const json = await response.json();
    expect(json.error).toBe("Bad Request");
    expect(json.message).toBe("Request payload must be a JSON object");
  });

  it("returns HTTP 400 on validation errors (invalid publicId, bad path, traversal)", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    // Invalid public ID
    const req1 = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: "bad-id",
        path: "/users",
        method: "GET",
      }),
      headers: { "content-type": "application/json" },
    });
    const res1 = await route.POST(req1);
    expect(res1.status).toBe(400);
    const json1 = await res1.json();
    expect(json1.message).toContain("endpointPublicId");

    // Path traversal
    const req2 = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: VALID_PUBLIC_ID,
        path: "/../secret",
        method: "GET",
      }),
      headers: { "content-type": "application/json" },
    });
    const res2 = await route.POST(req2);
    expect(res2.status).toBe(400);
    const json2 = await res2.json();
    expect(json2.message).toContain("Path traversal segments are not permitted");
  });

  it("returns HTTP 413 when decoded request body exceeds 1 MiB", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const oversizedBody = "x".repeat(1024 * 1024 + 1);
    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: VALID_PUBLIC_ID,
        path: "/upload",
        method: "POST",
        body: oversizedBody,
      }),
      headers: { "content-type": "application/json" },
    });

    const response = await route.POST(request);
    expect(response.status).toBe(413);

    const json = await response.json();
    expect(json.error).toBe("Payload Too Large");
    expect(json.message).toContain("1 MiB");
  });

  it("returns HTTP 500 when API_BASE_URL is unconfigured", async () => {
    vi.stubEnv("API_BASE_URL", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: VALID_PUBLIC_ID,
        path: "/test",
        method: "GET",
      }),
      headers: { "content-type": "application/json" },
    });

    const response = await route.POST(request);
    expect(response.status).toBe(500);

    const json = await response.json();
    expect(json.error).toBe("Internal Server Error");
    expect(json.message).toBe("Test runner is not configured");
  });

  it("returns HTTP 200 with TestMockExecutionResult on successful execution", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const mockFetch = vi.fn(async () => {
      return new Response(JSON.stringify({ status: "mocked" }), {
        status: 200,
        statusText: "OK",
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", mockFetch);

    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: VALID_PUBLIC_ID,
        path: "/test",
        method: "GET",
      }),
      headers: { "content-type": "application/json" },
    });

    const response = await route.POST(request);
    expect(response.status).toBe(200);

    const result = await response.json();
    expect(result.outcome).toBe("success");
    expect(result.statusCode).toBe(200);
    expect(result.statusText).toBe("OK");
    expect(result.body).toBe(JSON.stringify({ status: "mocked" }));
  });

  it("returns HTTP 499 with structured result if client aborts before execution completes", async () => {
    vi.stubEnv("API_BASE_URL", VALID_API_URL);

    const controller = new AbortController();
    controller.abort();

    const request = new Request("http://localhost:3000/api/test-mock", {
      method: "POST",
      body: JSON.stringify({
        endpointPublicId: VALID_PUBLIC_ID,
        path: "/test",
        method: "GET",
      }),
      headers: { "content-type": "application/json" },
      signal: controller.signal,
    });

    const response = await route.POST(request);
    expect(response.status).toBe(499);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const result = await response.json();
    expect(result.outcome).toBe("aborted");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.error).toContain("cancelled");
    expect(result.body).toBeNull();
    expect(result.statusCode).toBeNull();
  });
});
