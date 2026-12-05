// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { useSession } from "../../../lib/auth-client";
import DashboardPage from "./page";

vi.mock("../../../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

vi.mock("../../../components/shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

describe("DashboardPage", () => {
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
  });

  afterEach(() => {
    cleanup();
  });

  it("renders user details and active project name", () => {
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [],
      activeProject: {
        id: "proj-1",
        name: "Payments Sandbox",
        ownerId: "user_456",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      activeProjectId: "proj-1",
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

  it("renders empty-project fallback when user has no projects", () => {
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

    expect(screen.getByText("No projects yet")).toBeDefined();
  });
});
