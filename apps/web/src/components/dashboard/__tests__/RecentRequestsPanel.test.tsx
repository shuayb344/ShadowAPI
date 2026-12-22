// @vitest-environment happy-dom

import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import type { Endpoint, RequestHistoryRecord } from "../../../lib/api";
import {
  MAX_RECENT_REQUESTS,
  RecentRequestsPanel,
  summarizeRecentRequests,
  UNKNOWN_ENDPOINT_NAME,
} from "../RecentRequestsPanel";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";

const ENDPOINTS: Endpoint[] = [
  {
    id: "ep-1",
    projectId: PROJECT_ID,
    name: "Checkout API",
    publicId: "ep_checkout01",
    isEnabled: true,
    createdAt: "2026-12-02T00:00:00.000Z",
    updatedAt: "2026-12-02T00:00:00.000Z",
  },
  {
    id: "ep-2",
    projectId: PROJECT_ID,
    name: "Billing Webhook",
    publicId: "ep_billing01",
    isEnabled: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  },
];

function makeRecord(
  overrides: Partial<RequestHistoryRecord> & { id: string },
): RequestHistoryRecord {
  return {
    projectId: PROJECT_ID,
    endpointId: "ep-1",
    routeId: null,
    scenarioId: null,
    scenarioName: null,
    httpMethod: "GET",
    path: "/default",
    statusCode: 200,
    durationMs: 12,
    delayMs: 0,
    matched: true,
    failureType: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function renderPanel(
  overrides: Partial<ComponentProps<typeof RecentRequestsPanel>> = {},
) {
  const props = {
    projectId: PROJECT_ID,
    projectName: "Payments Sandbox",
    endpoints: ENDPOINTS,
    records: [],
    isLoading: false,
    error: null,
    onRetry: vi.fn(),
    ...overrides,
  };

  return { ...render(<RecentRequestsPanel {...props} />), props };
}

describe("RecentRequestsPanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders an accessible heading and populated rows with resolved endpoint names", () => {
    renderPanel({
      records: [
        makeRecord({
          id: "hist-1",
          endpointId: "ep-1",
          httpMethod: "GET",
          path: "/orders",
          statusCode: 200,
          durationMs: 18,
          createdAt: "2026-12-01T10:00:00.000Z",
        }),
        makeRecord({
          id: "hist-2",
          endpointId: "ep-2",
          httpMethod: "POST",
          path: "/payments",
          statusCode: 502,
          durationMs: 41,
          failureType: "http_error",
          createdAt: "2026-12-01T09:00:00.000Z",
        }),
      ],
    });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(
      within(panel).getByRole("heading", { name: "Recent Requests" }),
    ).toBeDefined();
    expect(within(panel).queryByText("04")).toBeNull();

    const table = within(panel).getByRole("table", {
      name: "Recent requests sample",
    });
    expect(table.querySelectorAll("tbody tr")).toHaveLength(2);

    expect(within(panel).getByText("Checkout API")).toBeDefined();
    expect(within(panel).getByText("Billing Webhook")).toBeDefined();
    expect(within(panel).getByText("GET")).toBeDefined();
    expect(within(panel).getByText("POST")).toBeDefined();
    expect(within(panel).getByText("/orders")).toBeDefined();
    expect(within(panel).getByText("/payments")).toBeDefined();
    expect(within(panel).getByText("HTTP 200")).toBeDefined();
    expect(within(panel).getByText("HTTP 502")).toBeDefined();
    expect(within(panel).getByText("HTTP Error")).toBeDefined();
    expect(within(panel).getByText("18 ms")).toBeDefined();
    expect(within(panel).getByText("41 ms")).toBeDefined();
    expect(within(panel).getAllByText(/UTC/)).toHaveLength(2);
  });

  it("renders records in the order it receives them, newest first", () => {
    renderPanel({
      records: [
        makeRecord({ id: "hist-3", path: "/newest" }),
        makeRecord({ id: "hist-2", path: "/middle" }),
        makeRecord({ id: "hist-1", path: "/oldest" }),
      ],
    });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    const rows = panel.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("/newest");
    expect(rows[1].textContent).toContain("/middle");
    expect(rows[2].textContent).toContain("/oldest");
  });

  it(`caps the display at ${MAX_RECENT_REQUESTS} records`, () => {
    const records = Array.from({ length: MAX_RECENT_REQUESTS + 2 }, (_, index) =>
      makeRecord({
        id: `hist-${index + 1}`,
        path: `/request-${index + 1}`,
      }),
    );

    renderPanel({ records });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(panel.querySelectorAll("tbody tr")).toHaveLength(MAX_RECENT_REQUESTS);
    expect(within(panel).queryByText(`/request-${MAX_RECENT_REQUESTS + 1}`)).toBeNull();
  });

  it("renders fallbacks for a null status code, a null failure type, and an unknown endpoint", () => {
    renderPanel({
      records: [
        makeRecord({
          id: "hist-1",
          endpointId: "ep-missing",
          statusCode: null,
          failureType: null,
        }),
      ],
    });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText(UNKNOWN_ENDPOINT_NAME)).toBeDefined();
    expect(within(panel).getByText("No response")).toBeDefined();
    expect(within(panel).getByText("Failure: None")).toBeDefined();
    expect(within(panel).getByText("—")).toBeDefined();
  });

  it("renders matched, unmatched, HTTP failure, network failure, delay, and long endpoint/path rows with mobile-accessible links", () => {
    const longEndpoint: Endpoint = {
      id: "ep-long",
      projectId: PROJECT_ID,
      name: "Very Long Enterprise Payments Webhook Receiver Endpoint",
      publicId: "ep_long01",
      isEnabled: true,
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };

    renderPanel({
      endpoints: [...ENDPOINTS, longEndpoint],
      records: [
        makeRecord({
          id: "r-matched",
          endpointId: "ep-1",
          httpMethod: "GET",
          path: "/orders",
          statusCode: 200,
          matched: true,
          scenarioName: "Happy Path",
          durationMs: 14,
          delayMs: 0,
          failureType: null,
        }),
        makeRecord({
          id: "r-unmatched",
          endpointId: "ep-2",
          httpMethod: "POST",
          path: "/unmatched",
          statusCode: 404,
          matched: false,
          scenarioName: null,
          durationMs: 9,
          delayMs: 0,
          failureType: null,
        }),
        makeRecord({
          id: "r-http-fail",
          endpointId: "ep-long",
          httpMethod: "PUT",
          path: "/v2/webhooks/stripe/subscriptions/customer_1234567890/invoices/latest",
          statusCode: 502,
          matched: true,
          scenarioName: "Upstream 502",
          durationMs: 260,
          delayMs: 250,
          failureType: "http_error",
        }),
        makeRecord({
          id: "r-net-fail",
          endpointId: "ep-1",
          httpMethod: "DELETE",
          path: "/sessions/active",
          statusCode: null,
          matched: true,
          scenarioName: null,
          durationMs: 1005,
          delayMs: 0,
          failureType: "connection_reset",
        }),
      ],
    });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    const endpointLink = within(panel).getByRole("link", {
      name: longEndpoint.name,
    });
    expect(endpointLink.className).toContain("min-h-9");
    expect(within(panel).getByText("Happy Path")).toBeDefined();
    expect(within(panel).getByText("Unmatched")).toBeDefined();
    expect(within(panel).getByText("HTTP 502")).toBeDefined();
    expect(within(panel).getByText("HTTP Error")).toBeDefined();
    expect(within(panel).getByText("+250 ms delay")).toBeDefined();
    expect(within(panel).getByText("No response")).toBeDefined();
    expect(within(panel).getByText("Connection Reset")).toBeDefined();
    expect(
      within(panel).getByText(
        "/v2/webhooks/stripe/subscriptions/customer_1234567890/invoices/latest",
      ),
    ).toBeDefined();
  });

  it("shows the loading state", () => {
    renderPanel({ isLoading: true });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByRole("status").textContent).toBe(
      "Loading recent requests...",
    );
    expect(within(panel).queryByRole("table")).toBeNull();
  });

  it("shows the error state and invokes Retry", () => {
    const onRetry = vi.fn();
    renderPanel({ error: "Request history is unavailable.", onRetry });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByRole("alert").textContent).toBe(
      "Request history is unavailable.",
    );

    fireEvent.click(within(panel).getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the empty state with a link to the tester and a View all link", () => {
    renderPanel();

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText("No recent requests yet")).toBeDefined();
    expect(
      within(panel).getByRole("link", { name: "Test Request" }).getAttribute("href"),
    ).toBe("/tester");
    expect(
      within(panel)
        .getByRole("link", { name: "View endpoints" })
        .getAttribute("href"),
    ).toBe("/endpoints");
    expect(
      within(panel).getByText(
        /Newest 6 from up to 6 recently created endpoints/,
      ),
    ).toBeDefined();
  });

  it("shows guidance instead of history when no project is selected", () => {
    renderPanel({ projectId: null, endpoints: [] });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText("No project selected")).toBeDefined();
    expect(within(panel).queryByRole("table")).toBeNull();
    expect(within(panel).queryByText("Loading recent requests...")).toBeNull();
  });

  it("shows endpoint-unavailable guidance instead of empty guidance when endpoints fail", () => {
    renderPanel({ endpointsUnavailable: true, endpoints: [] });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText("Endpoint data unavailable")).toBeDefined();
    expect(within(panel).queryByText("No endpoints yet")).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("shows endpoint guidance instead of history when the project has no endpoints", () => {
    renderPanel({ endpoints: [] });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText("No endpoints yet")).toBeDefined();
    expect(within(panel).getByText("Payments Sandbox")).toBeDefined();
    expect(within(panel).queryByRole("table")).toBeNull();
  });

  it("summarizes sampled response categories and links known endpoints to request history", () => {
    expect(summarizeRecentRequests([])).toEqual({
      total: 0,
      successCount: 0,
      redirectCount: 0,
      httpErrorCount: 0,
      networkFailureCount: 0,
      otherCount: 0,
      averageDurationMs: null,
    });

    const records = [
      makeRecord({ id: "r1", statusCode: 200, durationMs: 20 }),
      makeRecord({ id: "r2", statusCode: 302, durationMs: 40 }),
      makeRecord({ id: "r3", statusCode: 503, durationMs: 60, failureType: "http_error" }),
      makeRecord({ id: "r4", statusCode: null, durationMs: 80, failureType: "timeout" }),
      makeRecord({ id: "r5", statusCode: 102, durationMs: 100 }),
    ];

    expect(summarizeRecentRequests(records)).toEqual({
      total: 5,
      successCount: 1,
      redirectCount: 1,
      httpErrorCount: 1,
      networkFailureCount: 1,
      otherCount: 1,
      averageDurationMs: 60,
    });

    renderPanel({ records });
    const summary = screen.getByLabelText("Sampled requests summary");
    expect(
      within(summary).getByText("Outcome distribution (Sample of 5)"),
    ).toBeDefined();
    expect(within(summary).getByText("1 ok")).toBeDefined();
    expect(within(summary).getByText("1 redirect")).toBeDefined();
    expect(within(summary).getByText("1 HTTP error")).toBeDefined();
    expect(within(summary).getByText("1 network failure")).toBeDefined();
    expect(within(summary).getByText("1 other")).toBeDefined();
    expect(within(summary).getByText("avg 60 ms")).toBeDefined();
    expect(
      within(summary).getByRole("list", { name: "Sampled request activity" }),
    ).toBeDefined();

    const endpointLinks = screen.getAllByRole("link", { name: "Checkout API" });
    expect(endpointLinks[0].getAttribute("href")).toBe(
      "/endpoints/ep-1#request-history-heading",
    );
    expect(
      within(summary).getByRole("img", {
        name: "Sampled request outcomes: 1 ok, 1 redirect, 1 HTTP error, 1 network failure, 1 other",
      }),
    ).toBeDefined();
  });

  it("displays matched scenario name, unmatched state, and simulated delay separately from duration", () => {
    renderPanel({
      records: [
        makeRecord({
          id: "r-matched",
          matched: true,
          scenarioName: "Slow 200 OK",
          durationMs: 325,
          delayMs: 300,
        }),
        makeRecord({
          id: "r-unmatched",
          matched: false,
          scenarioName: null,
          statusCode: 404,
          durationMs: 8,
          delayMs: 0,
        }),
      ],
    });

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(within(panel).getByText("Matched")).toBeDefined();
    expect(within(panel).getByText("Slow 200 OK")).toBeDefined();
    expect(within(panel).getByText("325 ms")).toBeDefined();
    expect(within(panel).getByText("+300 ms delay")).toBeDefined();
    expect(within(panel).getByText("Unmatched")).toBeDefined();
    expect(within(panel).getByText("8 ms")).toBeDefined();
  });
});
