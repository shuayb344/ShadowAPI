import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, isApiError } from "../index";
import {
  executeTestMock,
  TEST_MOCK_FORBIDDEN_HEADERS,
  TEST_MOCK_MAX_HEADER_NAME_BYTES,
  TEST_MOCK_MAX_HEADER_VALUE_BYTES,
  TEST_MOCK_MAX_HEADERS_COUNT,
  TEST_MOCK_MAX_HEADERS_TOTAL_BYTES,
  TEST_MOCK_MAX_PATH_BYTES,
  TEST_MOCK_MAX_QUERY_COUNT,
  TEST_MOCK_MAX_QUERY_KEY_BYTES,
  TEST_MOCK_MAX_QUERY_TOTAL_BYTES,
  TEST_MOCK_MAX_QUERY_VALUE_BYTES,
  TEST_MOCK_MAX_QUERY_VALUES_PER_KEY,
  TEST_MOCK_MAX_REQUEST_BODY_BYTES,
  validateAndBuildTestMockRequest,
  validateAndNormalizeTestMockPath,
  validateTestMockHeaderRows,
  validateTestMockMethodAndBody,
  validateTestMockQueryRows,
  validateTestMockUuid,
} from "../test-mock";
import type { TestMockExecuteRequest, TestMockExecutionResult } from "../types";

const VALID_PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const VALID_ENDPOINT_ID = "22222222-2222-4222-8222-222222222222";

const SAMPLE_REQUEST: TestMockExecuteRequest = {
  projectId: VALID_PROJECT_ID,
  endpointId: VALID_ENDPOINT_ID,
  path: "/users",
  method: "GET",
};

