// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import type { Endpoint, ProjectUsage } from "../../../lib/api";
import {
  countRecentlyUpdatedProjects,
  DashboardOverviewStats,
  formatPeriodDayProgress,
  getPeriodProgress,
  getUsageThresholdVariant,
} from "../DashboardOverviewStats";

function makeUsage(overrides: Partial<ProjectUsage> = {}): ProjectUsage {
  return {
    projectId: "proj-1",
    periodStart: "2026-12-01T00:00:00Z",
    periodEnd: "2027-01-01T00:00:00Z",
    requestCount: 1000,
    quotaLimit: 10000,
    remainingRequests: 9000,
    percentUsed: 10,
    ...overrides,
  };
}

function makeEndpoint(id: string, isEnabled: boolean): Endpoint {
  return {
    id,
    projectId: "proj-1",
    name: `Endpoint ${id}`,
    publicId: `ep_${id}`,
    isEnabled,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  };
}

describe("DashboardOverviewStats", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Projects card active indicator and Manage projects anchor link", () => {
    render(
      <DashboardOverviewStats
        projectName="Payments Sandbox"
        projectCount={3}
        usage={makeUsage()}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[makeEndpoint("1", true)]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );

    const projectsCard = screen.getByRole("article", { name: "Projects" });
    expect(within(projectsCard).getByText("3")).toBeDefined();
    expect(within(projectsCard).getByText(/Active workspace/)).toBeDefined();
    expect(within(projectsCard).getByText("Payments Sandbox")).toBeDefined();
    expect(
      within(projectsCard).getByRole("img", {
        name: "1 active workspace out of 3 projects",
      }),
    ).toBeDefined();
    expect(
      within(projectsCard)
        .getByRole("link", { name: "Manage projects" })
        .getAttribute("href"),
    ).toBe("#recent-projects-heading");

    expect(
      countRecentlyUpdatedProjects(
        [
          {
            id: "p1",
            name: "Recent",
            ownerId: "u1",
            createdAt: "2026-12-01T00:00:00Z",
            updatedAt: "2026-12-18T00:00:00Z",
          },
          {
            id: "p2",
            name: "Old",
            ownerId: "u1",
            createdAt: "2026-11-01T00:00:00Z",
            updatedAt: "2026-11-10T00:00:00Z",
          },
        ],
        Date.parse("2026-12-21T00:00:00Z"),
      ),
    ).toBe(1);
  });

  it("applies semantic threshold colors on Monthly Usage bar and handles zero/missing usage", () => {
    expect(getUsageThresholdVariant(50)).toBe("default");
    expect(getUsageThresholdVariant(75)).toBe("warning");
    expect(getUsageThresholdVariant(90)).toBe("error");
    expect(
      formatPeriodDayProgress(
        "2026-12-01T00:00:00Z",
        "2026-12-31T00:00:00Z",
        Date.parse("2026-12-10T12:00:00Z"),
      ),
    ).toBe("Day 10 of 30");
    expect(
      getPeriodProgress(
        "invalid",
        "2026-12-31T00:00:00Z",
        Date.parse("2026-12-10T12:00:00Z"),
      ),
    ).toBeNull();

    const { rerender } = render(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={makeUsage({ percentUsed: 80, requestCount: 8000, remainingRequests: 2000 })}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );

    const warningBar = screen.getByRole("progressbar", {
      name: "Monthly quota usage",
    });
    expect(warningBar.getAttribute("data-variant")).toBe("warning");
    expect(
      warningBar.querySelectorAll("circle")[1]?.getAttribute("class"),
    ).toContain("stroke-warning");
    expect(
      screen.getByRole("progressbar", { name: "Billing period elapsed" }),
    ).toBeDefined();

    rerender(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={makeUsage({ percentUsed: 95, requestCount: 9500, remainingRequests: 500 })}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );
    const errorBar = screen.getByRole("progressbar", {
      name: "Monthly quota usage",
    });
    expect(errorBar.getAttribute("data-variant")).toBe("error");
    expect(
      errorBar.querySelectorAll("circle")[1]?.getAttribute("class"),
    ).toContain("stroke-error");

    rerender(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={makeUsage({ quotaLimit: 0, requestCount: 0, remainingRequests: 0, percentUsed: 0 })}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );
    expect(screen.getByText("No monthly quota configured (0%)")).toBeDefined();

    rerender(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={null}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Select a project to inspect monthly request usage."),
    ).toBeDefined();
  });

  it("calculates enabled/disabled endpoint ratio and handles zero endpoints", () => {
    const { rerender } = render(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={makeUsage()}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[
          makeEndpoint("1", true),
          makeEndpoint("2", true),
          makeEndpoint("3", true),
          makeEndpoint("4", false),
        ]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );

    const endpointsCard = screen.getByRole("article", {
      name: "Endpoint Statistics",
    });
    expect(
      within(endpointsCard).getByLabelText(
        "Endpoint status breakdown: 3 enabled, 1 disabled",
      ),
    ).toBeDefined();
    expect(within(endpointsCard).getByText("75% active")).toBeDefined();
    expect(within(endpointsCard).getByText("4")).toBeDefined();
    expect(within(endpointsCard).getByText("3 enabled")).toBeDefined();
    expect(within(endpointsCard).getByText("1 disabled")).toBeDefined();

    rerender(
      <DashboardOverviewStats
        projectName="Payments"
        projectCount={1}
        usage={makeUsage()}
        usageLoading={false}
        usageError={null}
        onRetryUsage={vi.fn()}
        endpoints={[]}
        endpointsLoading={false}
        endpointsError={null}
        onRetryEndpoints={vi.fn()}
      />,
    );

    expect(
      screen.queryByLabelText(/Endpoint status breakdown/),
    ).toBeNull();
    expect(
      screen.getByText("No endpoints configured in this project yet."),
    ).toBeDefined();
  });
});
