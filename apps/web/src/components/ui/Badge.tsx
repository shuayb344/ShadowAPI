import type { HTMLAttributes } from "react";

export type BadgeVariant =
  | "default"
  | "success"
  | "warning"
  | "error"
  | "info"
  | "outline";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const BASE_CLASSES =
  "inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-xs font-medium tracking-wide";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-surface-elevated text-foreground border border-border-strong",
  success: "bg-success/15 text-success border border-success/40",
  warning: "bg-warning/15 text-warning border border-warning/40",
  error: "bg-error/15 text-error border border-error/40",
  info: "bg-info/15 text-info border border-info/40",
  outline: "bg-transparent text-muted-foreground border border-border-strong",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Non-interactive status and metadata badge using semantic ShadowAPI tokens.
 */
export function Badge({
  variant = "default",
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={joinClasses(BASE_CLASSES, VARIANT_CLASSES[variant], className)}
      {...rest}
    >
      {children}
    </span>
  );
}
