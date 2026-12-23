// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Button, buttonClassName } from "./Button";

describe("Button", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a native button with default primary variant, md size, and type='button'", () => {
    render(<Button>Create Endpoint</Button>);

    const button = screen.getByRole("button", {
      name: "Create Endpoint",
    }) as HTMLButtonElement;

    expect(button.tagName).toBe("BUTTON");
    expect(button.type).toBe("button");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBeNull();
    expect(button.className).toContain("bg-primary");
    expect(button.className).toContain("text-primary-foreground");
    expect(button.className).toContain("hover:bg-primary-hover");
    expect(button.className).toContain("clip-angular-sm");
    expect(button.className).toContain("h-9");
  });

  it("respects explicit submit and reset button types", () => {
    const { rerender } = render(<Button type="submit">Save</Button>);
    expect(
      (screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).type,
    ).toBe("submit");

    rerender(<Button type="reset">Reset</Button>);
    expect(
      (screen.getByRole("button", { name: "Reset" }) as HTMLButtonElement).type,
    ).toBe("reset");
  });

  it("applies variant, size, and custom className styles", () => {
    const { rerender } = render(
      <Button variant="secondary" size="sm" className="custom-extra">
        Cancel
      </Button>,
    );
    let button = screen.getByRole("button", { name: "Cancel" });
    expect(button.className).toContain("bg-surface-elevated");
    expect(button.className).toContain("border-border-strong");
    expect(button.className).toContain("hover:bg-surface-hover");
    expect(button.className).toContain("active:bg-surface-hover");
    expect(button.className).not.toContain("hover:border-primary");
    expect(button.className).toContain("h-8");
    expect(button.className).toContain("custom-extra");

    rerender(
      <Button variant="destructive" size="lg">
        Delete
      </Button>,
    );
    button = screen.getByRole("button", { name: "Delete" });
    expect(button.className).toContain("bg-destructive-bg");
    expect(button.className).toContain("text-destructive");
    expect(button.className).toContain("border-destructive-border");
    expect(button.className).toContain("hover:border-destructive");
    expect(button.className).toContain("active:border-destructive");
    expect(button.className).not.toContain("red-");
    expect(button.className).not.toContain("focus-visible:");
    expect(button.className).toContain("h-11");

    rerender(<Button variant="ghost">More</Button>);
    button = screen.getByRole("button", { name: "More" });
    expect(button.className).toContain("bg-transparent");
    expect(button.className).toContain("text-muted-foreground");
    expect(button.className).toContain("hover:bg-surface-hover");
    expect(button.className).toContain("active:bg-surface-hover");
  });

  it("handles click events when enabled and prevents clicks when disabled", () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Submit</Button>);

    const button = screen.getByRole("button", { name: "Submit" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        Submit
      </Button>,
    );
    const disabledButton = screen.getByRole("button", {
      name: "Submit",
    }) as HTMLButtonElement;
    expect(disabledButton.disabled).toBe(true);
    fireEvent.click(disabledButton);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("disables interaction, sets aria-busy, and renders an aria-hidden spinner while loading", () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save Changes
      </Button>,
    );

    const button = screen.getByRole("button", {
      name: "Save Changes",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");

    const spinner = button.querySelector("svg");
    expect(spinner).not.toBeNull();
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("announces loadingText via role='status' when supplied", () => {
    render(
      <Button loading loadingText="Saving...">
        Save Changes
      </Button>,
    );

    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Saving...");
    expect(screen.queryByText("Save Changes")).toBeNull();
  });

  it("renders decorative leading and trailing icons with aria-hidden='true'", () => {
    render(
      <Button
        leadingIcon={<span data-testid="lead-icon">+</span>}
        trailingIcon={<span data-testid="trail-icon">→</span>}
      >
        Add Route
      </Button>,
    );

    const leadWrapper = screen.getByTestId("lead-icon").parentElement;
    const trailWrapper = screen.getByTestId("trail-icon").parentElement;

    expect(leadWrapper?.getAttribute("aria-hidden")).toBe("true");
    expect(trailWrapper?.getAttribute("aria-hidden")).toBe("true");
  });

  it("supports accessible naming for icon-only buttons via aria-label", () => {
    render(
      <Button
        variant="ghost"
        size="sm"
        aria-label="Delete route"
        leadingIcon={<span>×</span>}
      />,
    );

    const button = screen.getByRole("button", { name: "Delete route" });
    expect(button).toBeDefined();
  });
});

describe("buttonClassName", () => {
  it("defaults to primary variant and md size", () => {
    const classes = buttonClassName();

    expect(classes).toContain("bg-primary");
    expect(classes).toContain("text-primary-foreground");
    expect(classes).toContain("hover:bg-primary-hover");
    expect(classes).toContain("active:bg-primary-hover");
    expect(classes).toContain("clip-angular-sm");
    expect(classes).toContain("h-9");
    expect(classes).toContain("px-4");
    expect(classes).toContain("text-sm");
  });

  it("supports every button variant", () => {
    const primary = buttonClassName({ variant: "primary" });
    expect(primary).toContain("bg-primary");
    expect(primary).toContain("clip-angular-sm");

    const secondary = buttonClassName({ variant: "secondary" });
    expect(secondary).toContain("bg-surface-elevated");
    expect(secondary).toContain("text-foreground");
    expect(secondary).toContain("border-border-strong");
    expect(secondary).toContain("hover:bg-surface-hover");
    expect(secondary).toContain("active:bg-surface-hover");
    expect(secondary).not.toContain("clip-angular-sm");

    const destructive = buttonClassName({ variant: "destructive" });
    expect(destructive).toContain("bg-destructive-bg");
    expect(destructive).toContain("text-destructive");
    expect(destructive).toContain("border-destructive-border");
    expect(destructive).toContain("hover:border-destructive");
    expect(destructive).toContain("active:border-destructive");

    const ghost = buttonClassName({ variant: "ghost" });
    expect(ghost).toContain("bg-transparent");
    expect(ghost).toContain("text-muted-foreground");
    expect(ghost).toContain("hover:bg-surface-hover");
    expect(ghost).toContain("hover:text-foreground");
    expect(ghost).toContain("active:bg-surface-hover");
  });

  it("supports every button size", () => {
    const sm = buttonClassName({ size: "sm" });
    expect(sm).toContain("h-8");
    expect(sm).toContain("px-3");
    expect(sm).toContain("text-xs");

    const md = buttonClassName({ size: "md" });
    expect(md).toContain("h-9");
    expect(md).toContain("px-4");
    expect(md).toContain("text-sm");

    const lg = buttonClassName({ size: "lg" });
    expect(lg).toContain("h-11");
    expect(lg).toContain("px-5");
    expect(lg).toContain("text-sm");
  });

  it("appends optional custom className and omits undefined", () => {
    const withCustom = buttonClassName({
      variant: "secondary",
      size: "sm",
      className: "w-full sm:w-auto",
    });
    expect(withCustom).toContain("w-full sm:w-auto");
    expect(withCustom).not.toContain("undefined");
  });

  it("includes disabled classes and suppresses hover/active feedback when disabled", () => {
    const primary = buttonClassName({ variant: "primary" });
    expect(primary).toContain("disabled:cursor-not-allowed");
    expect(primary).toContain("disabled:opacity-50");
    expect(primary).toContain("disabled:hover:bg-primary");
    expect(primary).toContain("disabled:active:bg-primary");

    const secondary = buttonClassName({ variant: "secondary", size: "sm" });
    expect(secondary).toContain("disabled:cursor-not-allowed");
    expect(secondary).toContain("disabled:opacity-50");
    expect(secondary).toContain("disabled:hover:bg-surface-elevated");
    expect(secondary).toContain("disabled:active:bg-surface-elevated");
    expect(secondary).not.toContain("focus:outline-none");
    expect(secondary).not.toContain("focus-visible:");

    const destructive = buttonClassName({ variant: "destructive" });
    expect(destructive).toContain("disabled:hover:border-destructive-border");
    expect(destructive).toContain("disabled:active:border-destructive-border");

    const ghost = buttonClassName({ variant: "ghost" });
    expect(ghost).toContain("disabled:hover:bg-transparent");
    expect(ghost).toContain("disabled:hover:text-muted-foreground");
    expect(ghost).toContain("disabled:active:bg-transparent");
  });
});
