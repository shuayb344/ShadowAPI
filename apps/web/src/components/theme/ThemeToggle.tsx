"use client";

import { Moon, Sun } from "lucide-react";

import { useTheme } from "./ThemeProvider";

/**
 * Compact topbar theme toggle. It flips between Light and Dark through the
 * existing `ThemeProvider`, so the choice is persisted with the same
 * mechanism as the Settings Appearance section. The System preference is
 * left unchanged in Settings.
 */
export function ThemeToggle() {
  const { resolvedTheme, mounted, setPreference } = useTheme();

  const isDark = resolvedTheme === "dark";
  const nextThemeLabel = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      aria-label={nextThemeLabel}
      title={nextThemeLabel}
      disabled={!mounted}
      onClick={() => setPreference(isDark ? "light" : "dark")}
      className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control border border-border bg-surface text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-hover hover:text-foreground active:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
    >
      {isDark ? (
        <Sun
          aria-hidden="true"
          focusable="false"
          className="h-4 w-4"
          strokeWidth={1.5}
        />
      ) : (
        <Moon
          aria-hidden="true"
          focusable="false"
          className="h-4 w-4"
          strokeWidth={1.5}
        />
      )}
    </button>
  );
}
