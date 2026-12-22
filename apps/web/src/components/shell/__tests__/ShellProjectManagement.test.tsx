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
import { ThemeProvider } from "../../theme/ThemeProvider";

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

  it("mounts only one instance of each project dialog and shows only New Project in menu when no projects exist", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([]);

    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Body</div>
      </AppShell></ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", {
          name: "Active project: No projects available",
        }),
      ).toBeDefined();
    });

    // Only 1 MobileNav dialog + 3 project dialogs = 4 total <dialog> elements
    const dialogs = container.querySelectorAll("dialog");
    expect(dialogs).toHaveLength(4);
    expect(container.querySelectorAll("h2").length).toBe(3);

    // Management actions stay hidden until dropdown opens
    expect(
      within(sidebar).queryByRole("menuitem", { name: "New Project" }),
    ).toBeNull();

    // Opening dropdown exposes New Project only, omitting Rename/Delete
    fireEvent.click(
      within(sidebar).getByRole("button", {
        name: "Active project: No projects available",
      }),
    );
    const menu = within(sidebar).getByRole("menu", {
      name: "Project selector menu",
    });
    expect(within(menu).getByText("Projects")).toBeDefined();
    expect(
      within(menu).getByRole("menuitem", { name: "New Project" }),
    ).toBeDefined();
    expect(
      within(menu).queryByRole("menuitem", { name: "Rename Project" }),
    ).toBeNull();
    expect(
      within(menu).queryByRole("menuitem", { name: "Delete Project" }),
    ).toBeNull();
  });

  it("switches projects, creates, renames, and deletes via ProjectSwitcher dropdown with single shared dialogs", async () => {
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
      <ThemeProvider><AppShell>
        <DescendantPageTrigger />
      </AppShell></ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", {
          name: `Active project: ${PROJECT_A.name}`,
        }),
      ).toBeDefined();
    });

    // Open dropdown and switch project
    fireEvent.click(
      within(sidebar).getByRole("button", {
        name: `Active project: ${PROJECT_A.name}`,
      }),
    );
    let menu = within(sidebar).getByRole("menu", {
      name: "Project selector menu",
    });
    const projectItem = within(menu).getByRole("menuitemradio", {
      name: PROJECT_B.name,
    });
    expect(projectItem.className).toContain("min-h-[36px]");
    expect(projectItem.className).toContain("lg:min-h-0");

    const createMenuItem = within(menu).getByRole("menuitem", {
      name: "New Project",
    });
    expect(createMenuItem.className).toContain("min-h-[36px]");
    expect(createMenuItem.className).toContain("lg:min-h-0");

    fireEvent.click(projectItem);
    expect(within(sidebar).queryByRole("menu")).toBeNull();

    const header = screen.getByRole("banner");
    expect(within(header).getByText(PROJECT_B.name)).toBeDefined();

    // Create via dropdown New Project action (dropdown closes before dialog opens)
    fireEvent.click(
      within(sidebar).getByRole("button", {
        name: `Active project: ${PROJECT_B.name}`,
      }),
    );
    menu = within(sidebar).getByRole("menu", { name: "Project selector menu" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "New Project" }));
    expect(within(sidebar).queryByRole("menu")).toBeNull();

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

    // Rename active project via dropdown Rename Project action
    fireEvent.click(
      within(sidebar).getByRole("button", {
        name: "Active project: Billing Sandbox",
      }),
    );
    menu = within(sidebar).getByRole("menu", { name: "Project selector menu" });
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Rename Project" }),
    );
    expect(within(sidebar).queryByRole("menu")).toBeNull();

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

    // Delete active project via dropdown Delete Project action -> falls back to newest remaining (PROJECT_A)
    fireEvent.click(
      within(sidebar).getByRole("button", {
        name: "Active project: Billing Prod",
      }),
    );
    menu = within(sidebar).getByRole("menu", { name: "Project selector menu" });
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Delete Project" }),
    );
    expect(within(sidebar).queryByRole("menu")).toBeNull();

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
      <ThemeProvider><AppShell>
        <div>Body</div>
      </AppShell></ThemeProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const mobileDialog = container.querySelector("dialog") as HTMLDialogElement;
    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", {
          name: `Active project: ${PROJECT_A.name}`,
        }),
      ).toBeDefined();
    });

    // Open MobileNav, open dropdown, press Escape (closes dropdown without closing MobileNav), then open New Project
    fireEvent.click(trigger);
    expect(mobileDialog.open).toBe(true);

    const mobileSwitcherBtn = within(mobileDialog).getByRole("button", {
      name: `Active project: ${PROJECT_A.name}`,
    });
    fireEvent.click(mobileSwitcherBtn);
    const mobileMenu = within(mobileDialog).getByRole("menu", {
      name: "Project selector menu",
    });
    fireEvent.keyDown(mobileMenu, { key: "Escape" });
    expect(within(mobileDialog).queryByRole("menu")).toBeNull();
    expect(mobileDialog.open).toBe(true);

    fireEvent.click(mobileSwitcherBtn);
    fireEvent.click(
      within(mobileDialog).getByRole("menuitem", { name: "New Project" }),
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
      <ThemeProvider><AppShell>
        <div>Body</div>
      </AppShell></ThemeProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const mobileDialog = container.querySelector("dialog") as HTMLDialogElement;
    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });

    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", {
          name: `Active project: ${PROJECT_A.name}`,
        }),
      ).toBeDefined();
    });

    // MobileNav Rename
    fireEvent.click(trigger);
    expect(mobileDialog.open).toBe(true);
    fireEvent.click(
      within(mobileDialog).getByRole("button", {
        name: `Active project: ${PROJECT_A.name}`,
      }),
    );
    fireEvent.click(
      within(mobileDialog).getByRole("menuitem", { name: "Rename Project" }),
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
      within(mobileDialog).getByRole("button", {
        name: `Active project: ${PROJECT_A.name}`,
      }),
    );
    fireEvent.click(
      within(mobileDialog).getByRole("menuitem", { name: "Delete Project" }),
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
      <ThemeProvider><AppShell>
        <DashboardPage />
      </AppShell></ThemeProvider>,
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
    const overviewRegion = within(main).getByRole("region", {
      name: "Overview Statistics",
    });
    expect(
      within(
        within(overviewRegion).getByRole("article", { name: "Projects" }),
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

  it("uses semantic menu, active-row, destructive, and technical-label tokens in ProjectSwitcher", async () => {
    vi.mocked(api.projects.list).mockResolvedValueOnce([PROJECT_A, PROJECT_B]);

    render(
      <ThemeProvider>
        <AppShell>
          <div>Body</div>
        </AppShell>
      </ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    const trigger = await within(sidebar).findByRole("button", {
      name: `Active project: ${PROJECT_A.name}`,
    });
    expect(trigger.className).toContain("rounded-control");
    expect(trigger.className).toContain("hover:bg-surface-hover");
    expect(trigger.className).not.toContain("rounded-lg");
    expect(trigger.className).not.toContain("hover:border-primary");

    const folderBadge = trigger.firstElementChild as HTMLElement;
    expect(folderBadge.className).toContain("rounded-control");
    expect(folderBadge.className).toContain("border-border");
    expect(folderBadge.className).toContain("bg-surface-elevated");
    expect(folderBadge.className).toContain("text-accent");
    expect(folderBadge.className).not.toContain("bg-primary/15");
    expect(folderBadge.className).not.toContain("border-primary/25");

    fireEvent.click(trigger);

    const menu = within(sidebar).getByRole("menu", {
      name: "Project selector menu",
    });
    expect(menu.className).toContain("rounded-control");
    expect(menu.className).toContain("border-border");
    expect(menu.className).toContain("bg-surface");
    expect(menu.className).toContain("shadow-menu");
    expect(menu.className).not.toContain("rounded-xl");
    expect(menu.className).not.toContain("shadow-2xl");
    expect(menu.className).not.toContain("bg-surface-elevated");

    const headerLabel = within(menu).getByText("Projects");
    expect(headerLabel.className).toContain("type-technical-label");
    expect(headerLabel.className).not.toContain("uppercase");

    const activeItem = within(menu).getByRole("menuitemradio", {
      name: PROJECT_A.name,
    });
    expect(activeItem.className).toContain("bg-surface-elevated");
    expect(activeItem.className).not.toContain("bg-primary/15");
    expect(activeItem.className).toContain("rounded-control");

    const inactiveItem = within(menu).getByRole("menuitemradio", {
      name: PROJECT_B.name,
    });
    expect(inactiveItem.className).toContain("hover:bg-surface-hover");

    const deleteItem = within(menu).getByRole("menuitem", {
      name: "Delete Project",
    });
    expect(deleteItem.className).toContain("text-destructive");
    expect(deleteItem.className).toContain("hover:bg-destructive-bg");
    expect(deleteItem.className).toContain("rounded-control");
  });
});
