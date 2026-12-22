// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useParams, useRouter } from "next/navigation";

import { useProjectDialogs } from "../../../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../../../components/shell/ProjectProvider";
import type { Project } from "../../../../../../../../lib/api";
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

const PROJECT: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROUTE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SCENARIO_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function mockProjectState(
  overrides: Partial<ReturnType<typeof useProjectContext>> = {},
) {
  vi.mocked(useProjectContext).mockReturnValue({
    projects: [PROJECT],
    activeProject: PROJECT,
    activeProjectId: PROJECT.id,
    isLoading: false,
    error: null,
    setActiveProjectId: vi.fn(),
    refreshProjects: vi.fn(),
    createProject: vi.fn(),
    renameProject: vi.fn(),
    deleteProject: vi.fn(),
    ...overrides,
  });
}

describe("EditScenarioPage (/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId])", () => {
  const replaceMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    mockProjectState();
    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: ROUTE_ID,
      scenarioId: SCENARIO_ID,
    });
    vi.mocked(useRouter).mockReturnValue({
      push: vi.fn(),
      replace: replaceMock,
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

  it("redirects valid deep links to the route workspace with scenarioId query parameter", async () => {
    render(<EditScenarioPage />);

    expect(screen.getByRole("status").textContent).toBe(
      "Opening scenario editor...",
    );

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        `/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}?scenarioId=${SCENARIO_ID}`,
      );
    });
  });

  it("handles projects loading, error, empty, and missing active project states without redirecting", () => {
    mockProjectState({ projects: [], activeProject: null, activeProjectId: null, isLoading: true });
    const { rerender } = render(<EditScenarioPage />);
    expect(screen.getByRole("status").textContent).toBe("Loading projects...");
    expect(replaceMock).not.toHaveBeenCalled();

    mockProjectState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      error: "Failed to load projects",
    });
    rerender(<EditScenarioPage />);
    expect(screen.getByRole("alert").textContent).toBe(
      "Failed to load projects",
    );
    expect(replaceMock).not.toHaveBeenCalled();

    mockProjectState({ projects: [], activeProject: null, activeProjectId: null });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Create your first project" }),
    ).toBeDefined();

    mockProjectState({ activeProject: null, activeProjectId: null });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "No active project selected" }),
    ).toBeDefined();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("rejects malformed endpoint, route, and scenario UUIDs without redirecting", () => {
    vi.mocked(useParams).mockReturnValue({
      endpointId: "bad-endpoint",
      routeId: ROUTE_ID,
      scenarioId: SCENARIO_ID,
    });
    const { rerender } = render(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid endpoint ID" }),
    ).toBeDefined();
    expect(replaceMock).not.toHaveBeenCalled();

    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: "bad-route",
      scenarioId: SCENARIO_ID,
    });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid route ID" }),
    ).toBeDefined();
    expect(replaceMock).not.toHaveBeenCalled();

    vi.mocked(useParams).mockReturnValue({
      endpointId: ENDPOINT_ID,
      routeId: ROUTE_ID,
      scenarioId: "bad-scenario",
    });
    rerender(<EditScenarioPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid scenario ID" }),
    ).toBeDefined();
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
