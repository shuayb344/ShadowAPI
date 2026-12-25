// @vitest-environment happy-dom

import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRouter } from "next/navigation";

import { ThemeProvider } from "../../components/theme/ThemeProvider";
import { signIn, useSession } from "../../lib/auth-client";
import SignInPage from "./page";

function renderSignIn() {
  const result = render(
    <ThemeProvider>
      <SignInPage />
    </ThemeProvider>,
  );
  return {
    ...result,
    rerender: () =>
      result.rerender(
        <ThemeProvider>
          <SignInPage />
        </ThemeProvider>,
      ),
  };
}

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  signIn: {
    email: vi.fn(),
    social: vi.fn(),
  },
  useSession: vi.fn(),
}));

describe("SignInPage", () => {
  const pushMock = vi.fn();
  const replaceMock = vi.fn();

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });
    vi.mocked(useRouter).mockReturnValue({
      push: pushMock,
      replace: replaceMock,
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });
  });

  it("1. renders ShadowAPI brand mark, heading, description, submit button, and link to sign-up", () => {
    renderSignIn();

    expect(screen.queryByText("Authentication")).toBeNull();
    expect(screen.getByText("ShadowAPI")).toBeDefined();
    expect(
      screen.getByRole("heading", { name: "Sign in" }),
    ).toBeDefined();
    expect(
      screen.getByText("Enter your credentials to access your account"),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDefined();

    const signUpLink = screen.getByRole("link", { name: "Sign up" });
    expect(signUpLink).toBeDefined();
    expect(signUpLink.getAttribute("href")).toBe("/sign-up");
  });

  it("2. renders email and password fields with correct labels, types, and autocomplete attributes", () => {
    renderSignIn();

    const emailInput = screen.getByLabelText(/^Email/) as HTMLInputElement;
    expect(emailInput).toBeDefined();
    expect(emailInput.type).toBe("email");
    expect(emailInput.id).toBe("email");
    expect(emailInput.name).toBe("email");
    expect(emailInput.autocomplete).toBe("email");

    const passwordInput = screen.getByLabelText(
      /^Password/,
    ) as HTMLInputElement;
    expect(passwordInput).toBeDefined();
    expect(passwordInput.type).toBe("password");
    expect(passwordInput.id).toBe("password");
    expect(passwordInput.name).toBe("password");
    expect(passwordInput.autocomplete).toBe("current-password");
  });

  it("3. enforces required attribute on both email and password inputs", () => {
    renderSignIn();

    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).required).toBe(
      true,
    );
    expect(
      (screen.getByLabelText(/^Password/) as HTMLInputElement).required,
    ).toBe(true);
  });

  it("4. trims email but preserves surrounding whitespace in the password", async () => {
    vi.mocked(signIn.email).mockResolvedValue({
      data: {
        user: { id: "user_123", email: "jane@example.com" },
      },
      error: null,
    } as never);

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "   jane@example.com   " },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "   passwordWithSpaces!   " },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(signIn.email).toHaveBeenCalledTimes(1);
    });

    expect(signIn.email).toHaveBeenCalledWith({
      email: "jane@example.com",
      password: "   passwordWithSpaces!   ",
    });
  });

  it("5. redirects to '/dashboard' on successful sign-in and resets loading state", async () => {
    vi.mocked(signIn.email).mockResolvedValue({
      data: {
        user: { id: "user_123", email: "jane@example.com" },
      },
      error: null,
    } as never);

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });

    const button = screen.getByRole("button", {
      name: "Sign in",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("6. displays authentication errors returned by Better Auth", async () => {
    vi.mocked(signIn.email).mockResolvedValue({
      data: null,
      error: { message: "Invalid email or password", status: 401 },
    } as never);

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "WrongPassword" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toBe("Invalid email or password");
    });

    expect(pushMock).not.toHaveBeenCalled();
    const button = screen.getByRole("button", {
      name: "Sign in",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("7. displays a user-friendly generic message on network failure", async () => {
    vi.mocked(signIn.email).mockRejectedValue(new Error("Network failed"));

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toBe(
        "Network error. Please check your connection and try again.",
      );
    });

    expect(pushMock).not.toHaveBeenCalled();
    const button = screen.getByRole("button", {
      name: "Sign in",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("8. shows loading state and prevents duplicate submissions while request is pending", async () => {
    let resolvePromise: (value: unknown) => void = () => {};
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve;
    });

    vi.mocked(signIn.email).mockReturnValue(pendingPromise as never);

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    const submitButton = screen.getByRole("button", {
      name: "Sign in",
    }) as HTMLButtonElement;
    const form = submitButton.closest("form")!;
    fireEvent.click(submitButton);

    expect(screen.getByRole("status").textContent).toBe("Signing in...");
    expect(submitButton.disabled).toBe(true);
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByLabelText(/^Password/) as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Show password",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Trigger another submit event directly on the form while request is pending
    fireEvent.submit(form);
    expect(signIn.email).toHaveBeenCalledTimes(1);

    resolvePromise({
      data: { user: { id: "user_1" } },
      error: null,
    });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("9. clears previous errors when a new submission is attempted", async () => {
    vi.mocked(signIn.email)
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Invalid credentials", status: 401 },
      } as never)
      .mockReturnValueOnce(new Promise(() => {}) as never);

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "WrongPass" },
    });

    // First attempt fails
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Invalid credentials",
      );
    });

    // Second attempt clears error immediately
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("10. validates empty email, malformed email, and whitespace-only password before submitting", () => {
    renderSignIn();

    const emailInput = screen.getByLabelText(/^Email/) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(
      /^Password/,
    ) as HTMLInputElement;
    const submitButton = screen.getByRole("button", { name: "Sign in" });

    // Both empty / whitespace-only
    fireEvent.change(emailInput, { target: { value: "   " } });
    fireEvent.change(passwordInput, { target: { value: "   " } });
    fireEvent.click(submitButton);

    expect(signIn.email).not.toHaveBeenCalled();
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    const emailErrorId = emailInput.getAttribute("aria-describedby")!;
    expect(document.getElementById(emailErrorId)?.textContent).toBe(
      "Email is required.",
    );

    expect(passwordInput.getAttribute("aria-invalid")).toBe("true");
    const passwordErrorId = passwordInput.getAttribute("aria-describedby")!;
    expect(document.getElementById(passwordErrorId)?.textContent).toBe(
      "Password is required.",
    );

    // Malformed email + valid password
    fireEvent.change(emailInput, { target: { value: "not-an-email" } });
    fireEvent.change(passwordInput, { target: { value: "Secret123!" } });
    fireEvent.click(submitButton);

    expect(signIn.email).not.toHaveBeenCalled();
    expect(document.getElementById(emailErrorId)?.textContent).toBe(
      "Enter a valid email address.",
    );
    expect(passwordInput.getAttribute("aria-invalid")).toBeNull();

    // Typing valid email clears field error
    fireEvent.change(emailInput, { target: { value: "jane@example.com" } });
    expect(emailInput.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("11. toggles password visibility accessibly without modifying password value or submitting", () => {
    renderSignIn();

    const passwordInput = screen.getByLabelText(
      /^Password/,
    ) as HTMLInputElement;
    fireEvent.change(passwordInput, { target: { value: "MySecret123!" } });

    const showButton = screen.getByRole("button", { name: "Show password" });
    expect(passwordInput.type).toBe("password");
    expect(showButton.textContent).toBe("");
    expect(
      showButton.querySelector("svg")?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(showButton.getAttribute("aria-pressed")).toBe("false");
    expect(showButton.className).not.toContain("focus-visible:outline-none");
    expect(showButton.className).not.toContain("focus:outline-none");
    expect(showButton.className).toContain("hover:text-foreground");

    fireEvent.click(showButton);

    const hideButton = screen.getByRole("button", { name: "Hide password" });
    expect(passwordInput.type).toBe("text");
    expect(passwordInput.value).toBe("MySecret123!");
    expect(hideButton.textContent).toBe("");
    expect(
      hideButton.querySelector("svg")?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(hideButton.getAttribute("aria-pressed")).toBe("true");
    expect(signIn.email).not.toHaveBeenCalled();

    fireEvent.click(hideButton);
    expect(passwordInput.type).toBe("password");
    expect(
      screen
        .getByRole("button", { name: "Show password" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("12. waits while session is loading and redirects authenticated users once to /dashboard", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    const { container, rerender } = renderSignIn();

    expect(screen.getByRole("status").textContent).toBe("Checking session...");
    expect(container.querySelectorAll(".shadowapi-init-trace").length).toBe(4);
    expect(container.querySelector(".shadowapi-init-beam")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    expect(replaceMock).not.toHaveBeenCalled();

    // Session resolves as authenticated -> redirects once via router.replace
    const authenticatedSession = {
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
          id: "sess_1",
          userId: "user_1",
          token: "tok_1",
          expiresAt: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    };
    vi.mocked(useSession).mockReturnValue(authenticatedSession);

    rerender();

    expect(screen.getByRole("status").textContent).toBe(
      "Redirecting to dashboard...",
    );
    expect(screen.queryByRole("heading", { name: "Sign in" })).toBeNull();
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/dashboard");
    });

    // Re-rendering with an authenticated session does not trigger duplicate redirects
    rerender();
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("13. enforces synchronous duplicate-submit lock in the same tick and releases after completion", async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;

    vi.mocked(signIn.email)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }) as never,
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }) as never,
      );

    renderSignIn();

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    const form = screen
      .getByRole("button", { name: "Sign in" })
      .closest("form")!;

    // Two synchronous submits in the same tick must only invoke signIn.email once
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(signIn.email).toHaveBeenCalledTimes(1);

    resolveFirst({
      data: null,
      error: { message: "Invalid credentials", status: 401 },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Invalid credentials",
      );
    });

    // Lock released: subsequent submission is permitted
    fireEvent.submit(form);
    expect(signIn.email).toHaveBeenCalledTimes(2);

    resolveSecond({ data: { user: { id: "user_1" } }, error: null });
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("14. ignores pending sign-in resolution and rejection after unmount and supports StrictMode", async () => {
    let resolvePending!: (value: unknown) => void;
    let rejectPending!: (err: Error) => void;

    vi.mocked(signIn.email)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }) as never,
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectPending = reject;
          }) as never,
      );

    const firstRender = render(
      <ThemeProvider>
        <StrictMode>
          <SignInPage />
        </StrictMode>
      </ThemeProvider>,
    );

    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    // Even under StrictMode double-mount, sign-in works and unmount suppresses late resolution
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn.email).toHaveBeenCalledTimes(1);

    firstRender.unmount();
    resolvePending({ data: { user: { id: "user_1" } }, error: null });
    await Promise.resolve();
    await Promise.resolve();
    expect(pushMock).not.toHaveBeenCalled();

    // Unmount during pending rejection
    const secondRender = renderSignIn();
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(signIn.email).toHaveBeenCalledTimes(2);

    secondRender.unmount();
    rejectPending(new Error("Network error after unmount"));
    await Promise.resolve();
    await Promise.resolve();
    expect(pushMock).not.toHaveBeenCalled();
  });

  describe("OAuth continuation", () => {
    const SIGNED_SEARCH =
      "?client_id=https%3A%2F%2Fclient.example.com%2Fcimd.json&redirect_uri=http%3A%2F%2F127.0.0.1%3A4321%2Fcb&exp=1900000000&ba_param=client_id&ba_param=redirect_uri&sig=synthetic-sig";
    let originalLocation: Location;

    beforeEach(() => {
      originalLocation = window.location;
    });

    afterEach(() => {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    });

    function stubLocation(search: string) {
      const assignMock = vi.fn();
      Object.defineProperty(window, "location", {
        configurable: true,
        value: {
          ...originalLocation,
          origin: "https://app.shadowapi.com",
          search,
          assign: assignMock,
        },
      });
      return assignMock;
    }

    it("follows response.data.url with window.location.assign() and preserves query on Sign up link", async () => {
      const assignMock = stubLocation(SIGNED_SEARCH);
      const consentUrl =
        "https://app.shadowapi.com/consent?client_id=test&sig=next-sig";
      vi.mocked(signIn.email).mockResolvedValueOnce({
        data: { redirect: true, url: consentUrl },
        error: null,
      } as never);

      renderSignIn();

      expect(
        screen.getByRole("link", { name: "Sign up" }).getAttribute("href"),
      ).toBe(`/sign-up${SIGNED_SEARCH}`);

      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      await waitFor(() => {
        expect(assignMock).toHaveBeenCalledWith(consentUrl);
      });
      expect(pushMock).not.toHaveBeenCalled();
    });

    it("fails safely without redirecting when signed OAuth query is present but continuation redirect is missing", async () => {
      const assignMock = stubLocation(SIGNED_SEARCH);
      vi.mocked(signIn.email).mockResolvedValueOnce({
        data: { user: { id: "user_1" } },
        error: null,
      } as never);

      renderSignIn();

      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toContain(
          "Unable to continue OAuth authorization",
        );
      });
      expect(assignMock).not.toHaveBeenCalled();
      expect(pushMock).not.toHaveBeenCalled();
    });

    it("ignores untrusted redirect query params when no signed OAuth continuation is present", async () => {
      const assignMock = stubLocation("?redirect_uri=https://evil.example.com");
      vi.mocked(signIn.email).mockResolvedValueOnce({
        data: { user: { id: "user_1" } },
        error: null,
      } as never);

      renderSignIn();

      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/dashboard");
      });
      expect(assignMock).not.toHaveBeenCalled();
    });

    it("does not auto-redirect an existing session to /dashboard when signed OAuth flow is active", () => {
      stubLocation(SIGNED_SEARCH);
      vi.mocked(useSession).mockReturnValue({
        data: { user: { id: "user_1" }, session: { id: "sess_1" } },
        isPending: false,
        error: null,
        isRefetching: false,
        refetch: vi.fn(),
      } as never);

      renderSignIn();

      expect(replaceMock).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Sign in" })).toBeDefined();
    });
  });

  describe("Google sign-in", () => {
    it("renders the Continue with Google button", () => {
      renderSignIn();

      const button = screen.getByRole("button", {
        name: "Continue with Google",
      }) as HTMLButtonElement;
      expect(button).toBeDefined();
      expect(button.type).toBe("button");
      expect(button.disabled).toBe(false);
    });

    it("invokes signIn.social with provider google and frontend origin callback URLs", async () => {
      window.history.replaceState({}, "", "/sign-in?utm_source=docs");

      vi.mocked(signIn.social).mockResolvedValueOnce({
        data: { url: "https://accounts.google.com/o/oauth2/v2/auth", redirect: true },
        error: null,
      } as never);

      renderSignIn();

      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" }),
      );

      await waitFor(() => {
        expect(signIn.social).toHaveBeenCalledTimes(1);
      });

      const expectedOrigin = window.location.origin;
      expect(signIn.social).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: `${expectedOrigin}/dashboard`,
        errorCallbackURL: `${expectedOrigin}/sign-in`,
      });

      window.history.replaceState({}, "", "/");
    });

    it("preserves signed OAuth query in Google callbackURL and errorCallbackURL during MCP OAuth", async () => {
      const oauthSearch =
        "?client_id=https%3A%2F%2Fclient.example.com%2Fcimd.json&redirect_uri=http%3A%2F%2F127.0.0.1%3A4321%2Fcb&response_type=code&exp=1900000000&ba_param=client_id&ba_param=redirect_uri&sig=synthetic-hmac-sig";
      window.history.replaceState({}, "", `/sign-in${oauthSearch}`);

      vi.mocked(signIn.social).mockResolvedValueOnce({
        data: { url: "https://accounts.google.com/o/oauth2/v2/auth", redirect: true },
        error: null,
      } as never);

      renderSignIn();

      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" }),
      );

      await waitFor(() => {
        expect(signIn.social).toHaveBeenCalledTimes(1);
      });

      const expectedOrigin = window.location.origin;
      expect(signIn.social).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: `${expectedOrigin}/consent${oauthSearch}`,
        errorCallbackURL: `${expectedOrigin}/sign-in${oauthSearch}`,
      });

      window.history.replaceState({}, "", "/");
    });

    it("shows loading/disabled state and prevents duplicate submissions while in flight", async () => {
      let resolveSocial!: (value: unknown) => void;
      vi.mocked(signIn.social).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSocial = resolve;
          }) as never,
      );

      renderSignIn();

      const googleButton = screen.getByRole("button", {
        name: "Continue with Google",
      }) as HTMLButtonElement;
      const emailButton = screen.getByRole("button", {
        name: "Sign in",
      }) as HTMLButtonElement;

      fireEvent.click(googleButton);
      fireEvent.click(googleButton);

      expect(signIn.social).toHaveBeenCalledTimes(1);
      expect(googleButton.disabled).toBe(true);
      expect(emailButton.disabled).toBe(true);
      expect(
        screen.getByRole("button", { name: "Redirecting to Google..." }),
      ).toBeDefined();

      resolveSocial({
        data: { url: "https://accounts.google.com/o/oauth2/v2/auth", redirect: true },
        error: null,
      });

      await waitFor(() => {
        expect(googleButton.disabled).toBe(false);
      });
      expect(emailButton.disabled).toBe(false);
    });

    it("displays an error alert when signIn.social returns an error", async () => {
      vi.mocked(signIn.social).mockResolvedValueOnce({
        data: null,
        error: { message: "Google provider is unavailable" },
      } as never);

      renderSignIn();

      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" }),
      );

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toBe("Google provider is unavailable");
      });

      const googleButton = screen.getByRole("button", {
        name: "Continue with Google",
      }) as HTMLButtonElement;
      expect(googleButton.disabled).toBe(false);
    });

    it("displays a network error alert when signIn.social rejects", async () => {
      vi.mocked(signIn.social).mockRejectedValueOnce(new Error("Network down"));

      renderSignIn();

      fireEvent.click(
        screen.getByRole("button", { name: "Continue with Google" }),
      );

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toBe(
          "Network error. Please check your connection and try again.",
        );
      });
    });
  });

  describe("Redesigned two-panel layout and tokens", () => {
    it("renders the theme toggle, semantic error Alert, text-accent link, and no clip-angular container", async () => {
      vi.mocked(signIn.email).mockResolvedValueOnce({
        data: null,
        error: { message: "Invalid credentials" },
      } as never);

      const { container } = renderSignIn();

      expect(
        screen.getByRole("button", { name: /Switch to (dark|light) theme/i }),
      ).toBeDefined();
      expect(container.querySelector(".clip-angular")).toBeNull();

      const emailInput = screen.getByLabelText(/^Email/) as HTMLInputElement;
      expect(emailInput.className).toContain("pl-9");
      expect(
        emailInput.parentElement
          ?.querySelector("span[aria-hidden='true'] svg")
          ?.getAttribute("aria-hidden"),
      ).toBe("true");

      const passwordInput = screen.getByLabelText(/^Password/) as HTMLInputElement;
      expect(passwordInput.className).toContain("pl-9");
      expect(passwordInput.className).not.toContain("focus:outline-none");

      const googleBtn = screen.getByRole("button", {
        name: "Continue with Google",
      });
      const googleSvg = googleBtn.querySelector("svg");
      expect(googleSvg?.getAttribute("aria-hidden")).toBe("true");
      expect(googleSvg?.getAttribute("focusable")).toBe("false");
      const fills = Array.from(googleSvg?.querySelectorAll("path") ?? []).map(
        (p) => p.getAttribute("fill"),
      );
      expect(fills).toEqual(["#4285F4", "#34A853", "#FBBC05", "#EA4335"]);

      expect(
        screen.getByRole("link", { name: "Sign up" }).className,
      ).toContain("text-accent");

      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.className).toContain("border-error-border");
        expect(alert.className).toContain("bg-error-bg");
      });
    });
  });
});
