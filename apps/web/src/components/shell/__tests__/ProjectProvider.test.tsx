// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { api, ApiError } from "../../../lib/api";
import {
  ACTIVE_PROJECT_STORAGE_KEY,
  ProjectProvider,
  useProjectContext,
} from "../ProjectProvider";
import { ProjectSwitcher } from "../ProjectSwitcher";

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
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_A = {
  id: "proj-newest",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const PROJECT_B = {
  id: "proj-older",
  name: "Auth Gateway",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

let latestContext: ReturnType<typeof useProjectContext> | null = null;

function TestConsumer() {
  const context = useProjectContext();
  latestContext = context;
  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading,
    error,
    refreshProjects,
  } = context;

  return (
    <div>
      <ProjectSwitcher />
      <div data-testid="loading">{String(isLoading)}</div>
      <div data-testid="error">{error ?? "none"}</div>
      <div data-testid="active-id">{activeProjectId ?? "none"}</div>
      <div data-testid="active-name">{activeProject?.name ?? "none"}</div>
      <div data-testid="count">{projects.length}</div>
      <div data-testid="ids">{projects.map((p) => p.id).join(",")}</div>
      <button type="button" onClick={() => void refreshProjects()}>
        Refresh
      </button>
    </div>
  );
}

describe("ProjectProvider & ProjectSwitcher", () => {
  beforeEach(() => {
    latestContext = null;
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads projects and selects the newest project when no ID is stored", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });

    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    expect(screen.getByTestId("active-name").textContent).toBe(PROJECT_A.name);
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_A.id,
    );
  });

  it("preserves a valid stored project ID from localStorage", async () => {
    window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, PROJECT_B.id);
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);
    });

    expect(screen.getByTestId("active-name").textContent).toBe(PROJECT_B.name);
  });

  it("falls back to the newest project when stored ID is invalid or deleted", async () => {
    window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, "deleted-proj-id");
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_A.id,
    );
  });

  it("clears localStorage and renders empty state when project list is empty", async () => {
    window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, PROJECT_A.id);
    vi.mocked(api.projects.list).mockResolvedValueOnce([]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });

    expect(screen.getByTestId("active-id").textContent).toBe("none");
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
    const trigger = screen.getByRole("button", {
      name: /Active project/i,
    }) as HTMLButtonElement;
    expect(trigger.disabled).toBe(false);
    expect(trigger.textContent).toContain("No projects available");

    fireEvent.click(trigger);
    const menu = screen.getByRole("menu", { name: "Project selector menu" });
    expect(within(menu).getByText("No projects available")).toBeDefined();
  });

  it("persists active project changes when switching via ProjectSwitcher", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    const trigger = screen.getByRole("button", {
      name: `Active project: ${PROJECT_A.name}`,
    });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("menu", { name: "Project selector menu" });
    expect(trigger.getAttribute("aria-controls")).toBe(menu.id);

    const activeOption = within(menu).getByRole("menuitemradio", {
      name: PROJECT_A.name,
    });
    expect(activeOption.getAttribute("aria-checked")).toBe("true");
    expect(activeOption.querySelector("svg")).not.toBeNull();

    const secondOption = within(menu).getByRole("menuitemradio", {
      name: PROJECT_B.name,
    });
    expect(secondOption.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(secondOption);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_B.id,
    );
  });

  it("handles API failures and recovers on refreshProjects()", async () => {
    vi.mocked(api.projects.list)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to load workspace projects",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce([PROJECT_A]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load workspace projects",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("handles localStorage.getItem and localStorage.setItem throwing safely", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    const trigger = screen.getByRole("button", {
      name: `Active project: ${PROJECT_A.name}`,
    });
    fireEvent.click(trigger);
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: PROJECT_B.name }),
    );
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("prevents an older refresh request from overwriting a newer result and ignores aborted errors", async () => {
    let resolveFirst!: (value: (typeof PROJECT_A)[]) => void;
    let rejectSecondWithAbort!: (reason?: unknown) => void;

    vi.mocked(api.projects.list)
      // Initial mount
      .mockResolvedValueOnce([PROJECT_A])
      // First rapid refresh (slow, will be aborted & resolve late)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      // Second rapid refresh (faster, newer result)
      .mockResolvedValueOnce([PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    const refreshButton = screen.getByRole("button", { name: "Refresh" });
    fireEvent.click(refreshButton);
    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);
    });

    // Resolve the older first refresh late; it must not overwrite PROJECT_B
    resolveFirst([PROJECT_A]);
    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);

    // Non-Error abort rejection on a subsequent refresh must not surface an error alert
    vi.mocked(api.projects.list).mockImplementationOnce(
      (opts) =>
        new Promise((_, reject) => {
          rejectSecondWithAbort = reject;
          opts?.signal?.addEventListener("abort", () => {
            rejectSecondWithAbort("non-error-abort-reason");
          });
        }),
    );

    fireEvent.click(refreshButton);
    // Trigger abort by unmounting via cleanup or starting another refresh
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_B]);
    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("createProject trims name, preserves backend ordering, activates project, and persists ID", async () => {
    const createdProject = {
      id: "proj-new",
      name: "Billing Sandbox",
      ownerId: "user-1",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };
    const tieBreakProject = {
      id: "proj-zzz-tie",
      name: "Tie Break",
      ownerId: "user-1",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.create)
      .mockResolvedValueOnce(createdProject)
      .mockResolvedValueOnce(tieBreakProject);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    await expect(
      latestContext!.createProject({ name: "  Billing Sandbox  " }),
    ).resolves.toEqual(createdProject);

    expect(api.projects.create).toHaveBeenCalledWith({
      name: "Billing Sandbox",
    });

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(
        createdProject.id,
      );
    });
    expect(screen.getByTestId("ids").textContent).toBe(
      `${createdProject.id},${PROJECT_A.id},${PROJECT_B.id}`,
    );
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      createdProject.id,
    );

    // Same createdAt orders by id DESC ("proj-zzz-tie" > "proj-new")
    await latestContext!.createProject({ name: "Tie Break" });
    await waitFor(() => {
      expect(screen.getByTestId("ids").textContent).toBe(
        `${tieBreakProject.id},${createdProject.id},${PROJECT_A.id},${PROJECT_B.id}`,
      );
    });
  });

  it("createProject failure rejects and leaves existing state unchanged", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A]);
    vi.mocked(api.projects.create).mockRejectedValueOnce(
      new ApiError({
        status: 400,
        message: "Project name cannot be empty",
        isNetworkError: false,
      }),
    );

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    await expect(latestContext!.createProject({ name: "   " })).rejects.toThrow(
      "Project name cannot be empty",
    );

    expect(screen.getByTestId("ids").textContent).toBe(PROJECT_A.id);
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    expect(screen.getByTestId("error").textContent).toBe("none");
  });

  it("renameProject trims name, updates activeProject immediately, and preserves active ID", async () => {
    const renamed = {
      ...PROJECT_A,
      name: "Payments Prod",
      updatedAt: "2026-12-04T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.update).mockResolvedValueOnce(renamed);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-name").textContent).toBe(
        PROJECT_A.name,
      );
    });

    await expect(
      latestContext!.renameProject(PROJECT_A.id, { name: "  Payments Prod  " }),
    ).resolves.toEqual(renamed);

    expect(api.projects.update).toHaveBeenCalledWith(PROJECT_A.id, {
      name: "Payments Prod",
    });

    await waitFor(() => {
      expect(screen.getByTestId("active-name").textContent).toBe(
        "Payments Prod",
      );
    });
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_A.id,
    );
  });

  it("renameProject failure rejects and leaves existing state unchanged", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A]);
    vi.mocked(api.projects.update).mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Project not found",
        isNetworkError: false,
      }),
    );

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-name").textContent).toBe(
        PROJECT_A.name,
      );
    });

    await expect(
      latestContext!.renameProject(PROJECT_A.id, { name: "New Name" }),
    ).rejects.toThrow("Project not found");

    expect(screen.getByTestId("active-name").textContent).toBe(PROJECT_A.name);
    expect(screen.getByTestId("error").textContent).toBe("none");
  });

  it("deleteProject handles active, non-active, last-project, and failure cases", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.delete).mockResolvedValue(undefined);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    // Delete non-active project -> active remains PROJECT_A
    await latestContext!.deleteProject(PROJECT_B.id);
    await waitFor(() => {
      expect(screen.getByTestId("ids").textContent).toBe(PROJECT_A.id);
    });
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_A.id,
    );

    // Failed delete leaves state unchanged
    vi.mocked(api.projects.delete).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Delete failed",
        isNetworkError: false,
      }),
    );
    await expect(latestContext!.deleteProject(PROJECT_A.id)).rejects.toThrow(
      "Delete failed",
    );
    expect(screen.getByTestId("ids").textContent).toBe(PROJECT_A.id);
    expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);

    // Delete last remaining active project -> clears activeProjectId & localStorage
    await latestContext!.deleteProject(PROJECT_A.id);
    await waitFor(() => {
      expect(screen.getByTestId("ids").textContent).toBe("");
    });
    expect(screen.getByTestId("active-id").textContent).toBe("none");
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
  });

  it("deleteProject selects newest remaining project when deleting active project with others remaining", async () => {
    const PROJECT_C = {
      id: "proj-oldest",
      name: "Webhook Relay",
      ownerId: "user-1",
      createdAt: "2026-11-30T00:00:00.000Z",
      updatedAt: "2026-11-30T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([
      PROJECT_A,
      PROJECT_B,
      PROJECT_C,
    ]);
    vi.mocked(api.projects.delete).mockResolvedValueOnce(undefined);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    await latestContext!.deleteProject(PROJECT_A.id);

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_B.id);
    });
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe(
      PROJECT_B.id,
    );
  });

  it("prevents stale in-flight refreshProjects from overwriting a mutation and supports subsequent refresh", async () => {
    let resolveStaleRefresh!: (value: (typeof PROJECT_A)[]) => void;
    const createdProject = {
      id: "proj-created",
      name: "Created After Refresh Started",
      ownerId: "user-1",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };

    vi.mocked(api.projects.list)
      .mockResolvedValueOnce([PROJECT_A])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStaleRefresh = resolve;
          }),
      )
      .mockResolvedValueOnce([createdProject, PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.create).mockResolvedValueOnce(createdProject);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    // Start an in-flight refresh that resolves late
    const staleRefreshPromise = latestContext!.refreshProjects();
    await latestContext!.createProject({ name: createdProject.name });

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(
        createdProject.id,
      );
    });

    // Late resolution of the older refresh must not overwrite createdProject
    resolveStaleRefresh([PROJECT_A]);
    await staleRefreshPromise;

    expect(screen.getByTestId("active-id").textContent).toBe(
      createdProject.id,
    );
    expect(screen.getByTestId("ids").textContent).toBe(
      `${createdProject.id},${PROJECT_A.id}`,
    );

    // Subsequent refresh still works
    await latestContext!.refreshProjects();
    await waitFor(() => {
      expect(screen.getByTestId("ids").textContent).toBe(
        `${createdProject.id},${PROJECT_A.id},${PROJECT_B.id}`,
      );
    });
  });

  it("createProject resolves and updates in-memory state when localStorage.setItem throws", async () => {
    const createdProject = {
      id: "proj-storage-fail",
      name: "Storage Resilient",
      ownerId: "user-1",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A]);
    vi.mocked(api.projects.create).mockResolvedValueOnce(createdProject);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });

    await expect(
      latestContext!.createProject({ name: "Storage Resilient" }),
    ).resolves.toEqual(createdProject);

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(
        createdProject.id,
      );
    });
    expect(screen.getByTestId("ids").textContent).toBe(
      `${createdProject.id},${PROJECT_A.id}`,
    );
  });

  it("deleteProject resolves and clears in-memory state when localStorage.removeItem throws on last project", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.delete).mockResolvedValue(undefined);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });

    await expect(
      latestContext!.deleteProject(PROJECT_B.id),
    ).resolves.toBeUndefined();
    await expect(
      latestContext!.deleteProject(PROJECT_A.id),
    ).resolves.toBeUndefined();

    expect(api.projects.delete).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.getByTestId("ids").textContent).toBe("");
    });
    expect(screen.getByTestId("active-id").textContent).toBe("none");
  });

  it("supports keyboard navigation, Escape focus restoration, and outside-click dismissal in ProjectSwitcher", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ProjectProvider>
        <TestConsumer />
      </ProjectProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("active-id").textContent).toBe(PROJECT_A.id);
    });

    const trigger = screen.getByRole("button", {
      name: `Active project: ${PROJECT_A.name}`,
    });

    // ArrowDown opens menu and navigates with ArrowDown/ArrowUp/Home/End
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const menu = screen.getByRole("menu", { name: "Project selector menu" });
    const itemA = within(menu).getByRole("menuitemradio", {
      name: PROJECT_A.name,
    });
    const itemB = within(menu).getByRole("menuitemradio", {
      name: PROJECT_B.name,
    });
    expect(document.activeElement).toBe(itemA);

    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(itemB);

    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(itemA);

    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(itemB);

    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(itemA);

    // Escape closes menu and restores focus to trigger
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // ArrowUp opens menu on last item, click/outside mousedown dismisses
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    const reopenedMenu = screen.getByRole("menu", {
      name: "Project selector menu",
    });
    expect(document.activeElement).toBe(
      within(reopenedMenu).getByRole("menuitemradio", { name: PROJECT_B.name }),
    );

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
