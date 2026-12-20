// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ThemeProvider } from "./ThemeProvider";
import { PublicThemeSelector } from "./PublicThemeSelector";

describe("PublicThemeSelector", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === "(prefers-color-scheme: dark)" ? false : false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Light, System, and Dark options and persists selection via ThemeProvider", () => {
    render(
      <ThemeProvider>
        <PublicThemeSelector />
      </ThemeProvider>,
    );

    const lightBtn = screen.getByRole("button", { name: "Light theme" });
    const systemBtn = screen.getByRole("button", { name: "System theme" });
    const darkBtn = screen.getByRole("button", { name: "Dark theme" });

    expect(systemBtn.getAttribute("aria-pressed")).toBe("true");
    expect(lightBtn.getAttribute("aria-pressed")).toBe("false");
    expect(darkBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(darkBtn);
    expect(darkBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("shadowapi.theme")).toBe("dark");

    fireEvent.click(lightBtn);
    expect(lightBtn.getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("shadowapi.theme")).toBe("light");
  });

  it("supports keyboard focus across all three theme buttons", () => {
    render(
      <ThemeProvider>
        <PublicThemeSelector />
      </ThemeProvider>,
    );

    const lightBtn = screen.getByRole("button", { name: "Light theme" });
    const systemBtn = screen.getByRole("button", { name: "System theme" });
    const darkBtn = screen.getByRole("button", { name: "Dark theme" });

    lightBtn.focus();
    expect(document.activeElement).toBe(lightBtn);
    systemBtn.focus();
    expect(document.activeElement).toBe(systemBtn);
    darkBtn.focus();
    expect(document.activeElement).toBe(darkBtn);
  });
});
