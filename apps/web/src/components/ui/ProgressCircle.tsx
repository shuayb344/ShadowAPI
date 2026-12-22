import type { ReactNode } from "react";

export type ProgressCircleVariant = "default" | "success" | "warning" | "error";

export interface ProgressCircleProps {
  /** Progress value from 0 to 100. */
  value: number;
  /** Outer SVG diameter in pixels. */
  size?: number;
  /** Stroke thickness in pixels. */
  strokeWidth?: number;
  /** Semantic threshold variant mapped to ShadowAPI tokens. */
  variant?: ProgressCircleVariant;
  /** Accessible label for the progressbar role. */
  "aria-label": string;
  /** Optional center content (e.g. formatted percentage). */
  children?: ReactNode;
  className?: string;
}

const STROKE_CLASSES: Record<ProgressCircleVariant, string> = {
  default: "stroke-primary",
  success: "stroke-success",
  warning: "stroke-warning",
  error: "stroke-error",
};

function clampValue(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Lightweight circular progress indicator using ShadowAPI semantic tokens
 * and reduced-motion-safe SVG stroke transitions.
 */
export function ProgressCircle({
  value,
  size = 96,
  strokeWidth = 8,
  variant = "default",
  "aria-label": ariaLabel,
  children,
  className,
}: ProgressCircleProps) {
  const clamped = clampValue(value);
  const roundedValue = Math.round(clamped * 10) / 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const center = size / 2;

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={roundedValue}
      data-variant={variant}
      className={joinClasses(
        "relative inline-flex shrink-0 items-center justify-center",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-border"
        />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="butt"
          className={joinClasses(
            "transition-[stroke-dashoffset] duration-300 motion-reduce:transition-none",
            STROKE_CLASSES[variant],
          )}
        />
      </svg>
      {children ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {children}
        </div>
      ) : null}
    </div>
  );
}
