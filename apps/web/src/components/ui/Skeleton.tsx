import type { HTMLAttributes } from "react";

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Use rounded-control (6px) for control-shaped placeholders, or square for cards/tables. */
  rounded?: "none" | "control" | "full";
}

const ROUNDED_CLASSES: Record<NonNullable<SkeletonProps["rounded"]>, string> = {
  none: "",
  control: "rounded-control",
  full: "rounded-full",
};

/**
 * Content-aware loading placeholder using ShadowAPI surface-elevated tokens.
 * Respects `prefers-reduced-motion` by becoming a static muted surface.
 */
export function Skeleton({
  rounded = "control",
  className,
  ...rest
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={joinClasses(
        "shadowapi-skeleton border border-border/50 bg-surface-elevated",
        ROUNDED_CLASSES[rounded],
        className,
      )}
      {...rest}
    />
  );
}

export interface SkeletonTextProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number;
  lastLineWidth?: string;
}

/**
 * Multi-line text placeholder with proportional line heights.
 */
export function SkeletonText({
  lines = 2,
  lastLineWidth = "w-2/3",
  className,
  ...rest
}: SkeletonTextProps) {
  return (
    <div
      aria-hidden="true"
      className={joinClasses("space-y-2", className)}
      {...rest}
    >
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={joinClasses(
            "h-3.5",
            index === lines - 1 && lines > 1 ? lastLineWidth : "w-full",
          )}
        />
      ))}
    </div>
  );
}
