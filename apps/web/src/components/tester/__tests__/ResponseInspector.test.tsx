// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import type { TestMockExecutionResult } from "../../../lib/api";
import { ResponseInspector } from "../ResponseInspector";

describe("ResponseInspector", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders initial empty state, loading state, and top-level error alert", () => {
    const { rerender } = render(<ResponseInspector result={null} />);
    expect(screen.getByRole("heading", { name: "No response yet" })).toBeDefined();

    rerender(<ResponseInspector result={null} isLoading />);
    expect(screen.getByRole("status").textContent).toBe(
      "Executing test request...",
    );
    expect(screen.queryByRole("heading", { name: "No response yet" })).toBeNull();

    rerender(
      <ResponseInspector
        result={null}
        error="Authentication required"
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      "Authentication required",
    );
  });

  it("renders success result with status, formatted JSON body, duration, and repeated Set-Cookie headers", () => {
    const result: TestMockExecutionResult = {
      outcome: "success",
      statusCode: 201,
      statusText: "Created",
      headers: [
        { name: "content-type", value: "application/json" },
        { name: "set-cookie", value: "a=1; Path=/" },
        { name: "set-cookie", value: "b=2; HttpOnly" },
      ],
      body: '{"id":42,"nested":{"ok":true}}',
      durationMs: 1245,
    };

    render(<ResponseInspector result={result} />);

    expect(screen.getByText("201 Created")).toBeDefined();
    expect(screen.getAllByText("Success").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("1,245 ms")).toBeDefined();
    expect(screen.getByText("3 headers")).toBeDefined();

    const headersTable = screen.getByRole("table", { name: "Response headers" });
    const rows = headersTable.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(3);
    expect(within(headersTable).getAllByText("set-cookie")).toHaveLength(2);
    expect(within(headersTable).getByText("a=1; Path=/")).toBeDefined();
    expect(within(headersTable).getByText("b=2; HttpOnly")).toBeDefined();

    expect(screen.getByText("JSON")).toBeDefined();
    expect(screen.getByLabelText("Response body").textContent).toBe(
      JSON.stringify({ id: 42, nested: { ok: true } }, null, 2),
    );
  });

  it("renders raw non-JSON text bodies and distinguishes null vs empty string bodies", () => {
    const rawTextResult: TestMockExecutionResult = {
      outcome: "success",
      statusCode: 200,
      statusText: "OK",
      headers: [{ name: "content-type", value: "text/plain" }],
      body: "plain text payload",
      durationMs: 8,
    };

    const { rerender } = render(<ResponseInspector result={rawTextResult} />);
    expect(screen.getByText("Text")).toBeDefined();
    expect(screen.getByLabelText("Response body").textContent).toBe(
      "plain text payload",
    );

    rerender(
      <ResponseInspector
        result={{
          outcome: "success",
          statusCode: 204,
          statusText: "No Content",
          headers: [],
          body: null,
          durationMs: 5,
        }}
      />,
    );
    expect(screen.getByText("204 No Content")).toBeDefined();
    expect(
      screen.getByText("No response body (empty or suppressed)."),
    ).toBeDefined();
    expect(screen.getByText("No response headers returned.")).toBeDefined();

    rerender(
      <ResponseInspector
        result={{
          outcome: "success",
          statusCode: 200,
          statusText: "OK",
          headers: [],
          body: "",
          durationMs: 4,
        }}
      />,
    );
    expect(screen.getByText("Empty response body (0 bytes).")).toBeDefined();
  });

  it("renders all error and failure outcomes with accurate status, duration, and error alerts", () => {
    const cases: Array<{
      result: TestMockExecutionResult;
      expectedBadge: string;
      expectedStatus: string;
    }> = [
      {
        result: {
          outcome: "http_error",
          statusCode: 429,
          statusText: "Too Many Requests",
          headers: [],
          body: '{"error":"Monthly request quota exhausted"}',
          durationMs: 11,
        },
        expectedBadge: "HTTP Error",
        expectedStatus: "429 Too Many Requests",
      },
      {
        result: {
          outcome: "http_error",
          statusCode: 503,
          statusText: "Service Unavailable",
          headers: [],
          body: null,
          durationMs: 15,
          error: undefined,
        },
        expectedBadge: "HTTP Error",
        expectedStatus: "503 Service Unavailable",
      },
      {
        result: {
          outcome: "response_too_large",
          statusCode: 200,
          statusText: "OK",
          headers: [{ name: "content-type", value: "application/octet-stream" }],
          body: null,
          durationMs: 42,
          error: "Response body exceeded maximum allowed limit of 2097152 bytes (2 MiB)",
        },
        expectedBadge: "Response Too Large",
        expectedStatus: "200 OK",
      },
      {
        result: {
          outcome: "connection_reset",
          statusCode: null,
          statusText: null,
          headers: [],
          body: null,
          durationMs: 3,
          error: "Connection was reset by the server before response headers were sent",
        },
        expectedBadge: "Connection Reset",
        expectedStatus: "Unavailable",
      },
      {
        result: {
          outcome: "timeout",
          statusCode: null,
          statusText: null,
          headers: [],
          body: null,
          durationMs: 35000,
          error: "Request timed out after 35000ms",
        },
        expectedBadge: "Timeout",
        expectedStatus: "Unavailable",
      },
      {
        result: {
          outcome: "aborted",
          statusCode: null,
          statusText: null,
          headers: [],
          body: null,
          durationMs: 19,
          error: "Request was cancelled by client",
        },
        expectedBadge: "Aborted",
        expectedStatus: "Unavailable",
      },
      {
        result: {
          outcome: "network_error",
          statusCode: null,
          statusText: null,
          headers: [],
          body: null,
          durationMs: 7,
          error: "connect ECONNREFUSED",
        },
        expectedBadge: "Network Error",
        expectedStatus: "Unavailable",
      },
    ];

    const { rerender } = render(<ResponseInspector result={cases[0].result} />);

    for (const testCase of cases) {
      rerender(<ResponseInspector result={testCase.result} />);
      expect(screen.getAllByText(testCase.expectedBadge).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(testCase.expectedStatus)).toBeDefined();
      expect(
        screen.getByText(`${new Intl.NumberFormat("en-US").format(testCase.result.durationMs)} ms`),
      ).toBeDefined();

      if (testCase.result.error) {
        expect(screen.getByRole("alert").textContent).toBe(testCase.result.error);
      } else {
        expect(screen.queryByRole("alert")).toBeNull();
      }
    }
  });
});
