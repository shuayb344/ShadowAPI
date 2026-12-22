// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  api,
  ApiError,
  type HistoryListResponse,
  type RequestHistoryRecord,
} from "../../../lib/api";
import { RequestHistorySection } from "../RequestHistorySection";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      history: {
        ...actual.api.history,
        list: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const RECORD_ONE: RequestHistoryRecord = {
  id: "hist-1",
  projectId: PROJECT_ONE_ID,
  endpointId: ENDPOINT_ONE_ID,
  routeId: "r-1",
  scenarioId: "sc-1",
  scenarioName: "rate-limited",
  httpMethod: "GET",
  path: "/users",
  statusCode: 200,
  durationMs: 18,
  delayMs: 0,
  matched: true,
  failureType: null,
  createdAt: "2026-12-01T10:00:00.000Z",
};

const RECORD_TWO: RequestHistoryRecord = {
  id: "hist-2",
  projectId: PROJECT_ONE_ID,
  endpointId: ENDPOINT_ONE_ID,
  routeId: "r-2",
  scenarioId: "sc-2",
  scenarioName: "socket-drop",
  httpMethod: "POST",
  path: "/orders",
  statusCode: null,
  durationMs: 4,
  delayMs: 120,
  matched: false,
  failureType: "connection_reset",
  createdAt: "2026-12-01T10:05:00.000Z",
};

const PAGE_TWO_RECORD: RequestHistoryRecord = {
  id: "hist-21",
  projectId: PROJECT_ONE_ID,
  endpointId: ENDPOINT_ONE_ID,
  routeId: "r-1",
  scenarioId: null,
  scenarioName: null,
  httpMethod: "DELETE",
  path: "/users/42",
  statusCode: 504,
  durationMs: 5002,
  delayMs: 250,
  matched: true,
  failureType: "timeout",
  createdAt: "2026-12-01T09:50:00.000Z",
};

function makeResponse(
  history: RequestHistoryRecord[],
  offset = 0,
  total = history.length,
  hasMore = false,
): HistoryListResponse {
  return {
    history,
    pagination: {
      limit: 20,
      offset,
      total,
      hasMore,
    },
  };
}

describe("RequestHistorySection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows initial loading state, handles API error, and retries successfully", async () => {
    let rejectInitial!: (err: Error) => void;

    vi.mocked(api.history.list)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectInitial = reject;
          }),
      )
      .mockResolvedValueOnce(makeResponse([RECORD_ONE]));

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe(
      "Loading request history...",
    );
    expect(api.history.list).toHaveBeenCalledWith(
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    rejectInitial(
      new ApiError({
        status: 500,
        message: "Failed to load request history",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load request history",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenCalledTimes(2);
  });

  it("renders populated history metadata including null status code and failureType", async () => {
    vi.mocked(api.history.list).mockResolvedValueOnce(
      makeResponse([RECORD_ONE, RECORD_TWO], 0, 2, false),
    );

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    expect(screen.getByText("2 records")).toBeDefined();
    expect(screen.getByText("GET", { selector: "span" })).toBeDefined();
    expect(screen.getByText("HTTP 200")).toBeDefined();
    expect(screen.getByText("18 ms")).toBeDefined();
    expect(screen.getByText("(0 ms delay)")).toBeDefined();
    expect(screen.getAllByText("Failure: None").length).toBeGreaterThan(0);
    expect(screen.getByText("Matched")).toBeDefined();

    expect(
      within(screen.getByRole("table", { name: "Request history" })).getByText(
        "POST",
      ),
    ).toBeDefined();
    expect(screen.getByText("/orders")).toBeDefined();
    expect(screen.getByText("No response")).toBeDefined();
    expect(screen.getByText("4 ms")).toBeDefined();
    expect(screen.getByText("(+120 ms delay)")).toBeDefined();
    expect(screen.getByText("Unmatched")).toBeDefined();
    expect(
      screen.getAllByText("Connection Reset", { selector: "span" }).length,
    ).toBeGreaterThan(0);
  });

  it("renders empty state when endpoint has no request history", async () => {
    vi.mocked(api.history.list).mockResolvedValueOnce(
      makeResponse([], 0, 0, false),
    );

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "No request history yet" }),
      ).toBeDefined();
    });
    expect(screen.getByText("0 records")).toBeDefined();
  });

  it("paginates forward and backward with limit 20 and correct offsets", async () => {
    vi.mocked(api.history.list)
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 21, true))
      .mockResolvedValueOnce(makeResponse([PAGE_TWO_RECORD], 20, 21, false))
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 21, true));

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    const prevBtn = screen.getByRole("button", {
      name: "Previous",
    }) as HTMLButtonElement;
    const nextBtn = screen.getByRole("button", {
      name: "Next",
    }) as HTMLButtonElement;

    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);

    await waitFor(() => {
      expect(screen.getByText("/users/42")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      2,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 20 },
      { signal: expect.any(AbortSignal) },
    );
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      3,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("resets pagination to offset 0 when project or endpoint changes and suppresses stale target responses", async () => {
    let resolveStaleTarget!: (res: HistoryListResponse) => void;
    let capturedStaleSignal!: AbortSignal;

    vi.mocked(api.history.list)
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 21, true))
      .mockImplementationOnce((_p, _e, _params, options) => {
        capturedStaleSignal = options?.signal as AbortSignal;
        return new Promise((resolve) => {
          resolveStaleTarget = resolve;
        });
      })
      .mockResolvedValueOnce(
        makeResponse(
          [{ ...RECORD_TWO, id: "hist-ep2", path: "/ep2" }],
          0,
          1,
          false,
        ),
      )
      .mockResolvedValueOnce(
        makeResponse(
          [{ ...RECORD_ONE, id: "hist-p2", path: "/p2" }],
          0,
          1,
          false,
        ),
      );

    const { rerender } = render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    // Navigate to page 2 (offset 20) and leave it pending
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(capturedStaleSignal.aborted).toBe(false);

    // Switch endpoint -> aborts stale page-2 request and resets to offset 0
    rerender(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    expect(capturedStaleSignal.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByText("/ep2")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      3,
      PROJECT_ONE_ID,
      ENDPOINT_TWO_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    // Late resolution from previous target must be ignored
    resolveStaleTarget(makeResponse([PAGE_TWO_RECORD], 20, 21, false));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByText("/ep2")).toBeDefined();
    expect(screen.queryByText("/users/42")).toBeNull();

    // Switch project -> resets to offset 0
    rerender(
      <RequestHistorySection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/p2")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      4,
      PROJECT_TWO_ID,
      ENDPOINT_TWO_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("prevents concurrent or disabled pagination requests while loading and at boundaries", async () => {
    let resolvePageTwo!: (res: HistoryListResponse) => void;

    vi.mocked(api.history.list)
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 40, true))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePageTwo = resolve;
          }),
      );

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    // Clicking disabled Previous on first page triggers no extra API call
    const prevOnFirstPage = screen.getByRole("button", {
      name: "Previous",
    }) as HTMLButtonElement;
    expect(prevOnFirstPage.disabled).toBe(true);
    fireEvent.click(prevOnFirstPage);
    expect(api.history.list).toHaveBeenCalledTimes(1);

    // Start navigating to page 2 -> loading state removes pagination controls while pending
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(api.history.list).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe(
      "Loading request history...",
    );
    expect(screen.queryByRole("button", { name: "Previous" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();

    resolvePageTwo(makeResponse([PAGE_TWO_RECORD], 20, 21, false));

    await waitFor(() => {
      expect(screen.getByText("/users/42")).toBeDefined();
    });

    // Clicking disabled Next on last page triggers no extra API call
    const nextOnLastPage = screen.getByRole("button", {
      name: "Next",
    }) as HTMLButtonElement;
    expect(nextOnLastPage.disabled).toBe(true);
    fireEvent.click(nextOnLastPage);
    expect(api.history.list).toHaveBeenCalledTimes(2);
  });

  it("allows returning to an earlier page when a non-zero offset page returns empty history", async () => {
    vi.mocked(api.history.list)
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 21, true))
      .mockResolvedValueOnce(makeResponse([], 20, 15, false))
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 15, false));

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "No request history on this page" }),
      ).toBeDefined();
    });
    expect(
      screen.queryByRole("heading", { name: "No request history yet" }),
    ).toBeNull();
    expect(
      (screen.getByRole("button", { name: "First Page" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      3,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("applies method, status, and failure filters via the existing history client and resets offset", async () => {
    vi.mocked(api.history.list)
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 21, true))
      .mockResolvedValueOnce(
        makeResponse([{ ...RECORD_TWO, id: "hist-filtered" }], 0, 1, false),
      )
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 1, false));

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    // Unfiltered load keeps the exact { limit, offset } call shape.
    expect(api.history.list).toHaveBeenNthCalledWith(
      1,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );

    fireEvent.click(screen.getByLabelText(/Method/i));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));
    fireEvent.change(screen.getByLabelText(/Status code/i), {
      target: { value: "503" },
    });
    fireEvent.click(screen.getByLabelText(/Failure/i));
    fireEvent.click(screen.getByRole("option", { name: "Connection Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply Filters" }));

    await waitFor(() => {
      expect(screen.getByText("/orders")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      2,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      {
        limit: 20,
        offset: 0,
        httpMethod: "POST",
        statusCode: 503,
        failureType: "connection_reset",
      },
      { signal: expect.any(AbortSignal) },
    );

    // Clear Filters restores the unfiltered call shape.
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));

    await waitFor(() => {
      expect(api.history.list).toHaveBeenCalledTimes(3);
    });
    expect(api.history.list).toHaveBeenNthCalledWith(
      3,
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { limit: 20, offset: 0 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("rejects an out-of-range status code locally without calling the API", async () => {
    vi.mocked(api.history.list).mockResolvedValueOnce(
      makeResponse([RECORD_ONE], 0, 1, false),
    );

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });

    fireEvent.change(screen.getByLabelText(/Status code/i), {
      target: { value: "99" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply Filters" }));

    expect(
      screen.getByText("Enter a status code between 100 and 599."),
    ).toBeDefined();
    expect(api.history.list).toHaveBeenCalledTimes(1);
  });

  it("uses semantic error tokens for load failures and keeps Retry working", async () => {
    vi.mocked(api.history.list)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to load request history",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(makeResponse([RECORD_ONE], 0, 1, false));

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load request history",
      );
    });

    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("border-error-border");
    expect(alert.className).toContain("bg-error-bg");

    const retryBtn = screen.getByRole("button", { name: "Retry" });
    expect(retryBtn.className).toContain("h-9");
    expect(retryBtn.className).toContain("lg:h-8");
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText("/users")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenCalledTimes(2);
  });

  it("renders a cohesive observability workbench with Tracker, 6-column lg+ table, scenarioName, slash-wrappable paths, Failure: None, and >=36px mobile targets", async () => {
    const longPath =
      "/webhooks/stripe/very-long-unbroken-segment-for-mobile-overflow-check";
    vi.mocked(api.history.list).mockResolvedValueOnce(
      makeResponse(
        [{ ...RECORD_ONE, path: longPath, scenarioName: "Stripe Success" }],
        0,
        10,
        true,
      ),
    );

    render(
      <RequestHistorySection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(longPath)).toBeDefined();
    });

    expect(screen.getByText("Current page outcome distribution")).toBeDefined();
    expect(screen.getByText("1 record on this page")).toBeDefined();
    expect(
      screen.getByRole("list", { name: "Current page request outcomes" }),
    ).toBeDefined();

    const table = screen.getByRole("table", { name: "Request history" });
    expect(table.className).toContain("block");
    expect(table.className).toContain("lg:table");
    expect(table.parentElement?.className).not.toContain("overflow-x-auto");

    const section = table.closest("section") as HTMLElement;
    expect(section.className).toContain("border-border");
    expect(section.className).toContain("bg-surface");
    expect(section.getAttribute("aria-labelledby")).toBe(
      "request-history-heading",
    );

    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Request",
      "Status",
      "Execution",
      "Failure",
      "Timing",
      "Timestamp",
    ]);

    const bodyRow = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(bodyRow.className).toContain("grid");
    expect(bodyRow.className).toContain("lg:table-row");

    const cells = within(bodyRow).getAllByRole("cell");
    expect(cells).toHaveLength(6);

    // All key request fields and scenarioName remain visible
    expect(within(bodyRow).getByText("Matched")).toBeDefined();
    expect(within(bodyRow).getByText("Stripe Success")).toBeDefined();
    expect(within(bodyRow).getAllByText("Failure: None").length).toBeGreaterThan(0);
    expect(within(bodyRow).getByText("18 ms")).toBeDefined();
    expect(within(bodyRow).getByText("(0 ms delay)")).toBeDefined();
    expect(bodyRow.querySelector("time")?.getAttribute("dateTime")).toBe(
      RECORD_ONE.createdAt,
    );

    const pathCode = within(bodyRow).getByText(longPath);
    expect(pathCode.textContent).toBe(longPath);
    expect(pathCode.className).toContain("whitespace-normal");
    expect(pathCode.className).toContain("break-words");
    expect(pathCode.className).toContain("lg:truncate");
    expect(pathCode.className).not.toContain("break-all");
    expect(pathCode.getAttribute("title")).toBe(longPath);
    expect(pathCode.querySelectorAll("wbr").length).toBe(
      longPath.split("/").length - 1,
    );

    for (const btnName of ["Apply Filters", "Previous", "Next"]) {
      const btn = screen.getByRole("button", { name: btnName });
      expect(btn.className).toContain("h-9");
      expect(btn.className).toContain("lg:h-8");
    }
  });
});
