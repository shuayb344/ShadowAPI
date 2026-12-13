import type { ReactNode } from "react";

export interface ActionRailProps {
  children: ReactNode;
  className?: string;
  /** Stronger boundary for rails that sit on a hoverable row. */
  emphasis?: boolean;
}

/**
 * One bordered container for a small set of related icon actions.
 *
 * Matches the endpoint header action rail: 32px cells, hairline border,
 * `surface` fill, and a hairline divider between cells. Use it instead of
 * wrapping each icon in its own box.
 */
export function ActionRail({
  children,
  className,
  emphasis = false,
}: ActionRailProps) {
  return (
    <span
      className={[
        "inline-flex items-center border bg-surface",
        emphasis ? "border-border-strong" : "border-border",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}

/** Hairline divider between cells inside an `ActionRail`. */
export function ActionRailDivider() {
  return <span aria-hidden="true" className="h-4 w-px bg-border" />;
}
