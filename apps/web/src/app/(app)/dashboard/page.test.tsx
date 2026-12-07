// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import {
  api,
  ApiError,
  type Endpoint,
  type Project,
  type ProjectUsage,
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
    expect(screen.getByText("Payments Sandbox")).toBeDefined();
    const projectsCard = screen.getByRole("article", { name: "Projects" });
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
    expect((progressbar.firstElementChild as HTMLElement).style.width).toBe(
      "34.2%",
    );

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

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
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

    await waitFor(() => {
      expect(screen.getByText("Usage service unavailable")).toBeDefined();
      expect(screen.getByText("Failed to fetch endpoints")).toBeDefined();
    });

    const retryButtons = screen.getAllByRole("button", { name: "Retry" });
    expect(retryButtons).toHaveLength(2);

    // Retry Monthly Usage only
    fireEvent.click(retryButtons[0]);
    await waitFor(() => {
      expect(screen.getByText("3,420")).toBeDefined();
    });
    expect(api.projects.usage).toHaveBeenCalledTimes(2);
    expect(api.endpoints.list).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Failed to fetch endpoints")).toBeDefined();

    // Retry Endpoints only
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByText("1 enabled")).toBeDefined();
    });
    expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    expect(api.projects.usage).toHaveBeenCalledTimes(2);
    expect(screen.getByText("1 disabled")).toBeDefined();
  });

  it("wires Quick Actions for Create Project, Create Endpoint dialog, and disabled Test Request coming soon state", async () => {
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

    // Test Request stays disabled with Coming soon indication
    const testRequestButton = screen.getByRole("button", {
      name: /Test Request/i,
    }) as HTMLButtonElement;
    expect(testRequestButton.disabled).toBe(true);
    expect(screen.getByText("Coming soon")).toBeDefined();

    // Create Project opens shared project dialog
    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
    expect(openCreateProjectMock).toHaveBeenCalledTimes(1);

    // Create Endpoint opens dialog, creates endpoint, and refreshes endpoint stats
    fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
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
    expect(screen.getByText("Orders Sandbox")).toBeDefined();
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
    expect(screen.getByText("Orders Sandbox")).toBeDefined();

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
});
