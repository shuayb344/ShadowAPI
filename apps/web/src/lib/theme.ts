/**
 * Shared theme preference logic for ShadowAPI.
 *
 * There is one preference ("light" | "dark" | "system") stored in
 * `localStorage`. The resolved theme ("light" | "dark") is applied to the
 * root `<html>` element as the `dark` class, which switches the CSS design
 * tokens in `globals.css` for the whole application.
 */

export const THEME_STORAGE_KEY = "shadowapi.theme";

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    value === "light" || value === "dark" || value === "system"
  );
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return preference;
}

interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): ThemeStorage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredThemePreference(
  storage: ThemeStorage | null = getDefaultStorage(),
): ThemePreference {
  if (!storage) {
    return DEFAULT_THEME_PREFERENCE;
  }

  try {
    const stored = storage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored)
      ? stored
      : DEFAULT_THEME_PREFERENCE;
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function storeThemePreference(
  preference: ThemePreference,
  storage: ThemeStorage | null = getDefaultStorage(),
): void {
  if (!storage) {
    return;
  }

  try {
    storage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage failures (private browsing, quota, blocked access).
  }
}

export function getSystemPrefersDark(): boolean {
  try {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return false;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/**
 * Apply the resolved theme to `<html>`. Tailwind's `dark:` variant and the
 * design tokens in `globals.css` respond to the `dark` class, and
 * `color-scheme` keeps native controls (scrollbars, selects) in sync.
 */
export function applyResolvedTheme(resolvedTheme: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return;
  }

  const root = document.documentElement;
  root.classList.toggle("dark", resolvedTheme === "dark");
  root.style.colorScheme = resolvedTheme;
}

/**
 * Self-contained pre-hydration script for `RootLayout` so `<html>` gets the
 * exact same theme class and `color-scheme` before first paint as
 * `ThemeProvider` resolves after mount.
 */
export const THEME_INIT_SCRIPT = `(function () {
  var preference = ${JSON.stringify(DEFAULT_THEME_PREFERENCE)};
  try {
    var stored = window.localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    if (stored === "light" || stored === "dark" || stored === "system") {
      preference = stored;
    }
  } catch (e) {}

  var prefersDark = false;
  try {
    if (typeof window.matchMedia === "function") {
      prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
  } catch (e) {}

  var dark = preference === "dark" || (preference === "system" && prefersDark);
  try {
    var root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
  } catch (e) {}
})();`;
