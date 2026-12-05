// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Select } from "./Select";

describe("Select", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a native select with label, placeholder option, and option/optgroup children", () => {
    render(
      <Select label="HTTP Method" placeholder="Select method" defaultValue="">
        <optgroup label="Standard">
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </optgroup>
      </Select>,
    );

    const select = screen.getByLabelText("HTTP Method") as HTMLSelectElement;
    expect(select.tagName).toBe("SELECT");

    const placeholderOption = screen.getByRole("option", {
      name: "Select method",
    }) as HTMLOptionElement;
    expect(placeholderOption.value).toBe("");
    expect(placeholderOption.disabled).toBe(true);
    expect(screen.getByRole("option", { name: "GET" })).toBeDefined();
    expect(screen.getByRole("option", { name: "POST" })).toBeDefined();
  });

  it("handles selection changes and custom className", () => {
    const onChange = vi.fn();
    render(
      <Select
        label="HTTP Method"
        defaultValue="GET"
        onChange={onChange}
        className="font-mono"
      >
        <option value="GET">GET</option>
        <option value="POST">POST</option>
      </Select>,
    );

    const select = screen.getByLabelText("HTTP Method") as HTMLSelectElement;
    expect(select.className).toContain("font-mono");

    fireEvent.change(select, { target: { value: "POST" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(select.value).toBe("POST");
  });

  it("associates description and error via aria-describedby, aria-invalid, and supports required/disabled", () => {
    render(
      <Select
        id="failure-type"
        label="Failure Behavior"
        description="Choose simulated failure mode"
        error="Failure behavior is required"
        required
        disabled
      >
        <option value="timeout">Timeout</option>
      </Select>,
    );

    const select = screen.getByLabelText(
      /^Failure Behavior/,
    ) as HTMLSelectElement;
    expect(select.required).toBe(true);
    expect(select.disabled).toBe(true);
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(select.getAttribute("aria-describedby")).toBe(
      "failure-type-description failure-type-error",
    );
    expect(screen.getByText("Choose simulated failure mode")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toBe(
      "Failure behavior is required",
    );
  });
});
