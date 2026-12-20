// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

import { InteractiveWorkflowRail } from "../InteractiveWorkflowRail";

type ObserverCallback = (
  entries: Array<{ isIntersecting: boolean }>,
  observer: IntersectionObserver,
) => void;

let observerCallback: ObserverCallback | null = null;

function installIntersectionObserverMock() {
  observerCallback = null;
  class MockIntersectionObserver {
    constructor(cb: ObserverCallback) {
      observerCallback = cb;
    }
    observe = vi.fn();
    disconnect = vi.fn();
    unobserve = vi.fn();
  }
  Object.defineProperty(window, "IntersectionObserver", {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
}

function triggerIntersection(isIntersecting: boolean) {
  act(() => {
    observerCallback?.([{ isIntersecting }], {} as IntersectionObserver);
  });
}

function mockMatchMedia(reducedMotion: boolean) {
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

describe("InteractiveWorkflowRail", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
    installIntersectionObserverMock();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("auto-advances through all 5 steps and loops back to Step 01", () => {
    render(<InteractiveWorkflowRail />);

    expect(screen.getByText(/Step 01 — Workspace created/i)).toBeTruthy();

    // Does not advance while out of viewport
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText(/Step 01 — Workspace created/i)).toBeTruthy();

    // Enters viewport
    triggerIntersection(true);

    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/Step 02 — Public Mock Base URL/i)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(
      screen.getByText(/Step 03 — Route \+ default & conditional scenarios/i),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/Step 04 — Live request execution/i)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(
      screen.getByText(/Step 05 — Recorded request history entry/i),
    ).toBeTruthy();

    // Loops back to Step 01
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/Step 01 — Workspace created/i)).toBeTruthy();
  });

  it("pauses temporarily on hover or focus without permanent suspension, and resumes on leave", () => {
    const { container } = render(<InteractiveWorkflowRail />);
    const root = container.firstElementChild as HTMLElement;

    triggerIntersection(true);

    // Hovering a step previews it and pauses auto-progression temporarily
    fireEvent.mouseEnter(root);
    fireEvent.mouseEnter(
      screen.getByRole("button", { name: /02 Create a mock endpoint/i }),
    );
    expect(screen.getByText(/Step 02 — Public Mock Base URL/i)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByText(/Step 02 — Public Mock Base URL/i)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Resume workflow progression" }),
    ).toBeNull();

    // Leaving resumes from Step 02 -> Step 03
    fireEvent.mouseLeave(root);
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(
      screen.getByText(/Step 03 — Route \+ default & conditional scenarios/i),
    ).toBeTruthy();

    // Focus pauses temporarily; blur resumes
    const step3Btn = screen.getByRole("button", {
      name: /03 Configure routes & scenarios/i,
    });
    fireEvent.focusIn(step3Btn);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(
      screen.getByText(/Step 03 — Route \+ default & conditional scenarios/i),
    ).toBeTruthy();

    fireEvent.focusOut(step3Btn, { relatedTarget: document.body });
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/Step 04 — Live request execution/i)).toBeTruthy();
  });

  it("suspends auto-progression on explicit click until Resume is clicked, and pauses when tab is hidden", () => {
    const { container } = render(<InteractiveWorkflowRail />);
    const root = container.firstElementChild as HTMLElement;

    triggerIntersection(true);

    // Explicit click suspends autoplay
    fireEvent.click(
      screen.getByRole("button", { name: /03 Configure routes & scenarios/i }),
    );
    expect(
      screen.getByText(/Step 03 — Route \+ default & conditional scenarios/i),
    ).toBeTruthy();
    const resumeBtn = screen.getByRole("button", {
      name: "Resume workflow progression",
    });
    expect(resumeBtn).toBeTruthy();

    // Leaving component does NOT resume suspended autoplay
    fireEvent.mouseLeave(root);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(
      screen.getByText(/Step 03 — Route \+ default & conditional scenarios/i),
    ).toBeTruthy();

    // Explicit resume restarts from Step 03 -> Step 04
    fireEvent.click(resumeBtn);
    expect(
      screen.queryByRole("button", { name: "Resume workflow progression" }),
    ).toBeNull();
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.getByText(/Step 04 — Live request execution/i)).toBeTruthy();

    // Hidden browser tab pauses progression
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByText(/Step 04 — Live request execution/i)).toBeTruthy();

    // Visible tab resumes progression
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(
      screen.getByText(/Step 05 — Recorded request history entry/i),
    ).toBeTruthy();
  });

  it("disables auto-progression when prefers-reduced-motion is enabled", () => {
    mockMatchMedia(true);
    render(<InteractiveWorkflowRail />);

    triggerIntersection(true);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(screen.getByText(/Step 01 — Workspace created/i)).toBeTruthy();

    // Manual click still works
    fireEvent.click(
      screen.getByRole("button", { name: /05 Inspect responses & history/i }),
    );
    expect(
      screen.getByText(/Step 05 — Recorded request history entry/i),
    ).toBeTruthy();
  });

  it("produces deterministic initial status-dot markup between SSR and client before intersection", () => {
    const originalIo = window.IntersectionObserver;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window as any).IntersectionObserver;
    const ssrHtml = renderToString(<InteractiveWorkflowRail />);
    window.IntersectionObserver = originalIo;

    const { container } = render(<InteractiveWorkflowRail />);
    const clientDot = container.querySelector(
      "span.inline-block.h-1\\.5.w-1\\.5.rounded-full",
    );

    expect(ssrHtml).toContain("bg-primary");
    expect(ssrHtml).not.toContain("landing-pulse-dot bg-success");
    expect(clientDot?.className).toContain("bg-primary");
    expect(clientDot?.className).not.toContain("landing-pulse-dot");
  });

  it("keeps step buttons free of inline code pills and updates the bottom technical preview on selection", () => {
    const { container } = render(<InteractiveWorkflowRail />);

    const stepButtons = container.querySelectorAll("ol button");
    expect(stepButtons).toHaveLength(5);
    for (const btn of stepButtons) {
      expect(btn.querySelector("code")).toBeNull();
    }

    fireEvent.click(
      screen.getByRole("button", { name: /02 Create a mock endpoint/i }),
    );
    expect(screen.getByText(/Step 02 — Public Mock Base URL/i)).toBeTruthy();
    expect(
      screen.getByText(/https:\/\/api\.shadowapi\.com\/mock\/ep_4nR8vT2w/i),
    ).toBeTruthy();
  });
});
