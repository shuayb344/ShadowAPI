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
import { useRouter } from "next/navigation";

import { ThemeProvider } from "../../../../components/theme/ThemeProvider";
import { THEME_STORAGE_KEY } from "../../../../lib/theme";
import { changePassword, listAccounts, signOut, useSession } from "../../../../lib/auth-client";
import { api, ApiError } from "../../../../lib/api";
import { ACTIVE_PROJECT_STORAGE_KEY } from "../../../../components/shell/ProjectProvider";
import { SIDEBAR_STORAGE_KEY } from "../../../../components/shell/Sidebar";
import SettingsPage from "../page";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../../../lib/auth-client", () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
  changePassword: vi.fn(),
  listAccounts: vi.fn(),
}));

vi.mock("../../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../../lib/api")>(
    "../../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      account: {
        delete: vi.fn(),
      },
    },
  };
});

const EMAIL = "jane@example.com";

function mockSession(
  user: { name?: string | null; email?: string | null } | null,
  isPending = false,
) {
  vi.mocked(useSession).mockReturnValue({
    data: user
      ? {
          user: {
            id: "user_1",
            name: user.name ?? "Jane Doe",
            email: user.email ?? EMAIL,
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
        }
      : null,
    isPending,
    error: null,
    isRefetching: false,
    refetch: vi.fn(),
  } as never);
}

function seedStorage() {
  window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, "proj-1");
  window.localStorage.setItem(SIDEBAR_STORAGE_KEY, "true");
}

