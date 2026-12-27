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
import { useParams, useRouter } from "next/navigation";

import { useProjectDialogs } from "../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../components/shell/ProjectProvider";
import { EndpointMetadataCard } from "../../../../components/endpoints/EndpointMetadataCard";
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
    vi.stubEnv("API_BASE_URL", "");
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
    vi.unstubAllEnvs();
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
      const backLinks = screen.getAllByRole("link", {
        name: "Back to Endpoints",
      });
      expect(backLinks.length).toBeGreaterThanOrEqual(1);
      expect(backLinks[0].getAttribute("href")).toBe("/endpoints");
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

      await waitFor(
        () => {
          expect(
            screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
          ).toBeDefined();
          expect(
            screen.getByRole("heading", { name: "No routes yet" }),
          ).toBeDefined();
        },
        { timeout: 3000 },
      );

      expect(screen.getByText(PROJECT_ONE.name)).toBeDefined();
      const heading = screen.getByRole("heading", { name: ENDPOINT_ONE.name });
      expect(
        within(heading.parentElement as HTMLElement).getByText("Enabled"),
      ).toBeDefined();
      expect(screen.getByText(ENDPOINT_ONE.publicId)).toBeDefined();
      expect(screen.getByText(ENDPOINT_ONE.id)).toBeDefined();
      expect(screen.getByText(`/mock/${ENDPOINT_ONE.publicId}`)).toBeDefined();

      // All four fields stay present, with the label above the value.
      for (const label of ["Public ID", "Endpoint ID", "Created", "Updated"]) {
        expect(screen.getByText(label)).toBeDefined();
      }
      const endpointIdValue = screen.getByText(ENDPOINT_ONE.id);
      expect(endpointIdValue.className).toContain("break-all");
      expect(endpointIdValue.parentElement?.className).toContain("min-w-0");
      expect(endpointIdValue.parentElement?.parentElement?.className).toContain(
        "lg:col-span-4",
      );
      expect(
        screen.getByText("Mock Base URL").parentElement?.parentElement?.className,
      ).toContain("lg:col-span-8");
      expect(
        screen.getByRole("link", { name: /Back to Endpoints/i }).getAttribute("href"),
      ).toBe("/endpoints");

      const copyBtn = screen.getByRole("button", { name: "Copy public ID" });
      const metadataSection = screen
        .getByRole("heading", { name: "Endpoint Metadata" })
        .closest("section") as HTMLElement;
      expect(copyBtn.querySelector("svg")).not.toBeNull();
      // The public ID and its copy action read as one inset technical element.
      expect(copyBtn.parentElement?.className).toContain("bg-surface-inset");
      expect(copyBtn.parentElement?.className).toContain("border-border");
      expect(copyBtn.parentElement?.className).toContain("w-fit");
      expect(copyBtn.parentElement?.className).toContain("max-w-full");
      expect(copyBtn.parentElement?.className).toContain("py-0");
      expect(copyBtn.parentElement?.className).not.toContain("py-0.5");
      // Metadata uses one responsive grid: 1 column, 2 columns, then 3.
      const metadataGrid = copyBtn.closest("dl") as HTMLElement;
      const publicIdCell = copyBtn.closest("dd")?.parentElement as HTMLElement;
      expect(metadataGrid.className).toContain("grid");
      expect(metadataGrid.className).toContain("lg:grid-cols-12");
      expect(metadataGrid.className).not.toContain("divide-y");
      expect(publicIdCell.className).toContain("min-w-0");
      expect(copyBtn.parentElement?.textContent).toContain(ENDPOINT_ONE.publicId);
      fireEvent.click(copyBtn);
      expect(writeTextMock).toHaveBeenCalledWith(ENDPOINT_ONE.publicId);
      await waitFor(() => {
        expect(within(metadataSection).getByRole("status").textContent).toBe(
          "Copied",
        );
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
      const metadataSection = screen
        .getByRole("heading", { name: "Endpoint Metadata" })
        .closest("section") as HTMLElement;
      await waitFor(() => {
        expect(within(metadataSection).getByRole("status").textContent).toBe(
          "Copy failed",
        );
      });
    });

    it("renders complete Mock Base URL, copies it, and provides a safe Open link when API_BASE_URL is configured", async () => {
      vi.stubEnv("API_BASE_URL", "http://127.0.0.1:3001/");
      const writeTextMock = vi.fn().mockResolvedValueOnce(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      try {
        render(<EndpointDetailsPage />);

        await waitFor(() => {
          expect(
            screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
          ).toBeDefined();
        });

        const expectedMockUrl = `http://127.0.0.1:3001/mock/${ENDPOINT_ONE.publicId}`;
        expect(screen.getByText("Mock Base URL")).toBeDefined();
        expect(
          screen.getByText("Route paths are appended to this base URL."),
        ).toBeDefined();
        expect(screen.getByText(expectedMockUrl)).toBeDefined();

        const copyUrlBtn = screen.getByRole("button", {
          name: "Copy mock base URL",
        });
        fireEvent.click(copyUrlBtn);
        expect(writeTextMock).toHaveBeenCalledWith(expectedMockUrl);

        const metadataSection = screen
          .getByRole("heading", { name: "Endpoint Metadata" })
          .closest("section") as HTMLElement;
        await waitFor(() => {
          expect(within(metadataSection).getByRole("status").textContent).toBe(
            "Copied!",
          );
        });

        const openLink = screen.getByRole("link", {
          name: "Open mock base URL",
        });
        expect(openLink.getAttribute("href")).toBe(expectedMockUrl);
        expect(openLink.getAttribute("target")).toBe("_blank");
        expect(openLink.getAttribute("rel")).toBe("noopener noreferrer");
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("shows Copy failed when copying Mock Base URL fails and omits Open link without valid API_BASE_URL", async () => {
      vi.stubEnv("API_BASE_URL", "");
      const writeTextMock = vi
        .fn()
        .mockRejectedValueOnce(new Error("Clipboard permission denied"));
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      try {
        render(<EndpointDetailsPage />);

        await waitFor(() => {
          expect(
            screen.getByRole("heading", { name: ENDPOINT_ONE.name }),
          ).toBeDefined();
        });

        expect(
          screen.queryByRole("link", { name: "Open mock base URL" }),
        ).toBeNull();

        fireEvent.click(
          screen.getByRole("button", { name: "Copy mock base URL" }),
        );
        const metadataSection = screen
          .getByRole("heading", { name: "Endpoint Metadata" })
          .closest("section") as HTMLElement;
        await waitFor(() => {
          expect(within(metadataSection).getByRole("status").textContent).toBe(
            "Copy failed",
          );
        });
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("ignores pending clipboard resolution after endpoint change or unmount", async () => {
      let resolveFirstCopy!: () => void;
      let resolveSecondCopy!: () => void;
      const writeTextMock = vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveFirstCopy = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveSecondCopy = resolve;
            }),
        );
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      const endpointTwo: Endpoint = {
        ...ENDPOINT_ONE,
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Billing API",
        publicId: "ep_billing_2",
      };

      const { rerender, unmount } = render(
        <EndpointMetadataCard
          endpoint={ENDPOINT_ONE}
          apiBaseUrl="http://127.0.0.1:3001"
        />,
      );

      fireEvent.click(
        screen.getByRole("button", { name: "Copy mock base URL" }),
      );
      expect(writeTextMock).toHaveBeenCalledTimes(1);

      // Change endpoint before the first clipboard write resolves
      rerender(
        <EndpointMetadataCard
          endpoint={endpointTwo}
          apiBaseUrl="http://127.0.0.1:3001"
        />,
      );

      resolveFirstCopy();
      await Promise.resolve();
      const metadataSection = screen
        .getByRole("heading", { name: "Endpoint Metadata" })
        .closest("section") as HTMLElement;
      expect(within(metadataSection).queryByRole("status")).toBeNull();

      // Start a second clipboard write and unmount before it resolves
      fireEvent.click(
        screen.getByRole("button", { name: "Copy mock base URL" }),
      );
      expect(writeTextMock).toHaveBeenCalledTimes(2);
      unmount();

      resolveSecondCopy();
      await Promise.resolve();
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
        expect(screen.getByRole("switch", { name: /enabled/i })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      // Disable endpoint
      fireEvent.click(screen.getByRole("switch", { name: /enabled/i }));
      await waitFor(() => {
        expect(api.endpoints.update).toHaveBeenCalledWith(
          PROJECT_ONE.id,
          ENDPOINT_ONE.id,
          { isEnabled: false },
        );
      });
      await waitFor(() => {
        expect(screen.getByText("Disabled", { selector: "span" })).toBeDefined();
        expect(screen.getByRole("switch", { name: /disabled/i })).toBeDefined();
      });

      // Toggle error preserves existing endpoint data
      fireEvent.click(screen.getByRole("switch", { name: /disabled/i }));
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
      const enableBtn = screen.getByRole("switch", { name: /disabled/i });
      fireEvent.click(enableBtn);
      fireEvent.click(enableBtn);
      expect(api.endpoints.update).toHaveBeenCalledTimes(3);
      expect(enableBtn.hasAttribute("disabled")).toBe(true);
      expect(enableBtn.getAttribute("aria-busy")).toBe("true");
      expect(screen.queryByText(/Enabling\.\.\.|Disabling\.\.\./)).toBeNull();

      resolveEnable(reenabledEndpoint);
      await waitFor(() => {
        expect(screen.getByText("Enabled", { selector: "span" })).toBeDefined();
      });
    });

    it("keeps icon actions compact and moves the toggle pending state onto the switch", async () => {
      let resolveToggle!: (endpoint: Endpoint) => void;

      vi.mocked(api.endpoints.update).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveToggle = resolve;
          }),
      );

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("switch", { name: /enabled/i })).toBeDefined();
      });

      const toggle = screen.getByRole("switch", { name: /enabled/i });
      expect(toggle.className).toContain("min-h-9");
      expect((toggle.firstElementChild as HTMLElement | null)?.className).toContain(
        "w-9",
      );
      expect(toggle.className).not.toContain("w-14");
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(toggle.querySelector("span span")?.className).toContain("h-4");
      expect(toggle.querySelector("span span")?.className).toContain("w-4");

      // The state control sits with the status badge, not with the actions.
      const heading = screen.getByRole("heading", { name: ENDPOINT_ONE.name });
      const badge = within(heading.parentElement as HTMLElement).getByText(
        "Enabled",
      );
      expect(toggle.parentElement).toBe(badge.parentElement);

      // Test is a labelled secondary action, not another bare icon.
      const testLink = screen.getByRole("link", {
        name: `Test ${ENDPOINT_ONE.name}`,
      });
      expect(testLink.className).toContain("h-8");
      expect(testLink.className).not.toContain("w-8");
      expect(testLink.className).toContain("px-3");
      expect(testLink.className).toContain("bg-primary");
      expect(testLink.className).toContain("clip-angular-sm");
      expect(testLink.getAttribute("title")).toBe("Test endpoint");
      expect(testLink.querySelector("svg")).not.toBeNull();
      expect(testLink.textContent).toContain("Test");

      for (const actionName of ["Rename", "Delete"]) {
        const actionBtn = screen.getByRole("button", {
          name: new RegExp(`^${actionName} ${ENDPOINT_ONE.name}$`),
        });
        expect(actionBtn.className).toContain("h-8");
        expect(actionBtn.className).toContain("w-8");
        expect(actionBtn.className).toContain("hover:bg-");
        expect(actionBtn.className).not.toContain("bg-surface-elevated");
        expect(actionBtn.className).not.toContain("border-border-strong");
        expect(actionBtn.querySelector("svg")).not.toBeNull();
      }
      const deleteBtn = screen.getByRole("button", {
        name: `Delete ${ENDPOINT_ONE.name}`,
      });
      expect(deleteBtn.className).toContain("hover:text-destructive");
      expect(deleteBtn.className.split(" ")).not.toContain("text-destructive");

      // Rename and Delete share one secondary rail: icon, divider, icon.
      const rail = deleteBtn.parentElement as HTMLElement;
      expect(rail.className).toContain("border");
      expect(rail.className).toContain("bg-surface");
      expect(rail.children).toHaveLength(3);
      expect(
        screen.getByRole("button", { name: `Rename ${ENDPOINT_ONE.name}` })
          .parentElement,
      ).toBe(rail);

      fireEvent.click(toggle);
      await waitFor(() => {
        expect(toggle.hasAttribute("disabled")).toBe(true);
      });
      expect(toggle.getAttribute("aria-busy")).toBe("true");
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      expect(screen.queryByText(/Enabling\.\.\./)).toBeNull();
      expect(screen.queryByText(/Disabling\.\.\./)).toBeNull();

      // The pending switch ignores a second click.
      fireEvent.click(toggle);
      expect(api.endpoints.update).toHaveBeenCalledTimes(1);

      resolveToggle({ ...ENDPOINT_ONE, isEnabled: false });
      await waitFor(() => {
        expect(
          screen
            .getByRole("switch", { name: /disabled/i })
            .getAttribute("aria-checked"),
        ).toBe("false");
      });
      expect(screen.queryByText(/Enabling\.\.\.|Disabling\.\.\./)).toBeNull();
    });

    it("updates displayed endpoint after RenameEndpointDialog succeeds", async () => {
      const renamedEndpoint: Endpoint = {
        ...ENDPOINT_ONE,
        name: "Checkout v2",
      };
      vi.mocked(api.endpoints.update).mockResolvedValueOnce(renamedEndpoint);

      render(<EndpointDetailsPage />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /Rename/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: /Rename/i }));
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
        expect(screen.getByRole("button", { name: /Delete/i })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: /Delete/i }));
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

      fireEvent.click(screen.getByRole("button", { name: /Rename/i }));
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
        expect(screen.getByRole("switch", { name: /enabled/i })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("switch", { name: /enabled/i }));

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
        expect(screen.getByRole("switch", { name: /enabled/i })).toBeDefined();
        expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("switch", { name: /enabled/i }));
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
        expect(
          within(screen.getByRole("table", { name: "API keys" })).getByText(
            "CI Key",
          ),
        ).toBeDefined();
      });

      const apiKeysHeading = screen.getByRole("heading", { name: "API Keys" });
      const routesHeading = screen.getByRole("heading", { name: "Routes" });
      const historyHeading = screen.getByRole("heading", {
        name: "Request History",
      });

      // Node.DOCUMENT_POSITION_FOLLOWING === 4
      expect(routesHeading.compareDocumentPosition(apiKeysHeading)).toBe(4);
      expect(apiKeysHeading.compareDocumentPosition(historyHeading)).toBe(4);

      const accessHeading = screen.getByRole("heading", { name: "Access" });
      expect(routesHeading.compareDocumentPosition(accessHeading)).toBe(4);
      expect(accessHeading.compareDocumentPosition(apiKeysHeading)).toBe(4);
      expect(
        screen.getByText(/belong to this endpoint, not to your/),
      ).toBeDefined();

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
      expect(backLink.className).toContain("min-h-9");
      expect(backLink.className).toContain("shrink-0");
      expect(backLink.className).toContain("whitespace-nowrap");

      const workspaceLabel = screen.getByText(longProject.name);
      expect(workspaceLabel.parentElement?.className).toContain("truncate");
      expect(workspaceLabel.parentElement?.className).toContain("min-w-0");

      const heading = screen.getByRole("heading", { name: longEndpoint.name });
      expect(heading.className).toContain("break-words");
      expect(heading.className).toContain("type-page-title");
      expect(heading.className).toContain("min-w-0");
      const titleRow = heading.parentElement as HTMLElement;
      const statusBadge = within(titleRow).getByText("Enabled");
      expect(titleRow.className).toContain("flex-wrap");
      expect(titleRow.textContent).toContain("Enabled");
      expect(statusBadge.className).toContain("shrink-0");
      expect(statusBadge.className).toContain("bg-success-bg");

      const testLink = screen.getByRole("link", {
        name: new RegExp(`Test ${longEndpoint.name}`),
      });
      expect(testLink.getAttribute("href")).toBe(
        `/tester?endpointId=${longEndpoint.id}`,
      );
      expect(screen.getByRole("switch", { name: /enabled/i }).getAttribute("aria-checked")).toBe("true");
      expect(screen.getByRole("group", { name: "Endpoint actions" })).toBeDefined();

      const publicIdCode = screen.getByText(longPublicId);
      expect(publicIdCode.className).toContain("break-all");
      const longEndpointIdValue = screen.getByText(longEndpoint.id);
      expect(longEndpointIdValue.className).toContain("break-all");
      expect(longEndpointIdValue.parentElement?.className).toContain("min-w-0");

      const mockPathCode = screen.getByText(`/mock/${longPublicId}`);
      expect(mockPathCode.className).toContain("break-all");

      const toggle = screen.getByRole("switch", { name: /enabled/i });
      expect(toggle.className).toContain("min-h-9");
      expect((toggle.firstElementChild as HTMLElement | null)?.className).toContain(
        "w-9",
      );
      for (const actionName of ["Rename", "Delete"]) {
        const actionBtn = screen.getByRole("button", { name: new RegExp(actionName, "i") });
        expect(actionBtn.className).toContain("h-8");
        expect(actionBtn.className).toContain("w-8");
        expect(actionBtn.querySelector("svg")).not.toBeNull();
      }
      expect(
        screen.getByRole("button", { name: /Delete/i }).className,
      ).toContain("hover:text-destructive");
    });

    it("tracks active section navigation on anchor click and via IntersectionObserver, and disconnects on unmount", async () => {
      let capturedCallback: IntersectionObserverCallback | null = null;
      const disconnectMock = vi.fn();
      const observeMock = vi.fn();
      const originalIo = globalThis.IntersectionObserver;

      class MockIntersectionObserver implements IntersectionObserver {
        readonly root = null;
        readonly rootMargin = "";
        readonly thresholds = [0];
        constructor(cb: IntersectionObserverCallback) {
          capturedCallback = cb;
        }
        observe = observeMock;
        unobserve = vi.fn();
        disconnect = disconnectMock;
        takeRecords = () => [];
      }

      globalThis.IntersectionObserver = MockIntersectionObserver;

      try {
        mockProjectState();
        vi.mocked(api.endpoints.get).mockResolvedValueOnce(ENDPOINT_ONE);

        const { unmount } = render(<EndpointDetailsPage />);

        const nav = await screen.findByRole("navigation", {
          name: "Endpoint sections",
        });
        const metadataLink = within(nav).getByRole("link", { name: "Metadata" });
        const routesLink = within(nav).getByRole("link", { name: "Routes" });
        const accessLink = within(nav).getByRole("link", { name: "Access" });
        const historyLink = within(nav).getByRole("link", {
          name: "Request History",
        });

        expect(metadataLink.getAttribute("aria-current")).toBe("location");
        expect(metadataLink.className).toContain("border-primary");
        expect(routesLink.getAttribute("aria-current")).toBeNull();
        await waitFor(() => {
          for (const headingId of [
            "endpoint-metadata-heading",
            "endpoint-routes-heading",
            "endpoint-access-heading",
            "request-history-heading",
          ]) {
            expect(observeMock).toHaveBeenCalledWith(
              document.getElementById(headingId),
            );
          }
        });

        // Anchor click updates active indicator immediately
        fireEvent.click(routesLink);
        expect(routesLink.getAttribute("aria-current")).toBe("location");
        expect(routesLink.className).toContain("border-primary");
        expect(metadataLink.getAttribute("aria-current")).toBeNull();

        // Scroll-spy intersection updates active indicator
        const accessHeading = document.getElementById("endpoint-access-heading");
        const historyHeading = document.getElementById("request-history-heading");
        expect(accessHeading).not.toBeNull();
        expect(historyHeading).not.toBeNull();

        act(() => {
          capturedCallback?.(
            [
              {
                target: accessHeading as Element,
                isIntersecting: true,
              } as IntersectionObserverEntry,
            ],
            {} as IntersectionObserver,
          );
        });
        expect(accessLink.getAttribute("aria-current")).toBe("location");
        expect(routesLink.getAttribute("aria-current")).toBeNull();
        expect(historyLink.getAttribute("aria-current")).toBeNull();

        unmount();
        expect(disconnectMock).toHaveBeenCalled();
      } finally {
        if (originalIo === undefined) {
          delete (globalThis as { IntersectionObserver?: unknown })
            .IntersectionObserver;
        } else {
          globalThis.IntersectionObserver = originalIo;
        }
      }
    });
  });
});
