// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import SignUpPage from "./page";
import { signUp } from "../../lib/auth-client";
import { useRouter } from "next/navigation";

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

  it("renders registration form with clear heading and description", () => {
    render(<SignUpPage />);

    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeDefined();
    expect(
      screen.getByText("Enter your details to register for ShadowAPI"),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Sign up" })).toBeDefined();
  });

  it("renders name, email, and password fields with accessible labels and correct input types", () => {
    render(<SignUpPage />);

    const nameInput = screen.getByLabelText("Name") as HTMLInputElement;
    expect(nameInput).toBeDefined();
    expect(nameInput.type).toBe("text");
    expect(nameInput.id).toBe("name");
    expect(nameInput.name).toBe("name");
    expect(nameInput.autocomplete).toBe("name");

    const emailInput = screen.getByLabelText("Email") as HTMLInputElement;
    expect(emailInput).toBeDefined();
    expect(emailInput.type).toBe("email");
    expect(emailInput.id).toBe("email");
    expect(emailInput.name).toBe("email");
    expect(emailInput.autocomplete).toBe("email");

    const passwordInput = screen.getByLabelText("Password") as HTMLInputElement;
    expect(passwordInput).toBeDefined();
    expect(passwordInput.type).toBe("password");
    expect(passwordInput.id).toBe("password");
    expect(passwordInput.name).toBe("password");
    expect(passwordInput.autocomplete).toBe("new-password");
  });

  it("enforces required fields on all inputs", () => {
    render(<SignUpPage />);

    expect((screen.getByLabelText("Name") as HTMLInputElement).required).toBe(
      true,
    );
    expect((screen.getByLabelText("Email") as HTMLInputElement).required).toBe(
      true,
    );
    expect(
      (screen.getByLabelText("Password") as HTMLInputElement).required,
    ).toBe(true);
  });

  it("submits valid credentials and calls signUp.email with trimmed values", async () => {
    vi.mocked(signUp.email).mockResolvedValue({
      data: {
        user: { id: "user_123", email: "user@example.com", name: "Jane Doe" },
      },
      error: null,
    } as never);

    render(<SignUpPage />);

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "  Jane Doe  " },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "  jane@example.com  " },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123!" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign up" }));

    await waitFor(() => {
      expect(signUp.email).toHaveBeenCalledTimes(1);
    });

    expect(signUp.email).toHaveBeenCalledWith({
      name: "Jane Doe",
      email: "jane@example.com",
      password: "Password123!",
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

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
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

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "existing@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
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

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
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

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password123!" },
    });

    const submitButton = screen.getByRole("button", { name: "Sign up" });
    const form = submitButton.closest("form")!;
    fireEvent.click(submitButton);

    expect(screen.getByRole("status").textContent).toBe("Creating account...");
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).disabled).toBe(
      true,
    );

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

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Jane" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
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
});
