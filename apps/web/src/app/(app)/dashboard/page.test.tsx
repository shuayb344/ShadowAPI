// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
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

const PROJECT_ONE = {
  id: "proj-1",
  name: "Payments Sandbox",
  ownerId: "user_456",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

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

  it("renders user details and active project name when projects exist", () => {
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [PROJECT_ONE],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
      setActiveProjectId: vi.fn(),
      isLoading: false,
      error: null,
      refreshProjects: vi.fn(),
      createProject: vi.fn(),
      renameProject: vi.fn(),
      deleteProject: vi.fn(),
    });

    render(<DashboardPage />);

    expect(screen.getByRole("heading", { name: "Dashboard" })).toBeDefined();
    expect(screen.getByText("Jane Doe")).toBeDefined();
    expect(screen.getByText("jane@example.com")).toBeDefined();
    expect(screen.getByText("user_456")).toBeDefined();
    expect(screen.getByText("Payments Sandbox")).toBeDefined();
  });

  it("displays loading state without flashing EmptyProjectsState while projects are loading", () => {
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      setActiveProjectId: vi.fn(),
      isLoading: true,
      error: null,
      refreshProjects: vi.fn(),
      createProject: vi.fn(),
      renameProject: vi.fn(),
      deleteProject: vi.fn(),
    });

    render(<DashboardPage />);

    expect(screen.getByRole("status").textContent).toBe("Loading projects...");
    expect(
      screen.queryByRole("heading", { name: "Create your first project" }),
    ).toBeNull();
  });

  it("displays error alert and invokes refreshProjects when Retry is clicked", () => {
    const refreshProjectsMock = vi.fn();
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      setActiveProjectId: vi.fn(),
      isLoading: false,
      error: "Failed to load projects",
      refreshProjects: refreshProjectsMock,
      createProject: vi.fn(),
      renameProject: vi.fn(),
      deleteProject: vi.fn(),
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
  });

  it("renders EmptyProjectsState when user has no projects and opens shared create dialog on CTA click", () => {
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      setActiveProjectId: vi.fn(),
      isLoading: false,
      error: null,
      refreshProjects: vi.fn(),
      createProject: vi.fn(),
      renameProject: vi.fn(),
      deleteProject: vi.fn(),
    });

    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "Create your first project" }),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
    expect(openCreateProjectMock).toHaveBeenCalledTimes(1);
  });
});
