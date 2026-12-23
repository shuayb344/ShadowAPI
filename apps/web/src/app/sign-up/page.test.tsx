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
import { signUp, useSession } from "../../lib/auth-client";
import SignUpPage from "./page";

function renderSignUp() {
  const result = render(
    <ThemeProvider>
      <SignUpPage />
    </ThemeProvider>,
  );
  return {
    ...result,
    rerender: () =>
      result.rerender(
        <ThemeProvider>
          <SignUpPage />
        </ThemeProvider>,
      ),
  };
}

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  signUp: {
    email: vi.fn(),
  },
  useSession: vi.fn(),
}));

describe("SignUpPage", () => {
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

  it("renders ShadowAPI brand mark, registration form, description, and link to sign-in", () => {
    renderSignUp();

    expect(screen.queryByText("Authentication")).toBeNull();
    expect(screen.getByText("ShadowAPI")).toBeDefined();
    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeDefined();
    expect(
      screen.getByText("Enter your details to register for ShadowAPI"),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Sign up" })).toBeDefined();

    const signInLink = screen.getByRole("link", { name: "Sign in" });
    expect(signInLink).toBeDefined();
    expect(signInLink.getAttribute("href")).toBe("/sign-in");
  });

  it("renders name, email, and password fields with accessible labels and correct input types", () => {
    renderSignUp();

    const nameInput = screen.getByLabelText(/^Name/) as HTMLInputElement;
    expect(nameInput).toBeDefined();
    expect(nameInput.type).toBe("text");
    expect(nameInput.id).toBe("name");
    expect(nameInput.name).toBe("name");
    expect(nameInput.autocomplete).toBe("name");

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
    expect(passwordInput.autocomplete).toBe("new-password");
  });

  it("enforces required fields on all inputs", () => {
    renderSignUp();

    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).required).toBe(
      true,
    );
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).required).toBe(
      true,
    );
    expect(
      (screen.getByLabelText(/^Password/) as HTMLInputElement).required,
    ).toBe(true);
  });

  it("submits valid credentials and calls signUp.email with trimmed name/email and exact password", async () => {
    vi.mocked(signUp.email).mockResolvedValue({
      data: {
        user: { id: "user_123", email: "user@example.com", name: "Jane Doe" },
      },
      error: null,
    } as never);

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "  Jane Doe  " },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "  jane@example.com  " },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "  Password123!  " },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(signUp.email).toHaveBeenCalledTimes(1);
    });

    expect(signUp.email).toHaveBeenCalledWith({
      name: "Jane Doe",
      email: "jane@example.com",
      password: "  Password123!  ",
    });
  });

  it("navigates to '/dashboard' and resets loading state on successful registration", async () => {
    vi.mocked(signUp.email).mockResolvedValue({
      data: {
        user: { id: "user_123", email: "user@example.com", name: "Jane Doe" },
      },
      error: null,
    } as never);

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });

    const button = screen.getByRole("button", {
      name: "Sign up",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("displays accessible error message when Better Auth returns an API error", async () => {
    vi.mocked(signUp.email).mockResolvedValue({
      data: null,
      error: { message: "Email is already in use", status: 400 },
    } as never);

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "existing@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toBe("Email is already in use");
    });

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sign up" })).toBeDefined();
  });

  it("displays accessible error message and restores loading state on network failure", async () => {
    vi.mocked(signUp.email).mockRejectedValue(new Error("Connection refused"));

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toBe(
        "Network error. Please check your connection and try again.",
      );
    });

    expect(pushMock).not.toHaveBeenCalled();
    const button = screen.getByRole("button", {
      name: "Sign up",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("shows loading state and prevents duplicate submissions while request is pending", async () => {
    let resolvePromise: (value: unknown) => void = () => {};
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve;
    });

    vi.mocked(signUp.email).mockReturnValue(pendingPromise as never);

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    const submitButton = screen.getByRole("button", {
      name: "Sign up",
    }) as HTMLButtonElement;
    const form = submitButton.closest("form")!;
    fireEvent.click(submitButton);

    expect(screen.getByRole("status").textContent).toBe("Creating account...");
    expect(submitButton.disabled).toBe(true);
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).disabled).toBe(
      true,
    );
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

    // Trigger another submit event directly on the form while the first request is pending
    fireEvent.submit(form);
    expect(signUp.email).toHaveBeenCalledTimes(1);

    resolvePromise({
      data: { user: { id: "user_1" } },
      error: null,
    });

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("clears previous errors when a new submission is attempted", async () => {
    vi.mocked(signUp.email)
      .mockResolvedValueOnce({
        data: null,
        error: { message: "First error", status: 400 },
      } as never)
      .mockReturnValueOnce(new Promise(() => {}) as never); // pending second time

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    // First attempt fails
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("First error");
    });

    // Second attempt clears error immediately
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("validates empty/whitespace name, empty/malformed email, and password length/whitespace rules", async () => {
    vi.mocked(signUp.email).mockResolvedValue({
      data: { user: { id: "user_8", email: "jane@example.com", name: "Jane" } },
      error: null,
    } as never);

    renderSignUp();

    const nameInput = screen.getByLabelText(/^Name/) as HTMLInputElement;
    const emailInput = screen.getByLabelText(/^Email/) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(
      /^Password/,
    ) as HTMLInputElement;
    const submitBtn = screen.getByRole("button", { name: "Sign up" });

    // Completely empty fields rejected
    fireEvent.click(submitBtn);
    expect(signUp.email).not.toHaveBeenCalled();
    expect(screen.getByText("Name is required.")).toBeDefined();
    expect(screen.getByText("Email is required.")).toBeDefined();
    expect(screen.getByText("Password is required.")).toBeDefined();

    // Whitespace-only name, email, and 8-space password rejected
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.change(emailInput, { target: { value: "   " } });
    fireEvent.change(passwordInput, { target: { value: "        " } });
    fireEvent.click(submitBtn);

    expect(signUp.email).not.toHaveBeenCalled();
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(nameInput.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Name is required.");

    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(emailInput.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Email is required.");

    expect(passwordInput.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Must be at least 8 characters.")).toBeDefined();
    expect(screen.getByText("Password is required.")).toBeDefined();
    const passwordDescribedIds = (
      passwordInput.getAttribute("aria-describedby") ?? ""
    ).split(" ");
    expect(
      passwordDescribedIds.some(
        (id) => document.getElementById(id)?.textContent === "Password is required.",
      ),
    ).toBe(true);

    // Malformed email & <8 char password rejected
    fireEvent.change(nameInput, { target: { value: "Jane" } });
    fireEvent.change(emailInput, { target: { value: "bad-email" } });
    fireEvent.change(passwordInput, { target: { value: "1234567" } });
    expect(nameInput.getAttribute("aria-invalid")).toBeNull();

    fireEvent.click(submitBtn);
    expect(signUp.email).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a valid email address.")).toBeDefined();
    expect(
      screen
        .getAllByRole("alert")
        .some((el) => el.textContent === "Password must be at least 8 characters."),
    ).toBe(true);

    // Editing email and password clears respective validation errors
    fireEvent.change(emailInput, { target: { value: "jane@example.com" } });
    expect(emailInput.getAttribute("aria-invalid")).toBeNull();
    fireEvent.change(passwordInput, { target: { value: "12345678" } });
    expect(passwordInput.getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    // Exactly 8 characters submits successfully
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(signUp.email).toHaveBeenCalledWith({
        name: "Jane",
        email: "jane@example.com",
        password: "12345678",
      });
    });

    // Password with leading/trailing spaces is preserved verbatim when >= 8 chars
    fireEvent.change(passwordInput, { target: { value: "  1234  " } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(signUp.email).toHaveBeenCalledWith({
        name: "Jane",
        email: "jane@example.com",
        password: "  1234  ",
      });
    });
  });

  it("toggles password visibility accessibly without modifying value or submitting", () => {
    renderSignUp();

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
    expect(signUp.email).not.toHaveBeenCalled();

    fireEvent.click(hideButton);
    expect(passwordInput.type).toBe("password");
    expect(
      screen
        .getByRole("button", { name: "Show password" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("shows Checking session... while session is pending and hides the registration form", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    const { container } = renderSignUp();

    expect(screen.getAllByText("ShadowAPI").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("status").textContent).toBe("Checking session...");
    expect(container.querySelectorAll(".shadowapi-init-trace").length).toBe(4);
    expect(container.querySelector(".shadowapi-init-beam")).not.toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Create an account" }),
    ).toBeNull();
    expect(screen.queryByLabelText(/^Email/)).toBeNull();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("redirects authenticated users once to /dashboard and shows the registration form when unauthenticated", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: true,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });

    const { rerender } = renderSignUp();
    expect(screen.getByRole("status").textContent).toBe("Checking session...");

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

    expect(screen.getAllByText("ShadowAPI").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("status").textContent).toBe(
      "Redirecting to dashboard...",
    );
    expect(
      screen.queryByRole("heading", { name: "Create an account" }),
    ).toBeNull();
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith("/dashboard");
    });

    rerender();
    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(pushMock).not.toHaveBeenCalled();

    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    });
    rerender();

    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeDefined();
    expect(screen.getByLabelText(/^Name/)).toBeDefined();
  });

  it("enforces synchronous duplicate-submit lock in the same tick and releases after completion", async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;

    vi.mocked(signUp.email)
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

    renderSignUp();

    fireEvent.change(screen.getByLabelText(/^Name/), {
      target: { value: "Jane Doe" },
    });
    fireEvent.change(screen.getByLabelText(/^Email/), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/), {
      target: { value: "Password123!" },
    });

    const form = screen
      .getByRole("button", { name: "Sign up" })
      .closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(signUp.email).toHaveBeenCalledTimes(1);

    resolveFirst({
      data: null,
      error: { message: "Email is already in use", status: 400 },
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Email is already in use",
      );
    });

    // Error remains visible until next attempt and lock is released so recovery succeeds
    fireEvent.submit(form);
    expect(signUp.email).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();

    resolveSecond({ data: { user: { id: "user_1" } }, error: null });
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("ignores pending registration resolution and rejection after unmount and supports StrictMode", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let resolvePending!: (value: unknown) => void;
    let rejectPending!: (err: Error) => void;

    vi.mocked(signUp.email)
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

    try {
      const strictRender = render(
        <ThemeProvider>
          <StrictMode>
            <SignUpPage />
          </StrictMode>
        </ThemeProvider>,
      );

      fireEvent.change(screen.getByLabelText(/^Name/), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
      expect(signUp.email).toHaveBeenCalledTimes(1);

      strictRender.unmount();
      resolvePending({ data: { user: { id: "user_1" } }, error: null });
      await Promise.resolve();
      await Promise.resolve();
      expect(pushMock).not.toHaveBeenCalled();

      const secondRender = renderSignUp();
      fireEvent.change(screen.getByLabelText(/^Name/), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign up" }));
      expect(signUp.email).toHaveBeenCalledTimes(2);

      secondRender.unmount();
      rejectPending(new Error("Network error after unmount"));
      await Promise.resolve();
      await Promise.resolve();
      expect(pushMock).not.toHaveBeenCalled();
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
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

    it("follows response.data.url with window.location.assign() and preserves query on Sign in link", async () => {
      const assignMock = stubLocation(SIGNED_SEARCH);
      const consentUrl =
        "https://app.shadowapi.com/consent?client_id=test&sig=next-sig";
      vi.mocked(signUp.email).mockResolvedValueOnce({
        data: { redirect: true, url: consentUrl },
        error: null,
      } as never);

      renderSignUp();

      expect(
        screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
      ).toBe(`/sign-in${SIGNED_SEARCH}`);

      fireEvent.change(screen.getByLabelText(/^Name/), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

      await waitFor(() => {
        expect(assignMock).toHaveBeenCalledWith(consentUrl);
      });
      expect(pushMock).not.toHaveBeenCalled();
    });

    it("fails safely without redirecting when signed OAuth query is present but continuation redirect is missing", async () => {
      const assignMock = stubLocation(SIGNED_SEARCH);
      vi.mocked(signUp.email).mockResolvedValueOnce({
        data: { user: { id: "user_1" } },
        error: null,
      } as never);

      renderSignUp();

      fireEvent.change(screen.getByLabelText(/^Name/), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toContain(
          "Unable to continue OAuth authorization",
        );
      });
      expect(assignMock).not.toHaveBeenCalled();
      expect(pushMock).not.toHaveBeenCalled();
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

      renderSignUp();

      expect(replaceMock).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Sign up" })).toBeDefined();
    });
  });

  describe("Redesigned two-panel layout and tokens", () => {
    it("renders the theme toggle, semantic error Alert, text-accent link, and no clip-angular container", async () => {
      vi.mocked(signUp.email).mockResolvedValueOnce({
        data: null,
        error: { message: "Email already in use" },
      } as never);

      const { container } = renderSignUp();

      expect(
        screen.getByRole("button", { name: /Switch to (dark|light) theme/i }),
      ).toBeDefined();
      expect(container.querySelector(".clip-angular")).toBeNull();

      const nameInput = screen.getByLabelText(/^Name/) as HTMLInputElement;
      const emailInput = screen.getByLabelText(/^Email/) as HTMLInputElement;
      const passwordInput = screen.getByLabelText(/^Password/) as HTMLInputElement;
      expect(nameInput.className).toContain("pl-9");
      expect(emailInput.className).toContain("pl-9");
      expect(passwordInput.className).toContain("pl-9");
      expect(passwordInput.className).not.toContain("focus:outline-none");
      expect(
        nameInput.parentElement
          ?.querySelector("span[aria-hidden='true'] svg")
          ?.getAttribute("aria-hidden"),
      ).toBe("true");
      expect(
        emailInput.parentElement
          ?.querySelector("span[aria-hidden='true'] svg")
          ?.getAttribute("aria-hidden"),
      ).toBe("true");

      expect(
        screen.getByRole("link", { name: "Sign in" }).className,
      ).toContain("text-accent");
      expect(
        screen.queryByRole("button", { name: /Continue with Google/i }),
      ).toBeNull();

      fireEvent.change(screen.getByLabelText(/^Name/), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^Email/), {
        target: { value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^Password/), {
        target: { value: "Password123!" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

      await waitFor(() => {
        const alert = screen.getByRole("alert");
        expect(alert.className).toContain("border-error-border");
        expect(alert.className).toContain("bg-error-bg");
      });
    });
  });
});
