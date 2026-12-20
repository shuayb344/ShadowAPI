// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { FailureSimulatorPreview } from "../FailureSimulatorPreview";
import { HeroWorkbench } from "../HeroWorkbench";
import { McpWorkflowPreview } from "../McpWorkflowPreview";
import { ProductDemoStage } from "../ProductDemoStage";
import { getNextTabIndex } from "../tablist-keyboard";

function mockMatchMedia(reducedMotion = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        query === "(prefers-reduced-motion: reduce)" ? reducedMotion : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function assertWaiAriaTablistBehavior(expectedCount: number) {
  const tabs = screen.getAllByRole("tab");
  expect(tabs).toHaveLength(expectedCount);

  const panel = screen.getByRole("tabpanel");
  expect(panel.id).toBeTruthy();

  // Initial state: first tab selected, roving tabIndex=0, others=-1
  expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[0]?.getAttribute("tabindex")).toBe("0");
  expect(tabs[0]?.getAttribute("aria-controls")).toBe(panel.id);
  expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
  for (let i = 1; i < tabs.length; i++) {
    expect(tabs[i]?.getAttribute("aria-selected")).toBe("false");
    expect(tabs[i]?.getAttribute("tabindex")).toBe("-1");
    expect(tabs[i]?.getAttribute("aria-controls")).toBe(panel.id);
  }

  // Focus first tab, press ArrowRight -> moves to second tab
  tabs[0]?.focus();
  fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(tabs[1]);
  expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[1]?.getAttribute("tabindex")).toBe("0");
  expect(tabs[0]?.getAttribute("tabindex")).toBe("-1");
  expect(panel.getAttribute("aria-labelledby")).toBe(tabs[1]?.id);

  // Press End -> jumps to last tab
  fireEvent.keyDown(tabs[1]!, { key: "End" });
  const lastIdx = tabs.length - 1;
  expect(document.activeElement).toBe(tabs[lastIdx]);
  expect(tabs[lastIdx]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[lastIdx]?.getAttribute("tabindex")).toBe("0");
  expect(panel.getAttribute("aria-labelledby")).toBe(tabs[lastIdx]?.id);

  // Press ArrowRight at last tab -> wraps to first tab
  fireEvent.keyDown(tabs[lastIdx]!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(tabs[0]);
  expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[0]?.getAttribute("tabindex")).toBe("0");

  // Press ArrowLeft at first tab -> wraps to last tab
  fireEvent.keyDown(tabs[0]!, { key: "ArrowLeft" });
  expect(document.activeElement).toBe(tabs[lastIdx]);
  expect(tabs[lastIdx]?.getAttribute("aria-selected")).toBe("true");

  // Press Home -> jumps back to first tab
  fireEvent.keyDown(tabs[lastIdx]!, { key: "Home" });
  expect(document.activeElement).toBe(tabs[0]);
  expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

  // Existing mouse click interaction still works
  fireEvent.click(tabs[1]!);
  expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[1]?.getAttribute("tabindex")).toBe("0");
}

describe("getNextTabIndex", () => {
  it("computes wrapped indices for ArrowRight, ArrowLeft, Home, End and returns null for other keys", () => {
    expect(getNextTabIndex(0, 4, "ArrowRight")).toBe(1);
    expect(getNextTabIndex(3, 4, "ArrowRight")).toBe(0);
    expect(getNextTabIndex(0, 4, "ArrowLeft")).toBe(3);
    expect(getNextTabIndex(2, 4, "Home")).toBe(0);
    expect(getNextTabIndex(0, 4, "End")).toBe(3);
    expect(getNextTabIndex(1, 4, "Tab")).toBeNull();
  });
});

describe("Landing page WAI-ARIA tablists", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    class MockIntersectionObserver {
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    }
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: MockIntersectionObserver,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("supports full WAI-ARIA keyboard navigation in HeroWorkbench", () => {
    render(<HeroWorkbench />);
    assertWaiAriaTablistBehavior(4);
  });

  it("supports full WAI-ARIA keyboard navigation in ProductDemoStage", () => {
    render(<ProductDemoStage />);
    assertWaiAriaTablistBehavior(6);
  });

  it("supports full WAI-ARIA keyboard navigation in FailureSimulatorPreview", () => {
    render(<FailureSimulatorPreview />);
    assertWaiAriaTablistBehavior(4);
  });

  it("supports full WAI-ARIA keyboard navigation in McpWorkflowPreview", () => {
    render(<McpWorkflowPreview />);
    assertWaiAriaTablistBehavior(5);
  });
});
