// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { usePathname, useRouter } from "next/navigation";

import { api } from "../../../lib/api";
import { useSession } from "../../../lib/auth-client";
import { AppShell } from "../AppShell";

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
  });

  it("marks Overview active on /dashboard", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    render(
      <AppShell>
        <div>Dashboard</div>
      </AppShell>,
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
      <AppShell>
        <div>Request Tester</div>
      </AppShell>,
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
      <AppShell>
        <div>Request Tester Nested</div>
      </AppShell>,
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
      <AppShell>
        <div>Endpoints</div>
      </AppShell>,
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
      <AppShell>
        <div>Endpoint Details</div>
      </AppShell>,
    );

    nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      nav.querySelector('a[href="/endpoints"]')?.getAttribute("aria-current"),
    ).toBe("page");
  });

  it("opens MobileNav with accessible trigger attributes and closes on Escape, backdrop, and route selection", () => {
    vi.mocked(usePathname).mockReturnValue("/dashboard");

    const { container } = render(
      <AppShell>
        <div>Dashboard</div>
      </AppShell>,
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
      <AppShell>
        <div>Dashboard</div>
      </AppShell>,
    );

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    trigger.focus();
    fireEvent.click(trigger);
    expect(dialog.open).toBe(true);
    expect(addEventListenerMock).toHaveBeenCalledTimes(1);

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
});
