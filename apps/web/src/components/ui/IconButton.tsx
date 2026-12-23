import type { ButtonHTMLAttributes } from "react";

export type IconButtonTone =
  | "neutral"
  | "rail"
  | "accent"
  | "warning"
  | "success"
  | "destructive"
  | "destructive-hover";

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: IconButtonTone;
}

/**
 * Compact icon-only control for dense row and header actions.
 *
 * 32px hit area, 15px icon, no permanent background or border. The tint on
 * hover and the single global focus outline carry the interaction states, so
 * icons read as part of the row instead of as separate boxes.
 */
const BASE_CLASSES =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center transition-colors duration-150 motion-reduce:transition-none select-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

const TONE_CLASSES: Record<IconButtonTone, string> = {
  neutral:
    "text-muted-foreground hover:bg-surface-hover hover:text-foreground active:bg-surface-hover disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent",
  // Cell inside a rail that sits on a hoverable row: the raised tint keeps the
  // cell hover separate from the row hover.
  rail: "text-muted-foreground hover:bg-surface-elevated hover:text-foreground active:bg-surface-elevated disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent",
  accent:
    "text-primary hover:bg-primary/10 active:bg-primary/15 disabled:hover:bg-transparent disabled:active:bg-transparent",
  warning:
    "text-muted-foreground hover:bg-warning-bg hover:text-warning active:bg-warning-bg active:text-warning disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent disabled:active:text-muted-foreground",
  success:
    "text-muted-foreground hover:bg-success-bg hover:text-success active:bg-success-bg active:text-success disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent disabled:active:text-muted-foreground",
  destructive:
    "text-destructive hover:bg-destructive-bg active:bg-destructive-bg disabled:hover:bg-transparent disabled:active:bg-transparent",
  "destructive-hover":
    "text-muted-foreground hover:bg-destructive-bg hover:text-destructive active:bg-destructive-bg active:text-destructive disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent disabled:active:text-muted-foreground",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/** Shared classes for icon-only actions that must render as a link instead. */
export function iconButtonClassName(
  tone: IconButtonTone = "neutral",
  className?: string,
): string {
  return joinClasses(BASE_CLASSES, TONE_CLASSES[tone], className);
}

export function IconButton({
  tone = "neutral",
  type = "button",
  className,
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={iconButtonClassName(tone, className)}
      {...rest}
    >
      {children}
    </button>
  );
}
