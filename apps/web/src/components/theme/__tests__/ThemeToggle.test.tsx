// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

import { ThemeProvider } from "../ThemeProvider";
import { ThemeToggle } from "../ThemeToggle";

describe("ThemeToggle", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("uses semantic control tokens, background-only hover, and no focus-visible override", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const button = screen.getByRole("button", { name: "Switch to dark theme" });
    expect(button.className).toContain("h-9");
    expect(button.className).toContain("w-9");
    expect(button.className).toContain("rounded-control");
    expect(button.className).toContain("border-border");
    expect(button.className).toContain("bg-surface");
    expect(button.className).toContain("text-muted-foreground");
    expect(button.className).toContain("motion-reduce:transition-none");
    expect(button.className).toContain("hover:bg-surface-hover");
    expect(button.className).toContain("hover:text-foreground");
    expect(button.className).toContain("active:bg-surface-hover");
    expect(button.className).toContain("disabled:cursor-not-allowed");
    expect(button.className).toContain("disabled:opacity-50");
    expect(button.className).not.toContain("bg-surface-elevated");
    expect(button.className).not.toContain("hover:border-primary");
    expect(button.className).not.toContain("focus-visible:");
  });

  it("updates accessible label, title, and decorative icon attributes on theme switch", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const button = screen.getByRole("button", { name: "Switch to dark theme" });
    expect(button.getAttribute("title")).toBe("Switch to dark theme");

    const lightIcon = button.querySelector("svg");
    expect(lightIcon).not.toBeNull();
    expect(lightIcon?.getAttribute("aria-hidden")).toBe("true");
    expect(lightIcon?.getAttribute("focusable")).toBe("false");

    fireEvent.click(button);

    expect(button.getAttribute("aria-label")).toBe("Switch to light theme");
    expect(button.getAttribute("title")).toBe("Switch to light theme");

    const darkIcon = button.querySelector("svg");
    expect(darkIcon).not.toBeNull();
    expect(darkIcon?.getAttribute("aria-hidden")).toBe("true");
    expect(darkIcon?.getAttribute("focusable")).toBe("false");
  });

  it("renders disabled before client mount to avoid hydration mismatches", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Switch to dark theme"');
  });

  it("initializes to dark when system preference is dark and no preference is stored", () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );

    const button = screen.getByRole("button", {
      name: "Switch to light theme",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
