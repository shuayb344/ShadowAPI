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
import { useSearchParams } from "next/navigation";

import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import {
  api,
  ApiError,
  type Endpoint,
  type Project,
  type TestMockExecutionResult,
} from "../../../lib/api";
import RequestTesterPage from "./page";

vi.mock("next/navigation", () => ({
  useSearchParams: vi.fn(),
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
      endpoints: {
        ...actual.api.endpoints,
        list: vi.fn(),
      },
      routes: {
        ...actual.api.routes,
        list: vi.fn(),
      },
      testMock: {
        ...actual.api.testMock,
        execute: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Payments Sandbox",
  ownerId: "user_1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO: Project = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Orders Sandbox",
  ownerId: "user_1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const ENDPOINT_A: Endpoint = {
  id: "33333333-3333-4333-8333-333333333333",
  projectId: PROJECT_ONE.id,
  name: "Checkout API",
  publicId: "ep_checkout123456",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const ENDPOINT_B: Endpoint = {
  id: "44444444-4444-4444-8444-444444444444",
  projectId: PROJECT_ONE.id,
  name: "Webhooks API",
  publicId: "ep_webhooks123456",
  isEnabled: false,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
};

const PROJECT_TWO_ENDPOINT: Endpoint = {
  id: "55555555-5555-4555-8555-555555555555",
  projectId: PROJECT_TWO.id,
  name: "Orders Stream",
  publicId: "ep_orders1234567",
  isEnabled: true,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

function mockProjectContextState(
  overrides: Partial<ReturnType<typeof useProjectContext>> = {},
) {
  const refreshProjects = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useProjectContext).mockReturnValue({
    projects: [PROJECT_ONE, PROJECT_TWO],
    activeProject: PROJECT_ONE,
    activeProjectId: PROJECT_ONE.id,
    setActiveProjectId: vi.fn(),
    isLoading: false,
    error: null,
    refreshProjects,
    createProject: vi.fn(),
    renameProject: vi.fn(),
    deleteProject: vi.fn(),
    ...overrides,
  });
  return { refreshProjects };
}

describe("RequestTesterPage", () => {
  const openCreateProjectMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    window.sessionStorage.clear();
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams() as unknown as ReturnType<typeof useSearchParams>,
    );
    vi.mocked(useProjectDialogs).mockReturnValue({
      openCreateProject: openCreateProjectMock,
      openRenameProject: vi.fn(),
      openDeleteProject: vi.fn(),
    });
    vi.mocked(api.routes.list).mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it("renders RequestBuilder and ResponseInspector, executes validated requests via api.testMock.execute, and displays results", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_A, ENDPOINT_B]);

    const executionResult: TestMockExecutionResult = {
      outcome: "success",
      statusCode: 200,
      statusText: "OK",
      headers: [{ name: "content-type", value: "application/json" }],
      body: '{"ok":true}',
      durationMs: 24,
    };
    vi.mocked(api.testMock.execute).mockResolvedValueOnce(executionResult);

    render(<RequestTesterPage />);

    expect(screen.getByRole("heading", { name: "Request Tester" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "No response yet" })).toBeDefined();

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/orders" },
    });
    fireEvent.change(screen.getByLabelText("Request Body"), {
      target: { value: '{"id":1}' },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText("200 OK")).toBeDefined();
    });

    expect(api.testMock.execute).toHaveBeenCalledTimes(1);
    expect(api.testMock.execute).toHaveBeenCalledWith(
      {
        projectId: PROJECT_ONE.id,
        endpointId: ENDPOINT_A.id,
        path: "/orders",
        method: "POST",
        body: '{"id":1}',
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByText("24 ms")).toBeDefined();
    expect(screen.getByLabelText("Response body").textContent).toBe(
      JSON.stringify({ ok: true }, null, 2),
    );
  });

  it("supports optional ?endpointId= query preselection", async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams(`endpointId=${ENDPOINT_B.id}`) as unknown as ReturnType<
        typeof useSearchParams
      >,
    );
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_A, ENDPOINT_B]);
    vi.mocked(api.testMock.execute).mockResolvedValueOnce({
      outcome: "http_error",
      statusCode: 404,
      statusText: "Not Found",
      headers: [],
      body: '{"error":"Endpoint not found"}',
      durationMs: 6,
    });

    render(<RequestTesterPage />);

    await waitFor(() => {
      const details = screen.getByLabelText("Selected endpoint details");
      expect(within(details).getByText(ENDPOINT_B.name)).toBeDefined();
      expect(within(details).getByText(ENDPOINT_B.publicId)).toBeDefined();
      expect(within(details).getByText("Disabled")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText("404 Not Found")).toBeDefined();
    });

    expect(api.testMock.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: PROJECT_ONE.id,
        endpointId: ENDPOINT_B.id,
      }),
      expect.any(Object),
    );
  });

  it("falls back to the first active-project endpoint when ?endpointId= does not belong to the active project", async () => {
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams(
        `endpointId=${PROJECT_TWO_ENDPOINT.id}`,
      ) as unknown as ReturnType<typeof useSearchParams>,
    );
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_A, ENDPOINT_B]);
    vi.mocked(api.testMock.execute).mockResolvedValueOnce({
      outcome: "success",
      statusCode: 200,
      statusText: "OK",
      headers: [],
      body: '{"ok":true}',
      durationMs: 12,
    });

    render(<RequestTesterPage />);

    await waitFor(() => {
      const details = screen.getByLabelText("Selected endpoint details");
      expect(within(details).getByText(ENDPOINT_A.name)).toBeDefined();
      expect(within(details).getByText(ENDPOINT_A.publicId)).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByText("200 OK")).toBeDefined();
    });

    expect(api.testMock.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: PROJECT_ONE.id,
        endpointId: ENDPOINT_A.id,
      }),
      expect.any(Object),
    );
  });

  it("displays ApiError and generic execution failures inside ResponseInspector", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_A]);
    vi.mocked(api.testMock.execute)
      .mockRejectedValueOnce(
        new ApiError({ status: 401, message: "Authentication required" }),
      )
      .mockRejectedValueOnce(new Error("Unexpected socket drop"));

    render(<RequestTesterPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const responseSection = screen.getByRole("region", {
      name: "Execution Result",
    });
    await waitFor(() => {
      expect(within(responseSection).getByRole("alert").textContent).toBe(
        "Authentication required",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(within(responseSection).getByRole("alert").textContent).toBe(
        "Failed to execute test request.",
      );
    });
  });

  it("cancels an in-flight execution using AbortController when Cancel is clicked", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_A]);

    let capturedSignal!: AbortSignal;
    let rejectOnAbort!: (err: Error) => void;
    vi.mocked(api.testMock.execute).mockImplementationOnce((_payload, options) => {
      capturedSignal = options!.signal!;
      return new Promise((_resolve, reject) => {
        rejectOnAbort = reject;
      });
    });

    render(<RequestTesterPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.getByText("Executing test request...")).toBeDefined();
    expect(capturedSignal.aborted).toBe(false);

    const cancelButton = screen.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancelButton.disabled).toBe(false);

    fireEvent.click(cancelButton);

    expect(capturedSignal.aborted).toBe(true);
    expect(screen.getAllByText("Aborted").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("alert").textContent).toBe(
      "Request was cancelled by client",
    );

    // Ensure late rejection from aborted fetch does not break state
    rejectOnAbort(new DOMException("Aborted", "AbortError"));
    await Promise.resolve();
    expect(screen.getAllByText("Aborted").length).toBeGreaterThanOrEqual(1);
  });

  it("aborts in-flight execution and prevents stale results when switching projects", async () => {
    let executionSignal!: AbortSignal;
    let resolveStaleExecution!: (result: TestMockExecutionResult) => void;

    mockProjectContextState({
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENDPOINT_A])
      .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

    vi.mocked(api.testMock.execute).mockImplementationOnce((_payload, options) => {
      executionSignal = options!.signal!;
      return new Promise((resolve) => {
        resolveStaleExecution = resolve;
      });
    });

    const { rerender } = render(<RequestTesterPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByText("Executing test request...")).toBeDefined();
    expect(executionSignal.aborted).toBe(false);

    // Switch to Project 2 before Project 1's test execution completes
    mockProjectContextState({
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<RequestTesterPage />);

    expect(executionSignal.aborted).toBe(true);
    expect(screen.getByRole("heading", { name: "No response yet" })).toBeDefined();

    // Out-of-order response for Project 1 must never render in Project 2's inspector
    resolveStaleExecution({
      outcome: "success",
      statusCode: 200,
      statusText: "OK",
      headers: [],
      body: '{"staleProject":1}',
      durationMs: 99,
    });
    await Promise.resolve();

    await waitFor(() => {
      expect(screen.getByText(PROJECT_TWO_ENDPOINT.name)).toBeDefined();
    });
    expect(screen.queryByText("200 OK")).toBeNull();
    expect(screen.getByRole("heading", { name: "No response yet" })).toBeDefined();
  });

  it("handles EmptyProjectsState when user has zero projects and triggers openCreateProject", () => {
    mockProjectContextState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
    });

    render(<RequestTesterPage />);

    expect(
      screen.getByRole("heading", { name: "Create your first project" }),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
    expect(openCreateProjectMock).toHaveBeenCalledTimes(1);
    expect(api.endpoints.list).not.toHaveBeenCalled();
  });

  it("renders an open page header without clip-angular and uses Alert for project-loading errors", () => {
    const refreshProjectsMock = vi.fn().mockResolvedValue(undefined);
    mockProjectContextState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      error: "Failed to load workspace projects.",
      refreshProjects: refreshProjectsMock,
    });

    render(<RequestTesterPage />);

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Request Tester",
    });
    expect(heading.className).toContain("type-page-title");

    const headerSection = heading.closest("section") as HTMLElement;
    expect(headerSection.className).toContain("border-b");
    expect(headerSection.className).toContain("border-border");
    expect(headerSection.className).not.toContain("clip-angular");
    expect(headerSection.className).not.toContain("bg-surface");

    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("border-error-border");
    expect(alert.className).toContain("bg-error-bg");
    expect(alert.className).toContain("text-error");
    expect(alert.textContent).toContain("Failed to load workspace projects.");
    expect(alert.closest("section")?.className).not.toContain("clip-angular");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refreshProjectsMock).toHaveBeenCalledTimes(1);
  });
});
