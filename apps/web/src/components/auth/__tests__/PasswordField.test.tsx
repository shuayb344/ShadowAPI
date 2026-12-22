// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { PasswordField } from "../PasswordField";

describe("PasswordField", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders accessible label, required indicator, hint, and error via aria-describedby", () => {
    render(
      <PasswordField
        id="password"
        label="Password"
        required
        autoComplete="new-password"
        value="secret"
        onChange={vi.fn()}
        hint="Must be at least 8 characters."
        error="Password is required."
      />,
    );

    const input = screen.getByLabelText(/^Password/) as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("new-password");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.className).toContain("pl-9");
    expect(input.className).toContain("pr-11");
    expect(input.className).not.toContain("focus:outline-none");

    const leadingIconWrapper = input.parentElement?.querySelector("span[aria-hidden='true']");
    expect(leadingIconWrapper).not.toBeNull();
    expect(leadingIconWrapper?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");

    const describedBy = input.getAttribute("aria-describedby") ?? "";
    const hint = screen.getByText("Must be at least 8 characters.");
    const alert = screen.getByRole("alert");
    expect(describedBy.split(" ")).toContain(hint.id);
    expect(describedBy.split(" ")).toContain(alert.id);
  });

  it("toggles password visibility accessibly and preserves a 36px touch target without outline suppression", () => {
    render(
      <PasswordField
        id="password"
        label="Password"
        value="secret123"
        onChange={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/^Password/) as HTMLInputElement;
    const toggle = screen.getByRole("button", { name: "Show password" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.className).toContain("h-9");
    expect(toggle.className).toContain("w-9");
    expect(toggle.className).not.toContain("focus-visible:outline-none");

    fireEvent.click(toggle);
    expect(input.type).toBe("text");
    expect(toggle.getAttribute("aria-label")).toBe("Hide password");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggle);
    expect(input.type).toBe("password");
    expect(toggle.getAttribute("aria-label")).toBe("Show password");
  });
});
