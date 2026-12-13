// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useParams, useRouter } from "next/navigation";

import { useProjectDialogs } from "../../../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../../../components/shell/ProjectProvider";
import {
  api,
  ApiError,
  type Endpoint,
  type Project,
  type Route,
  type Scenario,
} from "../../../../../../../../lib/api";
import EditScenarioPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: vi.fn(),
  useRouter: vi.fn(),
}));

vi.mock("../../../../../../../../components/shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

vi.mock("../../../../../../../../components/shell/AppShell", () => ({
  useProjectDialogs: vi.fn(),
}));

vi.mock("../../../../../../../../lib/api", async () => {
  const actual = await vi.importActual<
    typeof import("../../../../../../../../lib/api")
  >("../../../../../../../../lib/api");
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
      },
      scenarios: {
        ...actual.api.scenarios,
        get: vi.fn(),
        update: vi.fn(),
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

const OTHER_PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_ENDPOINT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROUTE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const OTHER_ROUTE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const SCENARIO_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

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
  method: "POST",
  path: "/orders",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const CONDITIONAL_SCENARIO: Scenario = {
  id: SCENARIO_ID,
  routeId: ROUTE_ID,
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
      scenarioId: SCENARIO_ID,
      source: "query",
      property: "role",
      operator: "equals",
      value: "admin",
      createdAt: "2026-12-01T10:05:00.000Z",
    },
    {
      id: "cond-2",
      scenarioId: SCENARIO_ID,
      source: "header",
      property: "x-debug",
      operator: "exists",
      value: null,
      createdAt: "2026-12-01T10:05:01.000Z",
    },
  ],
};

const DEFAULT_SCENARIO: Scenario = {
  ...CONDITIONAL_SCENARIO,
  name: "success",
  isDefault: true,
  priority: null,
  statusCode: 200,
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

describe("EditScenarioPage (/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId])", () => {
  const pushMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    mockProjectState();
    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: ROUTE_ID,
      scenarioId: SCENARIO_ID,
    });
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
  });

  afterEach(() => {
    cleanup();
  });

  it("rejects invalid endpoint, route, and scenario UUIDs without fetching", () => {
    vi.mocked(useParams).mockReturnValue({
      endpointId: "not-a-uuid",
      routeId: ROUTE_ID,
      scenarioId: SCENARIO_ID,
    });
    const { rerender } = render(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid endpoint ID" }),
    ).toBeDefined();
    expect(api.endpoints.get).not.toHaveBeenCalled();

    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: "bad-route-id",
      scenarioId: SCENARIO_ID,
    });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid route ID" }),
    ).toBeDefined();
    expect(api.endpoints.get).not.toHaveBeenCalled();

    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: ROUTE_ID,
      scenarioId: "bad-scenario-id",
    });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid scenario ID" }),
    ).toBeDefined();
    expect(api.endpoints.get).not.toHaveBeenCalled();
  });

  it("shows loading state while resources are being fetched", () => {
    vi.mocked(api.endpoints.get).mockImplementationOnce(
      () => new Promise(() => undefined),
    );

    render(<EditScenarioPage />);

    expect(screen.getByRole("status").textContent).toBe("Loading scenario...");
  });

  it("handles endpoint loading failure and retries successfully", async () => {
    vi.mocked(api.endpoints.get)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Endpoint service unavailable",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(CONDITIONAL_SCENARIO);

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint service unavailable",
      );
    });
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
      ).toBe("rate-limited");
    });
  });

  it("handles route loading failure and retries successfully", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValue(ENDPOINT);
    vi.mocked(api.routes.get)
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          message: "Route lookup failed",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(CONDITIONAL_SCENARIO);

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Route lookup failed",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
      ).toBe("rate-limited");
    });
  });

  it("handles scenario loading failure (404 and server retry)", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValue(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValue(ROUTE);
    vi.mocked(api.scenarios.get)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Scenario load failed",
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiError({
          status: 404,
          message: "Not found",
          isNetworkError: false,
        }),
      );

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Scenario load failed",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Scenario not found" }),
      ).toBeDefined();
    });
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
  });

  it("blocks access and avoids leaking details on endpoint ownership mismatch", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce({
      ...ENDPOINT,
      projectId: OTHER_PROJECT_ID,
      name: "Secret Foreign Endpoint",
    });

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Endpoint not found" }),
      ).toBeDefined();
    });
    expect(screen.queryByText("Secret Foreign Endpoint")).toBeNull();
    expect(api.routes.get).not.toHaveBeenCalled();
    expect(api.scenarios.get).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
  });

  it("blocks access and avoids leaking details on route ownership mismatch", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce({
      ...ROUTE,
      endpointId: OTHER_ENDPOINT_ID,
      path: "/secret-route",
    });

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Route not found" }),
      ).toBeDefined();
    });
    expect(screen.queryByText("/secret-route")).toBeNull();
    expect(api.scenarios.get).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
  });

  it("blocks access and avoids leaking details on scenario ownership mismatch", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce({
      ...CONDITIONAL_SCENARIO,
      routeId: OTHER_ROUTE_ID,
      name: "secret-scenario-name",
    });

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Scenario not found" }),
      ).toBeDefined();
    });
    expect(screen.queryByText(/secret-scenario-name/)).toBeNull();
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
  });

  it("rejects editing the default scenario and provides a link back to the route", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(DEFAULT_SCENARIO);

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: "Default scenario cannot be edited here",
        }),
      ).toBeDefined();
    });
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
    expect(
      screen.getByRole("link", { name: "Back to Route" }).getAttribute("href"),
    ).toBe(`/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}`);
  });

  it("renders breadcrumbs and initializes ConditionalScenarioForm in edit mode after ownership verification", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(CONDITIONAL_SCENARIO);

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
      ).toBe("rate-limited");
    });

    expect(
      screen.getByRole("heading", { name: "Edit scenario" }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Checkout API" }).getAttribute("href"),
    ).toBe(`/endpoints/${ENDPOINT_ID}`);
    expect(
      screen.getByRole("link", { name: "POST /orders" }).getAttribute("href"),
    ).toBe(`/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}`);

    expect(
      (screen.getByLabelText(/Priority \(1–1000\)/i) as HTMLInputElement).value,
    ).toBe("500");
    expect(
      (screen.getByLabelText(/Status Code/i) as HTMLInputElement).value,
    ).toBe("429");
    expect(
      (screen.getByLabelText(/Delay \(ms\)/i) as HTMLInputElement).value,
    ).toBe("150");
    expect(
      (screen.getByLabelText(/Failure Behavior/i) as HTMLSelectElement).value,
    ).toBe("http_error");
    expect(
      screen.getByText(
        /Existing conditions \(2\) are evaluated using strict AND semantics/i,
      ),
    ).toBeDefined();
  });

  it("navigates back to Route Detail on Cancel", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(CONDITIONAL_SCENARIO);

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(pushMock).toHaveBeenCalledWith(
      `/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}`,
    );
  });

  it("updates the scenario via ConditionalScenarioForm and navigates to Route Detail on success", async () => {
    vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT);
    vi.mocked(api.routes.get).mockResolvedValueOnce(ROUTE);
    vi.mocked(api.scenarios.get).mockResolvedValueOnce(CONDITIONAL_SCENARIO);
    vi.mocked(api.scenarios.update).mockResolvedValueOnce({
      ...CONDITIONAL_SCENARIO,
      name: "rate-limited-updated",
      priority: 750,
    });

    render(<EditScenarioPage />);

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
      ).toBe("rate-limited");
    });

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "rate-limited-updated" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "750" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenCalledWith(
        PROJECT.id,
        ENDPOINT_ID,
        ROUTE_ID,
        SCENARIO_ID,
        {
          name: "rate-limited-updated",
          priority: 750,
          statusCode: 429,
          responseBody: '{"error":"Too many requests"}',
          responseHeaders: { "retry-after": "60" },
          delayMs: 150,
          failureType: "http_error",
        },
      );
    });

    expect(pushMock).toHaveBeenCalledWith(
      `/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}`,
    );
  });
});
