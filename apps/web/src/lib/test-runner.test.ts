import { afterEach, describe, expect, it, vi } from "vitest";

import {
  executeTestRequest,
  formatResponseHeaders,
  isConnectionResetError,
  MAX_HEADER_NAME_BYTES,
  MAX_HEADER_VALUE_BYTES,
  MAX_HEADERS_COUNT,
  MAX_HEADERS_TOTAL_BYTES,
  MAX_PATH_BYTES,
  MAX_QUERY_COUNT,
  MAX_QUERY_KEY_BYTES,
  MAX_QUERY_TOTAL_BYTES,
  MAX_QUERY_VALUE_BYTES,
  MAX_REQUEST_BODY_BYTES,
  MAX_UPSTREAM_RESPONSE_BYTES,
  resolveApiBaseUrl,
  TestMockRequest,
  TestRunnerConfigError,
  TestRunnerPayloadTooLargeError,
  TestRunnerValidationError,
  validateAndBuildQuery,
  validateAndFilterHeaders,
  validateAndNormalizePath,
  validateEndpointPublicId,
  validateMethodAndBody,
  validateUuid,
} from "./test-runner";

describe("Test Runner Unit Tests", () => {
  const VALID_BASE_URL = "http://localhost:3001";
  const VALID_PUBLIC_ID = "ep_1234567890abcdef";

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("API_BASE_URL resolution & validation", () => {
    it("resolves a clean origin URL without path or credentials", () => {
      const url = resolveApiBaseUrl("http://localhost:3001");
      expect(url.origin).toBe("http://localhost:3001");
      expect(url.pathname).toBe("/");

      const httpsUrl = resolveApiBaseUrl("https://api.shadowapi.dev");
      expect(httpsUrl.origin).toBe("https://api.shadowapi.dev");
    });

    it("rejects missing, empty, or whitespace-only API_BASE_URL", () => {
      expect(() => resolveApiBaseUrl(undefined)).toThrow(TestRunnerConfigError);
      expect(() => resolveApiBaseUrl("")).toThrow(TestRunnerConfigError);
      expect(() => resolveApiBaseUrl("   ")).toThrow(TestRunnerConfigError);
    });

    it("rejects unsupported protocols (ftp, file, javascript, data)", () => {
      expect(() => resolveApiBaseUrl("ftp://localhost:3001")).toThrow("http or https");
      expect(() => resolveApiBaseUrl("file:///tmp/api")).toThrow("http or https");
      expect(() => resolveApiBaseUrl("javascript:alert(1)")).toThrow(TestRunnerConfigError);
    });

    it("rejects embedded user:password credentials", () => {
      expect(() => resolveApiBaseUrl("http://user:pass@localhost:3001")).toThrow("must not contain credentials");
    });

    it("rejects URLs containing subpaths, query parameters, or fragments", () => {
      expect(() => resolveApiBaseUrl("http://localhost:3001/api")).toThrow("origin without path");
      expect(() => resolveApiBaseUrl("http://localhost:3001/?query=1")).toThrow("origin without path");
      expect(() => resolveApiBaseUrl("http://localhost:3001/#fragment")).toThrow("origin without path");
    });
  });

  describe("Endpoint Public ID validation", () => {
    it("accepts valid endpoint public ID formats", () => {
      expect(validateEndpointPublicId("ep_1234567890abcdef")).toBe("ep_1234567890abcdef");
      expect(validateEndpointPublicId("ep_ABC-def_123456789")).toBe("ep_ABC-def_123456789");
    });

    it("rejects invalid public IDs (missing ep_ prefix, too short, too long, special characters)", () => {
      expect(() => validateEndpointPublicId("")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId("1234567890abcdef")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId("ep_short")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId("ep_with/slash/123456")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId("ep_with.dot.123456")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId("ep_with?query=123456")).toThrow(TestRunnerValidationError);
      expect(() => validateEndpointPublicId(12345)).toThrow(TestRunnerValidationError);
    });
  });

  describe("Path safety, traversal & encoding validation", () => {
    it("accepts and normalizes valid route paths", () => {
      expect(validateAndNormalizePath("/")).toBe("/");
      expect(validateAndNormalizePath("/users")).toBe("/users");
      expect(validateAndNormalizePath("users/123")).toBe("/users/123");
      expect(validateAndNormalizePath("//users///profile/")).toBe("/users/profile");
      expect(validateAndNormalizePath("/items/%2A")).toBe("/items/%2A");
      expect(validateAndNormalizePath("/items/%2a")).toBe("/items/%2A"); // Uppercased hex
    });

    it("rejects literal ? and # in the path field", () => {
      expect(() => validateAndNormalizePath("/users?page=1")).toThrow(
        "Embedded query strings and fragments are not permitted in path",
      );
      expect(() => validateAndNormalizePath("/users#section")).toThrow(
        "Embedded query strings and fragments are not permitted in path",
      );
    });

    it("rejects literal backslashes in path", () => {
      expect(() => validateAndNormalizePath("/users\\profile")).toThrow("Backslashes are not permitted in path");
      expect(() => validateAndNormalizePath("\\users")).toThrow("Backslashes are not permitted in path");
    });

    it("rejects encoded percent signs (%25) to prevent nested/double percent-encoding", () => {
      expect(() => validateAndNormalizePath("/users/%252e%252e/secrets")).toThrow(
        "Encoded percent signs are not permitted in path segments",
      );
      expect(() => validateAndNormalizePath("/users/%2520")).toThrow(
        "Encoded percent signs are not permitted in path segments",
      );
    });

    it("rejects path traversal segments (literal and single-encoded)", () => {
      expect(() => validateAndNormalizePath("/../secret")).toThrow("Path traversal segments are not permitted");
      expect(() => validateAndNormalizePath("/users/./profile")).toThrow("Path traversal segments are not permitted");
      expect(() => validateAndNormalizePath("/users/%2e%2e/secret")).toThrow("Path traversal segments are not permitted");
      expect(() => validateAndNormalizePath("/users/%2E%2E/secret")).toThrow("Path traversal segments are not permitted");
      expect(() => validateAndNormalizePath("/users/%2e/profile")).toThrow("Path traversal segments are not permitted");
    });

    it("rejects encoded slashes and backslashes within segments", () => {
      expect(() => validateAndNormalizePath("/users/%2Fsecret")).toThrow(
        "Encoded slashes and backslashes are not permitted in path segments",
      );
      expect(() => validateAndNormalizePath("/users/%2fsecret")).toThrow(
        "Encoded slashes and backslashes are not permitted in path segments",
      );
      expect(() => validateAndNormalizePath("/users/%5Csecret")).toThrow(
        "Encoded slashes and backslashes are not permitted in path segments",
      );
      expect(() => validateAndNormalizePath("/users/%5csecret")).toThrow(
        "Encoded slashes and backslashes are not permitted in path segments",
      );
    });

    it("rejects control characters (literal and percent-encoded)", () => {
      expect(() => validateAndNormalizePath("/users/\x00secret")).toThrow("Path contains invalid control characters");
      expect(() => validateAndNormalizePath("/users/%00secret")).toThrow(
        "Control characters are not permitted in path segments",
      );
      expect(() => validateAndNormalizePath("/users/%0Asecret")).toThrow(
        "Control characters are not permitted in path segments",
      );
    });

    it("rejects malformed percent encoding", () => {
      expect(() => validateAndNormalizePath("/users/%2")).toThrow("Malformed percent-encoding");
      expect(() => validateAndNormalizePath("/users/%ZZ")).toThrow("Malformed percent-encoding");
    });

    it("enforces path byte limit using UTF-8 byte length (max 2,048 bytes)", () => {
      const longPath = "/" + "a".repeat(MAX_PATH_BYTES + 1);
      expect(() => validateAndNormalizePath(longPath)).toThrow(`exceeds maximum allowed size of ${MAX_PATH_BYTES}`);

      const maxAllowedPath = "/" + "a".repeat(MAX_PATH_BYTES - 1);
      expect(validateAndNormalizePath(maxAllowedPath)).toBe(maxAllowedPath);
    });
  });

  describe("Method and Request Body compatibility", () => {
    it("prohibits request bodies on GET and HEAD requests", () => {
      expect(() => validateMethodAndBody("GET", "payload")).toThrow(
        "Request body is not permitted for GET requests",
      );
      expect(() => validateMethodAndBody("HEAD", "payload")).toThrow(
        "Request body is not permitted for HEAD requests",
      );
      expect(validateMethodAndBody("GET", undefined)).toEqual({ method: "GET", body: undefined });
      expect(validateMethodAndBody("HEAD", "")).toEqual({ method: "HEAD", body: undefined });
    });

    it("permits request bodies on POST, PUT, PATCH, DELETE, and OPTIONS requests", () => {
      expect(validateMethodAndBody("POST", '{"key":"val"}')).toEqual({
        method: "POST",
        body: '{"key":"val"}',
      });
      expect(validateMethodAndBody("PUT", "content")).toEqual({
        method: "PUT",
        body: "content",
      });
      expect(validateMethodAndBody("PATCH", "patch")).toEqual({
        method: "PATCH",
        body: "patch",
      });
      expect(validateMethodAndBody("DELETE", '{"reason":"cleanup"}')).toEqual({
        method: "DELETE",
        body: '{"reason":"cleanup"}',
      });
      expect(validateMethodAndBody("OPTIONS", "body-data")).toEqual({
        method: "OPTIONS",
        body: "body-data",
      });
    });

    it("rejects unsupported HTTP methods", () => {
      expect(() => validateMethodAndBody("CONNECT", undefined)).toThrow("Unsupported HTTP method");
      expect(() => validateMethodAndBody("TRACE", undefined)).toThrow("Unsupported HTTP method");
      expect(() => validateMethodAndBody("INVALID", undefined)).toThrow("Unsupported HTTP method");
    });

    it("enforces 1 MiB decoded request body limit", () => {
      const exactBody = "x".repeat(MAX_REQUEST_BODY_BYTES);
      expect(validateMethodAndBody("POST", exactBody)).toEqual({ method: "POST", body: exactBody });

      const oversizedBody = "x".repeat(MAX_REQUEST_BODY_BYTES + 1);
      expect(() => validateMethodAndBody("POST", oversizedBody)).toThrow(TestRunnerPayloadTooLargeError);
    });
  });

  describe("Headers validation and filtering", () => {
    it("strips cookies, hop-by-hop, and internal headers", () => {
      const headers = validateAndFilterHeaders({
        Cookie: "session=xyz",
        "Set-Cookie": "auth=123",
        Host: "evil.com",
        Connection: "keep-alive",
        "Content-Length": "100",
        "Transfer-Encoding": "chunked",
        Accept: "application/json",
        "X-Custom-Header": "value",
      });

      expect(headers).toEqual({
        accept: "application/json",
        "x-custom-header": "value",
      });
      expect(headers.cookie).toBeUndefined();
      expect(headers.host).toBeUndefined();
      expect(headers.connection).toBeUndefined();
    });

    it("rejects header names with invalid tokens or control characters", () => {
      expect(() => validateAndFilterHeaders({ "Bad Header": "val" })).toThrow("Invalid header name format");
      expect(() => validateAndFilterHeaders({ "Header\x00": "val" })).toThrow("Invalid header name format");
      expect(() => validateAndFilterHeaders({ "Header:Name": "val" })).toThrow("Invalid header name format");
    });

    it("rejects CR/LF and invalid control characters in header values", () => {
      expect(() => validateAndFilterHeaders({ "x-header": "val\r\ninjected: true" })).toThrow(
        "contains invalid characters or CR/LF",
      );
      expect(() => validateAndFilterHeaders({ "x-header": "val\nsecond: true" })).toThrow(
        "contains invalid characters or CR/LF",
      );
      expect(() => validateAndFilterHeaders({ "x-header": "val\x00null" })).toThrow(
        "contains invalid characters or CR/LF",
      );
    });

    it("enforces header count and byte size limits", () => {
      const tooManyHeaders: Record<string, string> = {};
      for (let i = 0; i < MAX_HEADERS_COUNT + 1; i++) {
        tooManyHeaders[`x-h-${i}`] = "val";
      }
      expect(() => validateAndFilterHeaders(tooManyHeaders)).toThrow(`Headers count exceeds maximum allowed limit`);

      const longHeaderName = "x-" + "a".repeat(MAX_HEADER_NAME_BYTES);
      expect(() => validateAndFilterHeaders({ [longHeaderName]: "val" })).toThrow("Header name exceeds");

      const longHeaderValue = "a".repeat(MAX_HEADER_VALUE_BYTES + 1);
      expect(() => validateAndFilterHeaders({ "x-test": longHeaderValue })).toThrow("Header value for 'x-test' exceeds");
    });
  });

  describe("Query parameters validation & serialization", () => {
    it("serializes valid string and string array query parameters", () => {
      const params = validateAndBuildQuery({
        page: "2",
        sort: ["name", "asc"],
        filter: "active",
      });

      expect(params.toString()).toBe("page=2&sort=name&sort=asc&filter=active");
    });

    it("rejects control characters in query keys and values", () => {
      expect(() => validateAndBuildQuery({ "bad\x00key": "val" })).toThrow("contains invalid control characters");
      expect(() => validateAndBuildQuery({ key: "bad\x00val" })).toThrow("contains invalid control characters");
    });

    it("enforces query key count and byte length limits", () => {
      const tooMany: Record<string, string> = {};
      for (let i = 0; i < MAX_QUERY_COUNT + 1; i++) {
        tooMany[`q${i}`] = "v";
      }
      expect(() => validateAndBuildQuery(tooMany)).toThrow("Query parameter count exceeds");

      const longKey = "k".repeat(MAX_QUERY_KEY_BYTES + 1);
      expect(() => validateAndBuildQuery({ [longKey]: "val" })).toThrow("Query parameter key");

      const longVal = "v".repeat(MAX_QUERY_VALUE_BYTES + 1);
      expect(() => validateAndBuildQuery({ key: longVal })).toThrow("Query parameter value for 'key' exceeds");
    });
  });

  describe("isConnectionResetError detection", () => {
    it("identifies socket reset, pipe, and undici socket errors as connection resets", () => {
      expect(isConnectionResetError({ code: "ECONNRESET" })).toBe(true);
      expect(isConnectionResetError({ cause: { code: "ECONNRESET" } })).toBe(true);
      expect(isConnectionResetError({ code: "UND_ERR_SOCKET" })).toBe(true);
      expect(isConnectionResetError({ code: "EPIPE" })).toBe(true);
      expect(isConnectionResetError(new Error("socket hang up"))).toBe(true);
      expect(isConnectionResetError(new Error("other side closed"))).toBe(true);
      expect(isConnectionResetError(new Error("premature close"))).toBe(true);
    });

    it("does not classify ETIMEDOUT as a connection reset", () => {
      expect(isConnectionResetError({ code: "ETIMEDOUT" })).toBe(false);
      expect(isConnectionResetError({ cause: { code: "ETIMEDOUT" } })).toBe(false);
      expect(isConnectionResetError(new Error("connect ETIMEDOUT 192.0.2.1:80"))).toBe(false);
    });
  });

  describe("executeTestRequest Upstream Execution", () => {
    it("successfully forwards GET request and measures duration", async () => {
      const mockFetch = vi.fn(async (url: string, init: any) => {
        expect(url).toBe("http://localhost:3001/mock/ep_1234567890abcdef/users/123?role=admin");
        expect(init.method).toBe("GET");
        expect(init.headers.accept).toBe("application/json");

        return new Response(JSON.stringify({ id: 123, name: "Alice" }), {
          status: 200,
          statusText: "OK",
          headers: {
            "content-type": "application/json",
            "x-custom": "test",
          },
        });
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/users/123",
          method: "GET",
          headers: { Accept: "application/json" },
          query: { role: "admin" },
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("success");
      expect(result.statusCode).toBe(200);
      expect(result.statusText).toBe("OK");
      expect(result.body).toBe(JSON.stringify({ id: 123, name: "Alice" }));
      expect(result.headers).toEqual([
        { name: "content-type", value: "application/json" },
        { name: "x-custom", value: "test" },
      ]);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
      expect(result.error).toBeUndefined();
    });

    it("treats upstream HTTP 429 as http_error", async () => {
      const mockFetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({ error: "Too Many Requests", message: "Monthly request quota exhausted" }),
          {
            status: 429,
            statusText: "Too Many Requests",
            headers: { "content-type": "application/json" },
          },
        );
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/test",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("http_error");
      expect(result.statusCode).toBe(429);
      expect(result.statusText).toBe("Too Many Requests");
      expect(result.body).toContain("Monthly request quota exhausted");
    });

    it("treats upstream HTTP 504 as http_error", async () => {
      const mockFetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({ error: "Gateway Timeout", message: "Gateway Timeout" }),
          {
            status: 504,
            statusText: "Gateway Timeout",
            headers: { "content-type": "application/json" },
          },
        );
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/timeout-endpoint",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("http_error");
      expect(result.statusCode).toBe(504);
      expect(result.statusText).toBe("Gateway Timeout");
      expect(result.body).toContain("Gateway Timeout");
    });

    it("handles bodyless status codes (204, 304) and HEAD requests cleanly", async () => {
      const mockFetch = vi.fn(async () => {
        return new Response(null, {
          status: 204,
          statusText: "No Content",
        });
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/empty",
          method: "DELETE",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("success");
      expect(result.statusCode).toBe(204);
      expect(result.body).toBeNull();
    });

    it("handles oversized upstream responses via response_too_large and cancels stream", async () => {
      let cancelled = false;
      const oversizedChunk = new Uint8Array(1024 * 1024); // 1 MiB chunk

      const stream = new ReadableStream({
        pull(controller) {
          controller.enqueue(oversizedChunk);
        },
        cancel() {
          cancelled = true;
        },
      });

      const mockFetch = vi.fn(async () => {
        return new Response(stream, {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/octet-stream" },
        });
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/large",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("response_too_large");
      expect(result.statusCode).toBe(200);
      expect(result.statusText).toBe("OK");
      expect(result.body).toBeNull();
      expect(result.error).toContain("exceeded maximum allowed limit of 2097152 bytes (2 MiB)");
      expect(cancelled).toBe(true);
    });

    it("handles pre-header connection reset", async () => {
      const resetError = new Error("fetch failed");
      (resetError as any).cause = { code: "ECONNRESET", message: "socket hang up" };

      const mockFetch = vi.fn(async () => {
        throw resetError;
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/reset",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("connection_reset");
      expect(result.statusCode).toBeNull();
      expect(result.statusText).toBeNull();
      expect(result.headers).toEqual([]);
      expect(result.body).toBeNull();
      expect(result.error).toContain("Connection was reset by the server before response headers were sent");
    });

    it("preserves status code and headers when connection reset occurs during body streaming", async () => {
      const stream = new ReadableStream({
        pull() {
          const resetError = new Error("socket hang up");
          (resetError as any).code = "ECONNRESET";
          throw resetError;
        },
      });

      const mockFetch = vi.fn(async () => {
        return new Response(stream, {
          status: 200,
          statusText: "OK",
          headers: { "x-preserved": "true" },
        });
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/mid-reset",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("connection_reset");
      expect(result.statusCode).toBe(200);
      expect(result.statusText).toBe("OK");
      expect(result.headers).toEqual([{ name: "x-preserved", value: "true" }]);
      expect(result.body).toBeNull();
      expect(result.error).toContain("Connection was reset by the server while reading response body");
    });

    it("handles runner timeout after upstreamTimeoutMs", async () => {
      vi.useFakeTimers();
      try {
        const mockFetch = vi.fn(async (_url: string, init: any) => {
          return new Promise<Response>((_, reject) => {
            init.signal.addEventListener("abort", () => {
              const err = new Error("The operation was aborted");
              err.name = "AbortError";
              reject(err);
            });
          });
        });

        const promise = executeTestRequest({
          request: {
            endpointPublicId: VALID_PUBLIC_ID,
            path: "/delay",
            method: "GET",
          },
          apiBaseUrl: VALID_BASE_URL,
          upstreamTimeoutMs: 1_000,
          fetchFn: mockFetch as any,
        });

        // Fast-forward fake timer
        vi.advanceTimersByTime(1_050);

        const result = await promise;
        expect(result.outcome).toBe("timeout");
        expect(result.statusCode).toBeNull();
        expect(result.error).toContain("Request timed out after 1000ms");
      } finally {
        vi.useRealTimers();
      }
    });

    it("handles client cancellation cleanly and propagates abort upstream", async () => {
      let upstreamAborted = false;
      const clientController = new AbortController();

      const mockFetch = vi.fn(async (_url: string, init: any) => {
        init.signal.addEventListener("abort", () => {
          upstreamAborted = true;
        });

        return new Promise<Response>((_, reject) => {
          init.signal.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      });

      const promise = executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/cancelled",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        clientSignal: clientController.signal,
        fetchFn: mockFetch as any,
      });

      clientController.abort();
      const result = await promise;

      expect(result.outcome).toBe("aborted");
      expect(result.error).toContain("cancelled");
      expect(upstreamAborted).toBe(true);
    });

    it("handles generic network connection errors", async () => {
      const mockFetch = vi.fn(async () => {
        throw new Error("getaddrinfo ENOTFOUND api.internal");
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/test",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("network_error");
      expect(result.error).toContain("ENOTFOUND");
    });

    it("classifies ETIMEDOUT as network_error when runner timeout timer has not fired", async () => {
      const etimedoutError = new Error("connect ETIMEDOUT 10.0.0.1:3001");
      (etimedoutError as any).code = "ETIMEDOUT";

      const mockFetch = vi.fn(async () => {
        throw etimedoutError;
      });

      const result = await executeTestRequest({
        request: {
          endpointPublicId: VALID_PUBLIC_ID,
          path: "/timeout-os",
          method: "GET",
        },
        apiBaseUrl: VALID_BASE_URL,
        fetchFn: mockFetch as any,
      });

      expect(result.outcome).toBe("network_error");
      expect(result.statusCode).toBeNull();
      expect(result.error).toContain("ETIMEDOUT");
    });

    it("classifies error as timeout when runner timeout timer has fired", async () => {
      vi.useFakeTimers();
      try {
        const timeoutError = new Error("The operation was aborted");
        (timeoutError as any).code = "ETIMEDOUT";

        const mockFetch = vi.fn(async (_url: string, init: any) => {
          return new Promise<Response>((_, reject) => {
            init.signal.addEventListener("abort", () => {
              reject(timeoutError);
            });
          });
        });

        const promise = executeTestRequest({
          request: {
            endpointPublicId: VALID_PUBLIC_ID,
            path: "/runner-timeout",
            method: "GET",
          },
          apiBaseUrl: VALID_BASE_URL,
          upstreamTimeoutMs: 1_000,
          fetchFn: mockFetch as any,
        });

        vi.advanceTimersByTime(1_050);

        const result = await promise;
        expect(result.outcome).toBe("timeout");
        expect(result.statusCode).toBeNull();
        expect(result.error).toContain("Request timed out after 1000ms");
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("UUID normalization", () => {
    it("trims whitespace and normalizes uppercase UUIDs to lowercase", () => {
      expect(
        validateUuid("  11111111-1111-4111-8111-AAAAAAAAAAAA  ", "projectId"),
      ).toBe("11111111-1111-4111-8111-aaaaaaaaaaaa");
      expect(() => validateUuid("not-a-uuid", "endpointId")).toThrow(
        TestRunnerValidationError,
      );
    });
  });
});
