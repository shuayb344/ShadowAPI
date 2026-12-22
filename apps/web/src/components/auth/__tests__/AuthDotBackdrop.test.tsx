// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { AuthDotBackdrop } from "../AuthDotBackdrop";

function mockMatchMedia({
  reducedMotion = false,
  finePointer = true,
}: {
  reducedMotion?: boolean;
  finePointer?: boolean;
}) {
  const reducedMotionListeners = new Set<(event: MediaQueryListEvent) => void>();

  const reducedMotionMql = {
    matches: reducedMotion,
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
      if (type === "change") reducedMotionListeners.add(cb);
    }),
    removeEventListener: vi.fn((type: string, cb: (event: MediaQueryListEvent) => void) => {
      if (type === "change") reducedMotionListeners.delete(cb);
    }),
    dispatchEvent: vi.fn(),
  };

  window.matchMedia = vi.fn().mockImplementation((query: string) =>
    query === "(prefers-reduced-motion: reduce)"
      ? reducedMotionMql
      : {
          matches:
            query === "(hover: hover) and (pointer: fine)" ? finePointer : false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        },
  ) as unknown as typeof window.matchMedia;

  return {
    reducedMotionMql,
    triggerReducedMotionChange(nextMatches: boolean) {
      reducedMotionMql.matches = nextMatches;
      for (const cb of reducedMotionListeners) {
        cb({ matches: nextMatches } as MediaQueryListEvent);
      }
    },
  };
}

describe("AuthDotBackdrop", () => {
  const originalMatchMedia = window.matchMedia;
  const originalGetContext = HTMLCanvasElement.prototype.getContext;

  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      fillStyle: "",
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    vi.restoreAllMocks();
  });

  it("activates pointer glow and resets on pointerleave for fine pointers without reduced motion", () => {
    mockMatchMedia({ reducedMotion: false, finePointer: true });

    const { container } = render(
      <div style={{ position: "relative", width: 640, height: 800 }}>
        <AuthDotBackdrop />
      </div>,
    );
    const panel = container.firstElementChild as HTMLElement;
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 640,
      height: 800,
      right: 640,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const dotPattern = screen.getByTestId("auth-dot-pattern");
    expect(dotPattern.style.backgroundSize).toBe("14px 14px");
    expect(dotPattern.parentElement?.getAttribute("aria-hidden")).toBe("true");

    const glow = screen.getByTestId("auth-pointer-glow");
    expect(glow.style.opacity).toBe("0");

    fireEvent.pointerMove(panel, {
      clientX: 160,
      clientY: 220,
      pointerType: "mouse",
    });
    expect(glow.style.opacity).toBe("1");
    expect(glow.style.getPropertyValue("--pointer-x")).toBe("160.0px");
    expect(glow.style.getPropertyValue("--pointer-y")).toBe("220.0px");

    fireEvent.pointerLeave(panel);
    expect(glow.style.opacity).toBe("0");
  });

  it("disables pointer-driven effects when prefers-reduced-motion is reduce", () => {
    mockMatchMedia({ reducedMotion: true, finePointer: true });

    const { container } = render(
      <div>
        <AuthDotBackdrop />
      </div>,
    );
    const panel = container.firstElementChild as HTMLElement;
    const glow = screen.getByTestId("auth-pointer-glow");

    fireEvent.pointerMove(panel, {
      clientX: 100,
      clientY: 120,
      pointerType: "mouse",
    });
    expect(glow.style.opacity).toBe("0");
  });

  it("disables pointer-driven effects on touch-only devices", () => {
    mockMatchMedia({ reducedMotion: false, finePointer: false });

    const { container } = render(
      <div>
        <AuthDotBackdrop />
      </div>,
    );
    const panel = container.firstElementChild as HTMLElement;
    const glow = screen.getByTestId("auth-pointer-glow");

    fireEvent.pointerMove(panel, {
      clientX: 100,
      clientY: 120,
      pointerType: "touch",
    });
    expect(glow.style.opacity).toBe("0");
  });

  it("stops active animation and hides glow when reduced motion is enabled while mounted, and re-enables when disabled", () => {
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame");
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(42);
    const { reducedMotionMql, triggerReducedMotionChange } = mockMatchMedia({
      reducedMotion: false,
      finePointer: true,
    });

    const { container, unmount } = render(
      <div style={{ position: "relative", width: 640, height: 800 }}>
        <AuthDotBackdrop />
      </div>,
    );
    const panel = container.firstElementChild as HTMLElement;
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 640,
      height: 800,
      right: 640,
      bottom: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const glow = screen.getByTestId("auth-pointer-glow");
    fireEvent.pointerMove(panel, {
      clientX: 160,
      clientY: 220,
      pointerType: "mouse",
    });
    expect(glow.style.opacity).toBe("1");

    // Enable reduced motion while mounted
    triggerReducedMotionChange(true);
    expect(cancelSpy).toHaveBeenCalledWith(42);
    expect(glow.style.opacity).toBe("0");

    // Subsequent pointer moves stay ignored while reduced motion is enabled
    fireEvent.pointerMove(panel, {
      clientX: 180,
      clientY: 240,
      pointerType: "mouse",
    });
    expect(glow.style.opacity).toBe("0");

    // Disable reduced motion: backdrop stays static until next pointermove
    triggerReducedMotionChange(false);
    expect(glow.style.opacity).toBe("0");

    fireEvent.pointerMove(panel, {
      clientX: 200,
      clientY: 260,
      pointerType: "mouse",
    });
    expect(glow.style.opacity).toBe("1");

    unmount();
    expect(reducedMotionMql.removeEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );
  });
});