describe("SettingsPage", () => {
  const replaceMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(useRouter).mockReturnValue({
      push: vi.fn(),
      replace: replaceMock,
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    } as never);
    vi.mocked(signOut).mockResolvedValue({ data: { success: true }, error: null } as never);
    vi.mocked(changePassword).mockResolvedValue({
      data: { status: true },
      error: null,
    } as never);
    vi.mocked(listAccounts).mockResolvedValue({
      data: [
        { id: "acc-1", providerId: "credential" },
        { id: "acc-2", providerId: "google" },
      ],
      error: null,
    } as never);
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: typeof query === "string" && query.includes("dark"),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        }) as unknown as MediaQueryList,
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  function renderSettings() {
    return render(
      <ThemeProvider>
        <SettingsPage />
      </ThemeProvider>,
    );
  }

  it("displays account information and the Danger Zone", () => {
    mockSession({ name: "Jane Doe", email: EMAIL });

    renderSettings();

    expect(screen.getByRole("heading", { name: "Account Settings" })).toBeDefined();
    expect(screen.getAllByText("Jane Doe").length).toBeGreaterThan(0);
    expect(screen.getByText("JD")).toBeDefined();
    expect(screen.getAllByText(EMAIL).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Danger Zone" })).toBeDefined();
    expect(screen.getByText(/permanently removes your account/i)).toBeDefined();
    expect(screen.getByRole("button", { name: "Delete Account" })).toBeDefined();
  });

  it("shows a loading state while the session loads", () => {
    mockSession({ name: "Jane Doe", email: EMAIL }, true);

    renderSettings();

    expect(screen.getByRole("status").textContent).toBe("Loading account...");
    expect(screen.queryByRole("button", { name: "Delete Account" })).toBeNull();
  });

  it("handles missing account information safely", () => {
    mockSession(null);

    renderSettings();

    expect(
      screen.getByText(/Account information is unavailable/i),
    ).toBeDefined();
    expect(screen.queryByRole("button", { name: "Delete Account" })).toBeNull();
  });

  it("opens the deletion dialog from the Danger Zone", () => {
    mockSession({ name: "Jane Doe", email: EMAIL });

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    expect(screen.getByRole("dialog", { name: "Delete Account?" })).toBeDefined();
  });

  it("clears frontend state, signs out, and redirects after successful deletion", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    seedStorage();
    vi.mocked(api.account.delete).mockResolvedValueOnce(undefined);

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const dialog = screen.getByRole("dialog", { name: "Delete Account?" });
    const input = within(dialog).getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/sign-in");
    });
    expect(api.account.delete).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBeNull();
  });

  it("still redirects after deletion when sign-out fails", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    seedStorage();
    vi.mocked(api.account.delete).mockResolvedValueOnce(undefined);
    vi.mocked(signOut).mockRejectedValueOnce(new Error("network"));

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const dialog = screen.getByRole("dialog", { name: "Delete Account?" });
    const input = within(dialog).getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/sign-in");
    });
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
  });

  it("redirects without a false success claim on 401", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    seedStorage();
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 401,
        message: "Authentication required",
        isNetworkError: false,
      }),
    );

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const dialog = screen.getByRole("dialog", { name: "Delete Account?" });
    const input = within(dialog).getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/sign-in");
    });
    expect(screen.queryByText(/account deleted/i)).toBeNull();
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBeNull();
  });

  it("redirects without a false success claim on 404", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    seedStorage();
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Account not found",
        isNetworkError: false,
      }),
    );

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const dialog = screen.getByRole("dialog", { name: "Delete Account?" });
    const input = within(dialog).getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/sign-in");
    });
    expect(screen.queryByText(/account deleted/i)).toBeNull();
  });

  it("does not clear session state or redirect on other API errors", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    seedStorage();
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Deletion failed",
        isNetworkError: false,
      }),
    );

    renderSettings();
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const dialog = screen.getByRole("dialog", { name: "Delete Account?" });
    const input = within(dialog).getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Deletion failed");
    });
    expect(replaceMock).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY)).toBe("proj-1");
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("true");
  });

  it("renders General, Appearance, Security, and Danger Zone sections stacked in the main content without internal navigation", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });

    renderSettings();

    expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
    expect(screen.getAllByText("Jane Doe")).toHaveLength(1);
    expect(screen.getAllByText(EMAIL).length).toBeGreaterThan(0);
    expect(screen.queryByText("Name")).toBeNull();
    expect(screen.queryByText("Email")).toBeNull();
    expect(screen.getByRole("heading", { name: "General" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Appearance" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Security" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Danger Zone" })).toBeDefined();

    await waitFor(() => {
      expect(screen.getByText("Connected")).toBeDefined();
    });
    expect(screen.getByText("Available")).toBeDefined();
    expect(screen.getByText("Connected to this account.")).toBeDefined();
  });

  it("changes theme, shows the choice as selected, persists it, and applies it to the document", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    renderSettings();

    const darkOption = await screen.findByRole("radio", { name: /Dark/ });
    expect(darkOption.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: /Light/ }));

    expect(screen.getByRole("radio", { name: /Light/ }).getAttribute("aria-checked")).toBe("true");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(screen.getByText("Current appearance: Light")).toBeDefined();
  });

  it("resolves System from the operating system preference", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    window.localStorage.setItem(THEME_STORAGE_KEY, "system");

    renderSettings();

    expect(
      (await screen.findByRole("radio", { name: /System/ })).getAttribute(
        "aria-checked",
      ),
    ).toBe("true");
    expect(screen.getByText("Current appearance: Dark")).toBeDefined();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("changes the password through Better Auth and clears the form", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });

    renderSettings();

    fireEvent.change(screen.getByLabelText(/^Current password/), {
      target: { value: "old-password" },
    });
    fireEvent.change(screen.getByLabelText(/^New password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));

    await waitFor(() => {
      expect(screen.getByText("Your password was changed.")).toBeDefined();
    });
    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: "old-password",
      newPassword: "new-password-123",
      revokeOtherSessions: false,
    });
    expect((screen.getByLabelText(/^New password/) as HTMLInputElement).value).toBe("");
  });

  it("shows a password error without claiming success", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    vi.mocked(changePassword).mockResolvedValueOnce({
      data: null,
      error: { message: "Invalid password" },
    } as never);

    renderSettings();

    fireEvent.change(screen.getByLabelText(/^Current password/), {
      target: { value: "wrong-password" },
    });
    fireEvent.change(screen.getByLabelText(/^New password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Invalid password");
    });
    expect(screen.queryByText("Your password was changed.")).toBeNull();
  });

  it("uses open header typography, square sections, rounded-control theme cards, Alert feedback, and unframed Danger Zone band", async () => {
    mockSession({ name: "Jane Doe", email: EMAIL });
    vi.mocked(changePassword)
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Invalid current password" },
      } as never)
      .mockResolvedValueOnce({ data: { status: true }, error: null });

    renderSettings();

    const pageHeading = screen.getByRole("heading", {
      level: 1,
      name: "Account Settings",
    });
    expect(pageHeading.className).toContain("type-page-title");
    expect(pageHeading.closest("header")?.className).toContain("border-b");
    expect(screen.queryByText("Settings")).toBeNull();

    for (const title of ["General", "Appearance", "Security"]) {
      const heading = screen.getByRole("heading", { name: title });
      expect(heading.className).toContain("type-section-title");
      const section = heading.closest("section") as HTMLElement;
      expect(section.className).not.toContain("clip-angular");
      expect(section.className).toContain("border-border");
      expect(section.className).toContain("bg-surface");
    }

    const darkRadio = screen.getByRole("radio", { name: /Dark/ });
    expect(darkRadio.className).toContain("rounded-control");
    expect(darkRadio.className).toContain("hover:bg-surface-hover");
    expect(darkRadio.className).not.toContain("clip-angular");
    expect(darkRadio.className).not.toContain("hover:border-border-strong");

    fireEvent.click(darkRadio);
    expect(darkRadio.className).toContain("bg-surface-elevated");
    expect(darkRadio.className).not.toContain("bg-primary/10");

    const dangerHeading = screen.getByRole("heading", { name: "Danger Zone" });
    const dangerSection = dangerHeading.closest("section") as HTMLElement;
    expect(dangerSection.className).toContain("border-t");
    expect(dangerSection.className).toContain("border-error-border");
    expect(dangerSection.className).toContain("bg-error-bg");
    expect(dangerSection.className).not.toContain("clip-angular");

    fireEvent.change(screen.getByLabelText(/^Current password/), {
      target: { value: "wrong" },
    });
    fireEvent.change(screen.getByLabelText(/^New password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), {
      target: { value: "new-password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));

    const errorAlert = await screen.findByRole("alert");
    expect(errorAlert.className).toContain("border-error-border");
    expect(errorAlert.className).toContain("bg-error-bg");

    fireEvent.change(screen.getByLabelText(/^Current password/), {
      target: { value: "correct-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));

    await waitFor(() => {
      const statuses = screen.getAllByRole("status");
      const successAlert = statuses.find((el) =>
        el.textContent?.includes("Your password was changed."),
      );
      expect(successAlert).toBeDefined();
      expect(successAlert?.className).toContain("border-success-border");
      expect(successAlert?.className).toContain("bg-success-bg");
    });
  });
});
