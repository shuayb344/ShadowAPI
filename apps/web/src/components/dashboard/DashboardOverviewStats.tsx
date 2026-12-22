"use client";

import { Cell, Pie, PieChart } from "recharts";

import type { Endpoint, Project, ProjectUsage } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "../ui/Chart";
import { ProgressCircle } from "../ui/ProgressCircle";
import { Skeleton } from "../ui/Skeleton";

export interface DashboardOverviewStatsProps {
  projectName: string | null;
  projectCount: number;
  projects?: Project[];
  activeProjectId?: string | null;
  usage: ProjectUsage | null;
  usageLoading: boolean;
  usageError: string | null;
  onRetryUsage: () => void;
  endpoints: Endpoint[];
  endpointsLoading: boolean;
  endpointsError: string | null;
  onRetryEndpoints: () => void;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");
const SEVEN_DAYS_MS = 7 * 86_400_000;

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const UTC_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const ENDPOINTS_CHART_CONFIG = {
  enabled: {
    label: "Enabled",
    color: "var(--shadowapi-success)",
  },
  disabled: {
    label: "Disabled",
    color: "var(--shadowapi-border-strong)",
  },
} satisfies ChartConfig;

function formatResetDateUtc(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return `${UTC_DATE_FORMATTER.format(parsed)} UTC`;
}

function formatShortDateUtc(isoDate: string): string | null {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return UTC_SHORT_DATE_FORMATTER.format(parsed);
}

function clampPercentage(percentUsed: number): number {
  if (!Number.isFinite(percentUsed)) {
    return 0;
  }
  return Math.min(100, Math.max(0, percentUsed));
}

function formatPercentage(percentUsed: number): string {
  const clamped = clampPercentage(percentUsed);
  const rounded = Math.round(clamped * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function getUsageThresholdVariant(
  percentUsed: number,
): "default" | "warning" | "error" {
  const clamped = clampPercentage(percentUsed);
  if (clamped >= 90) {
    return "error";
  }
  if (clamped >= 75) {
    return "warning";
  }
  return "default";
}

function getUsageTextColorClass(percentUsed: number): string {
  const variant = getUsageThresholdVariant(percentUsed);
  if (variant === "error") {
    return "text-error";
  }
  if (variant === "warning") {
    return "text-warning";
  }
  return "text-foreground";
}

export interface PeriodProgressSummary {
  label: string;
  elapsedDays: number;
  totalDays: number;
  percent: number;
  startLabel: string | null;
  endLabel: string | null;
}

export function getPeriodProgress(
  periodStart: string,
  periodEnd: string,
  nowMs: number = Date.now(),
): PeriodProgressSummary | null {
  const startMs = Date.parse(periodStart);
  const endMs = Date.parse(periodEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    return null;
  }
  const dayMs = 86_400_000;
  const totalDays = Math.max(1, Math.ceil((endMs - startMs) / dayMs));
  const elapsedDays = Math.min(
    totalDays,
    Math.max(1, Math.floor((nowMs - startMs) / dayMs) + 1),
  );
  const percent = Math.min(
    100,
    Math.max(0, Math.round((elapsedDays / totalDays) * 100)),
  );
  return {
    label: `Day ${elapsedDays} of ${totalDays}`,
    elapsedDays,
    totalDays,
    percent,
    startLabel: formatShortDateUtc(periodStart),
    endLabel: formatShortDateUtc(periodEnd),
  };
}

export function formatPeriodDayProgress(
  periodStart: string,
  periodEnd: string,
  nowMs: number = Date.now(),
): string | null {
  return getPeriodProgress(periodStart, periodEnd, nowMs)?.label ?? null;
}

export function countRecentlyUpdatedProjects(
  projects: Project[],
  nowMs: number = Date.now(),
): number {
  let count = 0;
  const cutoffMs = nowMs - SEVEN_DAYS_MS;

  for (const project of projects) {
    const updatedMs = Date.parse(project.updatedAt);
    const createdMs = Date.parse(project.createdAt);
    const timestamp = Number.isNaN(updatedMs) ? createdMs : updatedMs;
    if (!Number.isNaN(timestamp) && timestamp >= cutoffMs) {
      count += 1;
    }
  }

  return count;
}

function getLatestProjectUpdateLabel(projects: Project[]): string | null {
  let latestMs = -Infinity;
  for (const project of projects) {
    const updatedMs = Date.parse(project.updatedAt);
    const createdMs = Date.parse(project.createdAt);
    const ts = Number.isNaN(updatedMs) ? createdMs : updatedMs;
    if (!Number.isNaN(ts) && ts > latestMs) {
      latestMs = ts;
    }
  }
  if (!Number.isFinite(latestMs)) {
    return null;
  }
  return `${UTC_SHORT_DATE_FORMATTER.format(new Date(latestMs))} UTC`;
}

/**
 * Renders the Operational Overview section with an asymmetric hierarchy:
 * Monthly Usage as the 7-col primary instrument on desktop (full-width on tablet),
 * paired with a 5-col operational stack for Endpoints and account-wide Projects.
 */
export function DashboardOverviewStats({
  projectName,
  projectCount,
  projects = [],
  activeProjectId = null,
  usage,
  usageLoading,
  usageError,
  onRetryUsage,
  endpoints,
  endpointsLoading,
  endpointsError,
  onRetryEndpoints,
}: DashboardOverviewStatsProps) {
  const totalEndpoints = endpoints.length;
  const enabledEndpoints = endpoints.filter(
    (endpoint) => endpoint.isEnabled,
  ).length;
  const disabledEndpoints = totalEndpoints - enabledEndpoints;
  const enabledRatio =
    totalEndpoints > 0
      ? Math.round((enabledEndpoints / totalEndpoints) * 100)
      : 0;
  const disabledRatio = totalEndpoints > 0 ? 100 - enabledRatio : 0;

  const effectivePercent =
    usage && usage.quotaLimit > 0 ? clampPercentage(usage.percentUsed) : 0;
  const usageVariant = getUsageThresholdVariant(effectivePercent);
  const usageTextColorClass = getUsageTextColorClass(effectivePercent);
  const periodProgress = usage
    ? getPeriodProgress(usage.periodStart, usage.periodEnd)
    : null;

  const hasActiveProject = Boolean(projectName || activeProjectId);
  const activeSharePercent =
    projectCount > 0 && hasActiveProject
      ? Math.max(8, Math.round((1 / projectCount) * 100))
      : 0;
  const otherProjectsCount = Math.max(
    0,
    projectCount - (hasActiveProject ? 1 : 0),
  );
  const recentlyUpdatedCount =
    projects.length > 0 ? countRecentlyUpdatedProjects(projects) : 0;
  const latestUpdateLabel =
    projects.length > 0 ? getLatestProjectUpdateLabel(projects) : null;

  const endpointChartData = [
    ...(enabledEndpoints > 0
      ? [
          {
            key: "enabled",
            name: "Enabled",
            value: enabledEndpoints,
            fill: "var(--color-enabled)",
          },
        ]
      : []),
    ...(disabledEndpoints > 0
      ? [
          {
            key: "disabled",
            name: "Disabled",
            value: disabledEndpoints,
            fill: "var(--color-disabled)",
          },
        ]
      : []),
  ];

  return (
    <section
      aria-labelledby="overview-stats-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          id="overview-stats-heading"
          className="type-section-title text-foreground"
        >
          Overview Statistics
        </h2>

        {projectName && (
          <p className="type-technical-label text-muted-foreground">
            Scope:{" "}
            <span className="font-medium text-foreground">{projectName}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Monthly Usage — Primary operational instrument (7 cols desktop, full width tablet) */}
        <article
          aria-label="Monthly Usage"
          className="flex flex-col justify-between gap-6 border border-border bg-surface p-6 xl:col-span-7"
        >
          <div className="flex items-baseline justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 bg-primary"
              />
              <p className="type-card-title text-foreground">Monthly Usage</p>
            </div>
            {usage && !usageLoading && !usageError && (
              <span
                className={`type-code font-medium tabular-nums ${usageTextColorClass}`}
              >
                {formatPercentage(effectivePercent)} used
              </span>
            )}
          </div>

          {usageLoading ? (
            <div role="status" className="space-y-5 py-2">
              <span className="sr-only">Loading monthly usage...</span>
              <div className="flex flex-col items-center gap-6 sm:flex-row">
                <Skeleton rounded="full" className="h-[120px] w-[120px] shrink-0" />
                <div className="w-full flex-1 space-y-3">
                  <Skeleton className="h-8 w-36" />
                  <Skeleton className="h-4 w-48" />
                  <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </div>
                </div>
              </div>
              <Skeleton className="h-1.5 w-full" />
            </div>
          ) : usageError ? (
            <div className="space-y-3">
              <Alert variant="error" className="p-3 text-xs">
                {usageError}
              </Alert>
              <Button variant="secondary" size="sm" onClick={onRetryUsage}>
                Retry
              </Button>
            </div>
          ) : usage ? (
            <>
              <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
                <ProgressCircle
                  value={effectivePercent}
                  size={120}
                  strokeWidth={10}
                  variant={usageVariant}
                  aria-label="Monthly quota usage"
                >
                  <div className="flex flex-col items-center text-center">
                    <span
                      className={`type-code text-base font-semibold tabular-nums ${usageTextColorClass}`}
                    >
                      {formatPercentage(effectivePercent)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      quota
                    </span>
                  </div>
                </ProgressCircle>

                <div className="w-full min-w-0 flex-1 space-y-4 sm:w-auto">
                  <div className="text-center sm:text-left">
                    <div className="flex flex-wrap items-baseline justify-center gap-2 sm:justify-start">
                      <span className="text-4xl font-semibold tracking-tight tabular-nums text-foreground">
                        {NUMBER_FORMATTER.format(usage.requestCount)}
                      </span>
                      <span className="type-code tabular-nums text-muted-foreground">
                        / {NUMBER_FORMATTER.format(usage.quotaLimit)}
                      </span>
                    </div>
                    <p className="type-supporting mt-1">
                      {usage.quotaLimit <= 0
                        ? "No monthly quota configured (0%)"
                        : `${NUMBER_FORMATTER.format(usage.remainingRequests)} remaining (${formatPercentage(effectivePercent)})`}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                    <div>
                      <p className="type-technical-label text-muted-foreground">
                        Remaining
                      </p>
                      <p className="type-code mt-0.5 font-medium tabular-nums text-foreground">
                        {NUMBER_FORMATTER.format(usage.remainingRequests)}
                      </p>
                    </div>
                    <div>
                      <p className="type-technical-label text-muted-foreground">
                        Billing window
                      </p>
                      <p className="type-code mt-0.5 font-medium tabular-nums text-foreground">
                        {periodProgress ? periodProgress.label : "Active period"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-3.5">
                {periodProgress && (
                  <div
                    role="progressbar"
                    aria-label="Billing period elapsed"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={periodProgress.percent}
                    className="h-1.5 w-full overflow-hidden bg-surface-elevated"
                  >
                    <div
                      className="h-full bg-border-strong transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${periodProgress.percent}%` }}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="type-code text-muted-foreground">
                    {periodProgress &&
                    periodProgress.startLabel &&
                    periodProgress.endLabel
                      ? `${periodProgress.startLabel}–${periodProgress.endLabel}`
                      : "Current billing cycle"}
                  </span>
                  <span className="type-code text-muted-foreground">
                    Resets {formatResetDateUtc(usage.periodEnd)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="type-supporting">
              Select a project to inspect monthly request usage.
            </p>
          )}
        </article>

        {/* Right 5-col stack: Endpoints + Projects (side-by-side on tablet, stacked on desktop/mobile) */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:col-span-5 xl:grid-cols-1">
          {/* Endpoints operational status */}
          <article
            aria-label="Endpoint Statistics"
            className="flex flex-col justify-between gap-4 border border-border bg-surface p-5"
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="type-card-title text-foreground">Endpoints</p>
              {!endpointsLoading && !endpointsError && totalEndpoints > 0 && (
                <span className="type-code tabular-nums text-success">
                  {enabledRatio}% active
                </span>
              )}
            </div>

            {endpointsLoading ? (
              <div role="status" className="space-y-3 py-1">
                <span className="sr-only">Loading endpoints...</span>
                <div className="flex items-center justify-between gap-4">
                  <Skeleton className="h-8 w-20" />
                  <Skeleton rounded="full" className="h-12 w-12 shrink-0" />
                </div>
                <Skeleton className="h-3 w-3/4" />
              </div>
            ) : endpointsError ? (
              <div className="space-y-3">
                <Alert variant="error" className="p-3 text-xs">
                  {endpointsError}
                </Alert>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onRetryEndpoints}
                >
                  Retry
                </Button>
              </div>
            ) : totalEndpoints === 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                    0
                  </span>
                  <span className="type-supporting">
                    endpoints in this project
                  </span>
                </div>
                <p className="type-supporting">
                  No endpoints configured in this project yet.
                </p>
                <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                  <span>0 enabled</span>
                  <span>0 disabled</span>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-5">
                  <div className="relative h-25 w-25 shrink-0">
                    <ChartContainer
                      config={ENDPOINTS_CHART_CONFIG}
                      aria-label={`Endpoint status breakdown: ${enabledEndpoints} enabled, ${disabledEndpoints} disabled`}
                      initialDimension={{ width: 100, height: 100 }}
                      className="h-25 w-25"
                    >
                      <PieChart>
                        <Pie
                          data={endpointChartData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={32}
                          outerRadius={46}
                          paddingAngle={endpointChartData.length > 1 ? 2 : 0}
                          strokeWidth={0}
                          isAnimationActive={false}
                        >
                          {endpointChartData.map((entry) => (
                            <Cell key={entry.key} fill={entry.fill} />
                          ))}
                        </Pie>
                        <ChartTooltip
                          content={<ChartTooltipContent hideLabel />}
                        />
                      </PieChart>
                    </ChartContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-semibold leading-none tabular-nums text-foreground">
                        {NUMBER_FORMATTER.format(totalEndpoints)}
                      </span>
                      <span className="mt-0.5 text-[11px] text-muted-foreground">
                        total
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="type-code font-medium tabular-nums text-foreground">
                          {NUMBER_FORMATTER.format(enabledEndpoints)} enabled
                        </span>
                        <span className="type-code tabular-nums text-muted-foreground">
                          {enabledRatio}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden bg-surface-elevated">
                        <div
                          className="h-full bg-success"
                          style={{ width: `${enabledRatio}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="type-code tabular-nums text-muted-foreground">
                          {NUMBER_FORMATTER.format(disabledEndpoints)} disabled
                        </span>
                        <span className="type-code tabular-nums text-muted-foreground">
                          {disabledRatio}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden bg-surface-elevated">
                        <div
                          className="h-full bg-border-strong"
                          style={{ width: `${disabledRatio}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-2 text-xs text-muted-foreground">
                  {totalEndpoints === 1
                    ? "endpoint in this project"
                    : "endpoints in this project"}
                </div>
              </div>
            )}
          </article>

          {/* Projects — Distinct surface-elevated workspace anchor */}
          <article
            aria-label="Projects"
            className="flex flex-col justify-between gap-3.5 border border-border border-l-2 border-l-primary bg-surface-elevated p-5"
          >
            <div className="flex items-baseline justify-between gap-3">
              <p className="type-card-title text-foreground">Projects</p>
              <span className="type-technical-label text-muted-foreground">
                Account-wide
              </span>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                  {NUMBER_FORMATTER.format(projectCount)}
                </span>
                <span className="type-supporting">
                  {projectCount === 1
                    ? "project in your account"
                    : "projects in your account"}
                </span>
              </div>
              {projectName && (
                <span className="truncate text-xs font-medium text-foreground">
                  Active workspace:{" "}
                  <span className="text-accent">{projectName}</span>
                </span>
              )}
            </div>

            {projectCount > 0 && (
              <div className="space-y-2">
                <div
                  role="img"
                  aria-label={
                    hasActiveProject
                      ? `1 active workspace out of ${NUMBER_FORMATTER.format(projectCount)} projects`
                      : `${NUMBER_FORMATTER.format(projectCount)} projects in account`
                  }
                  className="flex h-1.5 w-full gap-0.5 overflow-hidden bg-surface"
                >
                  {hasActiveProject && (
                    <div
                      className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${activeSharePercent}%` }}
                    />
                  )}
                  {otherProjectsCount > 0 && (
                    <div
                      className="h-full bg-border-strong transition-all duration-300 motion-reduce:transition-none"
                      style={{ width: `${100 - activeSharePercent}%` }}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {hasActiveProject
                      ? `1 active · ${NUMBER_FORMATTER.format(otherProjectsCount)} other`
                      : `${NUMBER_FORMATTER.format(projectCount)} total`}
                    {recentlyUpdatedCount > 0
                      ? ` · ${NUMBER_FORMATTER.format(recentlyUpdatedCount)} updated in 7d`
                      : latestUpdateLabel
                        ? ` · Last update ${latestUpdateLabel}`
                        : ""}
                  </span>
                  <a
                    href="#recent-projects-heading"
                    className="inline-flex min-h-9 items-center font-medium text-accent underline underline-offset-4 transition-colors hover:text-primary-hover md:min-h-0"
                  >
                    Manage projects
                  </a>
                </div>
              </div>
            )}
          </article>
        </div>
      </div>
    </section>
  );
}
