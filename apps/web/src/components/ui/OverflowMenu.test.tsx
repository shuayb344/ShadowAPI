// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { OverflowMenu, type OverflowMenuItem } from "./OverflowMenu";

afterEach(() => {
  cleanup();
});

function buildItems(overrides?: Partial<OverflowMenuItem>[]): OverflowMenuItem[] {
  const base: OverflowMenuItem[] = [
    { id: "routes", label: "Routes", href: "/endpoints/ep-1#routes" },
    { id: "rename", label: "Rename", onSelect: vi.fn(), separatorBefore: true },
    {
      id: "delete",
      label: "Delete",
      tone: "destructive",
      onSelect: vi.fn(),
      separatorBefore: true,
    },
  ];

  if (!overrides) {
    return base;
  }

  return base.map((item, index) => ({ ...item, ...overrides[index] }));
}

describe("OverflowMenu", () => {
  it("renders a 40x40px transparent borderless trigger with accessible label and closed state", () => {
    render(<OverflowMenu items={buildItems()} triggerLabel="More actions" />);

    const trigger = screen.getByRole("button", { name: "More actions" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.className).toContain("h-10");
    expect(trigger.className).toContain("w-10");
    expect(trigger.className).toContain("min-h-[40px]");
    expect(trigger.className).toContain("min-w-[40px]");
    expect(trigger.className).toContain("rounded-control");
    expect(trigger.className).toContain("bg-transparent");
    expect(trigger.className).not.toContain("bg-surface ");
    expect(trigger.className).not.toContain("border-border");
    expect(trigger.className).toContain("focus-visible:outline-focus");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("applies subtle open-state styling when opened and preserves disabled precedence", () => {
    const { rerender } = render(<OverflowMenu items={buildItems()} />);

    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.className).toContain("bg-surface-hover");
    expect(trigger.className).toContain("text-foreground");

    rerender(<OverflowMenu items={buildItems()} disabled />);
    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    expect(trigger.className).toContain("disabled:opacity-50");
    expect(trigger.className).toContain("disabled:hover:bg-transparent");
    expect(trigger.className).toContain("bg-transparent");
  });

  it("opens on click, renders items into a portal, and closes on outside click", () => {
    render(
      <div>
        <OverflowMenu items={buildItems()} />
        <button type="button">Outside</button>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(trigger);

    const menu = screen.getByRole("menu", { name: "More actions" });
    expect(menu.parentElement).toBe(document.body);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("menuitem", { name: "Routes" }).getAttribute("href"),
    ).toBe("/endpoints/ep-1#routes");
    expect(screen.getAllByRole("separator")).toHaveLength(2);

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("supports ArrowDown, ArrowUp, Home, End, and Escape keyboard navigation", () => {
    render(<OverflowMenu items={buildItems()} />);

    const trigger = screen.getByRole("button", { name: "More actions" });
    trigger.focus();

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const routesItem = screen.getByRole("menuitem", { name: "Routes" });
    const renameItem = screen.getByRole("menuitem", { name: "Rename" });
    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });

    expect(document.activeElement).toBe(routesItem);

    fireEvent.keyDown(routesItem, { key: "ArrowDown" });
    expect(document.activeElement).toBe(renameItem);

    fireEvent.keyDown(renameItem, { key: "End" });
    expect(document.activeElement).toBe(deleteItem);

    fireEvent.keyDown(deleteItem, { key: "Home" });
    expect(document.activeElement).toBe(routesItem);

    fireEvent.keyDown(routesItem, { key: "ArrowUp" });
    expect(document.activeElement).toBe(deleteItem);

    fireEvent.keyDown(deleteItem, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("skips disabled items during keyboard navigation and invokes action callbacks", () => {
    const onRename = vi.fn();
    const onDelete = vi.fn();
    const items: OverflowMenuItem[] = [
      { id: "revoke", label: "Revoke", disabled: true, onSelect: vi.fn() },
      { id: "rename", label: "Rename", onSelect: onRename },
      {
        id: "delete",
        label: "Delete",
        tone: "destructive",
        onSelect: onDelete,
      },
    ];

    render(<OverflowMenu items={items} />);

    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });

    const renameItem = screen.getByRole("menuitem", { name: "Rename" });
    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
    expect(document.activeElement).toBe(renameItem);
    expect(deleteItem.className).toContain("text-destructive");

    fireEvent.click(renameItem);
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens on ArrowUp focusing the last enabled item and closes on Tab", () => {
    render(<OverflowMenu items={buildItems()} />);

    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.keyDown(trigger, { key: "ArrowUp" });

    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
    expect(document.activeElement).toBe(deleteItem);

    fireEvent.keyDown(deleteItem, { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("clamps menu position within viewport boundaries on narrow screens", () => {
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { value: 320, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: 480, configurable: true });

    try {
      render(<OverflowMenu items={buildItems()} />);
      const trigger = screen.getByRole("button", { name: "More actions" });
      vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
        top: 430,
        bottom: 470,
        left: 270,
        right: 310,
        width: 40,
        height: 40,
        x: 270,
        y: 430,
        toJSON: () => ({}),
      });

      fireEvent.click(trigger);
      const menu = screen.getByRole("menu", { name: "More actions" });
      const top = Number.parseFloat(menu.style.top);
      const left = Number.parseFloat(menu.style.left);
      expect(top).toBeGreaterThanOrEqual(8);
      expect(left).toBeGreaterThanOrEqual(8);
    } finally {
      Object.defineProperty(window, "innerWidth", { value: origWidth, configurable: true });
      Object.defineProperty(window, "innerHeight", { value: origHeight, configurable: true });
    }
  });
});
