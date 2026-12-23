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

import { api, ApiError, type Route, type Scenario } from "../../../lib/api";
import { RouteScenariosSection } from "../RouteScenariosSection";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      scenarios: {
        ...actual.api.scenarios,
        list: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const ROUTE_ONE: Route = {
  id: "r-1",
  endpointId: ENDPOINT_ONE_ID,
  method: "GET",
  path: "/users",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const ROUTE_TWO: Route = {
  id: "r-2",
  endpointId: ENDPOINT_ONE_ID,
  method: "POST",
  path: "/orders",
  isEnabled: false,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

const DEFAULT_SCENARIO: Scenario = {
  id: "sc-default",
  routeId: ROUTE_ONE.id,
  name: "success",
  isDefault: true,
  priority: null,
  statusCode: 200,
  responseBody: null,
  responseHeaders: null,
  delayMs: 0,
  failureType: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  conditions: [],
};

const CONDITIONAL_SCENARIO: Scenario = {
  id: "sc-cond-1",
  routeId: ROUTE_ONE.id,
  name: "rate-limited",
  isDefault: false,
  priority: 500,
  statusCode: 429,
  responseBody: '{"error":"Too many requests"}',
  responseHeaders: { "retry-after": "60" },
  delayMs: 150,
  failureType: "http_error",
  createdAt: "2026-12-01T10:05:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  conditions: [
    {
      id: "cond-1",
      scenarioId: "sc-cond-1",
      source: "query",
      property: "role",
      operator: "equals",
      value: "admin",
      createdAt: "2026-12-01T10:05:00.000Z",
    },
    {
      id: "cond-2",
      scenarioId: "sc-cond-1",
      source: "header",
      property: "x-debug",
      operator: "exists",
      value: null,
      createdAt: "2026-12-01T10:05:01.000Z",
    },
    {
      id: "cond-3",
      scenarioId: "sc-cond-1",
      source: "body",
      property: "user.active",
      operator: "not_equals",
      value: false,
      createdAt: "2026-12-01T10:05:02.000Z",
    },
  ],
};

const ROUTE_TWO_SCENARIO: Scenario = {
  id: "sc-r2-default",
  routeId: ROUTE_TWO.id,
  name: "order-default",
  isDefault: true,
  priority: null,
  statusCode: 201,
  responseBody: null,
  responseHeaders: null,
  delayMs: 0,
  failureType: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
  conditions: [],
};

describe("RouteScenariosSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows loading state, handles error, and retries successfully", async () => {
    let rejectInitial!: (err: Error) => void;

    vi.mocked(api.scenarios.list)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectInitial = reject;
          }),
      )
      .mockResolvedValueOnce([DEFAULT_SCENARIO]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading scenarios...");
    expect(api.scenarios.list).toHaveBeenCalledWith(
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      ROUTE_ONE.id,
      { signal: expect.any(AbortSignal) },
    );

    rejectInitial(
      new ApiError({
        status: 500,
        message: "Failed to load scenarios",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load scenarios",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });
    expect(api.scenarios.list).toHaveBeenCalledTimes(2);
  });

  it("renders empty state and 0 / 20 count when route has no scenarios", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "No scenarios found" }),
      ).toBeDefined();
    });
    expect(screen.getByText("0 / 20")).toBeDefined();
  });

  it("renders default and conditional scenarios in API order with null default priority and AND condition summaries", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    expect(screen.getByText("2 / 20")).toBeDefined();
    expect(screen.queryByText("GET")).toBeNull();
    expect(screen.queryByText("/users")).toBeNull();

    expect(
      screen.getByRole("heading", { name: "Priority-Ordered Rules" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { name: "Default Fallback" }),
    ).toBeDefined();

    // Default scenario: Default badge, fallback explanation, no priority
    expect(screen.getByText("Default")).toBeDefined();
    expect(
      screen.getByText("Fallback response when no conditional scenario matches."),
    ).toBeDefined();
    expect(screen.getByText("HTTP 200")).toBeDefined();
    expect(screen.getByText("Delay: 0 ms")).toBeDefined();
    expect(screen.getByText("Failure: None")).toBeDefined();

    // Conditional scenario: Conditional badge, priority, AND semantics, condition summaries
    expect(screen.getByText("rate-limited")).toBeDefined();
    expect(screen.getByText("Conditional")).toBeDefined();
    expect(screen.getByText("Priority 500")).toBeDefined();
    expect(screen.getByText("HTTP 429")).toBeDefined();
    expect(screen.getByText("Delay: 150 ms")).toBeDefined();
    expect(screen.getByText("Failure: HTTP Error")).toBeDefined();
    expect(
      screen.getByText("Conditions (all must match — AND)"),
    ).toBeDefined();
    expect(screen.getByText('query.role = "admin"')).toBeDefined();
    expect(screen.getByText("header.x-debug exists")).toBeDefined();
    expect(screen.getByText("body.user.active != false")).toBeDefined();
  });

  it("aborts obsolete requests and suppresses stale responses across route, endpoint, and project switches", async () => {
    let resolveRouteOne!: (scenarios: Scenario[]) => void;
    let resolveRouteTwo!: (scenarios: Scenario[]) => void;
    let capturedSignalOne!: AbortSignal;
    let capturedSignalTwo!: AbortSignal;

    vi.mocked(api.scenarios.list)
      .mockImplementationOnce((_p, _e, _r, options) => {
        capturedSignalOne = options?.signal as AbortSignal;
        return new Promise((resolve) => {
          resolveRouteOne = resolve;
        });
      })
      .mockImplementationOnce((_p, _e, _r, options) => {
        capturedSignalTwo = options?.signal as AbortSignal;
        return new Promise((resolve) => {
          resolveRouteTwo = resolve;
        });
      })
      .mockResolvedValueOnce([ROUTE_TWO_SCENARIO]);

    const { rerender } = render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading scenarios...");
    expect(capturedSignalOne.aborted).toBe(false);

    // Switch route while Route 1 fetch is pending
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_TWO}
      />,
    );

    expect(capturedSignalOne.aborted).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Loading scenarios...");
    expect(screen.queryByText("success")).toBeNull();

    // Switch project/endpoint while Route 2 fetch is pending
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        route={ROUTE_TWO}
      />,
    );

    expect(capturedSignalTwo.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByText("order-default")).toBeDefined();
    });

    // Stale responses must not overwrite current target
    resolveRouteOne([DEFAULT_SCENARIO]);
    resolveRouteTwo([CONDITIONAL_SCENARIO]);
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByText("order-default")).toBeDefined();
    expect(screen.queryByText("success")).toBeNull();
    expect(screen.queryByText("rate-limited")).toBeNull();
  });

  it("aborts outstanding request and ignores late resolution on unmount", async () => {
    let resolveList!: (scenarios: Scenario[]) => void;
    let capturedSignal!: AbortSignal;

    vi.mocked(api.scenarios.list).mockImplementationOnce((_p, _e, _r, options) => {
      capturedSignal = options?.signal as AbortSignal;
      return new Promise((resolve) => {
        resolveList = resolve;
      });
    });

    const { unmount } = render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    expect(capturedSignal.aborted).toBe(false);
    unmount();
    expect(capturedSignal.aborted).toBe(true);

    resolveList([DEFAULT_SCENARIO]);
    await Promise.resolve();
    await Promise.resolve();
  });

  it("edits only the default scenario via DefaultScenarioDrawer and updates the list from the server response", async () => {
    const updatedDefault: Scenario = {
      ...DEFAULT_SCENARIO,
      statusCode: 202,
      delayMs: 50,
      failureType: null,
      responseBody: '{"accepted":true}',
    };

    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);
    vi.mocked(api.scenarios.update).mockResolvedValueOnce(updatedDefault);

    const { rerender } = render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    // Default scenario has Edit success button; conditional scenario has Edit/Delete IconButtons
    const defaultEditBtn = screen.getByRole("button", { name: "Edit success" });
    const conditionalEditBtn = screen.getByRole("button", {
      name: `Edit ${CONDITIONAL_SCENARIO.name}`,
    });
    expect(conditionalEditBtn).toBeDefined();
    expect(
      screen.getByRole("button", {
        name: `Delete ${CONDITIONAL_SCENARIO.name}`,
      }),
    ).toBeDefined();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();

    fireEvent.click(defaultEditBtn);
    const defaultDrawer = screen.getByRole("dialog");
    expect(
      within(defaultDrawer).getByRole("heading", { name: "Edit success" }),
    ).toBeDefined();

    fireEvent.change(
      within(defaultDrawer).getByLabelText(/HTTP Status Code/i),
      {
        target: { value: "202" },
      },
    );
    fireEvent.click(
      within(defaultDrawer).getByRole("button", { name: "Save Changes" }),
    );

    await waitFor(() => {
      expect(screen.getByText("HTTP 202")).toBeDefined();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // Open drawer again, then switch route -> drawer closes
    fireEvent.click(screen.getByRole("button", { name: "Edit success" }));
    expect(screen.getByRole("heading", { name: "Edit success" })).toBeDefined();

    vi.mocked(api.scenarios.list).mockResolvedValueOnce([ROUTE_TWO_SCENARIO]);
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_TWO}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Edit success" })).toBeNull();
  });

  it("creates, edits, and deletes conditional scenarios with backend-ordered reload and accurate count", async () => {
    const createdScenario: Scenario = {
      ...CONDITIONAL_SCENARIO,
      id: "sc-cond-2",
      name: "vip-users",
      priority: 900,
      statusCode: 201,
    };
    const editedScenario: Scenario = {
      ...createdScenario,
      name: "vip-users-v2",
      priority: 800,
    };

    vi.mocked(api.scenarios.list)
      .mockResolvedValueOnce([DEFAULT_SCENARIO])
      .mockResolvedValueOnce([DEFAULT_SCENARIO, createdScenario])
      .mockResolvedValueOnce([DEFAULT_SCENARIO, editedScenario]);
    vi.mocked(api.scenarios.create).mockResolvedValueOnce(createdScenario);
    vi.mocked(api.scenarios.update).mockResolvedValueOnce(editedScenario);
    vi.mocked(api.scenarios.delete).mockResolvedValueOnce(undefined);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("1 / 20")).toBeDefined();
    });

    // Default scenario never exposes Delete
    expect(screen.queryByRole("button", { name: /Delete /i })).toBeNull();

    // Create conditional scenario via ConditionalScenarioDrawer
    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const createDrawer = screen.getByRole("dialog");
    expect(
      within(createDrawer).getByRole("heading", {
        name: "Create Conditional Scenario",
      }),
    ).toBeDefined();
    expect(screen.getByText("success")).toBeDefined();
    fireEvent.change(within(createDrawer).getByLabelText(/Scenario Name/i), {
      target: { value: "vip-users" },
    });
    fireEvent.change(
      within(createDrawer).getByLabelText(/Priority \(1–1000\)/i),
      {
        target: { value: "900" },
      },
    );
    fireEvent.change(
      within(createDrawer).getByLabelText(/Condition 1 Property/i),
      {
        target: { value: "tier" },
      },
    );
    fireEvent.change(
      within(createDrawer).getByLabelText("Condition 1 Value"),
      {
        target: { value: "vip" },
      },
    );
    fireEvent.click(
      within(createDrawer).getByRole("button", { name: "Create Scenario" }),
    );

    await waitFor(() => {
      expect(screen.getByText("vip-users")).toBeDefined();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getByText("2 / 20")).toBeDefined();
    expect(api.scenarios.list).toHaveBeenCalledTimes(2);

    // Edit conditional scenario via the same ConditionalScenarioDrawer
    fireEvent.click(screen.getByRole("button", { name: "Edit vip-users" }));
    const editDrawer = screen.getByRole("dialog");
    expect(
      within(editDrawer).getByRole("heading", { name: "Edit vip-users" }),
    ).toBeDefined();
    fireEvent.change(within(editDrawer).getByLabelText(/Scenario Name/i), {
      target: { value: "vip-users-v2" },
    });
    fireEvent.change(
      within(editDrawer).getByLabelText(/Priority \(1–1000\)/i),
      {
        target: { value: "800" },
      },
    );
    fireEvent.click(
      within(editDrawer).getByRole("button", { name: "Save Changes" }),
    );

    await waitFor(() => {
      expect(screen.getByText("vip-users-v2")).toBeDefined();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // Delete conditional scenario
    fireEvent.click(
      screen.getByRole("button", { name: "Delete vip-users-v2" }),
    );
    const deleteDialog = screen.getByRole("dialog");
    expect(
      within(deleteDialog).getByRole("heading", {
        name: "Delete Conditional Scenario?",
      }),
    ).toBeDefined();
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: "Delete Scenario" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("vip-users-v2")).toBeNull();
      expect(screen.queryByRole("button", { name: /Delete /i })).toBeNull();
    });
    expect(screen.getByText("1 / 20")).toBeDefined();
  });

  it("disables Add Scenario at the 20-scenario limit and prevents opening create drawer", async () => {
    const twentyScenarios: Scenario[] = [
      DEFAULT_SCENARIO,
      ...Array.from({ length: 19 }, (_, idx) => ({
        ...CONDITIONAL_SCENARIO,
        id: `sc-cond-${idx + 1}`,
        name: `cond-${idx + 1}`,
        priority: 900 - idx,
      })),
    ];

    vi.mocked(api.scenarios.list).mockResolvedValueOnce(twentyScenarios);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("20 / 20")).toBeDefined();
    });

    const addBtn = screen.getByRole("button", {
      name: "Add Scenario",
    }) as HTMLButtonElement;
    expect(addBtn.disabled).toBe(true);
    expect(
      screen.getByText("Maximum of 20 scenarios per route reached"),
    ).toBeDefined();

    fireEvent.click(addBtn);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.scenarios.create).not.toHaveBeenCalled();
  });

  it("disables Add Scenario during loading and error states, and re-enables after retry", async () => {
    let rejectLoad!: (err: Error) => void;
    vi.mocked(api.scenarios.list)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectLoad = reject;
          }),
      )
      .mockResolvedValueOnce([DEFAULT_SCENARIO]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    const addBtnDuringLoad = screen.getByRole("button", {
      name: "Add Scenario",
    }) as HTMLButtonElement;
    expect(addBtnDuringLoad.disabled).toBe(true);

    rejectLoad(
      new ApiError({
        status: 500,
        message: "Load failed",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Load failed");
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Add Scenario",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });
    expect(
      (
        screen.getByRole("button", {
          name: "Add Scenario",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("keeps scenario visible and count unchanged on failed deletion, then removes on retry", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);
    vi.mocked(api.scenarios.delete)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Cannot delete right now",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(undefined);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });
    expect(screen.getByText("2 / 20")).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", {
        name: `Delete ${CONDITIONAL_SCENARIO.name}`,
      }),
    );
    const deleteDialog = screen.getByRole("dialog");
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: "Delete Scenario" }),
    );

    await waitFor(() => {
      expect(within(deleteDialog).getByRole("alert").textContent).toBe(
        "Cannot delete right now",
      );
    });
    // Visible in both the scenario list and the still-open delete dialog
    expect(screen.getAllByText("rate-limited").length).toBe(2);
    expect(screen.getByText("2 / 20")).toBeDefined();

    // Retry succeeds
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: "Delete Scenario" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("rate-limited")).toBeNull();
    });
    expect(screen.getByText("1 / 20")).toBeDefined();
    expect(api.scenarios.delete).toHaveBeenCalledTimes(2);
  });

  it("surfaces error and recovers via Retry when post-mutation scenario reload fails", async () => {
    const createdScenario: Scenario = {
      ...CONDITIONAL_SCENARIO,
      id: "sc-cond-new",
      name: "post-reload-check",
      priority: 700,
    };

    vi.mocked(api.scenarios.list)
      .mockResolvedValueOnce([DEFAULT_SCENARIO])
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          message: "Reload temporarily unavailable",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce([DEFAULT_SCENARIO, createdScenario]);
    vi.mocked(api.scenarios.create).mockResolvedValueOnce(createdScenario);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const createDrawer = screen.getByRole("dialog");
    fireEvent.change(within(createDrawer).getByLabelText(/Scenario Name/i), {
      target: { value: "post-reload-check" },
    });
    fireEvent.change(
      within(createDrawer).getByLabelText(/Condition 1 Property/i),
      {
        target: { value: "role" },
      },
    );
    fireEvent.click(
      within(createDrawer).getByRole("button", { name: "Create Scenario" }),
    );

    // Create succeeded (drawer closed), but reload failed
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Reload temporarily unavailable",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(api.scenarios.create).toHaveBeenCalledTimes(1);

    // Retry reloads without re-creating
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByText("post-reload-check")).toBeDefined();
    });
    expect(screen.getByText("2 / 20")).toBeDefined();
    expect(api.scenarios.create).toHaveBeenCalledTimes(1);
  });

  it("closes create, edit, and delete child dialogs when route, endpoint, or project changes", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValue([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    const { rerender } = render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });

    // 1. Open Create drawer, then switch routeId -> drawer closes
    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    expect(
      screen.getByRole("heading", { name: "Create Conditional Scenario" }),
    ).toBeDefined();
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_TWO}
      />,
    );
    expect(
      screen.queryByRole("heading", { name: "Create Conditional Scenario" }),
    ).toBeNull();

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });

    // 2. Open Delete dialog, then switch endpointId -> dialog closes
    fireEvent.click(
      screen.getByRole("button", {
        name: `Delete ${CONDITIONAL_SCENARIO.name}`,
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Delete Conditional Scenario?" }),
    ).toBeDefined();
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
        route={ROUTE_TWO}
      />,
    );
    expect(
      screen.queryByRole("heading", { name: "Delete Conditional Scenario?" }),
    ).toBeNull();

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });

    // 3. Open Delete dialog, then switch projectId -> dialog closes
    fireEvent.click(
      screen.getByRole("button", {
        name: `Delete ${CONDITIONAL_SCENARIO.name}`,
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Delete Conditional Scenario?" }),
    ).toBeDefined();
    rerender(
      <RouteScenariosSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        route={ROUTE_TWO}
      />,
    );
    expect(
      screen.queryByRole("heading", { name: "Delete Conditional Scenario?" }),
    ).toBeNull();
  });

  it("provides mobile button spacing, single-line labels, and desktop sizing parity for scenario actions", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });

    const addScenarioBtn = screen.getByRole("button", { name: "Add Scenario" });
    expect(addScenarioBtn.className).toContain("h-10");
    expect(addScenarioBtn.className).toContain("px-4");
    expect(addScenarioBtn.className).toContain("whitespace-nowrap");
    expect(addScenarioBtn.className).toContain("lg:h-8");
    expect(addScenarioBtn.className).toContain("lg:px-3");

    const defaultEditBtn = screen.getByRole("button", { name: "Edit success" });
    expect(defaultEditBtn.className).toContain("h-9");
    expect(defaultEditBtn.className).toContain("lg:h-8");

    const condEditBtn = screen.getByRole("button", {
      name: `Edit ${CONDITIONAL_SCENARIO.name}`,
    });
    expect(condEditBtn.className).toContain("h-9");
    expect(condEditBtn.className).toContain("w-9");
    expect(condEditBtn.className).toContain("lg:h-8");
    expect(condEditBtn.className).toContain("lg:w-8");

    const deleteBtn = screen.getByRole("button", {
      name: `Delete ${CONDITIONAL_SCENARIO.name}`,
    });
    expect(deleteBtn.className).toContain("h-9");
    expect(deleteBtn.className).toContain("w-9");
    expect(deleteBtn.className).toContain("lg:h-8");
    expect(deleteBtn.className).toContain("lg:w-8");
  });

  it("opens ConditionalScenarioDrawer on Add Scenario, prompts on dirty close, and resets on discard", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("rate-limited")).toBeDefined();
    });

    expect(screen.queryByRole("dialog")).toBeNull();

    // Open drawer
    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const drawer = screen.getByRole("dialog");
    expect(
      within(drawer).getByRole("heading", {
        name: "Create Conditional Scenario",
      }),
    ).toBeDefined();

    // Clean close without prompt
    fireEvent.click(within(drawer).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen and dirty the form
    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const dirtyDrawer = screen.getByRole("dialog");
    fireEvent.change(within(dirtyDrawer).getByLabelText(/Scenario Name/i), {
      target: { value: "temporary-draft" },
    });

    // Attempting to close triggers discard confirmation
    fireEvent.click(within(dirtyDrawer).getByRole("button", { name: "Cancel" }));
    expect(within(dirtyDrawer).getByText("Unsaved changes")).toBeDefined();
    expect(screen.getByRole("dialog")).toBeDefined();

    // Confirm discard closes drawer and resets form
    fireEvent.click(
      within(dirtyDrawer).getByRole("button", { name: "Discard Changes" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen and verify form was reset
    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const reopenedDrawer = screen.getByRole("dialog");
    expect(
      (
        within(reopenedDrawer).getByLabelText(
          /Scenario Name/i,
        ) as HTMLInputElement
      ).value,
    ).toBe("");
    expect(
      (
        within(reopenedDrawer).getByLabelText(
          /Priority \(1–1000\)/i,
        ) as HTMLInputElement
      ).value,
    ).toBe("100");
  });

  it("shows API failure in drawer, preserves entered values, and prevents duplicate create submissions", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([DEFAULT_SCENARIO]);

    let rejectFirst!: (err: Error) => void;
    vi.mocked(api.scenarios.create).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectFirst = reject;
        }),
    );

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const drawer = screen.getByRole("dialog");

    fireEvent.change(within(drawer).getByLabelText(/Scenario Name/i), {
      target: { value: "retry-safe" },
    });
    fireEvent.change(within(drawer).getByLabelText(/Condition 1 Property/i), {
      target: { value: "role" },
    });
    fireEvent.change(within(drawer).getByLabelText("Condition 1 Value"), {
      target: { value: "admin" },
    });

    const submitBtn = within(drawer).getByRole("button", {
      name: "Create Scenario",
    });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    expect(api.scenarios.create).toHaveBeenCalledTimes(1);

    rejectFirst(
      new ApiError({
        status: 409,
        message: "Scenario name already exists",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(within(drawer).getByRole("alert").textContent).toBe(
        "Scenario name already exists",
      );
    });
    expect(
      (
        within(drawer).getByLabelText(/Scenario Name/i) as HTMLInputElement
      ).value,
    ).toBe("retry-safe");
    expect(
      (
        within(drawer).getByLabelText(
          /Condition 1 Property/i,
        ) as HTMLInputElement
      ).value,
    ).toBe("role");
  });

  it("supports adding/removing multiple conditions and enforces the 20-condition limit in the drawer", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([DEFAULT_SCENARIO]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Scenario" }));
    const drawer = screen.getByRole("dialog");

    const addConditionBtn = within(drawer).getByRole("button", {
      name: "Add Condition",
    }) as HTMLButtonElement;

    fireEvent.click(addConditionBtn);
    expect(within(drawer).getByText("2 of 20 conditions")).toBeDefined();
    expect(
      within(drawer).getByLabelText(/Condition 2 Property/i),
    ).toBeDefined();

    fireEvent.click(
      within(drawer).getByRole("button", { name: "Remove Condition 1" }),
    );
    expect(within(drawer).getByText("1 of 20 conditions")).toBeDefined();

    for (let i = 1; i < 20; i += 1) {
      fireEvent.click(addConditionBtn);
    }

    expect(within(drawer).getByText("20 of 20 conditions")).toBeDefined();
    expect(addConditionBtn.disabled).toBe(true);
  });

  it("orders Priority-Ordered Rules before Default Fallback, collapses >4 conditions, and handles deep links", async () => {
    const lowPriority: Scenario = {
      ...CONDITIONAL_SCENARIO,
      id: "sc-low",
      name: "low-priority",
      priority: 100,
      conditions: Array.from({ length: 6 }, (_, i) => ({
        id: `c-${i}`,
        scenarioId: "sc-low",
        source: "query" as const,
        property: `p${i + 1}`,
        operator: "equals" as const,
        value: `v${i + 1}`,
        createdAt: "2026-12-01T10:05:00.000Z",
      })),
    };
    const highPriority: Scenario = {
      ...CONDITIONAL_SCENARIO,
      id: "sc-high",
      name: "high-priority",
      priority: 900,
    };

    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      lowPriority,
      highPriority,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
        initialEditScenarioId={highPriority.id}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeDefined();
    });
    expect(
      within(screen.getByRole("dialog")).getByRole("heading", {
        name: "Edit high-priority",
      }),
    ).toBeDefined();

    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Cancel",
      }),
    );

    const rulesList = screen.getByRole("list", {
      name: "Priority-Ordered Rules",
    });
    const fallbackList = screen.getByRole("list", {
      name: "Default Fallback",
    });
    expect(
      rulesList.compareDocumentPosition(fallbackList) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // High priority (900) renders before low priority (100)
    const highNode = within(rulesList).getByText("high-priority");
    const lowNode = within(rulesList).getByText("low-priority");
    expect(
      highNode.compareDocumentPosition(lowNode) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // >4 conditions collapsed by default with Show more/less toggle
    expect(screen.queryByText('query.p5 = "v5"')).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Show 2 more conditions" }),
    );
    expect(screen.getByText('query.p5 = "v5"')).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Show fewer conditions" }),
    );
    expect(screen.queryByText('query.p5 = "v5"')).toBeNull();
  });

  it("uses square panel surfaces, bg-surface-inset condition chips, and Alert for errors", async () => {
    vi.mocked(api.scenarios.list)
      .mockRejectedValueOnce(new Error("Scenarios load failed"))
      .mockResolvedValueOnce([DEFAULT_SCENARIO, CONDITIONAL_SCENARIO]);

    const { rerender } = render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    const heading = screen.getByRole("heading", { name: "Scenarios" });
    expect(heading.className).toContain("type-section-title");
    expect(heading.closest("section")?.className).not.toContain("clip-angular");

    const errorAlert = await screen.findByRole("alert");
    expect(errorAlert.className).toContain("border-error-border");
    expect(errorAlert.className).toContain("bg-error-bg");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText(CONDITIONAL_SCENARIO.name)).toBeDefined();
    });

    const conditionChip = screen.getByText('query.role = "admin"');
    expect(conditionChip.className).toContain("bg-surface-inset");
    expect(conditionChip.className).not.toContain("break-all");

    rerender(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );
  });

  it("keeps mobile touch targets, wraps long scenario names safely, and visually separates Default Fallback", async () => {
    const longScenario: Scenario = {
      ...CONDITIONAL_SCENARIO,
      name: "very_long_unbroken_scenario_identifier_for_mobile_wrapping",
    };
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      longScenario,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    const nameEl = await screen.findByText(longScenario.name);
    expect(nameEl.className).toContain("break-words");
    expect(nameEl.className).toContain("[overflow-wrap:anywhere]");

    const editConditional = screen.getByRole("button", {
      name: `Edit ${longScenario.name}`,
    });
    expect(editConditional.className).toContain("h-10");
    expect(editConditional.className).toContain("w-10");
    expect(editConditional.className).toContain("lg:h-8");
    expect(editConditional.className).toContain("lg:w-8");

    const editDefault = screen.getByRole("button", {
      name: `Edit ${DEFAULT_SCENARIO.name}`,
    });
    expect(editDefault.className).toContain("h-10");
    expect(editDefault.className).toContain("lg:h-8");

    const defaultList = screen.getByRole("list", { name: "Default Fallback" });
    expect(defaultList.className).toContain("bg-surface-elevated/40");
    expect(defaultList.className).toContain("border");

    const conditionalItem = nameEl.closest("li");
    expect(conditionalItem?.className).not.toContain("hover:bg-surface-hover");

    const defaultItem = screen.getByText(DEFAULT_SCENARIO.name).closest("li");
    expect(defaultItem?.className).not.toContain("hover:bg-surface-hover");
  });

  it("exposes edit and delete actions for conditional scenarios in the mobile overflow menu", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    const trigger = await screen.findByRole("button", {
      name: `More actions for ${CONDITIONAL_SCENARIO.name}`,
    });
    expect(trigger.className).toContain("md:hidden");
    expect(trigger.className).toContain("h-10");
    expect(trigger.className).toContain("w-10");

    const desktopEditBtn = screen.getByRole("button", {
      name: `Edit ${CONDITIONAL_SCENARIO.name}`,
    });
    const desktopWrapper = desktopEditBtn.parentElement?.parentElement;
    expect(desktopWrapper?.className).toBe("hidden md:inline-flex");

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      screen.getByRole("heading", { name: "Delete Conditional Scenario?" }),
    ).toBeDefined();
  });

  it("exposes Edit for the default fallback scenario in the mobile overflow menu while hiding the desktop button below md", async () => {
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([
      DEFAULT_SCENARIO,
      CONDITIONAL_SCENARIO,
    ]);

    render(
      <RouteScenariosSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        route={ROUTE_ONE}
      />,
    );

    const trigger = await screen.findByRole("button", {
      name: `More actions for ${DEFAULT_SCENARIO.name}`,
    });
    expect(trigger.className).toContain("md:hidden");
    expect(trigger.className).toContain("h-10");
    expect(trigger.className).toContain("w-10");

    const desktopEditBtn = screen.getByRole("button", {
      name: `Edit ${DEFAULT_SCENARIO.name}`,
    });
    expect(desktopEditBtn.parentElement?.className).toBe("hidden md:inline-flex");

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(
      screen.getByRole("heading", { name: `Edit ${DEFAULT_SCENARIO.name}` }),
    ).toBeDefined();
  });
});
