// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Drawer } from "./Drawer";

describe("Drawer", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("starts closed and synchronizes open state with showModal() and close()", () => {
    const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

    const { container, rerender } = render(
      <Drawer open={false} onOpenChange={vi.fn()} title="Edit Scenario">
        <p>Scenario form</p>
      </Drawer>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.open).toBe(false);
    expect(showModalSpy).not.toHaveBeenCalled();

    rerender(
      <Drawer open={true} onOpenChange={vi.fn()} title="Edit Scenario">
        <p>Scenario form</p>
      </Drawer>,
    );
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);

    rerender(
      <Drawer open={false} onOpenChange={vi.fn()} title="Edit Scenario">
        <p>Scenario form</p>
      </Drawer>,
    );
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });

  it("renders right-side panel layout, eyebrow, title, description, children, footer, and ARIA attributes", () => {
    const { container } = render(
      <Drawer
        open={true}
        onOpenChange={vi.fn()}
        eyebrow="EDIT MODE"
        title="Edit Conditional Scenario"
        description="Configure matching conditions and response."
        footer={<button type="button">Save Changes</button>}
      >
        <p>Conditions list</p>
      </Drawer>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    const heading = screen.getByRole("heading", {
      name: "Edit Conditional Scenario",
    });
    const desc = screen.getByText("Configure matching conditions and response.");

    expect(dialog.className).toContain("ml-auto");
    expect(dialog.className).toContain("h-dvh");
    expect(screen.getByText("EDIT MODE")).toBeDefined();
    expect(screen.getByText("Conditions list")).toBeDefined();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeDefined();
    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(dialog.getAttribute("aria-describedby")).toBe(desc.id);
  });

  it("handles close button, Escape cancel event, and backdrop click controls", () => {
    const onOpenChange = vi.fn();
    const { container, rerender } = render(
      <Drawer open={true} onOpenChange={onOpenChange} title="Request Details">
        <p>Metadata</p>
      </Drawer>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    rerender(
      <Drawer
        open={true}
        onOpenChange={onOpenChange}
        title="Request Details"
        closeOnEscape={false}
        closeOnBackdropClick={false}
      >
        <p>Metadata</p>
      </Drawer>,
    );
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("applies sm, md, lg size classes and custom className", () => {
    const { container, rerender } = render(
      <Drawer
        open={true}
        onOpenChange={vi.fn()}
        title="Drawer"
        size="sm"
        className="custom-drawer"
      >
        <p>Body</p>
      </Drawer>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.className).toContain("max-w-md");
    expect(dialog.className).toContain("custom-drawer");

    rerender(
      <Drawer open={true} onOpenChange={vi.fn()} title="Drawer" size="md">
        <p>Body</p>
      </Drawer>,
    );
    expect(dialog.className).toContain("max-w-xl");

    rerender(
      <Drawer open={true} onOpenChange={vi.fn()} title="Drawer" size="lg">
        <p>Body</p>
      </Drawer>,
    );
    expect(dialog.className).toContain("max-w-[680px]");

    rerender(
      <Drawer open={true} onOpenChange={vi.fn()} title="Drawer" size="xl">
        <p>Body</p>
      </Drawer>,
    );
    expect(dialog.className).toContain("max-w-[720px]");
  });

  it("closes cleanly when unmounted while open", () => {
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

    const { unmount } = render(
      <Drawer open={true} onOpenChange={vi.fn()} title="Drawer">
        <p>Body</p>
      </Drawer>,
    );

    closeSpy.mockClear();
    unmount();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("uses semantic overlay tokens, technical eyebrow label, and mobile close target", () => {
    render(
      <Drawer
        open={true}
        onOpenChange={vi.fn()}
        eyebrow="Default scenario"
        title="Edit response"
      >
        <p>Body</p>
      </Drawer>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("bg-surface");
    expect(dialog.className).toContain("border-border");
    expect(dialog.className).toContain("shadow-overlay");
    expect(dialog.className).toContain("backdrop:bg-overlay");
    expect(dialog.className).not.toContain("bg-surface-elevated");
    expect(dialog.className).not.toContain("border-border-strong");
    expect(dialog.className).not.toContain("shadow-2xl");
    expect(dialog.className).not.toContain("backdrop:bg-background/80");

    const eyebrow = screen.getByText("Default scenario");
    expect(eyebrow.className).toContain("type-technical-label");
    expect(eyebrow.className).not.toContain("font-mono");
    expect(eyebrow.className).not.toContain("uppercase");

    expect(dialog.className).toContain("border-l-0");
    expect(dialog.className).toContain("sm:border-l");

    const heading = screen.getByRole("heading", { name: "Edit response" });
    expect(heading.className).toContain("break-words");
    expect(heading.className).toContain("[overflow-wrap:anywhere]");
    expect(heading.parentElement?.className).toContain("min-w-0");
    expect(heading.parentElement?.className).toContain("flex-1");

    const closeButton = screen.getByRole("button", { name: "Close" });
    expect(closeButton.className).toContain("min-h-[40px]");
    expect(closeButton.className).toContain("min-w-[40px]");
    expect(closeButton.className).toContain("h-10");
    expect(closeButton.className).toContain("sm:h-8");
    expect(closeButton.className).toContain("sm:min-h-0");
    expect(closeButton.className).toContain("sm:min-w-0");

    const bodyClass =
      screen.getByText("Body").parentElement?.className ?? "";
    expect(bodyClass).toContain("px-4");
    expect(bodyClass).toContain("sm:px-6");
  });
});
