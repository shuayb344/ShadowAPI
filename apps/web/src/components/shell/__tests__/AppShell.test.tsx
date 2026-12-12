// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { usePathname, useRouter } from "next/navigation";

import { api } from "../../../lib/api";
import { signOut, useSession } from "../../../lib/auth-client";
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

function mockAuthenticatedSession(overrides?: { name?: string | null; email?: string }) {
  vi.mocked(useSession).mockReturnValue({
    data: {
      user: {
        id: "user_1",
        name: overrides?.name !== undefined ? (overrides.name ?? "") : "Jane Doe",
        email: overrides?.email ?? "jane@example.com",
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
}

describe("AppShell & UserMenu", () => {
  const pushMock = vi.fn();
  const replaceMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(useRouter).mockReturnValue({
      push: pushMock,
      replace: replaceMock,
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
    vi.mocked(usePathname).mockReturnValue("/dashboard");
    vi.mocked(api.projects.list).mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
  });

  it("displays loading state while session is pending without rendering shell", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(
      <AppShell>
        <div>Secret Content</div>
      </AppShell>,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading session...");
    expect(screen.queryByText("Secret Content")).toBeNull();
    expect(api.projects.list).not.toHaveBeenCalled();
  });

  it("displays an accessible alert when session verification fails", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: { message: "Auth error" } as never,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(
      <AppShell>
        <div>Secret Content</div>
      </AppShell>,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Failed to verify session",
    );
    expect(screen.queryByText("Secret Content")).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("redirects unauthenticated users to /sign-in via router.replace without rendering shell content", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(
      <AppShell>
        <div>Secret Content</div>
      </AppShell>,
    );

    expect(screen.queryByText("Secret Content")).toBeNull();
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/sign-in");
    });
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("renders authenticated shell landmarks, user identity, and children", async () => {
    mockAuthenticatedSession();

    render(
      <AppShell>
        <h1>Workspace Overview</h1>
      </AppShell>,
    );

    expect(screen.getByRole("complementary", { name: "Primary sidebar" })).toBeDefined();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeDefined();
    expect(screen.getByRole("banner")).toBeDefined();
    expect(screen.getByRole("main")).toBeDefined();
    expect(screen.getByText("Skip to main content")).toBeDefined();
    expect(screen.getByText("Jane Doe")).toBeDefined();
    expect(screen.getByText("jane@example.com")).toBeDefined();
    expect(screen.getByRole("heading", { name: "Workspace Overview" })).toBeDefined();

    await waitFor(() => {
      expect(api.projects.list).toHaveBeenCalledTimes(1);
    });
  });

  it("matches the content and topbar offsets to the sidebar width", () => {
    mockAuthenticatedSession();

    render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    const main = screen.getByRole("main");
    const contentWrapper = main.parentElement as HTMLElement;
    const header = screen.getByRole("banner");

    expect(contentWrapper.className).toContain("lg:pl-[260px]");
    expect(header.className).toContain("lg:left-[260px]");

    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    expect(contentWrapper.className).toContain("lg:pl-[72px]");
    expect(contentWrapper.className).not.toContain("lg:pl-[260px]");
    expect(header.className).toContain("lg:left-[72px]");
    expect(header.className).not.toContain("lg:left-[260px]");

    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));

    expect(contentWrapper.className).toContain("lg:pl-[260px]");
    expect(header.className).toContain("lg:left-[260px]");
  });

  it("signs out, redirects to /sign-in, and prevents duplicate requests while pending", async () => {
    mockAuthenticatedSession();

    let resolveSignOut!: (value: { data: { success: boolean }; error: null }) => void;
    vi.mocked(signOut).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSignOut = resolve as typeof resolveSignOut;
        }),
    );

    render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    const signOutButton = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOutButton);
    fireEvent.click(signOutButton);

    expect(signOut).toHaveBeenCalledTimes(1);

    resolveSignOut({ data: { success: true }, error: null });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/sign-in");
    });
  });

  it("shows an accessible error when sign-out fails", async () => {
    mockAuthenticatedSession();
    vi.mocked(signOut).mockResolvedValueOnce({
      data: null,
      error: { message: "Sign out failed on server" } as never,
    });

    render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Sign out failed on server",
      );
    });
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("displays email once without duplicate identity text when user name is empty", () => {
    mockAuthenticatedSession({ name: "", email: "solo@example.com" });

    render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    expect(screen.getAllByText("solo@example.com")).toHaveLength(1);
  });

  it("displays an accessible error when signOut rejects with a network failure", async () => {
    mockAuthenticatedSession();
    vi.mocked(signOut).mockRejectedValueOnce(new TypeError("Network down"));

    render(
      <AppShell>
        <div>Body</div>
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Network error. Please check your connection and try again.",
      );
    });
    expect(pushMock).not.toHaveBeenCalled();
  });
});
