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
import { useParams, useRouter, useSearchParams } from "next/navigation";

import { useProjectDialogs } from "../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../components/shell/ProjectProvider";
import {
  api,
  ApiError,
  type Endpoint,
  type Project,
  type Route,
  type Scenario,
} from "../../../../../../lib/api";
import RouteDetailPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: vi.fn(),
  useRouter: vi.fn(),
  useSearchParams: vi.fn(),
}));

vi.mock("../../../../../../components/shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

vi.mock("../../../../../../components/shell/AppShell", () => ({
  useProjectDialogs: vi.fn(),
}));

vi.mock("../../../../../../lib/api", async () => {
  const actual = await vi.importActual<
    typeof import("../../../../../../lib/api")
  >("../../../../../../lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      endpoints: {
        ...actual.api.endpoints,
        get: vi.fn(),
      },
      routes: {
        ...actual.api.routes,
        get: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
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

const PROJECT: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ENDPOINT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROUTE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_PROJECT_ID = "33333333-3333-4333-8333-333333333333";

const ENDPOINT: Endpoint = {
  id: ENDPOINT_ID,
  projectId: PROJECT.id,
  name: "Checkout API",
  publicId: "ep_9xK2mP4q",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T14:30:00.000Z",
};

const ROUTE: Route = {
  id: ROUTE_ID,
  endpointId: ENDPOINT_ID,
  method: "GET",
  path: "/users",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const DEFAULT_SCENARIO: Scenario = {
  id: "sc-default",
  routeId: ROUTE_ID,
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

function mockProjectState(
  overrides: Partial<ReturnType<typeof useProjectContext>> = {},
) {
  vi.mocked(useProjectContext).mockReturnValue({
    projects: [PROJECT],
    activeProject: PROJECT,
    activeProjectId: PROJECT.id,
    setActiveProjectId: vi.fn(),
    isLoading: false,
    error: null,
    refreshProjects: vi.fn(),
    createProject: vi.fn(),
    renameProject: vi.fn(),
    deleteProject: vi.fn(),
    ...overrides,
  });
}

describe("RouteDetailPage (/endpoints/[endpointId]/routes/[routeId])", () => {
  const pushMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    mockProjectState();
    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: ROUTE_ID,
    });
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams() as unknown as ReturnType<typeof useSearchParams>,
    );
    vi.mocked(useRouter).mockReturnValue({
      push: pushMock,
      replace: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
    vi.mocked(useProjectDialogs).mockReturnValue({
      openCreateProject: vi.fn(),
      openRenameProject: vi.fn(),
      openDeleteProject: vi.fn(),
    });
    vi.mocked(api.scenarios.list).mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  it("loads the endpoint, route, and scenarios with the expected IDs and renders the workspace", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([DEFAULT_SCENARIO]);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(screen.getByText("success")).toBeDefined();
    });

    expect(api.endpoints.get).toHaveBeenCalledWith(PROJECT.id, ENDPOINT_ID, {
      signal: expect.any(AbortSignal),
    });
    expect(api.routes.get).toHaveBeenCalledWith(
      PROJECT.id,
      ENDPOINT_ID,
      ROUTE_ID,
      { signal: expect.any(AbortSignal) },
    );
    expect(api.scenarios.list).toHaveBeenCalledWith(
      PROJECT.id,
      ENDPOINT_ID,
      ROUTE_ID,
      { signal: expect.any(AbortSignal) },
    );

    expect(screen.getByRole("heading", { name: "Route Details" })).toBeDefined();
    expect(screen.getByText("Endpoint: Checkout API")).toBeDefined();
    expect(screen.getAllByText("GET").length).toBeGreaterThan(0);
    expect(screen.getAllByText("/users").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Enabled").length).toBeGreaterThan(0);

    const testerLink = screen.getByRole("link", { name: /Request Tester/i });
    expect(testerLink.getAttribute("href")).toBe(
      `/tester?endpointId=${ENDPOINT_ID}`,
    );

    const backLink = screen.getByRole("link", { name: /Back to Endpoint/i });
    expect(backLink.getAttribute("href")).toBe(`/endpoints/${ENDPOINT_ID}`);

    expect(
      screen.getByRole("heading", { name: "Scenarios" }),
    ).toBeDefined();
    expect(screen.getByText("1 / 20")).toBeDefined();
  });

  it("shows a loading state while the route request is pending", async () => {
    let resolveEndpoint!: (endpoint: Endpoint) => void;
    let resolveRoute!: (route: Route) => void;

    vi.mocked(api.endpoints.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveEndpoint = resolve;
        }),
    );
    vi.mocked(api.routes.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRoute = resolve;
        }),
    );

    render(<RouteDetailPage />);

    expect(screen.getByRole("status").textContent).toBe("Loading route...");
    expect(api.endpoints.get).toHaveBeenCalledTimes(1);
    expect(api.routes.get).not.toHaveBeenCalled();

    resolveEndpoint(ENDPOINT);
    await waitFor(() => {
      expect(api.routes.get).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("status").textContent).toBe("Loading route...");

    resolveRoute(ROUTE);
    await waitFor(() => {
      expect(screen.getAllByText("/users").length).toBeGreaterThan(0);
    });
  });

  it("shows an endpoint API error, does not fetch the route, and recovers on Retry", async () => {
    vi.mocked(api.endpoints.get)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to load endpoint",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load endpoint",
      );
    });
    expect(api.routes.get).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Scenarios" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getAllByText("/users").length).toBeGreaterThan(0);
    });
    expect(api.routes.get).toHaveBeenCalledTimes(1);
  });

  it("shows a route API error without rendering scenario data and recovers on Retry", async () => {
    vi.mocked(api.endpoints.get)
      .mockResolvedValueOnce(ENDPOINT)
      .mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to load route",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(ROUTE);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load route",
      );
    });
    expect(screen.queryByRole("heading", { name: "Scenarios" })).toBeNull();
    expect(api.scenarios.list).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Scenarios" }),
      ).toBeDefined();
    });
    expect(api.routes.get).toHaveBeenCalledTimes(2);
  });

  it("surfaces a scenario API failure from the reused scenarios section", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.list).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Failed to load scenarios",
        isNetworkError: false,
      }),
    );

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load scenarios",
      );
    });
    expect(
      screen.getByRole("heading", { name: "Scenarios" }),
    ).toBeDefined();
    expect(
      screen.queryByRole("heading", { name: "No scenarios found" }),
    ).toBeNull();
  });

  it("does not request the route when the endpoint belongs to a different project", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce({
      ...ENDPOINT,
      projectId: OTHER_PROJECT_ID,
    });
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Endpoint not found" }),
      ).toBeDefined();
    });

    expect(api.routes.get).not.toHaveBeenCalled();
    expect(api.scenarios.list).not.toHaveBeenCalled();
    expect(screen.queryByText("Endpoint: Checkout API")).toBeNull();
    expect(screen.queryByText("/users")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Edit route /users" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Delete route /users" }),
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: "Scenarios" })).toBeNull();
  });

  it("does not render a route that belongs to a different endpoint", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce({
      ...ROUTE,
      endpointId: OTHER_ENDPOINT_ID,
    });

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Route not found" }),
      ).toBeDefined();
    });

    expect(screen.queryByText("/users")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Scenarios" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Delete route /users" }),
    ).toBeNull();
    expect(api.scenarios.list).not.toHaveBeenCalled();
  });

  it("edits the route through the existing EditRouteDialog and updates the header", async () => {
    const updatedRoute: Route = { ...ROUTE, method: "PUT", path: "/v2/users" };
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.routes.update).mockResolvedValueOnce(updatedRoute);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Edit route /users" }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Edit route /users" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit Route" });

    fireEvent.click(within(dialog).getByLabelText(/HTTP Method/i));
    fireEvent.click(within(dialog).getByRole("option", { name: "PUT" }));
    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/v2/users" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save Changes" }),
    );

    await waitFor(() => {
      expect(api.routes.update).toHaveBeenCalledWith(
        PROJECT.id,
        ENDPOINT_ID,
        ROUTE_ID,
        { method: "PUT", path: "/v2/users", isEnabled: true },
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.getAllByText("/v2/users").length).toBeGreaterThan(0);
    expect(screen.getAllByText("PUT").length).toBeGreaterThan(0);
  });

  it("deletes the route through the existing DeleteRouteDialog and returns to the endpoint page", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.routes.delete).mockResolvedValueOnce(undefined);

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Delete route /users" }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Delete route /users" }),
    );
    const dialog = screen.getByRole("dialog", { name: "Delete Route?" });

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete Route" }),
    );

    await waitFor(() => {
      expect(api.routes.delete).toHaveBeenCalledWith(
        PROJECT.id,
        ENDPOINT_ID,
        ROUTE_ID,
      );
    });
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(`/endpoints/${ENDPOINT_ID}`);
    });
  });

  it("exposes Request Tester, Edit, and Delete in the mobile overflow menu while hiding desktop buttons below md", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);

    render(<RouteDetailPage />);

    const trigger = await screen.findByRole("button", {
      name: "More actions for route /users",
    });
    expect(trigger.className).toContain("md:hidden");
    expect(trigger.className).toContain("h-10");
    expect(trigger.className).toContain("w-10");

    const desktopTesterLink = screen.getByRole("link", {
      name: /Request Tester/i,
    });
    const desktopEditBtn = screen.getByRole("button", {
      name: "Edit route /users",
    });
    expect(desktopEditBtn.parentElement?.className).toBe(
      "hidden items-center gap-2 md:flex",
    );
    expect(desktopTesterLink.parentElement).toBe(desktopEditBtn.parentElement);

    fireEvent.click(trigger);
    const testerMenuItem = screen.getByRole("menuitem", {
      name: "Request Tester",
    });
    expect(testerMenuItem.getAttribute("href")).toBe(
      `/tester?endpointId=${ENDPOINT_ID}`,
    );
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeDefined();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      screen.getByRole("dialog", { name: "Delete Route?" }),
    ).toBeDefined();
  });

  it("renders the compact mobile header areas without duplicating interactive controls and preserves desktop labels", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce({
      ...ROUTE,
      isEnabled: false,
      path: "/api/v1/organizations/acme-payments/webhooks/stripe/events",
    });

    render(<RouteDetailPage />);

    await waitFor(() => {
      expect(screen.getByText("Disabled")).toBeDefined();
    });

    const header = screen.getByRole("region", { name: "Route header" });
    const backLinks = within(header).getAllByRole("link", {
      name: /Back to Endpoint/i,
    });
    const testerLinks = within(header).getAllByRole("link", {
      name: /Request Tester/i,
    });
    const headings = within(header).getAllByRole("heading", {
      name: "Route Details",
    });
    const overflowTriggers = within(header).getAllByRole("button", {
      name: "More actions for route /api/v1/organizations/acme-payments/webhooks/stripe/events",
    });

    expect(backLinks).toHaveLength(1);
    expect(testerLinks).toHaveLength(1);
    expect(headings).toHaveLength(1);
    expect(overflowTriggers).toHaveLength(1);

    // Area A: Back link + OverflowMenu share row 1 on mobile; desktop actions are hidden below md
    expect(backLinks[0]?.className).toContain("row-start-1");
    expect(backLinks[0]?.className).toContain("min-h-[40px]");
    expect(testerLinks[0]?.parentElement?.className).toContain("hidden");
    expect(testerLinks[0]?.parentElement?.className).toContain("md:flex");
    const actionsGroup = within(header).getByRole("group", {
      name: "Route actions",
    });
    expect(actionsGroup.className).toContain("row-start-1");
    expect(actionsGroup.className).toContain("col-start-2");

    // Area B: Route identity, method/path line, and status badge
    const pathEl = within(header).getByText(
      "/api/v1/organizations/acme-payments/webhooks/stripe/events",
    );
    expect(pathEl.className).toContain("break-all");
    expect(pathEl.parentElement?.className).toContain("w-full");
    expect(pathEl.parentElement?.className).toContain("md:w-auto");

    const statusBadge = within(header).getByText("Disabled");
    expect(statusBadge.className).toContain("order-2");
    expect(statusBadge.className).toContain("md:order-3");

    // Area C: Combined mobile context line vs preserved desktop context labels
    const mobileContext = within(header).getByText(
      "Payments Sandbox · Checkout API",
    );
    expect(mobileContext.className).toContain("md:hidden");
    expect(mobileContext.className).toContain("break-words");

    const desktopProjectLabel = within(header).getByText(
      "Project: Payments Sandbox",
    );
    expect(desktopProjectLabel.className).toContain("hidden");
    expect(desktopProjectLabel.className).toContain("md:block");

    const desktopEndpointLabel = within(header).getByText(
      "Endpoint: Checkout API",
    );
    expect(desktopEndpointLabel.className).toContain("hidden");
    expect(desktopEndpointLabel.className).toContain("md:block");
  });
});
