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
import { usePathname, useRouter } from "next/navigation";

import { api } from "../../../lib/api";
import { useSession } from "../../../lib/auth-client";
import { AppShell } from "../AppShell";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { SIDEBAR_STORAGE_KEY } from "../Sidebar";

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
      },
    },
  };
});

describe("Shell navigation & MobileNav", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(useRouter).mockReturnValue({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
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
    vi.mocked(api.projects.list).mockResolvedValue([]);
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

  it("marks Overview active on /dashboard", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const overviewLink = nav.querySelector('a[href="/dashboard"]');
    const endpointsLink = nav.querySelector('a[href="/endpoints"]');
    const testerLink = nav.querySelector('a[href="/tester"]');

    expect(overviewLink?.getAttribute("aria-current")).toBe("page");
    expect(endpointsLink?.getAttribute("aria-current")).toBeNull();
    expect(testerLink?.getAttribute("aria-current")).toBeNull();
    expect(testerLink?.textContent).toBe("Request Tester");
  });

  it("marks Request Tester active on /tester and nested /tester/* routes and updates Topbar breadcrumb", () => {
    vi.mocked(usePathname).mockReturnValue("/tester");
    const { rerender } = render(
      <ThemeProvider><AppShell>
        <div>Request Tester</div>
      </AppShell></ThemeProvider>,
    );

    let nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/tester"]')?.getAttribute("aria-current"),
    ).toBe("page");
    expect(
      nav.querySelector('a[href="/dashboard"]')?.getAttribute("aria-current"),
    ).toBeNull();
    expect(
      nav.querySelector('a[href="/endpoints"]')?.getAttribute("aria-current"),
    ).toBeNull();
    expect(screen.getByRole("banner").textContent).toContain("Request Tester");

    vi.mocked(usePathname).mockReturnValue("/tester/history");
    rerender(
      <ThemeProvider><AppShell>
        <div>Request Tester Nested</div>
      </AppShell></ThemeProvider>,
    );

    nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/tester"]')?.getAttribute("aria-current"),
    ).toBe("page");
    expect(screen.getByRole("banner").textContent).toContain("Request Tester");
  });

  it("marks Endpoints active on /endpoints and nested /endpoints/* routes", () => {
    vi.mocked(usePathname).mockReturnValue("/endpoints");
    const { rerender } = render(
      <ThemeProvider><AppShell>
        <div>Endpoints</div>
      </AppShell></ThemeProvider>,
    );

    let nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/endpoints"]')?.getAttribute("aria-current"),
    ).toBe("page");
    expect(
      nav.querySelector('a[href="/dashboard"]')?.getAttribute("aria-current"),
    ).toBeNull();

    vi.mocked(usePathname).mockReturnValue("/endpoints/ep_123/routes");
    rerender(
      <ThemeProvider><AppShell>
        <div>Endpoint Details</div>
      </AppShell></ThemeProvider>,
    );

    nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/endpoints"]')?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("opens MobileNav with accessible trigger attributes and closes on Escape, backdrop, and route selection", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBe(dialog.id);
    expect(dialog.open).toBe(false);

    // Open mobile navigation
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const closeNavBtn = within(dialog).getByRole("button", {
      name: "Close navigation",
    });
    expect(closeNavBtn.className).toContain("min-h-[36px]");
    expect(closeNavBtn.className).toContain("min-w-[36px]");

    // Close via Escape (cancel event)
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    // Re-open and close via backdrop click
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(dialog.open).toBe(false);

    // Re-open and close when a route link is selected
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    const mobileNav = dialog.querySelector('nav[aria-label="Mobile navigation"]');
    const endpointsLink = mobileNav?.querySelector('a[href="/endpoints"]');
    const mobileTesterLink = mobileNav?.querySelector('a[href="/tester"]');
    expect(endpointsLink).not.toBeNull();
    expect(mobileTesterLink).not.toBeNull();
    expect(mobileTesterLink?.textContent).toBe("Request Tester");
    fireEvent.click(mobileTesterLink!);
    expect(dialog.open).toBe(false);
  });

  it("marks Settings active on /settings and shows the Settings link in mobile navigation", () => {
    vi.mocked(usePathname).mockReturnValue("/settings");
    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Settings</div>
      </AppShell></ThemeProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/settings"]')?.getAttribute("aria-current"),
    ).toBe("page");
    expect(screen.getByRole("banner").textContent).toContain("Settings");

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const mobileNav = dialog.querySelector(
      'nav[aria-label="Mobile navigation"]',
    ) as HTMLElement;
    const settingsLink = within(mobileNav).getByRole("link", { name: "Settings" });
    expect(settingsLink.getAttribute("href")).toBe("/settings");
  });

  it("restores focus to the mobile navigation trigger after dismissal and closes on desktop resize", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    let matchesDesktop = false;
    const changeListeners: Array<(event: MediaQueryListEvent) => void> = [];
    const addEventListenerMock = vi.fn(
      (_event: string, listener: (event: MediaQueryListEvent) => void) => {
        changeListeners.push(listener);
      },
    );
    const removeEventListenerMock = vi.fn();

    vi.spyOn(window, "matchMedia").mockImplementation(
      () =>
        ({
          matches: matchesDesktop,
          media: "(min-width: 1024px)",
          addEventListener: addEventListenerMock,
          removeEventListener: removeEventListenerMock,
        }) as unknown as MediaQueryList,
    );

    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    trigger.focus();
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    // One listener from ThemeProvider (system theme) and one from MobileNav.
    expect(addEventListenerMock).toHaveBeenCalledTimes(2);

    // Close via Escape and verify focus returns to trigger
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(removeEventListenerMock).toHaveBeenCalledTimes(1);

    // Re-open and simulate viewport resize to desktop (min-width: 1024px)
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    matchesDesktop = true;
    act(() => {
      changeListeners[changeListeners.length - 1]?.({
        matches: true,
      } as MediaQueryListEvent);
    });
    expect(dialog.open).toBe(false);
  });

  it("renders an icon for every navigation item in the desktop and mobile navigation", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    for (const label of ["Overview", "Endpoints", "Request Tester", "Settings"]) {
      const link = within(nav).getByRole("link", { name: label });
      const icon = link.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
    }

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const mobileNav = dialog.querySelector(
      'nav[aria-label="Mobile navigation"]',
    ) as HTMLElement;
    expect(mobileNav).not.toBeNull();
    for (const label of ["Overview", "Endpoints", "Request Tester", "Settings"]) {
      const link = within(mobileNav).getByRole("link", { name: label });
      expect(link.querySelector("svg")).not.toBeNull();
    }
  });

  it("collapses and expands the sidebar with an accessible toggle and keeps labels for screen readers", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    expect(sidebar.className).toContain("w-[260px]");

    const collapseButton = screen.getByRole("button", {
      name: "Collapse sidebar",
    });
    expect(collapseButton.getAttribute("aria-expanded")).toBe("true");
    expect(collapseButton.getAttribute("aria-controls")).toBe(sidebar.id);

    fireEvent.click(collapseButton);

    expect(sidebar.className).toContain("w-[72px]");
    const expandButton = screen.getByRole("button", {
      name: "Expand sidebar",
    });
    expect(expandButton.getAttribute("aria-expanded")).toBe("false");
    expect(expandButton.getAttribute("aria-controls")).toBe(sidebar.id);

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const endpointsLink = within(nav).getByRole("link", {
      name: "Endpoints",
    });
    expect(endpointsLink.querySelector("span")?.className).toContain(
      "sr-only",
    );

    fireEvent.click(expandButton);

    expect(sidebar.className).toContain("w-[260px]");
    expect(
      screen
        .getByRole("button", { name: "Collapse sidebar" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(
      within(nav).getByRole("link", { name: "Endpoints" }).querySelector("span")
        ?.className,
    ).not.toContain("sr-only");
  });

  it("shows a tooltip on hover and keyboard focus only while collapsed", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const endpointsLink = within(nav).getByRole("link", {
      name: "Endpoints",
    });

    fireEvent.mouseOver(endpointsLink);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    fireEvent.mouseOver(endpointsLink);
    expect(screen.getByRole("tooltip").textContent).toBe("Endpoints");
    fireEvent.mouseOut(endpointsLink, { relatedTarget: document.body });
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.focus(endpointsLink);
    expect(screen.getByRole("tooltip").textContent).toBe("Endpoints");
    fireEvent.blur(endpointsLink);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.mouseOver(endpointsLink);
    expect(screen.getByRole("tooltip").textContent).toBe("Endpoints");
    fireEvent.click(endpointsLink);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.focus(endpointsLink);
    expect(screen.getByRole("tooltip").textContent).toBe("Endpoints");
    fireEvent.click(endpointsLink);
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    fireEvent.mouseOver(endpointsLink);
    fireEvent.focus(endpointsLink);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("keeps active navigation highlighting after collapsing", () => {
    vi.mocked(usePathname).mockReturnValue("/endpoints/ep_123/routes");

    render(
      <ThemeProvider><AppShell>
        <div>Endpoint Details</div>
      </AppShell></ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      within(nav)
        .getByRole("link", { name: "Endpoints" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(nav)
        .getByRole("link", { name: "Overview" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  it("keeps the sidebar header fixed and gives navigation its own scroll area", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    const { container } = render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    expect(sidebar.className).toContain("fixed");
    expect(sidebar.className).toContain("inset-y-0");
    expect(sidebar.className).not.toContain("overflow-hidden");

    const header = sidebar.firstElementChild as HTMLElement;
    expect(header.className).toContain("shrink-0");

    const projectArea = header.nextElementSibling as HTMLElement;
    expect(projectArea.className).toContain("shrink-0");
    expect(
      within(projectArea).getByRole("button", { name: /Active project/ }),
    ).toBeDefined();

    const nav = screen.getByTestId("sidebar-navigation");
    expect(nav.className).toContain("min-h-0");
    expect(nav.className).toContain("flex-1");
    expect(nav.className).toContain("overflow-y-auto");
    expect(nav.className).toContain("overflow-x-hidden");
    expect(nav.className).not.toContain("overflow-hidden");
    expect(container.querySelector("main")).not.toBeNull();
  });

  it("restores the collapsed preference after mount and saves changes", async () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "true");
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const expandButton = await waitFor(() =>
      screen.getByRole("button", { name: "Expand sidebar" }),
    );
    expect(expandButton.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(expandButton);

    expect(
      screen
        .getByRole("button", { name: "Collapse sidebar" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("false");
  });

  it("handles localStorage failures without breaking the toggle", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Access denied", "SecurityError");
    });
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    expect(
      screen
        .getByRole("button", { name: "Expand sidebar" })
        .getAttribute("aria-expanded"),
    ).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));

    expect(
      screen
        .getByRole("button", { name: "Collapse sidebar" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("opens the existing project switcher from the compact trigger when collapsed", async () => {
    const project = {
      id: "proj-compact",
      name: "Payments Sandbox",
      ownerId: "user_1",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    vi.mocked(api.projects.list).mockResolvedValueOnce([project]);
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider><AppShell>
        <div>Dashboard</div>
      </AppShell></ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    await waitFor(() => {
      expect(
        within(sidebar).getByRole("button", {
          name: `Active project: ${project.name}`,
        }),
      ).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    const compactTrigger = within(sidebar).getByRole("button", {
      name: `Active project: ${project.name}`,
    });
    expect(compactTrigger.className).toContain("justify-center");
    expect(compactTrigger.textContent).toBe("");

    fireEvent.click(compactTrigger);

    const menu = within(sidebar).getByRole("menu", {
      name: "Project selector menu",
    });
    const activeItem = within(menu).getByRole("menuitemradio", {
      name: project.name,
    });
    expect(activeItem.getAttribute("aria-checked")).toBe("true");
    expect(
      within(menu).getByRole("menuitem", { name: "Rename Project" }),
    ).toBeDefined();
  });

  it("uses semantic overlay tokens and sentence-case Active project label in MobileNav", () => {
    render(
      <ThemeProvider>
        <AppShell>Content</AppShell>
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));

    const mobileDialog = screen.getByRole("dialog");
    expect(mobileDialog.className).toContain("bg-surface");
    expect(mobileDialog.className).toContain("border-border");
    expect(mobileDialog.className).toContain("shadow-overlay");
    expect(mobileDialog.className).toContain("backdrop:bg-overlay");
    expect(mobileDialog.className).not.toContain("border-border-strong");
    expect(mobileDialog.className).not.toContain("shadow-2xl");
    expect(mobileDialog.className).not.toContain("backdrop:bg-background/80");

    const activeProjectLabel = within(mobileDialog).getByText("Active project");
    expect(activeProjectLabel.className).toContain("type-technical-label");
    expect(activeProjectLabel.className).not.toContain("font-mono");
    expect(activeProjectLabel.className).not.toContain("uppercase");
  });

  it("renders sentence-case Active project, text-accent active nav, semantic collapsed tooltip, and 36px mobile trigger", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <ThemeProvider>
        <AppShell>Content</AppShell>
      </ThemeProvider>,
    );

    const sidebar = screen.getByRole("complementary", {
      name: "Primary sidebar",
    });
    const activeProjectLabel = within(sidebar).getByText("Active project");
    expect(activeProjectLabel.className).toContain("type-technical-label");
    expect(activeProjectLabel.className).not.toContain("uppercase");

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const activeLink = within(nav).getByRole("link", { name: "Overview" });
    expect(activeLink.className).toContain("text-accent");
    expect(activeLink.className).toContain("border-accent");

    const mobileTrigger = screen.getByRole("button", {
      name: "Open navigation",
    });
    expect(mobileTrigger.className).toContain("h-10");
    expect(mobileTrigger.className).toContain("w-10");
    expect(mobileTrigger.className).toContain("rounded-control");
    expect(mobileTrigger.className).toContain("border");
    expect(mobileTrigger.className).toContain("border-border");
    expect(mobileTrigger.className).not.toContain("border-border-strong");
    expect(mobileTrigger.className).toContain("bg-surface-elevated");
    expect(mobileTrigger.className).toContain("hover:bg-surface-hover");
    expect(mobileTrigger.className).toContain("focus-visible:outline-2");
    const navSvg = mobileTrigger.querySelector("svg");
    expect(navSvg?.getAttribute("class")).toContain("h-6");
    expect(navSvg?.getAttribute("class")).toContain("w-6");
    expect(navSvg?.querySelectorAll("g").length).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    fireEvent.mouseOver(within(nav).getByRole("link", { name: "Endpoints" }));
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.className).toContain("rounded-control");
    expect(tooltip.className).toContain("shadow-menu");
  });

  it("renders nested breadcrumb links on endpoint, route, and scenario sub-routes", () => {
    vi.mocked(usePathname).mockReturnValue("/endpoints/ep-1/routes/rt-1");

    const { rerender } = render(
      <ThemeProvider>
        <AppShell>Content</AppShell>
      </ThemeProvider>,
    );

    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(breadcrumb)
        .getByRole("link", { name: "Projects" })
        .getAttribute("href"),
    ).toBe("/dashboard");
    expect(
      within(breadcrumb)
        .getByRole("link", { name: "Endpoints" })
        .getAttribute("href"),
    ).toBe("/endpoints");
    expect(within(breadcrumb).getByText("Route Details")).toBeDefined();

    vi.mocked(usePathname).mockReturnValue("/endpoints/ep-1");
    rerender(
      <ThemeProvider>
        <AppShell>Content</AppShell>
      </ThemeProvider>,
    );
    expect(
      within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText(
        "Endpoint Details",
      ),
    ).toBeDefined();

    vi.mocked(usePathname).mockReturnValue("/endpoints/ep-1/scenarios/sc-1");
    rerender(
      <ThemeProvider>
        <AppShell>Content</AppShell>
      </ThemeProvider>,
    );
    expect(
      within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText(
        "Scenario",
      ),
    ).toBeDefined();
  });
});
