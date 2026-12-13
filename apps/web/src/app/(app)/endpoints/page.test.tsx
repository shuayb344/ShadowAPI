// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { api, ApiError, type Endpoint, type Project } from "../../../lib/api";
import EndpointsPage from "./page";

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
        create: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE: Project = {
  id: "proj-1",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO: Project = {
  id: "proj-2",
  name: "Orders Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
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
  isEnabled: false,
  createdAt: "2026-12-02T12:00:00.000Z",
  updatedAt: "2026-12-02T12:00:00.000Z",
};

const ENDPOINT_THREE: Endpoint = {
  id: "ep-3",
  projectId: PROJECT_ONE.id,
  name: "Refunds API",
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

describe("EndpointsPage (/endpoints)", () => {
  const openCreateProjectMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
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
    it("displays loading state while projects are loading and does not fetch endpoints", () => {
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
        isLoading: true,
      });

      render(<EndpointsPage />);

      expect(screen.getByRole("heading", { name: "Endpoints" })).toBeDefined();
      expect(screen.getByRole("status").textContent).toBe("Loading projects...");
      expect(
        (screen.getByRole("button", { name: "Create Endpoint" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      expect(api.endpoints.list).not.toHaveBeenCalled();
    });

    it("displays project error alert and invokes refreshProjects on Retry", () => {
      const refreshProjectsMock = vi.fn();
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
        error: "Failed to load projects",
        refreshProjects: refreshProjectsMock,
      });

      render(<EndpointsPage />);

      expect(screen.getByRole("alert").textContent).toBe("Failed to load projects");
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(refreshProjectsMock).toHaveBeenCalledTimes(1);
      expect(api.endpoints.list).not.toHaveBeenCalled();
    });

    it("renders EmptyProjectsState when user has no projects and opens project creation dialog", () => {
      mockProjectState({
        projects: [],
        activeProject: null,
        activeProjectId: null,
      });

      render(<EndpointsPage />);

      expect(
        screen.getByRole("heading", { name: "Create your first project" }),
      ).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
      expect(openCreateProjectMock).toHaveBeenCalledTimes(1);
      expect(api.endpoints.list).not.toHaveBeenCalled();
    });
  });

  describe("Endpoint loading, error, retry, and empty states", () => {
    it("shows loading state while fetching endpoints and renders empty state when list is empty", async () => {
      let resolveList!: (list: Endpoint[]) => void;
      vi.mocked(api.endpoints.list).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveList = resolve;
          }),
      );
      mockProjectState();

      render(<EndpointsPage />);

      expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");
      expect(api.endpoints.list).toHaveBeenCalledWith(PROJECT_ONE.id, {
        signal: expect.any(AbortSignal),
      });

      resolveList([]);
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "No endpoints yet" }),
        ).toBeDefined();
      });

      expect(
        screen.queryByRole("heading", { name: "Create your first project" }),
      ).toBeNull();
      expect(screen.getAllByRole("button", { name: "Create Endpoint" }).length).toBe(2);
    });

    it("shows error alert on fetch failure and retries when Retry is clicked", async () => {
      vi.mocked(api.endpoints.list)
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Unable to load endpoints",
            isNetworkError: false,
          }),
        )
        .mockResolvedValueOnce([ENDPOINT_ONE]);
      mockProjectState();

      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Unable to load endpoints",
        );
      });

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });
      expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    });
  });

  describe("Populated registry, search, filtering, and navigation", () => {
    beforeEach(() => {
      mockProjectState();
      vi.mocked(api.endpoints.list).mockResolvedValue([
        ENDPOINT_ONE,
        ENDPOINT_TWO,
        ENDPOINT_THREE,
      ]);
    });

    it("renders populated semantic table with status badges, dates, and Details links", async () => {
      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByRole("table", { name: "Endpoints" })).toBeDefined();
      });

      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.getByText("ep_9xK2mP4q")).toBeDefined();
      expect(screen.getByText("Dec 1, 2026")).toBeDefined();

      // Approved design-system alignment: page title + semantic status triple.
      expect(screen.getByRole("heading", { name: "Endpoints" }).className).toContain(
        "type-page-title",
      );
      expect(screen.getByText("Enabled", { selector: "span" }).className).toContain(
        "bg-success-bg",
      );
      expect(screen.getByText("Enabled", { selector: "span" }).className).toContain(
        "border-success-border",
      );
      expect(screen.getByText("Billing Webhook")).toBeDefined();
      expect(screen.getByText("ep_4vN8wR1t")).toBeDefined();

      const detailLinks = screen.getAllByRole("link", { name: /Details for/i });
      expect(detailLinks.length).toBe(3);
      expect(detailLinks[0].getAttribute("href")).toBe(`/endpoints/${ENDPOINT_ONE.id}`);
      expect(detailLinks[1].getAttribute("href")).toBe(`/endpoints/${ENDPOINT_TWO.id}`);
      expect(detailLinks[2].getAttribute("href")).toBe(`/endpoints/${ENDPOINT_THREE.id}`);
    });

    it("configures progressive responsive column visibility on headers and body cells, wrapping/truncation caps, and Details links", async () => {
      const longProject = {
        ...PROJECT_ONE,
        name: "VeryLongEnterpriseWorkspaceNameWithoutSpacesForResponsiveHeaderCheck",
      };
      mockProjectState({
        projects: [longProject],
        activeProject: longProject,
        activeProjectId: longProject.id,
      });
      vi.mocked(api.endpoints.list).mockResolvedValueOnce([
        {
          ...ENDPOINT_ONE,
          name: "VeryLongUnbrokenEndpointNameForMobileAndLaptopWrappingCheck",
          publicId: "ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
        },
      ]);

      render(<EndpointsPage />);

      const table = await screen.findByRole("table", { name: "Endpoints" });
      expect(table.className).not.toContain("min-w-[640px]");

      // Header protects against long project names shrinking the Create Endpoint CTA
      const eyebrow = screen.getByText(`Project: ${longProject.name}`);
      expect(eyebrow.className).toContain("truncate");
      expect(eyebrow.parentElement?.className).toContain("min-w-0");
      expect(
        screen.getByRole("button", { name: "Create Endpoint" }).className,
      ).toContain("shrink-0");

      // Header cells: Name, Status, and Actions remain visible; Public ID reveals at sm and Created at xl
      const nameHeader = screen.getByRole("columnheader", { name: "Name" });
      const publicIdHeader = screen.getByRole("columnheader", {
        name: "Public ID",
      });
      const statusHeader = screen.getByRole("columnheader", { name: "Status" });
      const createdHeader = screen.getByRole("columnheader", {
        name: "Created",
      });
      const actionsHeader = screen.getByRole("columnheader", {
        name: "Actions",
      });

      expect(nameHeader.className).not.toContain("hidden");
      expect(statusHeader.className).not.toContain("hidden");
      expect(actionsHeader.className).not.toContain("hidden");
      expect(publicIdHeader.className).toContain("hidden");
      expect(publicIdHeader.className).toContain("sm:table-cell");
      expect(createdHeader.className).toContain("hidden");
      expect(createdHeader.className).toContain("xl:table-cell");
      expect(createdHeader.className).toContain("whitespace-nowrap");

      // Body cells match header visibility breakpoints
      const bodyRow = table.querySelector("tbody tr");
      expect(bodyRow).not.toBeNull();
      const cells = bodyRow!.querySelectorAll("td");
      expect(cells).toHaveLength(5);

      const [nameCell, publicIdCell, statusCell, createdCell, actionsCell] =
        Array.from(cells);
      expect(nameCell.className).not.toContain("hidden");
      expect(statusCell.className).not.toContain("hidden");
      expect(actionsCell.className).not.toContain("hidden");
      expect(publicIdCell.className).toContain("hidden");
      expect(publicIdCell.className).toContain("sm:table-cell");
      expect(createdCell.className).toContain("hidden");
      expect(createdCell.className).toContain("xl:table-cell");
      expect(createdCell.className).toContain("whitespace-nowrap");

      const endpointNameNode = screen.getByText(
        "VeryLongUnbrokenEndpointNameForMobileAndLaptopWrappingCheck",
      );
      expect(endpointNameNode.className).toContain("max-w-[110px]");
      expect(endpointNameNode.className).toContain("sm:max-w-[150px]");
      expect(endpointNameNode.className).toContain("break-words");

      const publicIdNode = screen.getByText(
        "ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
      );
      expect(publicIdNode.className).toContain("max-w-[140px]");
      expect(publicIdNode.className).toContain("truncate");
      expect(publicIdNode.getAttribute("title")).toBe(
        "ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
      );

      const detailLink = screen.getByRole("link", { name: /Details for/i });
      expect(detailLink.getAttribute("href")).toBe(
        `/endpoints/${ENDPOINT_ONE.id}`,
      );
      // Row actions share one compact 32px icon style, aligned in the row.
      expect(detailLink.className).toContain("h-8");
      expect(detailLink.className).toContain("w-8");
      expect(detailLink.className).toContain("hover:bg-surface-hover");
      expect(detailLink.className).not.toContain("border");
    });

    it("filters case-insensitively by name and public ID", async () => {
      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      const searchInput = screen.getByLabelText(/Search endpoints/i);

      // Name search (case-insensitive)
      fireEvent.change(searchInput, { target: { value: "checkout" } });
      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.queryByText("Billing Webhook")).toBeNull();
      expect(screen.queryByText("Refunds API")).toBeNull();

      // Public ID search (case-insensitive)
      fireEvent.change(searchInput, { target: { value: "EP_4VN8" } });
      expect(screen.queryByText("Checkout API")).toBeNull();
      expect(screen.getByText("Billing Webhook")).toBeDefined();
      expect(screen.queryByText("Refunds API")).toBeNull();
    });

    it("filters by Enabled/Disabled status, combines with search, and clears filters on no-results", async () => {
      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      const searchInput = screen.getByLabelText(/Search endpoints/i) as HTMLInputElement;
      const statusSelect = screen.getByLabelText(/Status/i) as HTMLSelectElement;

      // Enabled filter
      fireEvent.change(statusSelect, { target: { value: "enabled" } });
      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.queryByText("Billing Webhook")).toBeNull();
      expect(screen.queryByText("Refunds API")).toBeNull();

      // Disabled filter
      fireEvent.change(statusSelect, { target: { value: "disabled" } });
      expect(screen.queryByText("Checkout API")).toBeNull();
      expect(screen.getByText("Billing Webhook")).toBeDefined();
      expect(screen.getByText("Refunds API")).toBeDefined();

      // Combined search + status filter ("API" + "disabled" -> only Refunds API)
      fireEvent.change(searchInput, { target: { value: "api" } });
      expect(screen.queryByText("Checkout API")).toBeNull();
      expect(screen.queryByText("Billing Webhook")).toBeNull();
      expect(screen.getByText("Refunds API")).toBeDefined();

      // No results state + Clear Filters
      fireEvent.change(searchInput, { target: { value: "nonexistent-match" } });
      expect(
        screen.getByText("No endpoints match your current search or status filter."),
      ).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));

      expect(searchInput.value).toBe("");
      expect(statusSelect.value).toBe("all");
      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.getByText("Billing Webhook")).toBeDefined();
      expect(screen.getByText("Refunds API")).toBeDefined();
    });
  });

  describe("Create dialog integration and stale request protection", () => {
    it("opens CreateEndpointDialog and refreshes the active project list after creation", async () => {
      const createdEndpoint: Endpoint = {
        id: "ep-new",
        projectId: PROJECT_ONE.id,
        name: "Notifications API",
        publicId: "ep_new123",
        isEnabled: true,
        createdAt: "2026-12-05T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
      };

      mockProjectState();
      vi.mocked(api.endpoints.list)
        .mockResolvedValueOnce([ENDPOINT_ONE])
        .mockResolvedValueOnce([createdEndpoint, ENDPOINT_ONE]);
      vi.mocked(api.endpoints.create).mockResolvedValueOnce(createdEndpoint);

      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
      expect(
        screen.getByRole("dialog", { name: "Create Endpoint" }),
      ).toBeDefined();

      fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
        target: { value: "Notifications API" },
      });
      const dialogCreateButtons = screen.getAllByRole("button", {
        name: "Create Endpoint",
      });
      fireEvent.click(dialogCreateButtons[dialogCreateButtons.length - 1]);

      await waitFor(() => {
        expect(api.endpoints.create).toHaveBeenCalledWith(PROJECT_ONE.id, {
          name: "Notifications API",
        });
      });

      await waitFor(() => {
        expect(screen.getByText("Notifications API")).toBeDefined();
      });
      expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    });

    it("aborts pending request, clears filters, and suppresses stale responses when switching projects", async () => {
      let resolveProjectOne!: (list: Endpoint[]) => void;
      let rejectProjectOneError!: (err: Error) => void;
      let capturedSignalOne!: AbortSignal;

      vi.mocked(api.endpoints.list)
        .mockImplementationOnce((_projectId, options) => {
          capturedSignalOne = options?.signal as AbortSignal;
          return new Promise((resolve) => {
            resolveProjectOne = resolve;
          });
        })
        .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT])
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectProjectOneError = reject;
            }),
        )
        .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      const { rerender } = render(<EndpointsPage />);

      expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");
      expect(capturedSignalOne.aborted).toBe(false);

      // Switch to Project 2 while Project 1 request is pending
      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointsPage />);

      expect(capturedSignalOne.aborted).toBe(true);
      await waitFor(() => {
        expect(screen.getByText("Orders Stream")).toBeDefined();
      });

      // Late resolution from Project 1 must not overwrite Project 2's endpoints
      resolveProjectOne([ENDPOINT_ONE]);
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.getByText("Orders Stream")).toBeDefined();
      expect(screen.queryByText("Checkout API")).toBeNull();

      // Now switch back to Project 1 with a failing request, then switch to Project 2 before it rejects
      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      rerender(<EndpointsPage />);

      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Orders Stream")).toBeDefined();
      });

      rejectProjectOneError(
        new ApiError({
          status: 500,
          message: "Stale project error",
          isNetworkError: false,
        }),
      );
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Orders Stream")).toBeDefined();
    });

    it("resets search and status filters when active project changes", async () => {
      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      vi.mocked(api.endpoints.list)
        .mockResolvedValueOnce([ENDPOINT_ONE, ENDPOINT_TWO])
        .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

      const { rerender } = render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      fireEvent.change(screen.getByLabelText(/Search endpoints/i), {
        target: { value: "Checkout" },
      });
      fireEvent.change(screen.getByLabelText(/Status/i), {
        target: { value: "enabled" },
      });

      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Orders Stream")).toBeDefined();
      });

      expect((screen.getByLabelText(/Search endpoints/i) as HTMLInputElement).value).toBe(
        "",
      );
      expect((screen.getByLabelText(/Status/i) as HTMLSelectElement).value).toBe(
        "all",
      );
    });

    it("suppresses stale creation refresh when active project switches while create is pending", async () => {
      let resolveCreate!: (endpoint: Endpoint) => void;
      vi.mocked(api.endpoints.list)
        .mockResolvedValueOnce([ENDPOINT_ONE])
        .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);
      vi.mocked(api.endpoints.create).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCreate = resolve;
          }),
      );

      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      const { rerender } = render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
      fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
        target: { value: "Stale Created API" },
      });
      const createButtons = screen.getAllByRole("button", {
        name: "Create Endpoint",
      });
      fireEvent.click(createButtons[createButtons.length - 1]);

      // Switch active project while create is pending -> dialog closes
      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointsPage />);

      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => {
        expect(screen.getByText("Orders Stream")).toBeDefined();
      });
      expect(api.endpoints.list).toHaveBeenCalledTimes(2);

      // Resolving stale create must not trigger another list refresh for Project 1
      resolveCreate({
        id: "ep-stale",
        projectId: PROJECT_ONE.id,
        name: "Stale Created API",
        publicId: "ep_stale123",
        isEnabled: true,
        createdAt: "2026-12-05T00:00:00.000Z",
        updatedAt: "2026-12-05T00:00:00.000Z",
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(api.endpoints.list).toHaveBeenCalledTimes(2);
    });

    it("never renders previous project endpoints after switching and closes an open create dialog", async () => {
      let resolveProjectTwo!: (list: Endpoint[]) => void;

      vi.mocked(api.endpoints.list)
        .mockResolvedValueOnce([ENDPOINT_ONE])
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveProjectTwo = resolve;
            }),
        );

      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });
      const { rerender } = render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByText("Checkout API")).toBeDefined();
      });

      // Open create dialog on Project 1
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
      expect(
        screen.getByRole("dialog", { name: "Create Endpoint" }),
      ).toBeDefined();

      // Switch to Project 2 while Project 2 fetch is still pending
      mockProjectState({ activeProject: PROJECT_TWO, activeProjectId: PROJECT_TWO.id });
      rerender(<EndpointsPage />);

      // Previous project's rows must not appear and create dialog must be closed
      expect(screen.queryByText("Checkout API")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");

      resolveProjectTwo([PROJECT_TWO_ENDPOINT]);
      await waitFor(() => {
        expect(screen.getByText("Orders Stream")).toBeDefined();
      });
      expect(screen.queryByText("Checkout API")).toBeNull();
    });
  });
});
