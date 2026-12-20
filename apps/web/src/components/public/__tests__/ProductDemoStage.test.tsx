// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { ProductDemoStage } from "../ProductDemoStage";

type ObserverCallback = (
  entries: Array<{ isIntersecting: boolean }>,
  observer: IntersectionObserver
) => void;

let observerCallback: ObserverCallback | null = null;
const mockObserve = vi.fn();
const mockDisconnect = vi.fn();

function installIntersectionObserverMock() {
  observerCallback = null;
  mockObserve.mockClear();
  mockDisconnect.mockClear();

  class MockIntersectionObserver {
    constructor(cb: ObserverCallback) {
      observerCallback = cb;
    }
    observe = mockObserve;
    disconnect = mockDisconnect;
    unobserve = vi.fn();
    takeRecords = vi.fn(() => []);
    root = null;
    rootMargin = "";
    thresholds = [0.2];
  }

  Object.defineProperty(window, "IntersectionObserver", {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
}

function triggerIntersection(isIntersecting: boolean) {
  act(() => {
    observerCallback?.(
      [{ isIntersecting }],
      {} as IntersectionObserver
    );
  });
}

function setDocumentVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? reducedMotion : false,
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

describe("ProductDemoStage", () => {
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

  it("renders the walkthrough header, scene tabs, and streamlined controls without a Play button", () => {
    render(<ProductDemoStage />);

    expect(
      screen.getByText("ShadowAPI Interactive Walkthrough")
    ).toBeTruthy();
    expect(screen.getAllByText("Frontend simulation").length).toBeGreaterThan(0);

    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Replay" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Pause walkthrough" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Previous step" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next step" })).toBeTruthy();

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(6);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("auto-starts on viewport entry, advances through all 6 scenes, and loops back to Scene 1", () => {
    render(<ProductDemoStage />);

    expect(mockObserve).toHaveBeenCalledTimes(1);
    const tabs = screen.getAllByRole("tab");
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Advance without viewport intersection -> stays on Scene 1
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Enter viewport -> starts automatic playback
    triggerIntersection(true);

    // Scene 1 -> Scene 2 (2000ms)
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Scene 2 -> Scene 3 (2000ms)
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Scene 3 -> Scene 4 (2500ms)
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");

    // Scene 4 -> Scene 5 (2800ms)
    act(() => {
      vi.advanceTimersByTime(2800);
    });
    expect(tabs[4]?.getAttribute("aria-selected")).toBe("true");

    // Scene 5 -> Scene 6 (2800ms)
    act(() => {
      vi.advanceTimersByTime(2800);
    });
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");

    // Scene 6 -> loops back to Scene 1 (2500ms)
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("pauses when tab is hidden or out of viewport and resumes automatically when visible", () => {
    render(<ProductDemoStage />);
    const tabs = screen.getAllByRole("tab");

    triggerIntersection(true);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Hide browser tab
    setDocumentVisibility("hidden");
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Return to tab -> resumes
    setDocumentVisibility("visible");
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Scroll out of viewport
    triggerIntersection(false);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Scroll back into viewport -> resumes
    triggerIntersection(true);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
  });

  it("supports Pause/Resume toggle and wrapping Previous/Next step navigation", () => {
    render(<ProductDemoStage />);
    const tabs = screen.getAllByRole("tab");
    triggerIntersection(true);

    // Pause
    const pauseBtn = screen.getByRole("button", { name: "Pause walkthrough" });
    fireEvent.click(pauseBtn);
    expect(
      screen.getByRole("button", { name: "Resume walkthrough" }).getAttribute("aria-pressed")
    ).toBe("true");

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Previous from Scene 1 wraps to Scene 6
    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");

    // Next from Scene 6 wraps to Scene 1
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Resume
    fireEvent.click(screen.getByRole("button", { name: "Resume walkthrough" }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the interactive playground independent from walkthrough state and resets only the playground", () => {
    render(<ProductDemoStage />);
    const tabs = screen.getAllByRole("tab");
    triggerIntersection(true);

    // Advance walkthrough to Scene 3
    fireEvent.click(tabs[2]!);
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Change playground status & delay
    const statusSelect = screen.getByLabelText("Simulated HTTP status") as HTMLSelectElement;
    const delaySelect = screen.getByLabelText("Simulated artificial delay") as HTMLSelectElement;

    fireEvent.change(statusSelect, { target: { value: "503" } });
    fireEvent.change(delaySelect, { target: { value: "350" } });

    expect(statusSelect.value).toBe("503");
    expect(delaySelect.value).toBe("350");
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Trigger simulated request
    fireEvent.click(
      screen.getByRole("button", { name: /Send Simulated Request/i })
    );
    act(() => {
      vi.advanceTimersByTime(350);
    });

    expect(screen.getAllByText(/503 Service Unavailable/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Frontend simulation/i).length).toBeGreaterThan(0);

    // Reset playground should NOT reset walkthrough back to Scene 1
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(statusSelect.value).toBe("200");
    expect(delaySelect.value).toBe("0");
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
  });

  it("respects prefers-reduced-motion: disables autoplay, hides pause toggle, and completes simulation immediately", () => {
    mockMatchMedia(true);
    render(<ProductDemoStage />);
    const tabs = screen.getAllByRole("tab");

    expect(
      screen.queryByRole("button", { name: /walkthrough/i })
    ).toBeNull();

    triggerIntersection(true);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Playground simulation completes immediately even with a delay configured
    fireEvent.change(screen.getByLabelText("Simulated HTTP status"), {
      target: { value: "504" },
    });
    fireEvent.change(screen.getByLabelText("Simulated artificial delay"), {
      target: { value: "1200" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Send Simulated Request/i })
    );

    expect(screen.getAllByText(/504 Gateway Timeout/i).length).toBeGreaterThanOrEqual(2);
  });

  it("cleans up IntersectionObserver and visibilitychange listeners on unmount", () => {
    const removeEventSpy = vi.spyOn(document, "removeEventListener");
    const { unmount } = render(<ProductDemoStage />);

    unmount();

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(removeEventSpy).toHaveBeenCalledWith(
      "visibilitychange",
      expect.any(Function)
    );
  });

  it("supports keyboard focus across playback controls and scene tabs", () => {
    render(<ProductDemoStage />);

    const pauseBtn = screen.getByRole("button", { name: "Pause walkthrough" });
    const prevBtn = screen.getByRole("button", { name: "Previous step" });
    const nextBtn = screen.getByRole("button", { name: "Next step" });
    const tabs = screen.getAllByRole("tab");

    pauseBtn.focus();
    expect(document.activeElement).toBe(pauseBtn);

    prevBtn.focus();
    expect(document.activeElement).toBe(prevBtn);

    nextBtn.focus();
    expect(document.activeElement).toBe(nextBtn);

    tabs[3]?.focus();
    expect(document.activeElement).toBe(tabs[3]);
  });

  it("produces deterministic initial status-dot markup between SSR and client before intersection", () => {
    const originalIo = window.IntersectionObserver;
    // Simulate server environment where IntersectionObserver is undefined
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window as any).IntersectionObserver;
    const ssrHtml = renderToString(<ProductDemoStage />);
    window.IntersectionObserver = originalIo;

    const { container } = render(<ProductDemoStage />);
    const clientDot = container.querySelector(
      "span.inline-block.h-2.w-2.rounded-full"
    );

    expect(ssrHtml).toContain("bg-primary");
    expect(ssrHtml).not.toContain("landing-pulse-dot bg-success");
    expect(clientDot?.className).toContain("bg-primary");
    expect(clientDot?.className).not.toContain("landing-pulse-dot");
  });

  it("pauses temporarily on hover or focus, and resumes on leave if not suspended", () => {
    const { container } = render(<ProductDemoStage />);
    const root = container.firstElementChild as HTMLElement;
    const tabs = screen.getAllByRole("tab");

    triggerIntersection(true);

    // Hover pauses temporarily
    fireEvent.mouseEnter(root);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    // Mouse leave resumes automatically
    fireEvent.mouseLeave(root);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Focus inside pauses temporarily
    fireEvent.focusIn(tabs[1]!);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Blur outside resumes automatically
    fireEvent.focusOut(tabs[1]!, { relatedTarget: document.body });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
  });

  it("suspends autoplay on manual scene selection or playground interaction until explicitly resumed", () => {
    const { container } = render(<ProductDemoStage />);
    const root = container.firstElementChild as HTMLElement;
    const tabs = screen.getAllByRole("tab");

    triggerIntersection(true);

    // Manual scene selection suspends autoplay
    fireEvent.click(tabs[2]!);
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByRole("button", { name: "Resume walkthrough" }),
    ).toBeTruthy();

    // Leaving component does NOT resume suspended autoplay
    fireEvent.mouseLeave(root);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    // Explicit Resume restarts from the currently selected scene (Scene 3 -> Scene 4)
    fireEvent.click(screen.getByRole("button", { name: "Resume walkthrough" }));
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");

    // Interacting with playground also suspends autoplay
    fireEvent.change(screen.getByLabelText("Simulated HTTP status"), {
      target: { value: "503" },
    });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");
  });
});
