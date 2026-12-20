// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { InteractiveFlowBackdrop } from "../InteractiveFlowBackdrop";

const mockFillRect = vi.fn();
const mockClearRect = vi.fn();
const mockSetTransform = vi.fn();
const mockBeginPath = vi.fn();
const mockMoveTo = vi.fn();
const mockBezierCurveTo = vi.fn();
const mockStroke = vi.fn();
const mockSave = vi.fn();
const mockRestore = vi.fn();

function installCanvasMock() {
  mockFillRect.mockClear();
  mockClearRect.mockClear();
  mockSetTransform.mockClear();
  mockBeginPath.mockClear();
  mockMoveTo.mockClear();
  mockBezierCurveTo.mockClear();
  mockStroke.mockClear();
  mockSave.mockClear();
  mockRestore.mockClear();

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillRect: mockFillRect,
    clearRect: mockClearRect,
    setTransform: mockSetTransform,
    beginPath: mockBeginPath,
    moveTo: mockMoveTo,
    lineTo: vi.fn(),
    bezierCurveTo: mockBezierCurveTo,
    stroke: mockStroke,
    save: mockSave,
    restore: mockRestore,
    strokeRect: vi.fn(),
    fillText: vi.fn(),
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    shadowColor: "",
    shadowBlur: 0,
  } as unknown as CanvasRenderingContext2D);
}

function mockMedia(options: { reducedMotion: boolean; finePointer: boolean }) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        query === "(prefers-reduced-motion: reduce)"
          ? options.reducedMotion
          : query === "(hover: hover) and (pointer: fine)"
            ? options.finePointer
            : false,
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

describe("InteractiveFlowBackdrop", () => {
  let rafCallbacks: Array<FrameRequestCallback>;
  let rafSpy: ReturnType<typeof vi.spyOn>;
  let cancelRafSpy: ReturnType<typeof vi.spyOn>;
  let observerCallback:
    | ((entries: Array<{ isIntersecting: boolean }>) => void)
    | null;
  let mockDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    installCanvasMock();
    mockMedia({ reducedMotion: false, finePointer: true });

    rafCallbacks = [];
    rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation(() => {});

    observerCallback = null;
    mockDisconnect = vi.fn();
    class MockIntersectionObserver {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb;
      }
      observe = vi.fn();
      disconnect = mockDisconnect;
      unobserve = vi.fn();
    }
    Object.defineProperty(window, "IntersectionObserver", {
      writable: true,
      configurable: true,
      value: MockIntersectionObserver,
    });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders decorative pointer-events-none pixel canvas for hero and failure variants", () => {
    const { rerender } = render(
      <section>
        <InteractiveFlowBackdrop variant="hero" />
      </section>,
    );

    const heroBackdrop = screen.getByTestId("flow-backdrop-hero");
    expect(heroBackdrop.getAttribute("aria-hidden")).toBe("true");
    expect(heroBackdrop.className).toContain("pointer-events-none");
    expect(heroBackdrop.querySelector("canvas")).not.toBeNull();

    rerender(
      <section>
        <InteractiveFlowBackdrop variant="failure" />
      </section>,
    );
    const failureBackdrop = screen.getByTestId("flow-backdrop-failure");
    expect(failureBackdrop.getAttribute("aria-hidden")).toBe("true");
    expect(failureBackdrop.querySelector("canvas")).not.toBeNull();
  });

  it("renders full-background hero pixel grid, illuminates near pointer on pointermove, and fades out when idle", () => {
    const { container } = render(
      <section>
        <InteractiveFlowBackdrop variant="hero" />
      </section>,
    );
    const section = container.querySelector("section") as HTMLElement;
    vi.spyOn(section, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1200,
      height: 500,
      right: 1200,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Initial full grid rendered without starting an idle rAF loop
    expect(mockFillRect.mock.calls.length).toBeGreaterThan(1000);
    expect(rafSpy).not.toHaveBeenCalled();

    const callsBeforeMove = mockFillRect.mock.calls.length;
    fireEvent.pointerMove(section, { clientX: 600, clientY: 250 });
    expect(mockFillRect.mock.calls.length).toBeGreaterThan(callsBeforeMove);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Advance frame -> illuminated cells decay and redraw
    const callsAfterMove = mockFillRect.mock.calls.length;
    act(() => {
      rafCallbacks[0]?.(16);
    });
    expect(mockFillRect.mock.calls.length).toBeGreaterThan(callsAfterMove);
  });

  it("renders a static decorative frame without rAF or pointermove when prefers-reduced-motion is enabled", () => {
    mockMedia({ reducedMotion: true, finePointer: true });

    const { container } = render(
      <section>
        <InteractiveFlowBackdrop variant="hero" />
      </section>,
    );
    const section = container.querySelector("section") as HTMLElement;

    expect(rafSpy).not.toHaveBeenCalled();
    const initialCalls = mockFillRect.mock.calls.length;
    expect(initialCalls).toBeGreaterThan(1000);

    fireEvent.pointerMove(section, { clientX: 300, clientY: 200 });
    expect(mockFillRect.mock.calls.length).toBe(initialCalls);
  });

  it("renders the failure simulation laboratory lanes and pauses when off-screen or hidden", () => {
    const { unmount } = render(
      <section>
        <InteractiveFlowBackdrop variant="failure" />
      </section>,
    );

    expect(rafSpy).toHaveBeenCalledTimes(1);
    act(() => {
      rafCallbacks[0]?.(16);
    });
    expect(mockFillRect.mock.calls.length).toBeGreaterThanOrEqual(4);

    act(() => {
      observerCallback?.([{ isIntersecting: false }]);
    });
    expect(cancelRafSpy).toHaveBeenCalled();

    unmount();
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });

  it("renders static failure laboratory lanes when prefers-reduced-motion is enabled", () => {
    mockMedia({ reducedMotion: true, finePointer: true });

    render(
      <section>
        <InteractiveFlowBackdrop variant="failure" />
      </section>,
    );

    expect(rafSpy).not.toHaveBeenCalled();
    expect(mockFillRect.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
