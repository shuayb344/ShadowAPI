// @vitest-environment happy-dom

import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { useProjectDialogs } from "../../../components/shell/AppShell";
import {
  formatUpdatedDateUtc,
  RecentProjectsPanel,
  selectRecentProjects,
} from "../../../components/dashboard/RecentProjectsPanel";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import {
  api,
  ApiError,
  type Endpoint,
  type HistoryListResponse,
  type Project,
  type ProjectUsage,
  type RequestHistoryRecord,
} from "../../../lib/api";
import { useSession } from "../../../lib/auth-client";
import DashboardPage from "./page";

vi.mock("../../../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

vi.mock("../../../components/shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

vi.mock("../../../components/shell/AppShell", () => ({
  useProjectDialogs: vi.fn(),
}));

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      projects: {
        ...actual.api.projects,
        list: vi.fn(),
        usage: vi.fn(),
      },
      endpoints: {
        ...actual.api.endpoints,
        list: vi.fn(),
        create: vi.fn(),
      },
      history: {
        ...actual.api.history,
        list: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE: Project = {
  id: "proj-1",
  name: "Payments Sandbox",
  ownerId: "user_456",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO: Project = {
  id: "proj-2",
  name: "Orders Sandbox",
  ownerId: "user_456",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const USAGE_ONE: ProjectUsage = {
  projectId: PROJECT_ONE.id,
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2027-01-01T00:00:00.000Z",
  requestCount: 3420,
  quotaLimit: 10000,
  remainingRequests: 6580,
  percentUsed: 34.2,
};

const USAGE_TWO: ProjectUsage = {
  projectId: PROJECT_TWO.id,
  periodStart: "2026-12-01T00:00:00.000Z",
  periodEnd: "2027-02-01T00:00:00.000Z",
  requestCount: 1200,
  quotaLimit: 10000,
  remainingRequests: 8800,
  percentUsed: 12,
};

const ENDPOINT_ONE: Endpoint = {
  id: "ep-1",
  projectId: PROJECT_ONE.id,
  name: "Checkout API",
  publicId: "ep_9xK2mP4q",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const ENDPOINT_TWO: Endpoint = {
  id: "ep-2",
  projectId: PROJECT_ONE.id,
  name: "Billing Webhook",
  publicId: "ep_4vN8wR1t",
  isEnabled: true,
  createdAt: "2026-12-02T12:00:00.000Z",
  updatedAt: "2026-12-02T12:00:00.000Z",
};

const ENDPOINT_THREE: Endpoint = {
  id: "ep-3",
  projectId: PROJECT_ONE.id,
  name: "Legacy Billing",
  publicId: "ep_7mQ3zL9k",
  isEnabled: false,
  createdAt: "2026-12-03T15:00:00.000Z",
  updatedAt: "2026-12-03T15:00:00.000Z",
};

const PROJECT_TWO_ENDPOINT: Endpoint = {
  id: "ep-4",
  projectId: PROJECT_TWO.id,
  name: "Orders Stream",
  publicId: "ep_2pW5xY8n",
  isEnabled: true,
  createdAt: "2026-12-04T08:00:00.000Z",
  updatedAt: "2026-12-04T08:00:00.000Z",
};

function makeHistoryRecord(
  overrides: Partial<RequestHistoryRecord> & { id: string },
): RequestHistoryRecord {
  return {
    projectId: PROJECT_ONE.id,
    endpointId: ENDPOINT_ONE.id,
    routeId: null,
    scenarioId: null,
    scenarioName: null,
    httpMethod: "GET",
    path: "/orders",
    statusCode: 200,
    durationMs: 12,
    delayMs: 0,
    matched: true,
    failureType: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHistoryResponse(
  history: RequestHistoryRecord[],
  limit = 5,
): HistoryListResponse {
  return {
    history,
    pagination: {
      limit,
      offset: 0,
      total: history.length,
      hasMore: false,
    },
  };
}

function mockProjectState(
  overrides: Partial<ReturnType<typeof useProjectContext>> = {},
) {
  vi.mocked(useProjectContext).mockReturnValue({
    projects: [PROJECT_ONE, PROJECT_TWO],
    activeProject: PROJECT_ONE,
    activeProjectId: PROJECT_ONE.id,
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

describe("DashboardPage", () => {
  const openCreateProjectMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.history.list).mockResolvedValue(makeHistoryResponse([]));
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
          expiresAt: new Date(Date.now() + 3600000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });
    vi.mocked(useProjectDialogs).mockReturnValue({
      openCreateProject: openCreateProjectMock,
      openRenameProject: vi.fn(),
      openDeleteProject: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders dashboard heading, Overview Statistics usage quota, and endpoint counts for the active project", async () => {
    mockProjectState();
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENDPOINT_ONE,
      ENDPOINT_TWO,
      ENDPOINT_THREE,
    ]);

    render(<DashboardPage />);

    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeDefined();
    expect(screen.getByText("Jane Doe")).toBeDefined();
    expect(
      screen.getByRole("heading", { name: "Overview Statistics" }),
    ).toBeDefined();
    const overviewSection = screen.getByRole("region", {
      name: "Overview Statistics",
    });
    expect(overviewSection.querySelectorAll("article")).toHaveLength(3);
    expect(within(overviewSection).queryByLabelText("Quick Actions")).toBeNull();
    expect(
      within(overviewSection).getAllByText("Payments Sandbox").length,
    ).toBeGreaterThanOrEqual(1);
    const projectsCard = within(overviewSection).getByRole("article", {
      name: "Projects",
    });
    expect(projectsCard.textContent).toContain("2");
    expect(projectsCard.textContent).toContain("projects in your account");
    expect(projectsCard.textContent).toContain("Account-wide");
    expect(api.projects.list).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(screen.getByText("3,420")).toBeDefined();
      expect(screen.getByText("2 enabled")).toBeDefined();
    });

    expect(screen.getByText("/ 10,000")).toBeDefined();
    expect(screen.getByText("6,580 remaining (34.2%)")).toBeDefined();
    expect(screen.getByText("Resets Jan 1, 2027 UTC")).toBeDefined();

    const progressbar = screen.getByRole("progressbar", {
      name: "Monthly quota usage",
    });
    expect(progressbar.getAttribute("aria-valuenow")).toBe("34.2");
    expect(progressbar.textContent).toContain("34.2%");
    expect(progressbar.querySelectorAll("circle")).toHaveLength(2);

    expect(screen.getByText("3")).toBeDefined();
    expect(screen.getByText("endpoints in this project")).toBeDefined();
    expect(screen.getByText("1 disabled")).toBeDefined();
  });

  it("displays project loading state without flashing EmptyProjectsState or calling stats APIs", () => {
    mockProjectState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      isLoading: true,
    });

    render(<DashboardPage />);

    expect(screen.getByRole("status").textContent).toBe("Loading projects...");
    expect(
      screen.queryByRole("heading", { name: "Create your first project" }),
    ).toBeNull();
    expect(api.projects.usage).not.toHaveBeenCalled();
    expect(api.endpoints.list).not.toHaveBeenCalled();
  });

  it("displays project error alert and invokes refreshProjects when Retry is clicked", () => {
    const refreshProjectsMock = vi.fn();
    mockProjectState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      isLoading: false,
      error: "Failed to load projects",
      refreshProjects: refreshProjectsMock,
    });

    render(<DashboardPage />);

    expect(screen.getByRole("alert").textContent).toBe(
      "Failed to load projects",
    );
    expect(
      screen.queryByRole("heading", { name: "Create your first project" }),
    ).toBeNull();

    const retryButton = screen.getByRole("button", { name: "Retry" });
    expect(retryButton.className).toContain("h-9");
    expect(retryButton.className).toContain("sm:h-8");
    fireEvent.click(retryButton);
    expect(refreshProjectsMock).toHaveBeenCalledTimes(1);
    expect(api.projects.usage).not.toHaveBeenCalled();
    expect(api.endpoints.list).not.toHaveBeenCalled();
  });

  it("renders EmptyProjectsState when user has no projects and opens shared create dialog on CTA click", () => {
    mockProjectState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
    });

    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "Create your first project" }),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
    expect(openCreateProjectMock).toHaveBeenCalledTimes(1);
    expect(api.projects.usage).not.toHaveBeenCalled();
    expect(api.endpoints.list).not.toHaveBeenCalled();
  });

  it("shows independent loading states when usage and endpoint requests resolve at different times", async () => {
    let resolveUsage!: (usage: ProjectUsage) => void;
    let resolveEndpoints!: (endpoints: Endpoint[]) => void;

    vi.mocked(api.projects.usage).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUsage = resolve;
        }),
    );
    vi.mocked(api.endpoints.list).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveEndpoints = resolve;
        }),
    );

    mockProjectState();
    render(<DashboardPage />);

    expect(screen.getByText("Loading monthly usage...")).toBeDefined();
    expect(screen.getByText("Loading endpoints...")).toBeDefined();

    resolveEndpoints([ENDPOINT_ONE]);
    await waitFor(() => {
      expect(screen.getByText("1 enabled")).toBeDefined();
    });
    expect(screen.getByText("endpoint in this project")).toBeDefined();
    expect(screen.getByText("0 disabled")).toBeDefined();
    expect(screen.getByText("Loading monthly usage...")).toBeDefined();

    resolveUsage(USAGE_ONE);
    await waitFor(() => {
      expect(screen.getByText("3,420")).toBeDefined();
    });
  });

  it("handles usage and endpoint API errors independently and retries only the failed card", async () => {
    mockProjectState();
    vi.mocked(api.projects.usage)
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          message: "Usage service unavailable",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to fetch endpoints",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce([ENDPOINT_ONE, ENDPOINT_THREE]);

    render(<DashboardPage />);

    const overviewSection = screen.getByRole("region", {
      name: "Overview Statistics",
    });
    const endpointsSummarySection = screen.getByRole("region", {
      name: "Endpoints",
    });

    await waitFor(() => {
      expect(
        within(overviewSection).getByText("Usage service unavailable"),
      ).toBeDefined();
      expect(
        within(overviewSection).getByText("Failed to fetch endpoints"),
      ).toBeDefined();
      expect(
        within(endpointsSummarySection).getByText("Failed to fetch endpoints"),
      ).toBeDefined();
    });

    const overviewRetries = within(overviewSection).getAllByRole("button", {
      name: "Retry",
    });
    expect(overviewRetries).toHaveLength(2);

    // Retry Monthly Usage only
    fireEvent.click(overviewRetries[0]);
    await waitFor(() => {
      expect(within(overviewSection).getByText("3,420")).toBeDefined();
    });
    expect(api.projects.usage).toHaveBeenCalledTimes(2);
    expect(api.endpoints.list).toHaveBeenCalledTimes(1);
    expect(
      within(overviewSection).getByText("Failed to fetch endpoints"),
    ).toBeDefined();

    // Retry Endpoints from Endpoints Summary panel and confirm both recover
    fireEvent.click(
      within(endpointsSummarySection).getByRole("button", { name: "Retry" }),
    );
    await waitFor(() => {
      expect(within(overviewSection).getByText("1 enabled")).toBeDefined();
    });
    expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    expect(api.projects.usage).toHaveBeenCalledTimes(2);
    expect(within(overviewSection).getByText("1 disabled")).toBeDefined();
    expect(
      within(endpointsSummarySection).getByText("Checkout API"),
    ).toBeDefined();
  });

  it("wires Quick Actions for Create Project, Create Endpoint dialog, and Test Request link to /tester", async () => {
    mockProjectState();
    const createdEndpoint: Endpoint = {
      id: "ep-new",
      projectId: PROJECT_ONE.id,
      name: "Orders Webhook",
      publicId: "ep_new12345",
      isEnabled: true,
      createdAt: "2026-12-07T00:00:00.000Z",
      updatedAt: "2026-12-07T00:00:00.000Z",
    };

    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_ONE])
      .mockResolvedValueOnce([ENDPOINT_ONE, createdEndpoint]);
    vi.mocked(api.endpoints.create).mockResolvedValueOnce(createdEndpoint);

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("1 enabled")).toBeDefined();
    });

    // Hero contains Quick Actions group (outside Overview Statistics)
    const overviewSection = screen.getByRole("region", {
      name: "Overview Statistics",
    });
    const heroQuickActions = screen.getByRole("group", {
      name: "Quick Actions",
    });
    expect(
      within(overviewSection).queryByRole("button", { name: "Create Project" }),
    ).toBeNull();
    const createProjectBtn = within(heroQuickActions).getByRole("button", {
      name: "Create Project",
    });
    expect(createProjectBtn).toBeDefined();
    expect(createProjectBtn.className).toContain("h-9");
    expect(createProjectBtn.className).toContain("sm:h-8");
    expect(
      within(heroQuickActions).getByRole("button", { name: "Create Endpoint" }),
    ).toBeDefined();

    // Test Request navigates to /tester without Coming soon indication
    const testRequestLink = within(heroQuickActions).getByRole("link", {
      name: "Test Request",
    });
    expect(testRequestLink.getAttribute("href")).toBe("/tester");
    expect(testRequestLink.className).not.toContain("hover:border-primary/70");
    expect(screen.queryByText("Coming soon")).toBeNull();

    // Create Project opens shared project dialog
    fireEvent.click(
      within(heroQuickActions).getByRole("button", { name: "Create Project" }),
    );
    expect(openCreateProjectMock).toHaveBeenCalledTimes(1);

    // Create Endpoint opens dialog, creates endpoint, and refreshes endpoint stats
    fireEvent.click(
      within(heroQuickActions).getByRole("button", { name: "Create Endpoint" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Create Endpoint" }),
    ).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
      target: { value: "Orders Webhook" },
    });
    const submitButtons = screen.getAllByRole("button", {
      name: "Create Endpoint",
    });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(api.endpoints.create).toHaveBeenCalledWith(PROJECT_ONE.id, {
        name: "Orders Webhook",
      });
      expect(screen.getByText("2 enabled")).toBeDefined();
    });
    expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    expect(api.projects.usage).toHaveBeenCalledTimes(1);
  });

  it("aborts in-flight requests on project switch, prevents stale responses/errors, and closes open Create Endpoint dialog", async () => {
    let resolveProjectOneUsage!: (usage: ProjectUsage) => void;
    let rejectProjectOneEndpoints!: (err: unknown) => void;
    const capturedSignals: { usage: AbortSignal[]; endpoints: AbortSignal[] } = {
      usage: [],
      endpoints: [],
    };

    vi.mocked(api.projects.usage)
      .mockImplementationOnce((_projectId, options) => {
        if (options?.signal) {
          capturedSignals.usage.push(options.signal);
        }
        return new Promise((resolve) => {
          resolveProjectOneUsage = resolve;
        });
      })
      .mockImplementationOnce((_projectId, options) => {
        if (options?.signal) {
          capturedSignals.usage.push(options.signal);
        }
        return Promise.resolve(USAGE_TWO);
      });

    vi.mocked(api.endpoints.list)
      .mockImplementationOnce((_projectId, options) => {
        if (options?.signal) {
          capturedSignals.endpoints.push(options.signal);
        }
        return new Promise((_resolve, reject) => {
          rejectProjectOneEndpoints = reject;
        });
      })
      .mockImplementationOnce((_projectId, options) => {
        if (options?.signal) {
          capturedSignals.endpoints.push(options.signal);
        }
        return Promise.resolve([PROJECT_TWO_ENDPOINT]);
      });

    mockProjectState({
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    const { rerender } = render(<DashboardPage />);

    // Open Create Endpoint dialog while Project 1 requests are pending
    fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
    expect(
      screen.getByRole("dialog", { name: "Create Endpoint" }),
    ).toBeDefined();

    // Switch to Project 2
    mockProjectState({
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<DashboardPage />);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(capturedSignals.usage[0]?.aborted).toBe(true);
    expect(capturedSignals.endpoints[0]?.aborted).toBe(true);

    await waitFor(() => {
      expect(screen.getByText("1,200")).toBeDefined();
      expect(screen.getByText("1 enabled")).toBeDefined();
    });

    // Late resolution and error from Project 1 must be ignored
    resolveProjectOneUsage(USAGE_ONE);
    rejectProjectOneEndpoints(
      new ApiError({
        status: 500,
        message: "Stale project 1 error",
        isNetworkError: false,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByText("1,200")).toBeDefined();
    expect(screen.queryByText("3,420")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      within(
        screen.getByRole("region", { name: "Overview Statistics" }),
      ).getAllByText("Orders Sandbox").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(screen.getByRole("region", { name: "Endpoints" })).getByText(
        "Orders Stream",
      ),
    ).toBeDefined();
  });

  it("displays plural wording for zero endpoints in the active project", async () => {
    mockProjectState();
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([]);

    render(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("endpoints in this project")).toBeDefined();
    });

    const endpointsCard = screen.getByRole("article", {
      name: "Endpoint Statistics",
    });
    expect(endpointsCard.textContent).toContain("0endpoints in this project");
    expect(screen.getByText("0 enabled")).toBeDefined();
    expect(screen.getByText("0 disabled")).toBeDefined();
  });

  it("displays singular project wording for one project and keeps account-wide count stable across project switches", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage)
      .mockResolvedValueOnce(USAGE_ONE)
      .mockResolvedValueOnce(USAGE_TWO);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_ONE, ENDPOINT_TWO])
      .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

    const { rerender } = render(<DashboardPage />);

    const singleProjectCard = screen.getByRole("article", { name: "Projects" });
    expect(singleProjectCard.textContent).toContain("1");
    expect(singleProjectCard.textContent).toContain("project in your account");
    expect(singleProjectCard.textContent).not.toContain(
      "projects in your account",
    );
    expect(singleProjectCard.textContent).toContain("Account-wide");

    await waitFor(() => {
      expect(screen.getByText("3,420")).toBeDefined();
      expect(screen.getByText("2 enabled")).toBeDefined();
    });

    // Switch active project with 2 total projects in account -> Projects updates to 2, remains Account-wide across switches
    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("1,200")).toBeDefined();
      expect(screen.getByText("1 enabled")).toBeDefined();
    });
    expect(
      within(
        screen.getByRole("region", { name: "Overview Statistics" }),
      ).getAllByText("Orders Sandbox").length,
    ).toBeGreaterThanOrEqual(1);

    const updatedProjectsCard = screen.getByRole("article", {
      name: "Projects",
    });
    expect(updatedProjectsCard.textContent).toContain("2");
    expect(updatedProjectsCard.textContent).toContain(
      "projects in your account",
    );
    expect(updatedProjectsCard.textContent).toContain("Account-wide");

    // Switching back to PROJECT_ONE preserves the 2-project count while selected-project stats reload
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_ONE]);
    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    rerender(<DashboardPage />);

    await waitFor(() => {
      expect(screen.getByText("3,420")).toBeDefined();
      expect(screen.getByText("1 enabled")).toBeDefined();
    });
    expect(
      screen.getByRole("article", { name: "Projects" }).textContent,
    ).toContain("2projects in your account");
    expect(api.projects.list).not.toHaveBeenCalled();
  });

  it("renders up to 5 Recent Projects ordered by latest timestamp with deterministic tie-breaking and always includes the active project", async () => {
    const setActiveProjectIdMock = vi.fn();
    const projectList: Project[] = [
      {
        id: "proj-oldest-active",
        name: "Legacy Active",
        ownerId: "user_456",
        createdAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-01T00:00:00.000Z",
      },
      {
        id: "proj-a",
        name: "Tie Breaker Alpha",
        ownerId: "user_456",
        createdAt: "2026-12-03T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      },
      {
        id: "proj-z",
        name: "Tie Breaker Zulu",
        ownerId: "user_456",
        createdAt: "2026-12-03T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      },
      {
        id: "proj-updated-latest",
        name: "Recently Renamed",
        ownerId: "user_456",
        createdAt: "2026-11-10T00:00:00.000Z",
        updatedAt: "2026-12-06T00:00:00.000Z",
      },
      {
        id: "proj-mid-1",
        name: "Mid Project One",
        ownerId: "user_456",
        createdAt: "2026-12-04T00:00:00.000Z",
        updatedAt: "2026-12-04T00:00:00.000Z",
      },
      {
        id: "proj-mid-2",
        name: "Mid Project Two",
        ownerId: "user_456",
        createdAt: "2026-12-05T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
      },
    ];

    mockProjectState({
      projects: projectList,
      activeProject: projectList[0],
      activeProjectId: projectList[0].id,
      setActiveProjectId: setActiveProjectIdMock,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENDPOINT_ONE,
      ENDPOINT_TWO,
    ]);

    render(<DashboardPage />);

    const recentSection = screen.getByRole("region", {
      name: "Recent Projects",
    });
    expect(within(recentSection).getByText("6 total")).toBeDefined();

    await waitFor(() => {
      expect(within(recentSection).getByText(/2 endpoints/)).toBeDefined();
    });

    const buttons = within(recentSection).getAllByRole("button");
    expect(buttons).toHaveLength(5);

    // Top 4 sorted: Recently Renamed (Dec 6), Mid Two (Dec 5), Mid One (Dec 4), Tie Breaker Zulu (Dec 3, id proj-z > proj-a), plus active Legacy Active
    expect(buttons[0].textContent).toContain("Recently Renamed");
    expect(buttons[0].textContent).toContain("Updated Dec 6, 2026 UTC");
    expect(buttons[0].textContent).toContain("SWITCH");
    expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
    expect(buttons[0].textContent).not.toContain("endpoint");

    expect(buttons[1].textContent).toContain("Mid Project Two");
    expect(buttons[2].textContent).toContain("Mid Project One");
    expect(buttons[3].textContent).toContain("Tie Breaker Zulu");

    expect(buttons[4].textContent).toContain("Legacy Active");
    expect(buttons[4].textContent).toContain("ACTIVE");
    expect(buttons[4].getAttribute("aria-pressed")).toBe("true");
    expect(buttons[4].textContent).toContain("2 endpoints");
    expect(buttons[4].textContent).not.toContain("last accessed");

    // Clicking active project does not re-trigger setActiveProjectId; clicking inactive switches once
    fireEvent.click(buttons[4]);
    expect(setActiveProjectIdMock).not.toHaveBeenCalled();

    fireEvent.click(buttons[0]);
    expect(setActiveProjectIdMock).toHaveBeenCalledTimes(1);
    expect(setActiveProjectIdMock).toHaveBeenCalledWith("proj-updated-latest");

    // No N+1 requests: list called once (active project only) and api.projects.list never called
    expect(api.endpoints.list).toHaveBeenCalledTimes(1);
    expect(api.endpoints.list).toHaveBeenCalledWith(
      "proj-oldest-active",
      expect.any(Object),
    );
    expect(api.projects.list).not.toHaveBeenCalled();
  });

  it("renders Endpoints Summary capped at 6 rows with View all link, copy feedback, deep links, and no Test button", async () => {
    const eightEndpoints: Endpoint[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `ep-${idx + 1}`,
      projectId: PROJECT_ONE.id,
      name: `Endpoint ${idx + 1}`,
      publicId: `ep_pub_${idx + 1}`,
      isEnabled: idx % 2 === 0,
      createdAt: `2026-12-0${Math.min(idx + 1, 9)}T00:00:00.000Z`,
      updatedAt: `2026-12-0${Math.min(idx + 1, 9)}T00:00:00.000Z`,
    }));

    const writeTextMock = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Clipboard blocked"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    mockProjectState();
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce(eightEndpoints);

    render(<DashboardPage />);

    const endpointsSection = screen.getByRole("region", { name: "Endpoints" });

    await waitFor(() => {
      expect(within(endpointsSection).getByText("Showing 6 of 8")).toBeDefined();
    });

    const viewAllLink = within(endpointsSection).getByRole("link", {
      name: "View all",
    });
    expect(viewAllLink.getAttribute("href")).toBe("/endpoints");

    const table = within(endpointsSection).getByRole("table", {
      name: "Endpoints summary",
    });
    const bodyRows = table.querySelectorAll("tbody tr");
    expect(bodyRows).toHaveLength(6);
    expect(within(endpointsSection).queryByText("Endpoint 7")).toBeNull();
    expect(
      within(endpointsSection).queryByRole("button", { name: /Test/i }),
    ).toBeNull();

    expect(
      within(endpointsSection).queryByRole("link", { name: "Routes" }),
    ).toBeNull();
    expect(
      within(endpointsSection).queryByRole("link", { name: "History" }),
    ).toBeNull();

    const testLinks = within(endpointsSection).getAllByRole("link", {
      name: "Test",
    });
    expect(testLinks[0].getAttribute("href")).toBe("/tester?endpointId=ep-1");

    const overflowTrigger = within(endpointsSection).getByRole("button", {
      name: "More actions for Endpoint 1",
    });
    expect(overflowTrigger.className).not.toContain("md:hidden");
    fireEvent.click(overflowTrigger);

    expect(
      screen.getByRole("menuitem", { name: "Routes" }).getAttribute("href"),
    ).toBe("/endpoints/ep-1#endpoint-routes-heading");
    expect(
      screen.getByRole("menuitem", { name: "History" }).getAttribute("href"),
    ).toBe("/endpoints/ep-1#request-history-heading");
    expect(
      screen.getByRole("menuitem", { name: "Copy Public ID" }),
    ).toBeDefined();
    fireEvent.click(overflowTrigger);

    // Copy success then failure
    fireEvent.click(
      within(endpointsSection).getByRole("button", { name: "Copy ep_pub_1" }),
    );
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith("ep_pub_1");
      expect(within(endpointsSection).getByRole("status").textContent).toBe(
        "Copied",
      );
    });

    fireEvent.click(
      within(endpointsSection).getByRole("button", { name: "Copy ep_pub_2" }),
    );
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith("ep_pub_2");
      expect(within(endpointsSection).getByRole("status").textContent).toBe(
        "Copy failed",
      );
    });
  });

  it("renders Endpoints Summary empty state without View all link and opens Create Endpoint dialog from empty CTA", async () => {
    mockProjectState();
    const createdEndpoint: Endpoint = {
      id: "ep-created-from-summary",
      projectId: PROJECT_ONE.id,
      name: "First Summary Endpoint",
      publicId: "ep_first001",
      isEnabled: true,
      createdAt: "2026-12-07T00:00:00.000Z",
      updatedAt: "2026-12-07T00:00:00.000Z",
    };

    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([createdEndpoint]);
    vi.mocked(api.endpoints.create).mockResolvedValueOnce(createdEndpoint);

    render(<DashboardPage />);

    const endpointsSection = screen.getByRole("region", { name: "Endpoints" });

    await waitFor(() => {
      expect(
        within(endpointsSection).getByRole("heading", {
          name: "No endpoints yet",
        }),
      ).toBeDefined();
    });

    expect(within(endpointsSection).getByText("Showing 0 of 0")).toBeDefined();
    expect(
      within(endpointsSection).queryByRole("link", { name: "View all" }),
    ).toBeNull();

    fireEvent.click(
      within(endpointsSection).getByRole("button", { name: "Create Endpoint" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Create Endpoint" }),
    ).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
      target: { value: "First Summary Endpoint" },
    });
    const dialog = screen.getByRole("dialog", { name: "Create Endpoint" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Create Endpoint" }),
    );

    await waitFor(() => {
      expect(
        within(endpointsSection).getByText("First Summary Endpoint"),
      ).toBeDefined();
    });
    expect(within(endpointsSection).getByText("Showing 1 of 1")).toBeDefined();
    expect(
      within(endpointsSection).queryByRole("link", { name: "View all" }),
    ).toBeNull();
  });

  it("shows loading state and suppresses previous project's endpoints in Endpoints Summary on project switch", async () => {
    let resolveProjectTwoEndpoints!: (list: Endpoint[]) => void;

    mockProjectState({
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage)
      .mockResolvedValueOnce(USAGE_ONE)
      .mockResolvedValueOnce(USAGE_TWO);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_ONE])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProjectTwoEndpoints = resolve;
          }),
      );

    const { rerender } = render(<DashboardPage />);

    const endpointsSection = screen.getByRole("region", { name: "Endpoints" });
    await waitFor(() => {
      expect(within(endpointsSection).getByText("Checkout API")).toBeDefined();
    });

    // Switch to Project 2 while Project 2 endpoints are pending
    mockProjectState({
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<DashboardPage />);

    expect(within(endpointsSection).queryByText("Checkout API")).toBeNull();
    expect(within(endpointsSection).getByRole("status").textContent).toBe(
      "Loading endpoints summary...",
    );

    resolveProjectTwoEndpoints([PROJECT_TWO_ENDPOINT]);
    await waitFor(() => {
      expect(within(endpointsSection).getByText("Orders Stream")).toBeDefined();
    });
    expect(within(endpointsSection).queryByText("Checkout API")).toBeNull();
  });

  it("selectRecentProjects handles invalid timestamps, equal timestamps, and non-mutation deterministically", () => {
    const invalidA: Project = {
      id: "proj-a",
      name: "Invalid A",
      ownerId: "user_456",
      createdAt: "not-a-date",
      updatedAt: "also-invalid",
    };
    const invalidZ: Project = {
      id: "proj-z",
      name: "Invalid Z",
      ownerId: "user_456",
      createdAt: "invalid-created",
      updatedAt: "invalid-updated",
    };
    const validOlder: Project = {
      id: "proj-b",
      name: "Valid Older",
      ownerId: "user_456",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const validTieLow: Project = {
      id: "proj-1",
      name: "Valid Tie Low",
      ownerId: "user_456",
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "invalid-updated-falls-back-to-created",
    };
    const validTieHigh: Project = {
      id: "proj-9",
      name: "Valid Tie High",
      ownerId: "user_456",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    };

    // Both invalid -> deterministic descending ID without NaN comparator issues or input mutation
    const invalidOnly = [invalidA, invalidZ];
    const invalidSnapshot = [...invalidOnly];
    expect(selectRecentProjects(invalidOnly, null).map((p) => p.id)).toEqual([
      "proj-z",
      "proj-a",
    ]);
    expect(invalidOnly).toEqual(invalidSnapshot);

    // Mixed valid + invalid + equal timestamps
    const mixed = [invalidA, validOlder, validTieLow, invalidZ, validTieHigh];
    expect(selectRecentProjects(mixed, null).map((p) => p.id)).toEqual([
      "proj-9",
      "proj-1",
      "proj-b",
      "proj-z",
      "proj-a",
    ]);

    // Caps at 5 and keeps active project even when its timestamps are invalid
    const extraValid1: Project = { ...validOlder, id: "proj-x1" };
    const extraValid2: Project = { ...validOlder, id: "proj-x2" };
    const sevenProjects = [
      invalidA,
      validTieHigh,
      validTieLow,
      extraValid1,
      extraValid2,
      validOlder,
      invalidZ,
    ];
    const selected = selectRecentProjects(sevenProjects, invalidA.id);
    expect(selected).toHaveLength(5);
    expect(selected.some((p) => p.id === invalidA.id)).toBe(true);
  });

  it("ignores pending clipboard resolution after project switch and after unmount without scheduling state updates", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let resolveSwitchCopy!: () => void;
    let resolveUnmountCopy!: () => void;

    const writeTextMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSwitchCopy = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveUnmountCopy = resolve;
          }),
      );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    try {
      mockProjectState({
        activeProject: PROJECT_ONE,
        activeProjectId: PROJECT_ONE.id,
      });
      vi.mocked(api.projects.usage)
        .mockResolvedValueOnce(USAGE_ONE)
        .mockResolvedValueOnce(USAGE_TWO);
      vi.mocked(api.endpoints.list)
        .mockResolvedValueOnce([ENDPOINT_ONE])
        .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

      const { rerender, unmount } = render(<DashboardPage />);

      const endpointsSection = screen.getByRole("region", { name: "Endpoints" });
      await waitFor(() => {
        expect(within(endpointsSection).getByText("Checkout API")).toBeDefined();
      });

      // Trigger clipboard write on Project 1, then switch to Project 2 before it resolves
      fireEvent.click(
        within(endpointsSection).getByRole("button", {
          name: `Copy ${ENDPOINT_ONE.publicId}`,
        }),
      );
      expect(writeTextMock).toHaveBeenCalledTimes(1);

      mockProjectState({
        activeProject: PROJECT_TWO,
        activeProjectId: PROJECT_TWO.id,
      });
      rerender(<DashboardPage />);

      await waitFor(() => {
        expect(within(endpointsSection).getByText("Orders Stream")).toBeDefined();
      });

      // Resolving Project 1's clipboard promise after switching projects must not render status
      resolveSwitchCopy();
      await Promise.resolve();
      await Promise.resolve();
      expect(within(endpointsSection).queryByRole("status")).toBeNull();

      // Trigger clipboard write on Project 2, then unmount before it resolves
      fireEvent.click(
        within(endpointsSection).getByRole("button", {
          name: `Copy ${PROJECT_TWO_ENDPOINT.publicId}`,
        }),
      );
      expect(writeTextMock).toHaveBeenCalledTimes(2);

      unmount();
      resolveUnmountCopy();
      await Promise.resolve();
      await Promise.resolve();

      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('returns "Date unavailable" from formatUpdatedDateUtc and renders it when both timestamps are invalid', () => {
    const invalidProject: Project = {
      id: "proj-invalid-dates",
      name: "Corrupt Timestamp Project",
      ownerId: "user_456",
      createdAt: "raw-invalid-created",
      updatedAt: "raw-invalid-updated",
    };

    expect(formatUpdatedDateUtc(invalidProject)).toBe("Date unavailable");

    render(
      <RecentProjectsPanel
        projects={[invalidProject]}
        activeProjectId={invalidProject.id}
        activeEndpointCount={null}
        onSelectProject={vi.fn()}
      />,
    );

    const recentSection = screen.getByRole("region", {
      name: "Recent Projects",
    });
    expect(within(recentSection).getByText("Updated Date unavailable")).toBeDefined();
    expect(within(recentSection).queryByText(/raw-invalid-created/)).toBeNull();
    expect(within(recentSection).queryByText(/raw-invalid-updated/)).toBeNull();
  });

  it("loads recent requests from at most six endpoints with limit 5, then merges, sorts, deduplicates, and caps them", async () => {
    const historyEndpoints: Endpoint[] = Array.from(
      { length: 8 },
      (_, index) => ({
        id: `ep-hist-${index + 1}`,
        projectId: PROJECT_ONE.id,
        name: `History Endpoint ${index + 1}`,
        publicId: `ep_pub_${index + 1}`,
        isEnabled: true,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
    );

    const recordsByEndpoint: Record<string, RequestHistoryRecord[]> = {
      "ep-hist-1": [
        makeHistoryRecord({
          id: "hist-1",
          endpointId: "ep-hist-1",
          path: "/hist-1",
          createdAt: "2026-12-01T10:00:00.000Z",
        }),
        makeHistoryRecord({
          id: "hist-3",
          endpointId: "ep-hist-1",
          path: "/hist-3",
          createdAt: "2026-12-01T10:05:00.000Z",
        }),
      ],
      "ep-hist-2": [
        makeHistoryRecord({
          id: "hist-2",
          endpointId: "ep-hist-2",
          path: "/hist-2",
          createdAt: "2026-12-01T10:05:00.000Z",
        }),
      ],
      "ep-hist-3": [
        makeHistoryRecord({
          id: "hist-3",
          endpointId: "ep-hist-3",
          path: "/hist-3",
          createdAt: "2026-12-01T10:05:00.000Z",
        }),
        makeHistoryRecord({
          id: "hist-4",
          endpointId: "ep-hist-3",
          path: "/hist-4",
          createdAt: "2026-12-01T09:00:00.000Z",
        }),
      ],
      "ep-hist-4": [
        makeHistoryRecord({
          id: "hist-5",
          endpointId: "ep-hist-4",
          path: "/hist-5",
          createdAt: "2026-12-01T08:00:00.000Z",
        }),
      ],
      "ep-hist-5": [
        makeHistoryRecord({
          id: "hist-6",
          endpointId: "ep-hist-5",
          path: "/hist-6",
          createdAt: "2026-12-01T07:00:00.000Z",
        }),
      ],
      "ep-hist-6": [
        makeHistoryRecord({
          id: "hist-7",
          endpointId: "ep-hist-6",
          path: "/hist-7",
          createdAt: "2026-12-01T06:00:00.000Z",
        }),
      ],
    };

    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce(historyEndpoints);
    vi.mocked(api.history.list).mockImplementation(
      async (_projectId, endpointId) =>
        makeHistoryResponse(recordsByEndpoint[endpointId] ?? []),
    );

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });

    await waitFor(() => {
      expect(panel.querySelectorAll("tbody tr")).toHaveLength(6);
    });

    expect(api.history.list).toHaveBeenCalledTimes(6);
    const calls = vi.mocked(api.history.list).mock.calls;
    expect(calls.map(([, endpointId]) => endpointId)).toEqual([
      "ep-hist-1",
      "ep-hist-2",
      "ep-hist-3",
      "ep-hist-4",
      "ep-hist-5",
      "ep-hist-6",
    ]);
    for (const call of calls) {
      expect(call[0]).toBe(PROJECT_ONE.id);
      expect(call[2]).toEqual({ limit: 5 });
      expect(call[3]?.signal).toBeDefined();
    }

    const rowTexts = Array.from(panel.querySelectorAll("tbody tr")).map(
      (row) => row.textContent ?? "",
    );
    expect(rowTexts[0]).toContain("/hist-3");
    expect(rowTexts[1]).toContain("/hist-2");
    expect(rowTexts[2]).toContain("/hist-1");
    expect(rowTexts[3]).toContain("/hist-4");
    expect(rowTexts[4]).toContain("/hist-5");
    expect(rowTexts[5]).toContain("/hist-6");
    expect(rowTexts.filter((text) => text.includes("/hist-3"))).toHaveLength(1);
    expect(panel.textContent).not.toContain("/hist-7");
  });

  it("aborts in-flight recent requests on project switch and ignores the previous project's response", async () => {
    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValue(USAGE_ONE);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_ONE])
      .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

    let resolveFirstRequest!: (value: HistoryListResponse) => void;
    const firstSignalRef: { current: AbortSignal | null } = { current: null };

    vi.mocked(api.history.list)
      .mockImplementationOnce((_projectId, _endpointId, _params, options) => {
        firstSignalRef.current = options?.signal ?? null;
        return new Promise<HistoryListResponse>((resolve) => {
          resolveFirstRequest = resolve;
        });
      })
      .mockResolvedValueOnce(
        makeHistoryResponse([
          makeHistoryRecord({
            id: "hist-new",
            projectId: PROJECT_TWO.id,
            endpointId: PROJECT_TWO_ENDPOINT.id,
            path: "/new-project",
          }),
        ]),
      );

    const { rerender } = render(<DashboardPage />);

    await waitFor(() => {
      expect(api.history.list).toHaveBeenCalledTimes(1);
    });

    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<DashboardPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("region", { name: "Recent Requests" }).textContent,
      ).toContain("/new-project");
    });
    expect(firstSignalRef.current?.aborted).toBe(true);

    resolveFirstRequest(
      makeHistoryResponse([
        makeHistoryRecord({
          id: "hist-old",
          endpointId: ENDPOINT_ONE.id,
          path: "/old-project",
        }),
      ]),
    );
    await Promise.resolve();
    await Promise.resolve();

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    expect(panel.textContent).toContain("/new-project");
    expect(panel.textContent).not.toContain("/old-project");
  });

  it("shows a history error without breaking sections 01-03 and retries the loader", async () => {
    mockProjectState();
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_ONE]);
    vi.mocked(api.history.list)
      .mockRejectedValueOnce(new Error("history unavailable"))
      .mockResolvedValueOnce(
        makeHistoryResponse([
          makeHistoryRecord({
            id: "hist-retried",
            endpointId: ENDPOINT_ONE.id,
            path: "/retried",
          }),
        ]),
      );

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });

    await waitFor(() => {
      expect(within(panel).getByRole("alert")).toBeDefined();
    });
    expect(within(panel).getByRole("alert").textContent).toBe(
      "Failed to load recent requests.",
    );

    const overview = screen.getByRole("region", {
      name: "Overview Statistics",
    });
    expect(within(overview).getByText("3,420")).toBeDefined();
    expect(screen.getByRole("region", { name: "Endpoints" })).toBeDefined();
    expect(screen.getByRole("region", { name: "Recent Projects" })).toBeDefined();

    fireEvent.click(within(panel).getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(within(panel).getByText("/retried")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenCalledTimes(2);
    expect(within(panel).queryByRole("alert")).toBeNull();
  });

  it("makes no history request when the active project has no endpoints", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([]);

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByText("No endpoints yet")).toBeDefined();
    });
    expect(api.history.list).not.toHaveBeenCalled();
  });

  it("shows the empty state when every sampled endpoint returns no history", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENDPOINT_ONE,
      ENDPOINT_TWO,
    ]);

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByText("No recent requests yet")).toBeDefined();
    });
    expect(api.history.list).toHaveBeenCalledTimes(2);
    expect(
      within(panel).getByRole("link", { name: "Test Request" }).getAttribute("href"),
    ).toBe("/tester");
  });

  it("ignores a previous project's history error after a project switch", async () => {
    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValue(USAGE_ONE);
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_ONE])
      .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

    const firstRequest = createDeferred<HistoryListResponse>();
    vi.mocked(api.history.list)
      .mockImplementationOnce(() => firstRequest.promise)
      .mockResolvedValueOnce(
        makeHistoryResponse([
          makeHistoryRecord({
            id: "hist-new",
            projectId: PROJECT_TWO.id,
            endpointId: PROJECT_TWO_ENDPOINT.id,
            path: "/new-project",
          }),
        ]),
      );

    const { rerender } = render(<DashboardPage />);

    await waitFor(() => {
      expect(api.history.list).toHaveBeenCalledTimes(1);
    });

    mockProjectState({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(panel.textContent).toContain("/new-project");
    });

    firstRequest.reject(new Error("stale history failure"));
    await Promise.resolve();
    await Promise.resolve();

    const currentPanel = screen.getByRole("region", {
      name: "Recent Requests",
    });
    expect(within(currentPanel).queryByRole("alert")).toBeNull();
    expect(currentPanel.textContent).toContain("/new-project");
  });

  it("shows the error state and no rows when one endpoint history request fails", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENDPOINT_ONE,
      ENDPOINT_TWO,
      ENDPOINT_THREE,
    ]);
    vi.mocked(api.history.list).mockImplementation(
      async (_projectId, endpointId) => {
        if (endpointId === ENDPOINT_TWO.id) {
          throw new Error("history failure");
        }
        return makeHistoryResponse([
          makeHistoryRecord({
            id: `hist-${endpointId}`,
            endpointId,
            path: `/ok-${endpointId}`,
          }),
        ]);
      },
    );

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByRole("alert")).toBeDefined();
    });

    expect(within(panel).queryByRole("table")).toBeNull();
    expect(panel.textContent).not.toContain(`/ok-${ENDPOINT_ONE.id}`);
    expect(panel.textContent).not.toContain(`/ok-${ENDPOINT_THREE.id}`);
    expect(within(panel).queryByText("No recent requests yet")).toBeNull();
  });

  it("aborts pending history requests on unmount without later state updates", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mockProjectState({
        projects: [PROJECT_ONE],
        activeProject: PROJECT_ONE,
        activeProjectId: PROJECT_ONE.id,
      });
      vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
      vi.mocked(api.endpoints.list).mockResolvedValueOnce([
        ENDPOINT_ONE,
        ENDPOINT_TWO,
      ]);

      const pending = createDeferred<HistoryListResponse>();
      vi.mocked(api.history.list).mockImplementation(() => pending.promise);

      const { unmount } = render(<DashboardPage />);

      await waitFor(() => {
        expect(api.history.list).toHaveBeenCalledTimes(2);
      });

      const signals = vi
        .mocked(api.history.list)
        .mock.calls.map((call) => call[3]?.signal);
      expect(signals[0]).toBeDefined();
      expect(signals[0]?.aborted).toBe(false);

      unmount();

      expect(signals[0]?.aborted).toBe(true);
      expect(signals[1]?.aborted).toBe(true);

      pending.resolve(
        makeHistoryResponse([
          makeHistoryRecord({ id: "hist-late", path: "/late" }),
        ]),
      );
      await Promise.resolve();
      await Promise.resolve();

      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("passes the same AbortSignal instance to every endpoint history request", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENDPOINT_ONE,
      ENDPOINT_TWO,
      ENDPOINT_THREE,
    ]);

    render(<DashboardPage />);

    await waitFor(() => {
      expect(api.history.list).toHaveBeenCalledTimes(3);
    });

    const signals = vi
      .mocked(api.history.list)
      .mock.calls.map((call) => call[3]?.signal);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(new Set(signals).size).toBe(1);
    expect(signals[1]).toBe(signals[0]);
    expect(signals[2]).toBe(signals[0]);
  });

  it("stays usable under StrictMode effect cleanup and re-execution", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValue(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValue([ENDPOINT_ONE]);
    vi.mocked(api.history.list).mockResolvedValue(
      makeHistoryResponse([
        makeHistoryRecord({
          id: "hist-strict",
          endpointId: ENDPOINT_ONE.id,
          path: "/strict",
        }),
      ]),
    );

    render(
      <StrictMode>
        <DashboardPage />
      </StrictMode>,
    );

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByText("/strict")).toBeDefined();
    });

    expect(within(panel).queryByRole("status")).toBeNull();
    expect(panel.querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("aborts the in-flight history request when Retry runs again and keeps only the latest result", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_ONE]);

    const firstRetry = createDeferred<HistoryListResponse>();
    vi.mocked(api.history.list)
      .mockRejectedValueOnce(new Error("initial failure"))
      .mockImplementationOnce(() => firstRetry.promise)
      .mockResolvedValueOnce(
        makeHistoryResponse([
          makeHistoryRecord({ id: "hist-latest", path: "/latest" }),
        ]),
      );

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByRole("alert")).toBeDefined();
    });

    const retryButton = within(panel).getByRole("button", { name: "Retry" });
    act(() => {
      retryButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      retryButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    await waitFor(() => {
      expect(api.history.list).toHaveBeenCalledTimes(3);
    });

    const calls = vi.mocked(api.history.list).mock.calls;
    expect(calls[1][3]?.signal?.aborted).toBe(true);

    firstRetry.resolve(
      makeHistoryResponse([
        makeHistoryRecord({ id: "hist-aborted", path: "/aborted" }),
      ]),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(within(panel).getByText("/latest")).toBeDefined();
    expect(panel.textContent).not.toContain("/aborted");
  });

  it("shows endpoint-unavailable guidance instead of an empty history state when endpoints fail", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockRejectedValueOnce(
      new Error("endpoints failed"),
    );

    render(<DashboardPage />);

    const panel = screen.getByRole("region", { name: "Recent Requests" });
    await waitFor(() => {
      expect(within(panel).getByText("Endpoint data unavailable")).toBeDefined();
    });

    expect(within(panel).queryByText("No endpoints yet")).toBeNull();
    expect(
      within(panel).queryByRole("button", { name: "Retry" }),
    ).toBeNull();
    expect(api.history.list).not.toHaveBeenCalled();

    const endpointsPanel = screen.getByRole("region", { name: "Endpoints" });
    expect(within(endpointsPanel).getByRole("alert")).toBeDefined();
    expect(
      within(endpointsPanel).getByRole("button", { name: "Retry" }),
    ).toBeDefined();
  });

  it("links endpoint names to details and provides preselected Test links in Endpoints table", async () => {
    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_ONE]);

    render(<DashboardPage />);

    const endpointsPanel = screen.getByRole("region", { name: "Endpoints" });
    await waitFor(() => {
      expect(
        within(endpointsPanel).getByRole("link", { name: ENDPOINT_ONE.name }),
      ).toBeDefined();
    });

    expect(
      within(endpointsPanel)
        .getByRole("link", { name: ENDPOINT_ONE.name })
        .getAttribute("href"),
    ).toBe(`/endpoints/${ENDPOINT_ONE.id}`);
    expect(
      within(endpointsPanel)
        .getByRole("link", { name: "Test" })
        .getAttribute("href"),
    ).toBe(`/tester?endpointId=${ENDPOINT_ONE.id}`);
  });

  it("renders compact two-level mobile layout in Endpoints panel while preserving desktop layout and no duplicate actions", async () => {
    const longEndpoint: Endpoint = {
      ...ENDPOINT_ONE,
      name: "VeryLongUnbrokenDashboardEndpointNameForMobileWrappingCheck",
      publicId: "ep_dashboard_1234567890abcdefghijklmnopqrstuvwxyz",
    };

    mockProjectState({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.projects.usage).mockResolvedValueOnce(USAGE_ONE);
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([longEndpoint]);

    render(<DashboardPage />);

    const endpointsPanel = screen.getByRole("region", { name: "Endpoints" });
    const table = await within(endpointsPanel).findByRole("table", {
      name: "Endpoints summary",
    });

    const bodyRow = table.querySelector("tbody tr");
    expect(bodyRow).not.toBeNull();
    expect(bodyRow!.className).toContain("grid-cols-[minmax(0,1fr)_auto]");
    expect(bodyRow!.className).toContain("md:flex");
    expect(bodyRow!.className).toContain("lg:grid-cols-[minmax(0,1fr)_auto_auto]");

    const cells = bodyRow!.querySelectorAll("td");
    expect(cells).toHaveLength(3);
    expect(cells[0].className).toContain("col-start-1");
    expect(cells[0].className).toContain("row-start-1");
    expect(cells[1].className).toContain("col-start-1");
    expect(cells[1].className).toContain("row-start-2");
    expect(cells[2].className).toContain("contents");
    expect(cells[2].className).toContain("md:block");

    const decorativeIcon = cells[0].querySelector("span[aria-hidden='true']");
    expect(decorativeIcon?.className).toContain("hidden");
    expect(decorativeIcon?.className).toContain("md:inline-flex");

    const nameNode = within(endpointsPanel).getByText(longEndpoint.name);
    expect(nameNode.className).toContain("[overflow-wrap:anywhere]");
    expect(nameNode.className).toContain("md:truncate");

    const publicIdNode = within(endpointsPanel).getByText(longEndpoint.publicId);
    expect(publicIdNode.className).toContain("min-w-0");
    expect(publicIdNode.className).toContain("truncate");
    expect(publicIdNode.getAttribute("title")).toBe(longEndpoint.publicId);
    expect(publicIdNode.parentElement?.className).toContain("md:border");
    expect(publicIdNode.parentElement?.className).toContain("md:bg-surface-inset");

    const copyButton = within(endpointsPanel).getByRole("button", {
      name: `Copy ${longEndpoint.publicId}`,
    });
    expect(copyButton.className).toContain("h-10");
    expect(copyButton.className).toContain("w-10");

    const testLinks = within(endpointsPanel).getAllByRole("link", { name: "Test" });
    expect(testLinks).toHaveLength(1);
    expect(testLinks[0].className).toContain("col-start-2");
    expect(testLinks[0].className).toContain("row-start-2");
    expect(testLinks[0].className).toContain("h-10");

    const overflowTriggers = within(endpointsPanel).getAllByRole("button", {
      name: `More actions for ${longEndpoint.name}`,
    });
    expect(overflowTriggers).toHaveLength(1);
    expect(overflowTriggers[0].className).toContain("col-start-2");
    expect(overflowTriggers[0].className).toContain("row-start-1");
    expect(overflowTriggers[0].className).toContain("h-10");
    expect(overflowTriggers[0].className).toContain("w-10");
  });
});
