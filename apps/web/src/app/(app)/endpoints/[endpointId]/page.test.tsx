// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useParams, useRouter } from "next/navigation";

import { useProjectDialogs } from "../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../components/shell/ProjectProvider";
import { api, ApiError, type Endpoint, type Project } from "../../../../lib/api";
import EndpointDetailsPage from "./page";

vi.mock("next/navigation", () => ({
  useParams: vi.fn(),
  useRouter: vi.fn(),
}));

vi.mock("../../../../components/shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

vi.mock("../../../../components/shell/AppShell", () => ({
  useProjectDialogs: vi.fn(),
}));

vi.mock("../../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../../lib/api")>(
    "../../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      endpoints: {
        ...actual.api.endpoints,
        get: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      routes: {
        ...actual.api.routes,
        list: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      history: {
        ...actual.api.history,
        list: vi.fn(),
      },
      apiKeys: {
        ...actual.api.apiKeys,
        list: vi.fn(),
      },
      cors: {
        ...actual.api.cors,
        list: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO: Project = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Orders Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const ENDPOINT_ONE: Endpoint = {
  id: ENDPOINT_ONE_ID,
  projectId: PROJECT_ONE.id,
  name: "Checkout API",
  publicId: "ep_9xK2mP4q",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T14:30:00.000Z",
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

describe("EndpointDetailsPage (/endpoints/[endpointId])", () => {
  const pushMock = vi.fn();
  const openCreateProjectMock = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.routes.list).mockResolvedValue([]);
    vi.mocked(api.apiKeys.list).mockResolvedValue([]);
    vi.mocked(api.history.list).mockResolvedValue({
      history: [],
      pagination: { limit: 20, offset: 0, total: 0, hasMore: false },
    });
    vi.mocked(api.cors.list).mockResolvedValue([]);
    vi.mocked(useParams).mockReturnValue({ endpointId: ENDPOINT_ONE_ID });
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
      openCreateProject: openCreateProjectMock,
      openRenameProject: vi.fn(),
      openDeleteProject: vi.fn(),
    });
  });

  afterEach(() => {
    cleanup();
  });

  describe("Project states", () => {
    it("shows loading state while projects are loading and does not fetch endpoint", () => {
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
        isLoading: true,
      });

      render(<EndpointDetailsPage />);

      expect(screen.getByRole("status").textContent).toBe("Loading projects...");
      expect(api.endpoints.get).not.toHaveBeenCalled();
    });

    it("shows project error alert and calls refreshProjects on Retry", () => {
      const refreshProjectsMock = vi.fn();
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
        error: "Failed to load projects",
        refreshProjects: refreshProjectsMock,
      });

      render(<EndpointDetailsPage />);

      expect(screen.getByRole("alert").textContent).toBe("Failed to load projects");
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(refreshProjectsMock).toHaveBeenCalledTimes(1);
      expect(api.endpoints.get).not.toHaveBeenCalled();
    });

    it("renders EmptyProjectsState when no projects exist", () => {
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
      });

      render(<EndpointDetailsPage />);

      expect(
        screen.getByRole("heading", { name: "Create your first project" }),
      ).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
      expect(openCreateProjectMock).toHaveBeenCalledTimes(1);
      expect(api.endpoints.get).not.toHaveBeenCalled();
    });
  });

  describe("Endpoint loading, invalid ID, not found, and error states", () => {
    it("shows loading state while fetching endpoint", async () => {
      let resolveGet!: (endpoint: Endpoint) => void;
      vi.mocked(api.endpoints.get).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveGet = resolve;
          }),
      );
      mockProjectState();

      render(<EndpointDetailsPage />);

      expect(screen.getByRole("status").textContent).toBe("Loading endpoint...");
      expect(api.endpoints.get).toHaveBeenCalledWith(
        PROJECT_ONE.id,
        ENDPOINT_ONE_ID,
        { signal: expect.any(AbortSignal) },
      );

      resolveGet(ENDPOINT_ONE);
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });
    });

    it("shows friendly invalid endpoint state for malformed IDs without calling API", () => {
      vi.mocked(useParams).mockReturnValue({ endpointId: "not-a-uuid" });
      mockProjectState();

      render(<EndpointDetailsPage />);

      expect(
        screen.getByRole("heading", { name: "Invalid endpoint ID" }),
      ).toBeDefined();
      expect(
        screen.getByRole("link", { name: "Back to Endpoints" }).getAttribute("href"),
      ).toBe("/endpoints");
      expect(api.endpoints.get).not.toHaveBeenCalled();
    });

    it("shows Not Found state on 404 with Back to Endpoints link", async () => {
      vi.mocked(api.endpoints.get).mockRejectedValueOnce(
        new ApiError({
          status: 404,
          message: "Resource not found",
          isNetworkError: false,
        }),
      );
      mockProjectState();

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Endpoint not found" }),
        ).toBeDefined();
      });

      const backLinks = screen.getAllByRole("link", { name: /Back to Endpoints/i });
      expect(backLinks.length).toBeGreaterThanOrEqual(1);
      expect(backLinks[0].getAttribute("href")).toBe("/endpoints");
    });

    it("shows server and network errors with working Retry", async () => {
      vi.mocked(api.endpoints.get)
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Internal server error",
            isNetworkError: false,
          }),
        )
        .mockRejectedValueOnce(
          new ApiError({
            status: null,
            message: "Network request failed",
            isNetworkError: true,
          }),
        )
        .mockResolvedValueOnce(ENDPOINT_ONE);
      mockProjectState();

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Internal server error",
        );
      });

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Network request failed",
        );
      });

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });
      expect(api.endpoints.get).toHaveBeenCalledTimes(3);
    });
  });

  describe("Populated details, copy, toggle, rename, and delete", () => {
    beforeEach(() => {
      mockProjectState();
      vi.mocked(api.endpoints.get).mockResolvedValue(ENDPOINT_ONE);
    });

    it("renders endpoint header, status badge, metadata, mock path, and copy public ID", async () => {
      const writeTextMock = vi.fn().mockResolvedValueOnce(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      expect(screen.getByText(/Project: Payments Sandbox/)).toBeDefined();
      expect(screen.getByText("Enabled", { selector: "span" })).toBeDefined();
      expect(screen.getByText(ENDPOINT_ONE.publicId)).toBeDefined();
      expect(screen.getByText(ENDPOINT_ONE.id)).toBeDefined();
      expect(screen.getByText(`/mock/${ENDPOINT_ONE.publicId}`)).toBeDefined();
      expect(
        screen.getByRole("link", { name: /Back to Endpoints/i }).getAttribute("href"),
      ).toBe("/endpoints");

      fireEvent.click(screen.getByRole("button", { name: "Copy public ID" }));
      expect(writeTextMock).toHaveBeenCalledWith(ENDPOINT_ONE.publicId);
      await waitFor(() => {
        expect(screen.getByRole("status").textContent).toBe("Copied");
      });
    });

    it("shows Copy failed status when clipboard write rejects", async () => {
      const writeTextMock = vi
        .fn()
        .mockRejectedValueOnce(new Error("Clipboard permission denied"));
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Copy public ID" }));
      await waitFor(() => {
        expect(screen.getByRole("status").textContent).toBe("Copy failed");
      });
    });

    it("toggles enabled/disabled status, prevents duplicate clicks, and preserves data on error", async () => {
      let resolveEnable!: (endpoint: Endpoint) => void;
      const disabledEndpoint: Endpoint = { ...ENDPOINT_ONE, isEnabled: false };
      const reenabledEndpoint: Endpoint = { ...ENDPOINT_ONE, isEnabled: true };

      vi.mocked(api.endpoints.update)
        .mockResolvedValueOnce(disabledEndpoint)
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Failed to toggle status",
            isNetworkError: false,
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveEnable = resolve;
            }),
        );

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Disable" })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      // Disable endpoint
      fireEvent.click(screen.getByRole("button", { name: "Disable" }));
      await waitFor(() => {
        expect(api.endpoints.update).toHaveBeenCalledWith(
          PROJECT_ONE.id,
          ENDPOINT_ONE.id,
          { isEnabled: false },
        );
      });
      await waitFor(() => {
        expect(screen.getByText("Disabled", { selector: "span" })).toBeDefined();
        expect(screen.getByRole("button", { name: "Enable" })).toBeDefined();
      });

      // Toggle error preserves existing endpoint data
      fireEvent.click(screen.getByRole("button", { name: "Enable" }));
      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Failed to toggle status",
        );
      });
      expect(
        screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
      ).toBeDefined();
      expect(screen.getByText("Disabled", { selector: "span" })).toBeDefined();

      // Duplicate toggle protection while pending
      const enableBtn = screen.getByRole("button", { name: "Enable" });
      fireEvent.click(enableBtn);
      fireEvent.click(enableBtn);
      expect(api.endpoints.update).toHaveBeenCalledTimes(3);
      expect(screen.getByRole("status").textContent).toBe("Enabling...");

      resolveEnable(reenabledEndpoint);
      await waitFor(() => {
        expect(screen.getByText("Enabled", { selector: "span" })).toBeDefined();
      });
    });

    it("updates displayed endpoint after RenameEndpointDialog succeeds", async () => {
      const renamedEndpoint: Endpoint = {
        ...ENDPOINT_ONE,
        name: "Checkout v2",
      };
      vi.mocked(api.endpoints.update).mockResolvedValueOnce(renamedEndpoint);

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Rename" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Rename" }));
      expect(
        screen.getByRole("dialog", { name: "Rename Endpoint" }),
      ).toBeDefined();

      fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
        target: { value: "Checkout v2" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Checkout v2" }),
        ).toBeDefined();
      });
    });

    it("navigates back to /endpoints after DeleteEndpointDialog succeeds", async () => {
      vi.mocked(api.endpoints.delete).mockResolvedValueOnce(undefined);

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Delete" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(
        screen.getByRole("dialog", { name: "Delete Endpoint?" }),
      ).toBeDefined();

      fireEvent.change(
        screen.getByLabelText(
          new RegExp(`Type ${ENDPOINT_ONE.name} to confirm deletion`),
        ),
        { target: { value: ENDPOINT_ONE.name } },
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Endpoint" }));

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/endpoints");
      });
    });
  });

  describe("Project switching, stale suppression, dialog close, and unmount", () => {
    it("hides previous endpoint, aborts pending get, suppresses stale response, and closes open dialogs on project switch", async () => {
      let resolveProjectOne!: (endpoint: Endpoint) => void;
      let capturedSignalOne!: AbortSignal;

      vi.mocked(api.endpoints.get)
        .mockResolvedValueOnce(ENDPOINT_ONE)
        .mockImplementationOnce((_projectId, _endpointId, options) => {
          capturedSignalOne = options?.signal as AbortSignal;
          return new Promise((resolve) => {
            resolveProjectOne = resolve;
          });
        })
        .mockRejectedValueOnce(
          new ApiError({
            status: 404,
            message: "Resource not found",
            isNetworkError: false,
          }),
        );

      // Render Project 1 with loaded endpoint and open Rename dialog
      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      const { rerender } = render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Rename" }));
      expect(
        screen.getByRole("dialog", { name: "Rename Endpoint" }),
      ).toBeDefined();

      // Switch to Project 2 -> dialog closes immediately, previous endpoint is never shown
      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointDetailsPage />);

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByText(ENDPOINT_ONE.name)).toBeNull();
      expect(capturedSignalOne.aborted).toBe(false);
      expect(screen.getByRole("status").textContent).toBe("Loading endpoint...");

      // Switch back to Project 1 (which 404s) while Project 2 request is pending -> aborts Project 2 request
      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      rerender(<EndpointDetailsPage />);
      expect(capturedSignalOne.aborted).toBe(true);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Endpoint not found" }),
        ).toBeDefined();
      });

      // Late resolution from Project 2 must not overwrite the current view
      resolveProjectOne({ ...ENDPOINT_ONE, projectId: PROJECT_TWO.id });
      await Promise.resolve();
      await Promise.resolve();

      expect(
        screen.getByRole("heading", { name: "Endpoint not found" }),
      ).toBeDefined();
    });

    it("suppresses stale toggle update when project switches while toggle is pending", async () => {
      let resolveToggle!: (endpoint: Endpoint) => void;

      vi.mocked(api.endpoints.get)
        .mockResolvedValueOnce(ENDPOINT_ONE)
        .mockRejectedValueOnce(
          new ApiError({
            status: 404,
            message: "Resource not found",
            isNetworkError: false,
          }),
        );
      vi.mocked(api.endpoints.update).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveToggle = resolve;
          }),
      );

      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      const { rerender } = render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Disable" })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Disable" }));

      // Switch to Project 2 while toggle is pending
      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Endpoint not found" }),
        ).toBeDefined();
      });

      resolveToggle({ ...ENDPOINT_ONE, isEnabled: false });
      await Promise.resolve();
      await Promise.resolve();

      expect(
        screen.getByRole("heading", { name: "Endpoint not found" }),
      ).toBeDefined();
      expect(screen.queryByText(ENDPOINT_ONE.name)).toBeNull();
    });

    it("aborts pending get and ignores late resolution after unmount", async () => {
      let resolveGet!: (endpoint: Endpoint) => void;
      let capturedSignal!: AbortSignal;

      vi.mocked(api.endpoints.get).mockImplementationOnce(
        (_projectId, _endpointId, options) => {
          capturedSignal = options?.signal as AbortSignal;
          return new Promise((resolve) => {
            resolveGet = resolve;
          });
        },
      );

      mockProjectState();
      const { unmount } = render(<EndpointDetailsPage />);

      expect(capturedSignal.aborted).toBe(false);
      unmount();
      expect(capturedSignal.aborted).toBe(true);

      resolveGet(ENDPOINT_ONE);
      await Promise.resolve();
      await Promise.resolve();

      expect(pushMock).not.toHaveBeenCalled();
    });

    it("ignores pending toggle update after unmount", async () => {
      let resolveToggle!: (endpoint: Endpoint) => void;

      vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);
      vi.mocked(api.endpoints.update).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveToggle = resolve;
          }),
      );

      mockProjectState();
      const { unmount } = render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Disable" })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Disable" }));
      unmount();

      resolveToggle({ ...ENDPOINT_ONE, isEnabled: false });
      await Promise.resolve();
      await Promise.resolve();

      expect(pushMock).not.toHaveBeenCalled();
    });

    it("clears previous endpoint visibility when route param changes to an invalid UUID", async () => {
      vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);
      mockProjectState();

      const { rerender } = render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });

      vi.mocked(useParams).mockReturnValue({ endpointId: "invalid-uuid" });
      rerender(<EndpointDetailsPage />);

      expect(
        screen.getByRole("heading", { name: "Invalid endpoint ID" }),
      ).toBeDefined();
      expect(
        screen.queryByRole("heading", { name: ENDPOINT_ONE.name }),
      ).toBeNull();
      expect(screen.queryByText(ENDPOINT_ONE.publicId)).toBeNull();
      expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    });

    it("renders project-selection state and clears previous endpoint visibility when activeProjectId becomes null", async () => {
      vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);
      mockProjectState();

      const { rerender } = render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
        ).toBeDefined();
      });

      mockProjectState({
        projects: [PROJECT_ONE],
        activeProject: null,
        activeProjectId: null,
      });
      rerender(<EndpointDetailsPage />);

      expect(
        screen.getByRole("heading", { name: "No active project selected" }),
      ).toBeDefined();
      expect(
        screen.getByText(
          "Select a project from the workspace switcher to view endpoint details.",
        ),
      ).toBeDefined();
      expect(
        screen.queryByRole("heading", { name: ENDPOINT_ONE.name }),
      ).toBeNull();
      expect(screen.queryByText(ENDPOINT_ONE.publicId)).toBeNull();
      expect(
        screen.queryByRole("heading", { name: "Endpoint Metadata" }),
      ).toBeNull();
      expect(screen.queryByText("Enabled")).toBeNull();
      expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
      expect(
        screen.queryByRole("heading", { name: "Request History" }),
      ).toBeNull();
    });

    it("renders the Request History section underneath EndpointRoutesSection for a loaded endpoint", async () => {
      mockProjectState();
      vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);
      vi.mocked(api.history.list).mockResolvedValueOnce({
        history: [
          {
            id: "hist-page-1",
            projectId: PROJECT_ONE.id,
            endpointId: ENDPOINT_ONE.id,
            routeId: null,
            scenarioId: null,
            scenarioName: null,
            httpMethod: "GET",
            path: "/health",
            statusCode: 200,
            durationMs: 12,
            delayMs: 0,
            matched: true,
            failureType: null,
            createdAt: "2026-12-01T10:00:00.000Z",
          },
        ],
        pagination: { limit: 20, offset: 0, total: 1, hasMore: false },
      });

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "Request History" }),
        ).toBeDefined();
        expect(screen.getByText("/health")).toBeDefined();
      });
      expect(api.history.list).toHaveBeenCalledWith(
        PROJECT_ONE.id,
        ENDPOINT_ONE.id,
        { limit: 20, offset: 0 },
        { signal: expect.any(AbortSignal) },
      );
    });

    it("renders the API Keys section between Routes and Request History and loads keys for the endpoint", async () => {
      mockProjectState();
      vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);
      vi.mocked(api.apiKeys.list).mockResolvedValueOnce([
        {
          id: "key-page-1",
          endpointId: ENDPOINT_ONE.id,
          name: "CI Key",
          keyPrefix: "sh_live_8F1aBc9d...",
          expiresAt: null,
          revokedAt: null,
          createdAt: "2026-12-01T10:00:00.000Z",
        },
      ]);

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("heading", { name: "API Keys" })).toBeDefined();
      });
      await waitFor(() => {
        expect(screen.getByText("CI Key")).toBeDefined();
      });

      const apiKeysHeading = screen.getByRole("heading", { name: "API Keys" });
      const routesHeading = screen.getByRole("heading", { name: "Routes" });
      const historyHeading = screen.getByRole("heading", {
        name: "Request History",
      });

      // Node.DOCUMENT_POSITION_FOLLOWING === 4
      expect(routesHeading.compareDocumentPosition(apiKeysHeading)).toBe(4);
      expect(apiKeysHeading.compareDocumentPosition(historyHeading)).toBe(4);

      expect(api.apiKeys.list).toHaveBeenCalledWith(
        PROJECT_ONE.id,
        ENDPOINT_ONE.id,
        { signal: expect.any(AbortSignal) },
      );
    });

    it("preserves full long endpoint, project, and publicId content with responsive wrapping guards", async () => {
      const longProject: Project = {
        ...PROJECT_ONE,
        name: "VeryLongEnterpriseWorkspaceNameWithoutBreakpointsForOverflowTesting",
      };
      const longPublicId = "ep_very_long_unbroken_public_identifier_1234567890abcdef";
      const longEndpoint: Endpoint = {
        ...ENDPOINT_ONE,
        name: "EnterpriseWebhookIngestionAndRetryOrchestratorEndpointService",
        publicId: longPublicId,
      };

      mockProjectState({
        projects: [longProject],
        activeProject: longProject,
        activeProjectId: longProject.id,
      });
      vi.mocked(api.endpoints.get).mockResolvedValueOnce(longEndpoint);

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: longEndpoint.name }),
        ).toBeDefined();
      });

      const backLink = screen.getByRole("link", { name: /Back to Endpoints/i });
      expect(backLink.className).toContain("min-h-[36px]");
      expect(backLink.className).toContain("shrink-0");
      expect(backLink.className).toContain("whitespace-nowrap");

      const projectEyebrow = screen.getByText(`Project: ${longProject.name}`);
      expect(projectEyebrow.className).toContain("truncate");
      expect(projectEyebrow.className).toContain("max-w-full");
      expect(projectEyebrow.className).toContain("sm:text-right");
      expect(backLink.parentElement).toBe(projectEyebrow.parentElement);
      expect(backLink.parentElement?.className).toContain("flex-col");
      expect(backLink.parentElement?.className).toContain("sm:flex-row");
      expect(backLink.parentElement?.className).toContain("sm:justify-between");

      const heading = screen.getByRole("heading", { name: longEndpoint.name });
      expect(heading.className).toContain("break-words");
      expect(heading.className).toContain("text-2xl");
      expect(heading.className).toContain("font-bold");
      expect(heading.className).toContain("sm:text-3xl");
      const statusBadge = screen.getByText("Enabled", { selector: "span" });
      expect(heading.parentElement).toBe(statusBadge.parentElement);
      expect(statusBadge.className).toContain("shrink-0");

      const publicIdCode = screen.getByText(longPublicId);
      expect(publicIdCode.className).toContain("break-all");

      const mockPathCode = screen.getByText(`/mock/${longPublicId}`);
      expect(mockPathCode.className).toContain("break-all");

      for (const actionName of ["Disable", "Rename", "Delete"]) {
        const actionBtn = screen.getByRole("button", { name: actionName });
        expect(actionBtn.className).toContain("h-9");
        expect(actionBtn.className).toContain("px-3");
        expect(actionBtn.className).toContain("whitespace-nowrap");
        expect(actionBtn.className).toContain("sm:h-8");
      }
      expect(
        screen.getByRole("button", { name: "Delete" }).className,
      ).toContain("text-error");
    });
  });
});
