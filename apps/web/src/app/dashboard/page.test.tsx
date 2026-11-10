// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";

import DashboardPage from "./page";
import { signOut, useSession } from "../../lib/auth-client";
import { useRouter } from "next/navigation";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

describe("DashboardPage", () => {
  const pushMock = vi.fn();

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useRouter).mockReturnValue({
      push: pushMock,
      replace: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
  });

  it("1. displays loading state while session verification is pending", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(<DashboardPage />);

    expect(screen.getByRole("status").textContent).toBe("Loading session...");
    expect(
      screen.queryByRole("heading", { name: "Dashboard" }),
    ).toBeNull();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("2. allows authenticated users to see dashboard content", () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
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

    render(<DashboardPage />);

    expect(
      screen.getByRole("heading", { name: "Dashboard" }),
    ).toBeDefined();
    expect(screen.getByText("Jane Doe")).toBeDefined();
    expect(screen.getByText("jane@example.com")).toBeDefined();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("3. redirects unauthenticated users to '/sign-in' without flashing dashboard content", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(<DashboardPage />);

    expect(
      screen.queryByRole("heading", { name: "Dashboard" }),
    ).toBeNull();
    expect(screen.getByRole("status").textContent).toBe(
      "Redirecting to sign in...",
    );
    expect(pushMock).toHaveBeenCalledWith("/sign-in");
  });

  it("4. handles session-check errors safely without crashing or exposing data", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: { message: "Failed to fetch session", status: 500 } as never,
      isRefetching: false,
      refetch: vi.fn(),
    });

    render(<DashboardPage />);

    expect(
      screen.queryByRole("heading", { name: "Dashboard" }),
    ).toBeNull();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Failed to verify session");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("5. calls the Better Auth client signOut method when sign-out is clicked", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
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

    vi.mocked(signOut).mockResolvedValue({} as never);

    render(<DashboardPage />);

    const signOutButton = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOutButton);

    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("6. redirects to '/sign-in' after successful sign-out", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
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

    vi.mocked(signOut).mockResolvedValue({} as never);

    render(<DashboardPage />);

    const signOutButton = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOutButton);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/sign-in");
    });
  });

  it("7. displays appropriate error message when sign-out fails", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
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

    // API error
    vi.mocked(signOut).mockResolvedValueOnce({
      error: { message: "Failed to invalidate session", status: 500 },
    } as never);

    render(<DashboardPage />);

    const signOutButton = screen.getByRole("button", { name: "Sign out" });
    fireEvent.click(signOutButton);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to invalidate session",
      );
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Sign out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);

    // Network error
    vi.mocked(signOut).mockRejectedValueOnce(new Error("Network failed"));
    fireEvent.click(signOutButton);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Network error. Please check your connection and try again.",
      );
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Sign out" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("8. prevents duplicate sign-out attempts while request is pending", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_456",
          name: "Jane Doe",
          email: "jane@example.com",
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "session_123",
          userId: "user_456",
          token: "token_123",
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

    let resolveSignOut: (value: unknown) => void = () => {};
    const pendingPromise = new Promise((resolve) => {
      resolveSignOut = resolve;
    });

    vi.mocked(signOut).mockReturnValue(pendingPromise as never);

    render(<DashboardPage />);

    const signOutButton = screen.getByRole("button", { name: "Sign out" });

    // Dispatch two click events in rapid succession before React commits the loading-state update.
    // At this moment the button is not yet disabled, exercising the synchronous ref lock.
    signOutButton.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
    signOutButton.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );

    expect(signOut).toHaveBeenCalledTimes(1);

    // Verify loading feedback and disabled state once React commits the state
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Signing out...");
      expect(
        (screen.getByRole("button") as HTMLButtonElement).disabled,
      ).toBe(true);
    });

    resolveSignOut({});

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/sign-in");
    });

    resolveSignOut({});

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/sign-in");
    });
  });
});