describe("api.testMock client and validation helpers", () => {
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

  describe("executeTestMock / api.testMock.execute", () => {
    it("sends POST /api/test-mock and returns HTTP 200 execution results including upstream http_error", async () => {
      const successResult: TestMockExecutionResult = {
        outcome: "success",
        statusCode: 200,
        statusText: "OK",
        headers: [{ name: "content-type", value: "application/json" }],
        body: '{"ok":true}',
        durationMs: 14,
      };
      const upstreamErrorResult: TestMockExecutionResult = {
        outcome: "http_error",
        statusCode: 429,
        statusText: "Too Many Requests",
        headers: [],
        body: '{"error":"Monthly request quota exhausted"}',
        durationMs: 9,
      };

      fetchMock
        .mockResolvedValueOnce(
          new Response(JSON.stringify(successResult), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(upstreamErrorResult), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );

      const controller = new AbortController();
      const first = await api.testMock.execute(SAMPLE_REQUEST, {
        signal: controller.signal,
      });

      expect(first).toEqual(successResult);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("/api/test-mock");
      expect(init.method).toBe("POST");
      expect(init.credentials).toBe("same-origin");
      expect(init.headers).toEqual({
        Accept: "application/json",
        "Content-Type": "application/json",
      });
      expect(init.body).toBe(JSON.stringify(SAMPLE_REQUEST));
      expect(init.signal).toBe(controller.signal);

      // Upstream 4xx/5xx mock responses come back as HTTP 200 execution results, not ApiError
      const second = await executeTestMock(SAMPLE_REQUEST);
      expect(second).toEqual(upstreamErrorResult);
    });

    it("returns HTTP 499 aborted responses as structured TestMockExecutionResult", async () => {
      const abortedResult: TestMockExecutionResult = {
        outcome: "aborted",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs: 25,
        error: "Request was cancelled by client",
      };

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(abortedResult), {
          status: 499,
          headers: { "content-type": "application/json" },
        }),
      );

      const result = await executeTestMock(SAMPLE_REQUEST);
      expect(result).toEqual(abortedResult);
    });

    it("throws ApiError for HTTP 400, 401, 404, 413, and 500 runner errors", async () => {
      const errorCases = [
        {
          status: 400,
          error: "Bad Request",
          message: "Path traversal segments are not permitted",
        },
        {
          status: 401,
          error: "Unauthorized",
          message: "Authentication required",
        },
        {
          status: 404,
          error: "Not Found",
          message: "Resource not found",
        },
        {
          status: 413,
          error: "Payload Too Large",
          message: "Request body size exceeds 1 MiB",
        },
        {
          status: 500,
          error: "Internal Server Error",
          message: "Test runner is not configured",
        },
      ];

      for (const testCase of errorCases) {
        fetchMock.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: testCase.error,
              message: testCase.message,
            }),
            {
              status: testCase.status,
              headers: { "content-type": "application/json" },
            },
          ),
        );

        await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
          name: "ApiError",
          status: testCase.status,
          errorType: testCase.error,
          message: testCase.message,
          isNetworkError: false,
        });
      }
    });

    it("throws ApiError with isNetworkError=true when fetch rejects with network failure", async () => {
      fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

      try {
        await executeTestMock(SAMPLE_REQUEST);
        expect.unreachable("Expected network failure to throw");
      } catch (err) {
        expect(isApiError(err)).toBe(true);
        const apiError = err as ApiError;
        expect(apiError.status).toBeNull();
        expect(apiError.isNetworkError).toBe(true);
        expect(apiError.message).toBe("Failed to fetch");
      }
    });

    it("propagates browser AbortError unwrapped", async () => {
      const abortErr = new DOMException("The operation was aborted", "AbortError");
      fetchMock.mockRejectedValueOnce(abortErr);

      const controller = new AbortController();
      controller.abort();

      await expect(
        executeTestMock(SAMPLE_REQUEST, { signal: controller.signal }),
      ).rejects.toBe(abortErr);
    });
  });

  describe("validateTestMockUuid and validateAndNormalizeTestMockPath", () => {
    it("validates UUID format for projectId and endpointId and normalizes uppercase UUIDs to lowercase", () => {
      expect(
        validateTestMockUuid(` ${VALID_PROJECT_ID} `, "projectId"),
      ).toEqual({
        id: VALID_PROJECT_ID,
      });
      expect(
        validateTestMockUuid(
          "  11111111-1111-4111-8111-AABBCCDDEEFF  ",
          "endpointId",
        ),
      ).toEqual({
        id: "11111111-1111-4111-8111-aabbccddeeff",
      });
      expect(validateTestMockUuid("bad-id", "projectId").error).toContain(
        "projectId",
      );
      expect(validateTestMockUuid("", "endpointId").error).toContain(
        "endpointId",
      );
    });

    it("normalizes valid paths and accepts exact 2,048-byte UTF-8 boundary", () => {
      expect(validateAndNormalizeTestMockPath("")).toEqual({ path: "/" });
      expect(validateAndNormalizeTestMockPath("users//profile/%2a")).toEqual({
        path: "/users/profile/%2A",
      });

      const exactMaxPath = `/${"a".repeat(TEST_MOCK_MAX_PATH_BYTES - 1)}`;
      expect(validateAndNormalizeTestMockPath(exactMaxPath)).toEqual({
        path: exactMaxPath,
      });
    });

    it("rejects oversized paths, traversal, embedded query/fragment, backslashes, and control characters", () => {
      expect(
        validateAndNormalizeTestMockPath(
          `/${"a".repeat(TEST_MOCK_MAX_PATH_BYTES)}`,
        ).error,
      ).toContain("2048 bytes");
      expect(
        validateAndNormalizeTestMockPath("/users?role=admin").error,
      ).toContain("Embedded query strings");
      expect(validateAndNormalizeTestMockPath("/users#hash").error).toContain(
        "Embedded query strings",
      );
      expect(validateAndNormalizeTestMockPath("/users\\admin").error).toContain(
        "Backslashes",
      );
      expect(validateAndNormalizeTestMockPath("/../secret").error).toContain(
        "traversal",
      );
      expect(validateAndNormalizeTestMockPath("/%2e%2e/secret").error).toContain(
        "traversal",
      );
      expect(validateAndNormalizeTestMockPath("/%252e").error).toContain(
        "Encoded percent",
      );
      expect(validateAndNormalizeTestMockPath("/a%2Fb").error).toContain(
        "Encoded slashes",
      );
      expect(validateAndNormalizeTestMockPath("/a%ZZb").error).toContain(
        "Malformed percent-encoding",
      );
      expect(validateAndNormalizeTestMockPath("/users\x07").error).toContain(
        "control characters",
      );
      expect(validateAndNormalizeTestMockPath("/users/%0A").error).toContain(
        "Control characters",
      );
    });
  });

  describe("validateTestMockQueryRows", () => {
    it("groups single and repeated query keys cleanly and preserves __proto__ safely", () => {
      const result = validateTestMockQueryRows([
        { key: "role", value: "admin" },
        { key: "tag", value: "a" },
        { key: "tag", value: "b" },
        { key: "__proto__", value: "safe" },
      ]);

      expect(result.error).toBeUndefined();
      expect(result.query?.role).toBe("admin");
      expect(result.query?.tag).toEqual(["a", "b"]);
      expect(
        Object.prototype.hasOwnProperty.call(result.query, "__proto__"),
      ).toBe(true);
      expect(
        Object.getOwnPropertyDescriptor(result.query, "__proto__")?.value,
      ).toBe("safe");
    });

    it("enforces query key, value, count, and total byte limits", () => {
      expect(
        validateTestMockQueryRows([{ key: "", value: "x" }]).error,
      ).toContain("non-empty");
      expect(
        validateTestMockQueryRows([{ key: "k\x00", value: "x" }]).error,
      ).toContain("control characters");
      expect(
        validateTestMockQueryRows([{ key: "k", value: "v\x1f" }]).error,
      ).toContain("control characters");
      expect(
        validateTestMockQueryRows([
          { key: "k".repeat(TEST_MOCK_MAX_QUERY_KEY_BYTES + 1), value: "x" },
        ]).error,
      ).toContain(`${TEST_MOCK_MAX_QUERY_KEY_BYTES} bytes`);
      expect(
        validateTestMockQueryRows([
          { key: "k", value: "v".repeat(TEST_MOCK_MAX_QUERY_VALUE_BYTES + 1) },
        ]).error,
      ).toContain(`${TEST_MOCK_MAX_QUERY_VALUE_BYTES} bytes`);

      // > 50 unique keys rejected
      const tooManyKeys = Array.from(
        { length: TEST_MOCK_MAX_QUERY_COUNT + 1 },
        (_, idx) => ({ key: `k${idx}`, value: "1" }),
      );
      expect(validateTestMockQueryRows(tooManyKeys).error).toContain(
        `${TEST_MOCK_MAX_QUERY_COUNT}`,
      );

      // > 50 values for one key rejected
      const tooManyValues = Array.from(
        { length: TEST_MOCK_MAX_QUERY_VALUES_PER_KEY + 1 },
        (_, idx) => ({ key: "tag", value: String(idx) }),
      );
      expect(validateTestMockQueryRows(tooManyValues).error).toContain(
        `${TEST_MOCK_MAX_QUERY_VALUES_PER_KEY}`,
      );

      // > 64 KiB total bytes rejected (17 entries * 4096 B value > 65536 B)
      const largeQuery = Array.from({ length: 17 }, (_, idx) => ({
        key: `k${idx}`,
        value: "v".repeat(TEST_MOCK_MAX_QUERY_VALUE_BYTES),
      }));
      expect(validateTestMockQueryRows(largeQuery).error).toContain(
        `${TEST_MOCK_MAX_QUERY_TOTAL_BYTES} bytes`,
      );
    });
  });

  describe("validateTestMockHeaderRows", () => {
    it("lowercases valid header names, strips forbidden headers matching backend, and preserves __proto__", () => {
      const forbiddenRows = Array.from(TEST_MOCK_FORBIDDEN_HEADERS).map(
        (name) => ({ key: name.toUpperCase(), value: "ignored" }),
      );
      const result = validateTestMockHeaderRows([
        ...forbiddenRows,
        { key: "X-API-Key", value: "sh_live_secret" },
        { key: "__proto__", value: "header-val" },
      ]);

      expect(result.error).toBeUndefined();
      expect(result.strippedForbiddenHeaders).toEqual(
        Array.from(TEST_MOCK_FORBIDDEN_HEADERS),
      );
      expect(result.headers?.["x-api-key"]).toBe("sh_live_secret");
      expect(
        Object.prototype.hasOwnProperty.call(result.headers, "__proto__"),
      ).toBe(true);
      for (const forbidden of TEST_MOCK_FORBIDDEN_HEADERS) {
        expect(result.headers?.[forbidden]).toBeUndefined();
      }
    });

    it("enforces header name syntax, CR/LF, duplicates, count, and byte limits", () => {
      expect(
        validateTestMockHeaderRows([{ key: "Bad Header", value: "1" }]).error,
      ).toContain("Invalid header name");
      expect(
        validateTestMockHeaderRows([
          { key: "h".repeat(TEST_MOCK_MAX_HEADER_NAME_BYTES + 1), value: "1" },
        ]).error,
      ).toContain(`${TEST_MOCK_MAX_HEADER_NAME_BYTES} bytes`);
      expect(
        validateTestMockHeaderRows([
          { key: "X-A", value: "line1\r\nline2" },
        ]).error,
      ).toContain("CR/LF");
      expect(
        validateTestMockHeaderRows([
          { key: "X-Dup", value: "1" },
          { key: "x-dup", value: "2" },
        ]).error,
      ).toContain("Duplicate header name");
      expect(
        validateTestMockHeaderRows([
          {
            key: "X-Long",
            value: "v".repeat(TEST_MOCK_MAX_HEADER_VALUE_BYTES + 1),
          },
        ]).error,
      ).toContain(`${TEST_MOCK_MAX_HEADER_VALUE_BYTES} bytes`);

      const tooManyHeaders = Array.from(
        { length: TEST_MOCK_MAX_HEADERS_COUNT + 1 },
        (_, idx) => ({ key: `x-${idx}`, value: "1" }),
      );
      expect(validateTestMockHeaderRows(tooManyHeaders).error).toContain(
        `${TEST_MOCK_MAX_HEADERS_COUNT}`,
      );

      // 33 * 8192 = 270336 > 262144 bytes total
      const oversizedAggregate = Array.from({ length: 33 }, (_, idx) => ({
        key: `x-${idx}`,
        value: "v".repeat(TEST_MOCK_MAX_HEADER_VALUE_BYTES),
      }));
      expect(validateTestMockHeaderRows(oversizedAggregate).error).toContain(
        `${TEST_MOCK_MAX_HEADERS_TOTAL_BYTES} bytes`,
      );
    });
  });

  describe("validateTestMockMethodAndBody and validateAndBuildTestMockRequest", () => {
    it("enforces GET/HEAD body restriction and 1 MiB UTF-8 body limit", () => {
      expect(validateTestMockMethodAndBody("GET", "")).toEqual({
        method: "GET",
        body: undefined,
      });
      expect(validateTestMockMethodAndBody("HEAD", undefined)).toEqual({
        method: "HEAD",
        body: undefined,
      });
      expect(validateTestMockMethodAndBody("GET", '{"a":1}').error).toBe(
        "Request body is not permitted for GET requests",
      );
      expect(validateTestMockMethodAndBody("HEAD", "hello").error).toBe(
        "Request body is not permitted for HEAD requests",
      );

      const maxBody = "a".repeat(TEST_MOCK_MAX_REQUEST_BODY_BYTES);
      expect(validateTestMockMethodAndBody("POST", maxBody)).toEqual({
        method: "POST",
        body: maxBody,
      });

      // Multi-byte UTF-8 body exceeding 1 MiB byte length even with fewer characters
      const multiByteOverLimit = "é".repeat(
        Math.floor(TEST_MOCK_MAX_REQUEST_BODY_BYTES / 2) + 1,
      );
      expect(
        validateTestMockMethodAndBody("POST", multiByteOverLimit).error,
      ).toContain("1 MiB");
    });

    it("builds clean TestMockExecuteRequest payloads via validateAndBuildTestMockRequest and rejects invalid UUIDs", () => {
      expect(
        validateAndBuildTestMockRequest({
          projectId: "bad-project",
          endpointId: VALID_ENDPOINT_ID,
          path: "orders",
          method: "GET",
        }).error,
      ).toContain("projectId");

      expect(
        validateAndBuildTestMockRequest({
          projectId: VALID_PROJECT_ID,
          endpointId: "bad-endpoint",
          path: "orders",
          method: "GET",
        }).error,
      ).toContain("endpointId");

      const built = validateAndBuildTestMockRequest({
        projectId: VALID_PROJECT_ID,
        endpointId: VALID_ENDPOINT_ID,
        path: "orders",
        method: "POST",
        queryRows: [{ key: "expand", value: "items" }],
        headerRows: [
          { key: "Cookie", value: "session=abc" },
          { key: "Content-Type", value: "application/json" },
        ],
        body: '{"item":1}',
      });

      expect(built.error).toBeUndefined();
      expect(built.strippedForbiddenHeaders).toEqual(["cookie"]);
      expect(built.payload).toEqual({
        projectId: VALID_PROJECT_ID,
        endpointId: VALID_ENDPOINT_ID,
        path: "/orders",
        method: "POST",
        query: { expand: "items" },
        headers: { "content-type": "application/json" },
        body: '{"item":1}',
      });
    });

    it("handles empty, malformed, unexpected, stream-failed, and aborted response.text() bodies on 200/499 and non-JSON 500/502 errors", async () => {
      // Empty 200 response
      fetchMock.mockResolvedValueOnce(
        new Response("", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: 200,
        message: "Expected JSON response body, received empty response",
        isNetworkError: false,
      });

      // Malformed JSON on 200
      fetchMock.mockResolvedValueOnce(
        new Response("{invalid", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: 200,
        message: "Received invalid JSON response from server",
        isNetworkError: false,
      });

      // Valid JSON missing TestMockExecutionResult fields on 200
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: 200,
        message: "Received unexpected test execution response format",
        isNetworkError: false,
      });

      // Non-abort response.text() stream failure on HTTP 200 becomes network-related ApiError
      const encoder = new TextEncoder();
      const createFailingStreamResponse = (
        status: 200 | 499,
        streamError: Error,
      ): Response => {
        let chunkSent = false;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!chunkSent) {
              chunkSent = true;
              controller.enqueue(encoder.encode('{"outcome":"succ'));
              return;
            }
            controller.error(streamError);
          },
        });
        return new Response(stream, {
          status,
          headers: { "content-type": "application/json" },
        });
      };

      const streamError = new TypeError("Stream interrupted");
      fetchMock.mockResolvedValueOnce(
        createFailingStreamResponse(200, streamError),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: null,
        message: "Stream interrupted",
        isNetworkError: true,
        cause: streamError,
      });

      // Non-abort response.text() stream failure on HTTP 499 also becomes network-related ApiError
      fetchMock.mockResolvedValueOnce(
        createFailingStreamResponse(499, streamError),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: null,
        message: "Stream interrupted",
        isNetworkError: true,
        cause: streamError,
      });

      // AbortError triggered by AbortController while consuming a real ReadableStream propagates unchanged
      const bodyAbortError = new DOMException("Body read aborted", "AbortError");
      const abortController = new AbortController();
      let notifyFirstChunkPulled!: () => void;
      const firstChunkPulled = new Promise<void>((resolve) => {
        notifyFirstChunkPulled = resolve;
      });
      let streamController: ReadableStreamDefaultController<Uint8Array> | null =
        null;
      let firstChunkEnqueued = false;

      const abortableStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          streamController = controller;
          if (!firstChunkEnqueued) {
            firstChunkEnqueued = true;
            controller.enqueue(encoder.encode('{"outcome":'));
            notifyFirstChunkPulled();
          }
        },
        cancel() {
          streamController = null;
        },
      });

      const onAbort = () => {
        const controller = streamController;
        streamController = null;
        try {
          controller?.error(bodyAbortError);
        } catch {
          // Stream may already be closed or errored
        }
      };
      abortController.signal.addEventListener("abort", onAbort, { once: true });

      fetchMock.mockResolvedValueOnce(
        new Response(abortableStream, {
          status: 200,
          statusText: "OK",
          headers: { "content-type": "application/json" },
        }),
      );

      const pendingExecution = executeTestMock(SAMPLE_REQUEST, {
        signal: abortController.signal,
      });

      await firstChunkPulled;
      abortController.abort(bodyAbortError);

      try {
        await pendingExecution;
        expect.unreachable("Expected aborted stream read to reject");
      } catch (err) {
        expect(isApiError(err)).toBe(false);
        expect(err).toBe(bodyAbortError);
        expect((err as Error).name).toBe("AbortError");
      } finally {
        abortController.signal.removeEventListener("abort", onAbort);
        streamController = null;
      }

      // Non-JSON HTTP 502 and HTTP 500 fallback ApiErrors
      fetchMock.mockResolvedValueOnce(
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "content-type": "text/html" },
        }),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: 502,
        message: "Bad Gateway",
        isNetworkError: false,
      });

      fetchMock.mockResolvedValueOnce(
        new Response("Internal error", {
          status: 500,
          headers: { "content-type": "text/plain" },
        }),
      );
      await expect(executeTestMock(SAMPLE_REQUEST)).rejects.toMatchObject({
        name: "ApiError",
        status: 500,
        message: "Request failed with status 500",
        isNetworkError: false,
      });
    });

    it("strips duplicate forbidden headers without error and omits headers key when only forbidden headers are present", () => {
      const result = validateAndBuildTestMockRequest({
        projectId: VALID_PROJECT_ID,
        endpointId: VALID_ENDPOINT_ID,
        path: "/users",
        method: "GET",
        headerRows: [
          { key: "Cookie", value: "a=1" },
          { key: "cookie", value: "b=2" },
        ],
      });

      expect(result.error).toBeUndefined();
      expect(result.strippedForbiddenHeaders).toEqual(["cookie", "cookie"]);
      expect(result.payload).toEqual({
        projectId: VALID_PROJECT_ID,
        endpointId: VALID_ENDPOINT_ID,
        path: "/users",
        method: "GET",
      });
      expect("headers" in (result.payload ?? {})).toBe(false);
    });

    it("accepts exact maximum header and query validation boundaries including empty query values", () => {
      // Exact 50 headers
      const fiftyHeaders = Array.from(
        { length: TEST_MOCK_MAX_HEADERS_COUNT },
        (_, idx) => ({ key: `x-h-${idx}`, value: "ok" }),
      );
      expect(validateTestMockHeaderRows(fiftyHeaders).error).toBeUndefined();

      // Exact 256-byte header name and 8,192-byte header value
      const maxHeaderResult = validateTestMockHeaderRows([
        {
          key: "h".repeat(TEST_MOCK_MAX_HEADER_NAME_BYTES),
          value: "v".repeat(TEST_MOCK_MAX_HEADER_VALUE_BYTES),
        },
      ]);
      expect(maxHeaderResult.error).toBeUndefined();

      // Exact 50 distinct query keys
      const fiftyKeys = Array.from(
        { length: TEST_MOCK_MAX_QUERY_COUNT },
        (_, idx) => ({ key: `k${idx}`, value: "1" }),
      );
      expect(validateTestMockQueryRows(fiftyKeys).error).toBeUndefined();

      // Exact 50 values for one query key
      const fiftyValues = Array.from(
        { length: TEST_MOCK_MAX_QUERY_VALUES_PER_KEY },
        (_, idx) => ({ key: "tag", value: String(idx) }),
      );
      const fiftyValuesResult = validateTestMockQueryRows(fiftyValues);
      expect(fiftyValuesResult.error).toBeUndefined();
      expect(fiftyValuesResult.query?.tag).toHaveLength(
        TEST_MOCK_MAX_QUERY_VALUES_PER_KEY,
      );

      // Exact 256-byte query key, 4,096-byte query value, and empty query value
      const maxQueryResult = validateTestMockQueryRows([
        {
          key: "q".repeat(TEST_MOCK_MAX_QUERY_KEY_BYTES),
          value: "v".repeat(TEST_MOCK_MAX_QUERY_VALUE_BYTES),
        },
        { key: "flag", value: "" },
      ]);
      expect(maxQueryResult.error).toBeUndefined();
      expect(maxQueryResult.query?.flag).toBe("");
    });

    it("supports PUT, PATCH, DELETE, OPTIONS bodies, rejects TRACE, and treats null body like undefined", () => {
      for (const method of ["PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
        expect(validateTestMockMethodAndBody(method, '{"ok":true}')).toEqual({
          method,
          body: '{"ok":true}',
        });
      }

      expect(validateTestMockMethodAndBody("TRACE", undefined).error).toContain(
        "Unsupported HTTP method 'TRACE'",
      );

      expect(validateTestMockMethodAndBody("GET", null)).toEqual({
        method: "GET",
        body: undefined,
      });
      expect(validateTestMockMethodAndBody("HEAD", null)).toEqual({
        method: "HEAD",
        body: undefined,
      });
      expect(validateTestMockMethodAndBody("POST", null)).toEqual({
        method: "POST",
        body: undefined,
      });
    });
  });
});
