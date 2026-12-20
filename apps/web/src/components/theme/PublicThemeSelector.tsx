"use client";

import { Monitor, Moon, Sun } from "lucide-react";

import type { ThemePreference } from "../../lib/theme";
import { useTheme } from "./ThemeProvider";

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  ariaLabel: string;
  Icon: typeof Sun;
}> = [
  { value: "light", label: "Light", ariaLabel: "Light theme", Icon: Sun },
  { value: "system", label: "System", ariaLabel: "System theme", Icon: Monitor },
  { value: "dark", label: "Dark", ariaLabel: "Dark theme", Icon: Moon },
];

/**
 * Compact three-option theme selector (Light / System / Dark) for the public
 * header. Uses ShadowAPI's angular control radius and existing ThemeProvider.
 */
export function PublicThemeSelector() {
  const { preference, mounted, setPreference } = useTheme();

  return (
    <div
      role="group"
      aria-label="Theme selection"
      className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] border border-border bg-surface-elevated p-0.5"
    >
      {THEME_OPTIONS.map(({ value, label, ariaLabel, Icon }) => {
        const isSelected = mounted && preference === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={ariaLabel}
            aria-pressed={isSelected}
            title={label}
            disabled={!mounted}
            onClick={() => setPreference(value)}
            className={`inline-flex h-6.5 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 ${
              isSelected
                ? "bg-surface text-accent shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
