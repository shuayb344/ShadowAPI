// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRouter } from "next/navigation";

import { signUp } from "../../lib/auth-client";
import SignUpPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  signUp: {
    email: vi.fn(),
  },
}));

describe("SignUpPage", () => {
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

  it("renders ShadowAPI brand mark, registration form, description, and link to sign-in", () => {
    render(<SignUpPage />);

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
    render(<SignUpPage />);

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
    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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

    render(<SignUpPage />);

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
    render(<SignUpPage />);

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
    expect(showButton.className).toContain("focus-visible:ring-2");
    expect(showButton.className).toContain("focus-visible:ring-primary");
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
});
