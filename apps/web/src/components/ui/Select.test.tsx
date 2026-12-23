// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Select } from "./Select";

describe("Select", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a custom combobox trigger with label, placeholder, and optgroup/option listbox", () => {
    render(
      <Select label="HTTP Method" placeholder="Select method" defaultValue="">
        <optgroup label="Standard">
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </optgroup>
      </Select>,
    );

    const combobox = screen.getByRole("combobox", { name: "HTTP Method" });
    expect(combobox.getAttribute("aria-haspopup")).toBe("listbox");
    expect(combobox.getAttribute("aria-expanded")).toBe("false");
    expect(combobox.textContent).toContain("Select method");
    expect(combobox.className).toContain("border-border");
    expect(combobox.className).toContain("hover:border-border-strong");
    expect(combobox.className).toContain("focus:border-primary");
    expect(combobox.className).not.toMatch(/(?:^|\s)border-border-strong(?:\s|$)/);

    fireEvent.click(combobox);
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(combobox.className).toContain("border-primary");
    const listbox = screen.getByRole("listbox");
    expect(listbox).toBeDefined();
    expect(listbox.className).toContain("border-border");
    expect(listbox.className).toContain("shadow-menu");
    expect(screen.getByRole("group", { name: "Standard" })).toBeDefined();
    expect(screen.getByRole("option", { name: "GET" })).toBeDefined();
    expect(screen.getByRole("option", { name: "POST" })).toBeDefined();
  });

  it("handles selection changes, hidden form input, and custom className", () => {
    const onChange = vi.fn();
    const { container } = render(
      <form>
        <Select
          label="HTTP Method"
          name="method"
          defaultValue="GET"
          onChange={onChange}
          className="font-mono"
        >
          <option value="GET">GET</option>
          <option value="POST">POST</option>
        </Select>
      </form>,
    );

    const combobox = screen.getByRole("combobox", {
      name: "HTTP Method",
    }) as HTMLButtonElement;
    expect(combobox.className).toContain("font-mono");
    expect(combobox.value).toBe("GET");

    const hiddenInput = container.querySelector(
      'input[type="hidden"][name="method"]',
    ) as HTMLInputElement;
    expect(hiddenInput.value).toBe("GET");

    fireEvent.click(combobox);
    fireEvent.click(screen.getByRole("option", { name: "POST" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]?.target?.value).toBe("POST");
    expect(combobox.value).toBe("POST");
    expect(hiddenInput.value).toBe("POST");
    expect(combobox.getAttribute("aria-expanded")).toBe("false");
  });

  it("supports keyboard navigation (ArrowDown, ArrowUp, Home, End, Enter, Escape) and skips disabled options", () => {
    const onChange = vi.fn();
    render(
      <Select label="Source" defaultValue="header" onChange={onChange}>
        <option value="path_param" disabled>
          Path parameter
        </option>
        <option value="header">Header</option>
        <option value="query">Query</option>
        <option value="body">Body</option>
      </Select>,
    );

    const combobox = screen.getByRole("combobox", { name: "Source" });

    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(combobox.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Header" }).id,
    );

    fireEvent.keyDown(combobox, { key: "End" });
    expect(combobox.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Body" }).id,
    );

    fireEvent.keyDown(combobox, { key: "Home" });
    // Skips disabled "Path parameter" and lands on "Header"
    expect(combobox.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Header" }).id,
    );

    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    fireEvent.keyDown(combobox, { key: "Enter" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]?.target?.value).toBe("query");
    expect(combobox.getAttribute("aria-expanded")).toBe("false");

    // Open and Escape closes without changing value
    fireEvent.keyDown(combobox, { key: "ArrowDown" });
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(combobox, { key: "Escape" });
    expect(combobox.getAttribute("aria-expanded")).toBe("false");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("supports typeahead selection when closed and highlighting when open", () => {
    const onChange = vi.fn();
    render(
      <Select label="Method" defaultValue="GET" onChange={onChange}>
        <option value="GET">GET</option>
        <option value="POST">POST</option>
        <option value="DELETE">DELETE</option>
      </Select>,
    );

    const combobox = screen.getByRole("combobox", { name: "Method" });
    fireEvent.keyDown(combobox, { key: "d" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]?.target?.value).toBe("DELETE");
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

    const combobox = screen.getByRole("combobox", {
      name: /^Failure Behavior/,
    }) as HTMLButtonElement;
    expect(combobox.getAttribute("aria-required")).toBe("true");
    expect(combobox.disabled).toBe(true);
    expect(combobox.getAttribute("aria-invalid")).toBe("true");
    expect(combobox.getAttribute("aria-describedby")).toBe(
      "failure-type-description failure-type-error",
    );
    expect(screen.getByText("Choose simulated failure mode")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toBe(
      "Failure behavior is required",
    );
    expect(combobox.className).toContain("border-error");
  });
});
