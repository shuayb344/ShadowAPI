// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { InteractiveWordmark } from "../InteractiveWordmark";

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

describe("InteractiveWordmark", () => {
  beforeEach(() => {
    mockMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders all 9 ShadowAPI letters with instruction and keyboard focus support", () => {
    render(<InteractiveWordmark />);

    expect(screen.getByText("Hover and drag the letters")).toBeTruthy();

    const letters = document.querySelectorAll("[data-wordmark-letter]");
    expect(letters).toHaveLength(9);
    expect(
      Array.from(letters)
        .map((el) => el.textContent)
        .join(""),
    ).toBe("ShadowAPI");

    const firstLetter = letters[0] as HTMLElement;
    firstLetter.focus();
    expect(document.activeElement).toBe(firstLetter);

    fireEvent.keyDown(firstLetter, { key: "ArrowRight" });
    fireEvent.keyDown(firstLetter, { key: "Enter" });
  });

  it("renders cleanly under prefers-reduced-motion: reduce", () => {
    mockMatchMedia(true);
    render(<InteractiveWordmark />);

    const letters = document.querySelectorAll("[data-wordmark-letter]");
    expect(letters).toHaveLength(9);
  });
});
