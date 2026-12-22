// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Dialog } from "./Dialog";

describe("Dialog", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("starts closed and synchronizes open state with showModal() and close()", () => {
    const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

    const { container, rerender } = render(
      <Dialog open={false} onOpenChange={vi.fn()} title="Create Project">
        <p>Form body</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog).not.toBeNull();
    expect(dialog.open).toBe(false);
    expect(showModalSpy).not.toHaveBeenCalled();

    rerender(
      <Dialog open={true} onOpenChange={vi.fn()} title="Create Project">
        <p>Form body</p>
      </Dialog>,
    );
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);

    rerender(
      <Dialog open={false} onOpenChange={vi.fn()} title="Create Project">
        <p>Form body</p>
      </Dialog>,
    );
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(false);
  });

  it("renders eyebrow, title, description, children, footer, and ARIA attributes", () => {
    const { container } = render(
      <Dialog
        open={true}
        onOpenChange={vi.fn()}
        eyebrow="NEW PROJECT"
        title="Create Project"
        description="Group related mock endpoints."
        footer={<button type="button">Create</button>}
      >
        <p>Modal content</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    const heading = screen.getByRole("heading", { name: "Create Project" });
    const desc = screen.getByText("Group related mock endpoints.");

    expect(screen.getByText("NEW PROJECT")).toBeDefined();
    expect(screen.getByText("Modal content")).toBeDefined();
    expect(screen.getByRole("button", { name: "Create" })).toBeDefined();
    expect(dialog.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(dialog.getAttribute("aria-describedby")).toBe(desc.id);
  });

  it("omits aria-describedby when no description is provided", () => {
    const { container } = render(
      <Dialog open={true} onOpenChange={vi.fn()} title="Rename Endpoint">
        <p>Input</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.getAttribute("aria-describedby")).toBeNull();
  });

  it("calls onOpenChange(false) when close button is clicked and hides button when hideCloseButton is true", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <Dialog open={true} onOpenChange={onOpenChange} title="Create Project">
        <p>Body</p>
      </Dialog>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    rerender(
      <Dialog
        open={true}
        onOpenChange={onOpenChange}
        title="Create Project"
        hideCloseButton
      >
        <p>Body</p>
      </Dialog>,
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("handles native cancel event (Escape) and respects closeOnEscape", () => {
    const onOpenChange = vi.fn();
    const { container, rerender } = render(
      <Dialog open={true} onOpenChange={onOpenChange} title="Create Project">
        <p>Body</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    const cancelEvent = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancelEvent);
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    onOpenChange.mockClear();
    rerender(
      <Dialog
        open={true}
        onOpenChange={onOpenChange}
        title="Create Project"
        closeOnEscape={false}
      >
        <p>Body</p>
      </Dialog>,
    );
    const blockedEvent = new Event("cancel", { cancelable: true });
    fireEvent(dialog, blockedEvent);
    expect(blockedEvent.defaultPrevented).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("handles backdrop clicks, ignores inner-content and drag clicks, and respects closeOnBackdropClick", () => {
    const onOpenChange = vi.fn();
    const { container, rerender } = render(
      <Dialog open={true} onOpenChange={onOpenChange} title="Create Project">
        <p>Inner text</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    const inner = screen.getByText("Inner text");

    // Inner click does not close
    fireEvent.mouseDown(inner);
    fireEvent.click(inner);
    expect(onOpenChange).not.toHaveBeenCalled();

    // Dragging from inner out onto backdrop does not close
    fireEvent.mouseDown(inner);
    fireEvent.click(dialog);
    expect(onOpenChange).not.toHaveBeenCalled();

    // Direct backdrop click closes
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Disabled backdrop click does not close
    onOpenChange.mockClear();
    rerender(
      <Dialog
        open={true}
        onOpenChange={onOpenChange}
        title="Create Project"
        closeOnBackdropClick={false}
      >
        <p>Inner text</p>
      </Dialog>,
    );
    fireEvent.mouseDown(dialog);
    fireEvent.click(dialog);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("applies sm, md, lg size classes and custom className", () => {
    const { container, rerender } = render(
      <Dialog
        open={true}
        onOpenChange={vi.fn()}
        title="Title"
        size="sm"
        className="custom-dialog"
      >
        <p>Body</p>
      </Dialog>,
    );

    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.className).toContain("max-w-sm");
    expect(dialog.className).toContain("custom-dialog");

    rerender(
      <Dialog open={true} onOpenChange={vi.fn()} title="Title" size="md">
        <p>Body</p>
      </Dialog>,
    );
    expect(dialog.className).toContain("max-w-lg");

    rerender(
      <Dialog open={true} onOpenChange={vi.fn()} title="Title" size="lg">
        <p>Body</p>
      </Dialog>,
    );
    expect(dialog.className).toContain("max-w-2xl");
  });

  it("restores focus to trigger element on close and closes on unmount while open", () => {
    const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

    const { rerender, unmount } = render(
      <div>
        <button type="button">Open Modal</button>
        <Dialog open={false} onOpenChange={vi.fn()} title="Title">
          <p>Body</p>
        </Dialog>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Open Modal" });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(
      <div>
        <button type="button">Open Modal</button>
        <Dialog open={true} onOpenChange={vi.fn()} title="Title">
          <p>Body</p>
        </Dialog>
      </div>,
    );

    rerender(
      <div>
        <button type="button">Open Modal</button>
        <Dialog open={false} onOpenChange={vi.fn()} title="Title">
          <p>Body</p>
        </Dialog>
      </div>,
    );
    expect(document.activeElement).toBe(trigger);

    rerender(
      <div>
        <button type="button">Open Modal</button>
        <Dialog open={true} onOpenChange={vi.fn()} title="Title">
          <p>Body</p>
        </Dialog>
      </div>,
    );
    closeSpy.mockClear();
    unmount();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("uses responsive padding, wraps header and footer content cleanly, and enforces a mobile close target", () => {
    render(
      <Dialog
        open={true}
        onOpenChange={vi.fn()}
        title={"VeryLongUnbrokenModalTitleForNarrowScreens".repeat(2)}
        description="Long modal description that should wrap cleanly beside the close button."
        footer={
          <>
            <button type="button">Cancel</button>
            <button type="button">Confirm Action</button>
          </>
        }
      >
        <p>Body content</p>
      </Dialog>,
    );

    const heading = screen.getByRole("heading", {
      name: /VeryLongUnbrokenModalTitleForNarrowScreens/,
    });
    expect(heading.className).toContain("break-words");

    const titleColumn = heading.parentElement as HTMLElement;
    expect(titleColumn.className).toContain("min-w-0");
    expect(titleColumn.className).toContain("flex-1");

    const headerRow = titleColumn.parentElement as HTMLElement;
    expect(headerRow.className).toContain("px-4");
    expect(headerRow.className).toContain("sm:px-6");

    const closeButton = screen.getByRole("button", { name: "Close" });
    expect(closeButton.className).toContain("min-h-[36px]");
    expect(closeButton.className).toContain("min-w-[36px]");
    expect(closeButton.className).toContain("h-9");
    expect(closeButton.className).toContain("sm:h-8");

    const bodyContainer = screen.getByText("Body content").parentElement as HTMLElement;
    expect(bodyContainer.className).toContain("px-4");
    expect(bodyContainer.className).toContain("sm:px-6");

    const footerRow = screen.getByRole("button", { name: "Cancel" })
      .parentElement as HTMLElement;
    expect(footerRow.className).toContain("flex-wrap");
    expect(footerRow.className).toContain("px-4");
    expect(footerRow.className).toContain("sm:px-6");
  });

  it("uses semantic overlay tokens, rounded-overlay, and sentence-case technical eyebrow", () => {
    render(
      <Dialog
        open={true}
        onOpenChange={vi.fn()}
        eyebrow="Endpoint"
        title="Rename endpoint"
      >
        <p>Body</p>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("bg-surface");
    expect(dialog.className).toContain("border-border");
    expect(dialog.className).toContain("shadow-overlay");
    expect(dialog.className).toContain("backdrop:bg-overlay");
    expect(dialog.className).toContain("rounded-overlay");
    expect(dialog.className).not.toContain("bg-surface-elevated");
    expect(dialog.className).not.toContain("border-border-strong");
    expect(dialog.className).not.toContain("shadow-2xl");
    expect(dialog.className).not.toContain("backdrop:bg-background/80");

    const eyebrow = screen.getByText("Endpoint");
    expect(eyebrow.className).toContain("type-technical-label");
    expect(eyebrow.className).not.toContain("font-mono");
    expect(eyebrow.className).not.toContain("uppercase");
  });
});
