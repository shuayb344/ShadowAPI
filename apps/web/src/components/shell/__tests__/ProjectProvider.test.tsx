// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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

function TestConsumer() {
  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading,
    error,
    refreshProjects,
  } = useProjectContext();

  return (
    <div>
      <ProjectSwitcher />
      <div data-testid="loading">{String(isLoading)}</div>
      <div data-testid="error">{error ?? "none"}</div>
      <div data-testid="active-id">{activeProjectId ?? "none"}</div>
      <div data-testid="active-name">{activeProject?.name ?? "none"}</div>
      <div data-testid="count">{projects.length}</div>
      <button type="button" onClick={() => void refreshProjects()}>
        Refresh
      </button>
    </div>
  );
}

describe("ProjectProvider & ProjectSwitcher", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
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
    const select = screen.getByLabelText("Active project") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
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

    const select = screen.getByLabelText("Active project") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: PROJECT_B.id } });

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

    const select = screen.getByLabelText("Active project") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: PROJECT_B.id } });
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
});
