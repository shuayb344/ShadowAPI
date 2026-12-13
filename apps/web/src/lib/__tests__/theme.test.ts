// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyResolvedTheme,
  isThemePreference,
  readStoredThemePreference,
  resolveTheme,
  storeThemePreference,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
} from "../theme";

class MemoryStorage {
  private values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe("resolveTheme", () => {
  it("uses explicit light and dark preferences", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("follows the system preference when System is selected", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});

describe("theme preference storage", () => {
  it("accepts only valid stored preferences", () => {
    expect(isThemePreference("light")).toBe(true);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("system")).toBe(true);
    expect(isThemePreference("blue")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });

  it("persists a preference and reads it back", () => {
    const storage = new MemoryStorage();
    storeThemePreference("dark", storage);
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(readStoredThemePreference(storage)).toBe("dark");
  });

  it("falls back to System for missing or invalid values", () => {
    const storage = new MemoryStorage();
    expect(readStoredThemePreference(storage)).toBe("system");
    storage.setItem(THEME_STORAGE_KEY, "not-a-theme");
    expect(readStoredThemePreference(storage)).toBe("system");
  });
});

describe("applyResolvedTheme", () => {
  beforeEach(() => {
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
  });

  it("adds the dark class and dark color scheme for the dark theme", () => {
    applyResolvedTheme("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("removes the dark class and uses the light color scheme for the light theme", () => {
    document.documentElement.classList.add("dark");
    applyResolvedTheme("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});

describe("THEME_INIT_SCRIPT (pre-hydration initialization)", () => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(
    window,
    "localStorage",
  );
  const originalMatchMedia = Object.getOwnPropertyDescriptor(
    window,
    "matchMedia",
  );

  function runInitScript() {
    new Function(THEME_INIT_SCRIPT)();
  }

  function setMatchMedia(value: unknown) {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value,
    });
  }

  function mockMatchMedia(prefersDark: boolean) {
    setMatchMedia(
      vi.fn().mockImplementation(() => ({
        matches: prefersDark,
        media: "(prefers-color-scheme: dark)",
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
  }

  beforeEach(() => {
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
    window.localStorage.clear();
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(window, "localStorage", originalLocalStorage);
    }
    if (originalMatchMedia) {
      Object.defineProperty(window, "matchMedia", originalMatchMedia);
    }
    vi.restoreAllMocks();
  });

  it("applies dark mode immediately when stored preference is invalid and system prefers dark", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "invalid-theme");
    mockMatchMedia(true);

    runInitScript();

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("applies dark mode immediately when preference is missing and system prefers dark", () => {
    mockMatchMedia(true);

    runInitScript();

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("keeps explicit light even when system prefers dark", () => {
    document.documentElement.classList.add("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    mockMatchMedia(true);

    runInitScript();

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("keeps explicit dark even when system prefers light", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    mockMatchMedia(false);

    runInitScript();

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("falls back to system preference when localStorage access throws", () => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError: storage blocked");
      },
    });
    mockMatchMedia(true);

    runInitScript();

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("falls back to light mode without crashing when matchMedia is unavailable or throws", () => {
    // Unavailable matchMedia
    setMatchMedia(undefined);
    runInitScript();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");

    // Throwing matchMedia
    setMatchMedia(
      vi.fn(() => {
        throw new Error("matchMedia failed");
      }),
    );
    runInitScript();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });
});
