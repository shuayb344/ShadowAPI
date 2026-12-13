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
  "inline-flex items-center gap-1.5 px-2 py-0.5 font-sans text-xs font-medium tracking-wide";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-surface-elevated text-foreground border border-border",
  success: "bg-success-bg text-success border border-success-border",
  warning: "bg-warning-bg text-warning border border-warning-border",
  error: "bg-error-bg text-error border border-error-border",
  info: "bg-info-bg text-info border border-info-border",
  outline: "bg-transparent text-muted-foreground border border-border",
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
