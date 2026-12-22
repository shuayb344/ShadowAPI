"use client";

import {
  createContext,
  useContext,
  useId,
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
} from "react";
import * as RechartsPrimitive from "recharts";

export type ChartConfig = Record<
  string,
  {
    label?: ReactNode;
    color?: string;
  }
>;

interface ChartContextValue {
  config: ChartConfig;
}

export const ChartContext = createContext<ChartContextValue | null>(null);

function useChart(): ChartContextValue {
  return useContext(ChartContext) ?? { config: {} };
}

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

export interface ChartContainerProps extends ComponentProps<"div"> {
  config: ChartConfig;
  children: ComponentProps<
    typeof RechartsPrimitive.ResponsiveContainer
  >["children"];
  initialDimension?: { width: number; height: number };
}

/**
 * Theme-aware Recharts container that maps `ChartConfig` entries to
 * `--color-<key>` CSS variables and uses ShadowAPI square-cornered styling.
 */
export function ChartContainer({
  id,
  className,
  children,
  config,
  initialDimension = { width: 320, height: 180 },
  style,
  ...props
}: ChartContainerProps) {
  const uniqueId = useId().replace(/:/g, "");
  const chartId = `chart-${id ?? uniqueId}`;

  const colorVars: Record<string, string> = {};
  for (const [key, item] of Object.entries(config)) {
    if (item.color) {
      colorVars[`--color-${key}`] = item.color;
    }
  }

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-chart={chartId}
        style={{ ...colorVars, ...style } as CSSProperties}
        className={joinClasses(
          "flex min-w-0 justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border [&_.recharts-sector]:outline-none [&_.recharts-surface]:outline-none",
          className,
        )}
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          minHeight={0}
          initialDimension={initialDimension}
        >
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = RechartsPrimitive.Tooltip;

export interface ChartTooltipPayloadItem {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipContentProps {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
  hideLabel?: boolean;
  valueSuffix?: string;
  className?: string;
}

/**
 * Square-cornered, hairline-bordered tooltip surface using ShadowAPI tokens.
 */
export function ChartTooltipContent({
  active,
  payload,
  label,
  hideLabel = false,
  valueSuffix,
  className,
}: ChartTooltipContentProps) {
  const { config } = useChart();

  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div
      className={joinClasses(
        "border border-border bg-surface px-3 py-2 text-xs text-foreground shadow-menu",
        className,
      )}
    >
      {!hideLabel && label ? (
        <div className="mb-1.5 border-b border-border pb-1 font-sans font-medium text-foreground">
          {label}
        </div>
      ) : null}
      <div className="space-y-1">
        {payload.map((item, index) => {
          const key = String(item.dataKey ?? item.name ?? index);
          const itemConfig = config[key];
          const itemLabel = itemConfig?.label ?? item.name ?? key;
          const swatchColor =
            itemConfig?.color ??
            item.color ??
            (typeof item.payload?.fill === "string"
              ? item.payload.fill
              : undefined) ??
            "var(--shadowapi-primary)";

          return (
            <div
              key={`${key}-${index}`}
              className="flex items-center justify-between gap-4 font-sans"
            >
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0"
                  style={{ backgroundColor: swatchColor }}
                />
                <span>{itemLabel}</span>
              </span>
              <span className="type-code font-medium tabular-nums text-foreground">
                {item.value}
                {valueSuffix ?? ""}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const ChartLegend = RechartsPrimitive.Legend;

export interface ChartLegendPayloadItem {
  value?: string;
  dataKey?: string | number;
  color?: string;
}

export interface ChartLegendContentProps {
  payload?: ChartLegendPayloadItem[];
  className?: string;
}

/**
 * Accessible, token-aligned legend for Recharts visualizations.
 */
export function ChartLegendContent({
  payload,
  className,
}: ChartLegendContentProps) {
  const { config } = useChart();

  if (!payload || payload.length === 0) {
    return null;
  }

  return (
    <div
      className={joinClasses(
        "flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 text-xs text-muted-foreground",
        className,
      )}
    >
      {payload.map((item, index) => {
        const key = String(item.dataKey ?? item.value ?? index);
        const itemConfig = config[key];
        const label = itemConfig?.label ?? item.value ?? key;
        const swatchColor =
          itemConfig?.color ?? item.color ?? "var(--shadowapi-primary)";

        return (
          <div key={`${key}-${index}`} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0"
              style={{ backgroundColor: swatchColor }}
            />
            <span className="text-foreground">{label}</span>
          </div>
        );
      })}
    </div>
  );
}
