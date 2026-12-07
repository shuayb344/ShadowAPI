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
import { usePathname, useRouter } from "next/navigation";

import DashboardPage from "../../../app/(app)/dashboard/page";
import { api } from "../../../lib/api";
import { useSession } from "../../../lib/auth-client";
import { AppShell, useProjectDialogs } from "../AppShell";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
  usePathname: vi.fn(),
}));

vi.mock("../../../lib/auth-client", () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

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
        usage: vi.fn(),
      },
      endpoints: {
        ...actual.api.endpoints,
        list: vi.fn(),
      },
    },
  };
});

const PROJECT_A = {
  id: "proj-1",
  name: "Payments Sandbox",
  ownerId: "user_1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const PROJECT_B = {
  id: "proj-2",
  name: "Auth Gateway",
  ownerId: "user_1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function DescendantPageTrigger() {
  const { openCreateProject } = useProjectDialogs();
  return (
    <button type="button" onClick={openCreateProject}>
      Page Create Trigger
    </button>
  );
}

describe("Shell project management integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(api.projects.usage).mockResolvedValue({
      projectId: PROJECT_A.id,
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2027-01-01T00:00:00.000Z",
      requestCount: 0,
      quotaLimit: 10000,
      remainingRequests: 10000,
      percentUsed: 0,
    });
    vi.mocked(api.endpoints.list).mockResolvedValue([]);
    vi.mocked(useRouter).mockReturnValue({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
    vi.mocked(usePathname).mockReturnValue("/dashboard");
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_1",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_1",
          userId: "user_1",
          token: "tok_1",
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
    vi.spyOn(window, "matchMedia").mockImplementation(
      () =>
        ({
          matches: false,
          media: "(min-width: 1024px)",
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("mounts only one instance of each project dialog and omits Rename/Delete when no projects exist", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([]);

    const { container } = render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(
        screen.getAllByRole("button", { name: "New Project" }).length,
      ).toBeGreaterThanOrEqual(1);
    });

    // Only 1 MobileNav dialog + 3 project dialogs = 4 total <dialog> elements
    const dialogs = container.querySelectorAll("dialog");
    expect(dialogs).toHaveLength(4);
    expect(
      container.querySelectorAll("h2").length,
    ).toBe(3);

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    expect(within(sidebar).queryByRole("button", { name: "Rename" })).toBeNull();
    expect(within(sidebar).queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("switches projects, creates, renames, and deletes via Sidebar with single shared dialogs", async () => {
    const createdProject = {
      id: "proj-3",
      name: "Billing Sandbox",
      ownerId: "user_1",
      createdAt: "2026-12-03T00:00:00.000Z",
      updatedAt: "2026-12-03T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);
    vi.mocked(api.projects.create).mockResolvedValueOnce(createdProject);
    vi.mocked(api.projects.update).mockResolvedValueOnce({
      ...createdProject,
      name: "Billing Prod",
    });
    vi.mocked(api.projects.delete).mockResolvedValueOnce(undefined);

    render(
      <AppShell>
        <DescendantPageTrigger />
      </AppShell>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", { name: "Rename" }),
      ).toBeDefined();
    });

    // Switch project via Select
    const select = within(sidebar).getByLabelText(
      "Active project",
    ) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: PROJECT_B.id } });
    const header = screen.getByRole("banner");
    expect(within(header).getByText(PROJECT_B.name)).toBeDefined();

    // Create via Sidebar New Project button
    fireEvent.click(within(sidebar).getByRole("button", { name: "New Project" }));
    const createDialog = screen.getByRole("dialog", { name: "Create Project" });
    fireEvent.change(within(createDialog).getByLabelText(/Project Name/i), {
      target: { value: "Billing Sandbox" },
    });
    fireEvent.click(
      within(createDialog).getByRole("button", { name: "Create Project" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Create Project" }),
      ).toBeNull();
    });
    expect(within(header).getByText("Billing Sandbox")).toBeDefined();

    // Rename active project
    fireEvent.click(within(sidebar).getByRole("button", { name: "Rename" }));
    const renameDialog = screen.getByRole("dialog", { name: "Rename Project" });
    const renameInput = within(renameDialog).getByLabelText(
      /Project Name/i,
    ) as HTMLInputElement;
    expect(renameInput.value).toBe("Billing Sandbox");
    fireEvent.change(renameInput, { target: { value: "Billing Prod" } });
    fireEvent.click(
      within(renameDialog).getByRole("button", { name: "Save Changes" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Rename Project" }),
      ).toBeNull();
    });
    expect(within(header).getByText("Billing Prod")).toBeDefined();

    // Delete active project -> falls back to newest remaining (PROJECT_A)
    fireEvent.click(within(sidebar).getByRole("button", { name: "Delete" }));
    const deleteDialog = screen.getByRole("dialog", {
      name: "Delete Project?",
    });
    fireEvent.change(
      within(deleteDialog).getByLabelText(
        /Type Billing Prod to confirm deletion/i,
      ),
      { target: { value: "Billing Prod" } },
    );
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: "Delete Project" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Delete Project?" }),
      ).toBeNull();
    });
    expect(within(header).getByText(PROJECT_A.name)).toBeDefined();

    // Descendant page can also open CreateProjectDialog via useProjectDialogs()
    fireEvent.click(
      screen.getByRole("button", { name: "Page Create Trigger" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Create Project" }),
    ).toBeDefined();
  });

  it("closes MobileNav before opening a project dialog so both are never open simultaneously", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A]);

    const { container } = render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const mobileDialog = container.querySelector("dialog") as HTMLDialogElement;
    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", { name: "New Project" }),
      ).toBeDefined();
    });

    // Open MobileNav, then click New Project inside MobileNav
    fireEvent.click(trigger);
    expect(mobileDialog.open).toBe(true);

    fireEvent.click(
      within(mobileDialog).getByRole("button", { name: "New Project" }),
    );

    expect(mobileDialog.open).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    const createDialog = screen.getByRole("dialog", {
      name: "Create Project",
    }) as HTMLDialogElement;
    expect(createDialog.open).toBe(true);
    expect(
      within(createDialog).getByLabelText(/Project Name/i),
    ).toBeDefined();
    expect(document.activeElement).toBe(
      within(createDialog).getByLabelText(/Project Name/i),
    );
  });

  it("closes MobileNav and opens RenameProjectDialog and DeleteProjectDialog for the active project", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A]);

    const { container } = render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const mobileDialog = container.querySelector("dialog") as HTMLDialogElement;
    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", { name: "Rename" }),
      ).toBeDefined();
    });

    // MobileNav Rename
    fireEvent.click(trigger);
    expect(mobileDialog.open).toBe(true);
    fireEvent.click(
      within(mobileDialog).getByRole("button", { name: "Rename" }),
    );
    expect(mobileDialog.open).toBe(false);

    const renameDialog = screen.getByRole("dialog", {
      name: "Rename Project",
    }) as HTMLDialogElement;
    expect(renameDialog.open).toBe(true);
    expect(
      (
        within(renameDialog).getByLabelText(
          /Project Name/i,
        ) as HTMLInputElement
      ).value,
    ).toBe(PROJECT_A.name);

    fireEvent.click(within(renameDialog).getByRole("button", { name: "Cancel" }));
    expect(renameDialog.open).toBe(false);

    // MobileNav Delete
    fireEvent.click(trigger);
    expect(mobileDialog.open).toBe(true);
    fireEvent.click(
      within(mobileDialog).getByRole("button", { name: "Delete" }),
    );
    expect(mobileDialog.open).toBe(false);

    const deleteDialog = screen.getByRole("dialog", {
      name: "Delete Project?",
    }) as HTMLDialogElement;
    expect(deleteDialog.open).toBe(true);
    expect(
      within(deleteDialog).getByLabelText(
        new RegExp(`Type ${PROJECT_A.name} to confirm deletion`, "i"),
      ),
    ).toBeDefined();
  });

  it("throws when useProjectDialogs is called outside AppShell", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<DescendantPageTrigger />)).toThrow(
      "useProjectDialogs must be used within AppShell",
    );
  });

  it("renders EmptyProjectsState on DashboardPage, opens shared CreateProjectDialog, and transitions to populated dashboard", async () => {
    const createdProject = {
      id: "proj-first",
      name: "First Workspace",
      ownerId: "user_1",
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    };

    vi.mocked(api.projects.list).mockResolvedValueOnce([]);
    vi.mocked(api.projects.create).mockResolvedValueOnce(createdProject);
    vi.mocked(api.projects.usage).mockResolvedValueOnce({
      projectId: createdProject.id,
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2027-01-01T00:00:00.000Z",
      requestCount: 0,
      quotaLimit: 10000,
      remainingRequests: 10000,
      percentUsed: 0,
    });
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([]);

    render(
      <AppShell>
        <DashboardPage />
      </AppShell>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Create your first project" }),
      ).toBeDefined();
    });

    const main = screen.getByRole("main");
    fireEvent.click(
      within(main).getByRole("button", { name: "Create Project" }),
    );

    const createDialog = screen.getByRole("dialog", {
      name: "Create Project",
    }) as HTMLDialogElement;
    expect(createDialog.open).toBe(true);

    fireEvent.change(within(createDialog).getByLabelText(/Project Name/i), {
      target: { value: "First Workspace" },
    });
    fireEvent.click(
      within(createDialog).getByRole("button", { name: "Create Project" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Create Project" }),
      ).toBeNull();
    });
    expect(
      screen.queryByRole("heading", { name: "Create your first project" }),
    ).toBeNull();
    expect(
      within(
        within(main).getByRole("region", { name: "Overview Statistics" }),
      ).getByText("First Workspace"),
    ).toBeDefined();
    expect(
      within(
        within(main).getByRole("region", { name: "Recent Projects" }),
      ).getByText("First Workspace"),
    ).toBeDefined();
    await waitFor(() => {
      expect(
        within(
          within(main).getByRole("region", { name: "Endpoints" }),
        ).getByRole("heading", { name: "No endpoints yet" }),
      ).toBeDefined();
    });
    expect(within(screen.getByRole("banner")).getByText("First Workspace")).toBeDefined();
    expect(api.projects.usage).toHaveBeenCalledWith(
      createdProject.id,
      expect.any(Object),
    );
    expect(api.endpoints.list).toHaveBeenCalledWith(
      createdProject.id,
      expect.any(Object),
    );
  });
});
