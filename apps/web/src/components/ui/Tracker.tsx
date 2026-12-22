"use client";

import { useState } from "react";

export type TrackerStatus = "success" | "info" | "warning" | "error" | "neutral";

export interface TrackerItem {
  key: string;
  status: TrackerStatus;
  label: string;
  detail?: string;
}

export interface TrackerProps {
  data: TrackerItem[];
  "aria-label": string;
  className?: string;
}

const STATUS_BG_CLASSES: Record<TrackerStatus, string> = {
  success: "bg-success",
  info: "bg-info",
  warning: "bg-warning",
  error: "bg-error",
  neutral: "bg-muted-foreground/35",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Compact segmented status tracker for discrete records.
 * Supports pointer hover, keyboard focus, and click/tap inspection
 * via an inline live readout below the segment bar.
 */
export function Tracker({
  data,
  "aria-label": ariaLabel,
  className,
}: TrackerProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeItem = data.find((item) => item.key === activeKey) ?? null;

  return (
    <div className={joinClasses("space-y-2", className)}>
      <div
        role="list"
        aria-label={ariaLabel}
        className="flex h-9 w-full items-stretch gap-1 md:h-6"
      >
        {data.map((item) => {
          const isActive = item.key === activeKey;

          return (
            <div key={item.key} role="listitem" className="min-w-0 flex-1">
              <button
                type="button"
                aria-label={
                  item.detail ? `${item.label} — ${item.detail}` : item.label
                }
                aria-pressed={isActive}
                onMouseEnter={() => setActiveKey(item.key)}
                onMouseLeave={() =>
                  setActiveKey((prev) => (prev === item.key ? null : prev))
                }
                onFocus={() => setActiveKey(item.key)}
                onBlur={() =>
                  setActiveKey((prev) => (prev === item.key ? null : prev))
                }
                onClick={() =>
                  setActiveKey((prev) => (prev === item.key ? null : item.key))
                }
                className={joinClasses(
                  "h-full w-full cursor-pointer bg-clip-content py-1.5 transition-opacity duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:py-0",
                  STATUS_BG_CLASSES[item.status],
                  isActive
                    ? "ring-1 ring-inset ring-foreground/40 opacity-100"
                    : activeKey
                      ? "opacity-70"
                      : "opacity-100",
                )}
              />
            </div>
          );
        })}
      </div>

      <div
        aria-live="polite"
        className="flex min-h-[1.25rem] flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
      >
        {activeItem ? (
          <>
            <span className="font-medium text-foreground">
              {activeItem.label}
            </span>
            {activeItem.detail ? (
              <span className="type-code text-muted-foreground">
                {activeItem.detail}
              </span>
            ) : null}
          </>
        ) : (
          <span>
            Hover or focus a segment to inspect an individual sampled request.
          </span>
        )}
      </div>
    </div>
  );
}
