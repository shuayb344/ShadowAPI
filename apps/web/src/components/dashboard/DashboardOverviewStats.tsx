import Link from "next/link";

import type { Endpoint, ProjectUsage } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export interface DashboardOverviewStatsProps {
  projectName: string | null;
  projectCount: number;
  usage: ProjectUsage | null;
  usageLoading: boolean;
  usageError: string | null;
  onRetryUsage: () => void;
  endpoints: Endpoint[];
  endpointsLoading: boolean;
  endpointsError: string | null;
  onRetryEndpoints: () => void;
  onCreateProject: () => void;
  onCreateEndpoint: () => void;
  canCreateEndpoint: boolean;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatResetDateUtc(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return `${UTC_DATE_FORMATTER.format(parsed)} UTC`;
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

function ProjectsIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-primary"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />
    </svg>
  );
}

function UsageIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-primary"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 2v4" />
      <path d="M21 12a9 9 0 1 1-9-9" />
      <path d="M16.24 7.76 12 12" />
    </svg>
  );
}

function EndpointsIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-primary"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="7" height="6" />
      <rect x="14" y="14" width="7" height="6" />
      <path d="M10 7h5a2 2 0 0 1 2 2v5" />
      <path d="M7 10v5a2 2 0 0 0 2 2h5" />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-primary"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
    >
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
    >
      <path d="M3 8H13M13 8L9 4M13 8L9 12" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-primary"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6.5 9.5a3.5 3.5 0 0 0 5 0l1.5-1.5a3.5 3.5 0 0 0-5-5L6.8 4.2" />
      <path d="M9.5 6.5a3.5 3.5 0 0 0-5 0L3 8a3.5 3.5 0 0 0 5 5l1.2-1.2" />
    </svg>
  );
}

function TerminalIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-primary"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 4.5 3.5 3.5-3.5 3.5" />
      <path d="M8.5 11.5h4" />
    </svg>
  );
}

/**
 * Renders Section 01 (Overview Statistics) on the authenticated dashboard:
 * account-wide project count, monthly project quota usage, active-project
 * endpoint breakdown, and workspace quick-action shortcuts aligned with
 * the Stitch Terracotta design.
 */
export function DashboardOverviewStats({
  projectName,
  projectCount,
  usage,
  usageLoading,
  usageError,
  onRetryUsage,
  endpoints,
  endpointsLoading,
  endpointsError,
  onRetryEndpoints,
  onCreateProject,
  onCreateEndpoint,
  canCreateEndpoint,
}: DashboardOverviewStatsProps) {
  const totalEndpoints = endpoints.length;
  const enabledEndpoints = endpoints.filter(
    (endpoint) => endpoint.isEnabled,
  ).length;
  const disabledEndpoints = totalEndpoints - enabledEndpoints;

  const progressWidth = usage ? clampPercentage(usage.percentUsed) : 0;

  return (
    <section
      aria-labelledby="overview-stats-heading"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] uppercase tracking-wider text-primary">
            01
          </span>
          <h2
            id="overview-stats-heading"
            className="font-display text-lg font-semibold text-foreground"
          >
            Overview Statistics
          </h2>
        </div>

        {projectName && (
          <p className="font-mono text-xs text-muted-foreground">
            Scope: <span className="text-foreground">{projectName}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        <article
          aria-label="Projects"
          className="clip-angular-lg flex flex-col justify-between gap-4 border border-border bg-surface p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Projects
              </p>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-2xl font-semibold text-foreground">
                  {NUMBER_FORMATTER.format(projectCount)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {projectCount === 1
                    ? "project in your account"
                    : "projects in your account"}
                </span>
              </div>
            </div>
            <ProjectsIcon />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="default"
              className="clip-angular-sm py-1 text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-primary"
              />
              <span>Account-wide</span>
            </Badge>
          </div>
        </article>

        <article
          aria-label="Monthly Usage"
          className="clip-angular-lg flex flex-col justify-between gap-4 border border-border bg-surface p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Monthly Usage
              </p>
              {usage && !usageLoading && !usageError && (
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-2xl font-semibold text-foreground">
                    {NUMBER_FORMATTER.format(usage.requestCount)}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    / {NUMBER_FORMATTER.format(usage.quotaLimit)}
                  </span>
                </div>
              )}
            </div>
            <UsageIcon />
          </div>

          {usageLoading ? (
            <div
              role="status"
              className="py-2 text-xs font-medium text-muted-foreground"
            >
              Loading monthly usage...
            </div>
          ) : usageError ? (
            <div className="space-y-3 border border-error/40 bg-error/10 p-3">
              <p role="alert" className="text-xs text-error">
                {usageError}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={onRetryUsage}
              >
                Retry
              </Button>
            </div>
          ) : usage ? (
            <div className="space-y-2.5">
              <div
                role="progressbar"
                aria-label="Monthly quota usage"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progressWidth * 10) / 10}
                className="h-2 w-full overflow-hidden border border-border bg-surface-elevated"
              >
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${progressWidth}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {NUMBER_FORMATTER.format(usage.remainingRequests)} remaining (
                  {formatPercentage(usage.percentUsed)})
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  Resets {formatResetDateUtc(usage.periodEnd)}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Select a project to inspect monthly request usage.
            </p>
          )}
        </article>

        <article
          aria-label="Endpoint Statistics"
          className="clip-angular-lg flex flex-col justify-between gap-4 border border-border bg-surface p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Endpoints
              </p>
              {!endpointsLoading && !endpointsError && (
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-2xl font-semibold text-foreground">
                    {NUMBER_FORMATTER.format(totalEndpoints)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {totalEndpoints === 1
                      ? "endpoint in this project"
                      : "endpoints in this project"}
                  </span>
                </div>
              )}
            </div>
            <EndpointsIcon />
          </div>

          {endpointsLoading ? (
            <div
              role="status"
              className="py-2 text-xs font-medium text-muted-foreground"
            >
              Loading endpoints...
            </div>
          ) : endpointsError ? (
            <div className="space-y-3 border border-error/40 bg-error/10 p-3">
              <p role="alert" className="text-xs text-error">
                {endpointsError}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={onRetryEndpoints}
              >
                Retry
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success" className="clip-angular-sm py-1">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-success"
                />
                <span>{NUMBER_FORMATTER.format(enabledEndpoints)} enabled</span>
              </Badge>
              <Badge
                variant="default"
                className="clip-angular-sm py-1 text-muted-foreground"
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-muted-foreground"
                />
                <span>{NUMBER_FORMATTER.format(disabledEndpoints)} disabled</span>
              </Badge>
            </div>
          )}
        </article>

        <article
          aria-label="Quick Actions"
          className="clip-angular-lg flex flex-col justify-between gap-4 border border-border bg-surface p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Quick Actions
              </p>
              <p className="text-xs text-muted-foreground">
                Workspace shortcuts
              </p>
            </div>
            <BoltIcon />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<PlusIcon />}
              trailingIcon={<ArrowRightIcon />}
              onClick={onCreateProject}
            >
              Create Project
            </Button>

            <Button
              variant="secondary"
              size="sm"
              leadingIcon={<LinkIcon />}
              disabled={!canCreateEndpoint}
              onClick={onCreateEndpoint}
            >
              Create Endpoint
            </Button>

            <Link
              href="/tester"
              className="inline-flex h-8 items-center justify-center gap-2 border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:border-primary/70 hover:bg-surface active:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <TerminalIcon />
              <span>Test Request</span>
            </Link>
          </div>
        </article>
      </div>
    </section>
  );
}
