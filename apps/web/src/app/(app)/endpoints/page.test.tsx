// @vitest-environment happy-dom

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
        update: vi.fn(),
        delete: vi.fn(),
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
      expect(screen.queryByRole("button", { name: "Create Endpoint" })).toBeNull();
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
      expect(screen.getAllByRole("button", { name: "Create Endpoint" }).length).toBe(1);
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

    it("renders telemetry summary, populated workbench rows, status badges, dates, and deep links", async () => {
      render(<EndpointsPage />);

      await waitFor(() => {
        expect(screen.getByRole("table", { name: "Endpoints" })).toBeDefined();
      });

      const totalCard = screen.getByRole("article", { name: "Total Endpoints" });
      const enabledCard = screen.getByRole("article", { name: "Enabled Endpoints" });
      const disabledCard = screen.getByRole("article", { name: "Disabled Endpoints" });
      expect(within(totalCard).getByText("3")).toBeDefined();
      expect(within(enabledCard).getByText("1")).toBeDefined();
      expect(within(disabledCard).getByText("2")).toBeDefined();
      expect(screen.getByText("Showing 3 of 3")).toBeDefined();

      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.getByText("ep_9xK2mP4q")).toBeDefined();
      expect(screen.getByText("Created Dec 1, 2026")).toBeDefined();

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

      const detailLinks = screen.getAllByRole("link", { name: /Checkout API|Billing Webhook|Refunds API/i });
      expect(detailLinks[0].getAttribute("href")).toBe(`/endpoints/${ENDPOINT_ONE.id}`);

      const testLinks = screen.getAllByRole("link", { name: "Test" });
      expect(testLinks[0].getAttribute("href")).toBe(`/tester?endpointId=${ENDPOINT_ONE.id}`);

      // Routes & History are inside the unified OverflowMenu
      expect(screen.queryByRole("link", { name: "Routes" })).toBeNull();
      expect(screen.queryByRole("link", { name: "History" })).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_ONE.name}` }),
      );
      expect(screen.getByRole("menuitem", { name: "Routes" }).getAttribute("href")).toBe(
        `/endpoints/${ENDPOINT_ONE.id}#endpoint-routes-heading`,
      );
      expect(screen.getByRole("menuitem", { name: "History" }).getAttribute("href")).toBe(
        `/endpoints/${ENDPOINT_ONE.id}#request-history-heading`,
      );
    });

    it("preserves desktop layout, compact two-level mobile rows, and long name/publicId handling", async () => {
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

      // Header shows active workspace without eyebrow and protects Create Endpoint CTA
      expect(screen.getByText(longProject.name)).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Create Endpoint" }).className,
      ).toContain("shrink-0");

      const bodyRow = table.querySelector("tbody tr");
      expect(bodyRow).not.toBeNull();
      expect(bodyRow!.className).toContain("grid-cols-[minmax(0,1fr)_auto]");
      expect(bodyRow!.className).toContain("md:grid-cols-[minmax(0,1fr)_auto]");
      expect(bodyRow!.className).toContain("xl:grid-cols-[minmax(0,1fr)_auto_auto]");
      const cells = bodyRow!.querySelectorAll("td");
      expect(cells).toHaveLength(3);
      expect(cells[0].className).toContain("col-start-1");
      expect(cells[0].className).toContain("row-start-1");
      expect(cells[1].className).toContain("col-start-1");
      expect(cells[1].className).toContain("row-start-2");
      expect(cells[1].className).toContain("p-0");
      expect(cells[2].className).toContain("contents");
      expect(cells[2].className).toContain("md:col-span-2");
      expect(cells[2].className).toContain("md:block");
      expect(cells[2].className).toContain("xl:col-span-1");

      // Decorative icon hidden on mobile, preserved on desktop
      const decorativeIcon = cells[0].querySelector("span[aria-hidden='true']");
      expect(decorativeIcon?.className).toContain("hidden");
      expect(decorativeIcon?.className).toContain("md:inline-flex");

      const endpointNameNode = screen.getByText(
        "VeryLongUnbrokenEndpointNameForMobileAndLaptopWrappingCheck",
      );
      expect(endpointNameNode.className).toContain("[overflow-wrap:anywhere]");
      expect(endpointNameNode.className).toContain("md:truncate");

      const publicIdNode = screen.getByText(
        "ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
      );
      expect(publicIdNode.className).toContain("min-w-0");
      expect(publicIdNode.className).toContain("truncate");
      expect(publicIdNode.getAttribute("title")).toBe(
        "ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
      );
      // Bordered Public ID box removed on mobile, preserved on md+
      const publicIdContainerClasses =
        publicIdNode.parentElement?.className.split(/\s+/) ?? [];
      expect(publicIdContainerClasses).not.toContain("bg-surface-inset");
      expect(publicIdContainerClasses).not.toContain("border");
      expect(publicIdContainerClasses).toContain("md:border");
      expect(publicIdContainerClasses).toContain("md:bg-surface-inset");

      // Dedicated 40x40px copy button on mobile
      const copyButton = screen.getByRole("button", {
        name: "Copy ep_1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
      });
      expect(copyButton.className).toContain("h-10");
      expect(copyButton.className).toContain("w-10");

      // Single Test button (row 2 col 2) and single OverflowMenu (row 1 col 2)
      const testLinks = screen.getAllByRole("link", { name: "Test" });
      expect(testLinks).toHaveLength(1);
      expect(testLinks[0].className).toContain("col-start-2");
      expect(testLinks[0].className).toContain("row-start-2");
      expect(testLinks[0].className).toContain("h-10");

      const overflowTriggers = screen.getAllByRole("button", {
        name: "More actions for VeryLongUnbrokenEndpointNameForMobileAndLaptopWrappingCheck",
      });
      expect(overflowTriggers).toHaveLength(1);
      expect(overflowTriggers[0].className).toContain("col-start-2");
      expect(overflowTriggers[0].className).toContain("row-start-1");
      expect(overflowTriggers[0].className).toContain("h-10");
      expect(overflowTriggers[0].className).toContain("w-10");
    });

    it("keeps telemetry counts accurate while searching/filtering and supports copy, toggle, rename, and delete", async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      const toggledEndpoint: Endpoint = { ...ENDPOINT_ONE, isEnabled: false };
      const renamedEndpoint: Endpoint = { ...ENDPOINT_TWO, name: "Billing V2" };
      vi.mocked(api.endpoints.update)
        .mockResolvedValueOnce(toggledEndpoint)
        .mockResolvedValueOnce(renamedEndpoint);
      vi.mocked(api.endpoints.delete).mockResolvedValueOnce(undefined);

      render(<EndpointsPage />);
      await screen.findByText("Checkout API");

      // Search narrows list + Showing X of Y while telemetry remains 3 / 1 / 2
      fireEvent.change(screen.getByLabelText("Search endpoints"), {
        target: { value: "Checkout" },
      });
      expect(screen.getByText("Showing 1 of 3")).toBeDefined();
      expect(
        within(screen.getByRole("article", { name: "Total Endpoints" })).getByText("3"),
      ).toBeDefined();

      // Clear filter restores all 3
      fireEvent.click(screen.getAllByRole("button", { name: "Clear Filters" })[0]);
      expect(screen.getByText("Showing 3 of 3")).toBeDefined();

      // Clipboard copy feedback
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: `Copy ${ENDPOINT_ONE.publicId}` }),
        );
      });
      expect(writeTextMock).toHaveBeenCalledWith(ENDPOINT_ONE.publicId);
      expect(screen.getByText("Copied")).toBeDefined();

      // Toggle enable/disable via OverflowMenu
      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_ONE.name}` }),
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));
      });
      expect(api.endpoints.update).toHaveBeenCalledWith(
        PROJECT_ONE.id,
        ENDPOINT_ONE.id,
        { isEnabled: false },
      );
      expect(
        within(screen.getByRole("article", { name: "Enabled Endpoints" })).getByText("0"),
      ).toBeDefined();

      // Rename dialog flow via OverflowMenu
      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_TWO.name}` }),
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
      const renameDialog = screen.getByRole("dialog", { name: "Rename Endpoint" });
      fireEvent.change(within(renameDialog).getByLabelText(/Endpoint Name/i), {
        target: { value: "Billing V2" },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      });
      expect(screen.getByText("Billing V2")).toBeDefined();

      // Delete dialog flow via OverflowMenu
      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_THREE.name}` }),
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
      expect(screen.getByRole("dialog", { name: "Delete Endpoint?" })).toBeDefined();
      fireEvent.change(
        screen.getByLabelText(
          new RegExp(`Type ${ENDPOINT_THREE.name} to confirm deletion`, "i"),
        ),
        { target: { value: ENDPOINT_THREE.name } },
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Delete Endpoint" }));
      });
      expect(api.endpoints.delete).toHaveBeenCalledWith(
        PROJECT_ONE.id,
        ENDPOINT_THREE.id,
      );
      expect(screen.queryByText(ENDPOINT_THREE.name)).toBeNull();
    });

    it("handles clipboard failure, toggle failure rollback, and duplicate-toggle prevention", async () => {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
        configurable: true,
      });

      let rejectToggle!: (err: Error) => void;
      vi.mocked(api.endpoints.update).mockImplementationOnce(
        () =>
          new Promise<Endpoint>((_res, rej) => {
            rejectToggle = rej;
          }),
      );

      render(<EndpointsPage />);
      await screen.findByText("Checkout API");

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: `Copy ${ENDPOINT_ONE.publicId}` }),
        );
      });
      expect(screen.getByText("Copy failed")).toBeDefined();

      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_ONE.name}` }),
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));

      // Re-open menu while pending: Disable item must be disabled and not trigger another call
      fireEvent.click(
        screen.getByRole("button", { name: `More actions for ${ENDPOINT_ONE.name}` }),
      );
      const pendingDisableItem = screen.getByRole("menuitem", { name: "Disable" });
      expect(pendingDisableItem.hasAttribute("disabled")).toBe(true);
      fireEvent.click(pendingDisableItem);
      expect(api.endpoints.update).toHaveBeenCalledTimes(1);

      await act(async () => {
        rejectToggle(
          new ApiError({
            status: 500,
            message: "Server error",
            isNetworkError: false,
          }),
        );
      });
      expect(screen.getByRole("alert").textContent).toContain("Server error");
      // Status preserved on failure
      expect(
        within(screen.getByRole("article", { name: "Enabled Endpoints" })).getByText("1"),
      ).toBeDefined();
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
      const statusSelect = screen.getByLabelText(/Status/i) as HTMLButtonElement;

      // Enabled filter
      fireEvent.click(statusSelect);
      fireEvent.click(screen.getByRole("option", { name: "Enabled" }));
      expect(screen.getByText("Checkout API")).toBeDefined();
      expect(screen.queryByText("Billing Webhook")).toBeNull();
      expect(screen.queryByText("Refunds API")).toBeNull();

      // Disabled filter
      fireEvent.click(statusSelect);
      fireEvent.click(screen.getByRole("option", { name: "Disabled" }));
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
      fireEvent.click(screen.getAllByRole("button", { name: "Clear Filters" })[0]);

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
      const createDialog = screen.getByRole("dialog", {
        name: "Create Endpoint",
      });
      expect(createDialog).toBeDefined();

      fireEvent.change(within(createDialog).getByLabelText(/Endpoint Name/i), {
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
      fireEvent.click(screen.getByLabelText(/Status/i));
      fireEvent.click(screen.getByRole("option", { name: "Enabled" }));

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
      const createDialog = screen.getByRole("dialog", {
        name: "Create Endpoint",
      });
      fireEvent.change(within(createDialog).getByLabelText(/Endpoint Name/i), {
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

    it("exposes endpoint routes, history, toggle, rename, and delete in the unified overflow menu without duplicate desktop actions", async () => {
      vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENDPOINT_ONE]);
      mockProjectState({ activeProject: PROJECT_ONE, activeProjectId: PROJECT_ONE.id });

      render(<EndpointsPage />);

      const trigger = await screen.findByRole("button", {
        name: `More actions for ${ENDPOINT_ONE.name}`,
      });
      expect(trigger.className).not.toContain("md:hidden");
      expect(trigger.className).toContain("h-10");
      expect(trigger.className).toContain("w-10");

      // Primary Test CTA remains directly visible; secondary actions are not duplicated inline
      expect(screen.getByRole("link", { name: "Test" })).toBeDefined();
      expect(screen.queryByRole("link", { name: "Routes" })).toBeNull();
      expect(screen.queryByRole("link", { name: "History" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: `Rename ${ENDPOINT_ONE.name}` }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: `Delete ${ENDPOINT_ONE.name}` }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: `Disable ${ENDPOINT_ONE.name}` }),
      ).toBeNull();

      fireEvent.click(trigger);
      expect(screen.getByRole("menuitem", { name: "Routes" })).toBeDefined();
      expect(screen.getByRole("menuitem", { name: "History" })).toBeDefined();
      expect(screen.getByRole("menuitem", { name: "Disable" })).toBeDefined();
      expect(screen.getByRole("menuitem", { name: "Rename" })).toBeDefined();
      const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
      expect(deleteItem.className).toContain("text-destructive");

      fireEvent.click(deleteItem);
      expect(
        screen.getByRole("dialog", { name: "Delete Endpoint?" }),
      ).toBeDefined();
    });
  });
});
