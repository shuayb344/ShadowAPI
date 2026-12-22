// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Pie, PieChart } from "recharts";

import {
  ChartContainer,
  ChartContext,
  ChartLegendContent,
  ChartTooltipContent,
} from "../Chart";

describe("Chart", () => {
  afterEach(() => {
    cleanup();
  });

  it("injects CSS token variables and renders Recharts SVG with initialDimension", () => {
    const { container } = render(
      <ChartContainer
        aria-label="Endpoint distribution"
        config={{
          enabled: { label: "Enabled", color: "var(--shadowapi-success)" },
          disabled: {
            label: "Disabled",
            color: "var(--shadowapi-text-muted)",
          },
        }}
        className="h-32 w-full"
      >
        <PieChart>
          <Pie
            data={[
              { name: "enabled", value: 4, fill: "var(--color-enabled)" },
              { name: "disabled", value: 1, fill: "var(--color-disabled)" },
            ]}
            dataKey="value"
            nameKey="name"
            innerRadius={24}
            outerRadius={40}
            isAnimationActive={false}
          />
        </PieChart>
      </ChartContainer>,
    );

    const chartDiv = container.querySelector("[data-chart]");
    expect(chartDiv).not.toBeNull();
    expect(chartDiv?.getAttribute("style")).toContain(
      "--color-enabled: var(--shadowapi-success)",
    );
    expect(chartDiv?.getAttribute("aria-label")).toBe("Endpoint distribution");
  });

  it("renders square-cornered tooltip and legend content from ChartConfig", () => {
    render(
      <ChartContext.Provider
        value={{
          config: {
            success: { label: "2xx OK", color: "var(--shadowapi-success)" },
          },
        }}
      >
        <div>
          <ChartTooltipContent
            active
            label="Sampled requests"
            payload={[{ dataKey: "success", name: "success", value: 5 }]}
          />
          <ChartLegendContent
            payload={[{ dataKey: "success", value: "success" }]}
          />
        </div>
      </ChartContext.Provider>,
    );

    expect(screen.getByText("Sampled requests")).toBeDefined();
    expect(screen.getAllByText("2xx OK").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("5")).toBeDefined();
  });
});
