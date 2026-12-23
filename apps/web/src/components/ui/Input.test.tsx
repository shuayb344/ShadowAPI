// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Input } from "./Input";

describe("Input", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a native input associated with its label and subtle default border", () => {
    render(<Input label="Endpoint Name" placeholder="e.g., Payments API" />);

    const input = screen.getByLabelText("Endpoint Name") as HTMLInputElement;
    expect(input.tagName).toBe("INPUT");
    expect(input.placeholder).toBe("e.g., Payments API");
    expect(input.getAttribute("aria-invalid")).toBeNull();
    expect(input.className).toContain("border-border");
    expect(input.className).toContain("hover:border-border-strong");
    expect(input.className).toContain("focus:border-primary");
    expect(input.className).not.toMatch(/(?:^|\s)border-border-strong(?:\s|$)/);
  });

  it("links description and error messages via aria-describedby and sets aria-invalid", () => {
    render(
      <Input
        id="endpoint-name"
        label="Endpoint Name"
        description="3–50 characters"
        error="Endpoint name must be at least 3 characters"
      />,
    );

    const input = screen.getByLabelText("Endpoint Name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      "endpoint-name-description endpoint-name-error",
    );
    expect(screen.getByText("3–50 characters")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toBe(
      "Endpoint name must be at least 3 characters",
    );
    expect(input.className).toContain("border-error");
  });

  it("supports required and disabled states and native input attributes", () => {
    const onChange = vi.fn();
    render(
      <Input
        label="Email"
        type="email"
        name="email"
        required
        disabled
        onChange={onChange}
        className="font-mono"
      />,
    );

    const input = screen.getByLabelText(/^Email/) as HTMLInputElement;
    expect(input.type).toBe("email");
    expect(input.name).toBe("email");
    expect(input.required).toBe(true);
    expect(input.disabled).toBe(true);
    expect(input.className).toContain("font-mono");
  });

  it("fires onChange events and renders aria-hidden leading/trailing icons", () => {
    const onChange = vi.fn();
    render(
      <Input
        label="Search"
        onChange={onChange}
        leadingIcon={<span data-testid="lead-icon">S</span>}
        trailingIcon={<span data-testid="trail-icon">X</span>}
      />,
    );

    const input = screen.getByLabelText("Search");
    fireEvent.change(input, { target: { value: "checkout" } });
    expect(onChange).toHaveBeenCalledTimes(1);

    expect(
      screen.getByTestId("lead-icon").parentElement?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(
      screen.getByTestId("trail-icon").parentElement?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(input.className).toContain("pl-9");
    expect(input.className).toContain("pr-9");
  });
});
