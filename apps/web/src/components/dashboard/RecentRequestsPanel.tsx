"use client";

import Link from "next/link";
import { Bar, BarChart, XAxis, YAxis } from "recharts";

import type {
  Endpoint,
  RequestHistoryRecord,
  ScenarioFailureType,
} from "../../lib/api";
import { formatEndpointTimestamp } from "../endpoints/EndpointMetadataCard";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button, buttonClassName } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "../ui/Chart";
import { Tracker, type TrackerItem, type TrackerStatus } from "../ui/Tracker";

/** How many endpoints of the active project the dashboard samples. */
export const MAX_RECENT_REQUESTS_ENDPOINTS = 6;

/** How many history records are requested per sampled endpoint. */
export const RECENT_REQUESTS_PER_ENDPOINT = 5;

/** How many merged recent requests the panel displays. */
export const MAX_RECENT_REQUESTS = 6;

/** Shown when a record refers to an endpoint that is not in the loaded list. */
export const UNKNOWN_ENDPOINT_NAME = "Unknown endpoint";

export interface RecentRequestsPanelProps {
  projectId: string | null;
  projectName: string | null;
  endpoints: Endpoint[];
  /** True when the endpoint list failed to load; the endpoints panel owns retry. */
  endpointsUnavailable?: boolean;
  records: RequestHistoryRecord[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

const OUTCOMES_CHART_CONFIG = {
  ok: {
    label: "2xx OK",
    color: "var(--shadowapi-success)",
  },
  redirect: {
    label: "3xx Redirect",
    color: "var(--shadowapi-info)",
  },
  httpError: {
    label: "4xx/5xx HTTP Error",
    color: "var(--shadowapi-warning)",
  },
  networkFailure: {
    label: "Network Failure",
    color: "var(--shadowapi-error)",
  },
  other: {
    label: "Other",
    color: "var(--shadowapi-text-muted)",
  },
} satisfies ChartConfig;

function formatFailureType(failureType: ScenarioFailureType): string {
  switch (failureType) {
    case "http_error":
      return "HTTP Error";
    case "timeout":
      return "Timeout";
    case "connection_reset":
      return "Connection Reset";
  }
}

export interface RecentRequestsSampleSummary {
  total: number;
  successCount: number;
  redirectCount: number;
  httpErrorCount: number;
  networkFailureCount: number;
  otherCount: number;
  averageDurationMs: number | null;
}

/**
 * Computes response-category counts and average duration strictly from the
 * currently displayed sample of recent requests.
 */
export function summarizeRecentRequests(
  records: RequestHistoryRecord[],
): RecentRequestsSampleSummary {
  let successCount = 0;
  let redirectCount = 0;
  let httpErrorCount = 0;
  let networkFailureCount = 0;
  let otherCount = 0;
  let durationSum = 0;

  for (const record of records) {
    durationSum += Number.isFinite(record.durationMs) ? record.durationMs : 0;
    const code = record.statusCode;
    if (code === null) {
      networkFailureCount += 1;
    } else if (code >= 200 && code < 300) {
      successCount += 1;
    } else if (code >= 300 && code < 400) {
      redirectCount += 1;
    } else if (code >= 400) {
      httpErrorCount += 1;
    } else {
      otherCount += 1;
    }
  }

  return {
    total: records.length,
    successCount,
    redirectCount,
    httpErrorCount,
    networkFailureCount,
    otherCount,
    averageDurationMs:
      records.length > 0 ? Math.round(durationSum / records.length) : null,
  };
}

function statusBadgeVariant(
  statusCode: number | null,
): "success" | "info" | "warning" | "error" | "outline" {
  if (statusCode === null) {
    return "error";
  }
  if (statusCode >= 500) {
    return "error";
  }
  if (statusCode >= 400) {
    return "warning";
  }
  if (statusCode >= 300) {
    return "info";
  }
  if (statusCode >= 200 && statusCode < 300) {
    return "success";
  }
  return "outline";
}

function trackerStatusForRecord(statusCode: number | null): TrackerStatus {
  if (statusCode === null || statusCode >= 500) {
    return "error";
  }
  if (statusCode >= 400) {
    return "warning";
  }
  if (statusCode >= 300) {
    return "info";
  }
  if (statusCode >= 200 && statusCode < 300) {
    return "success";
  }
  return "neutral";
}

/**
 * Renders Recent Requests on the dashboard overview as a recent sample of
 * mock request metadata for the active project. It is presentational: the
 * dashboard page loads, merges, and orders the records.
 */
export function RecentRequestsPanel({
  projectId,
  projectName,
  endpoints,
  endpointsUnavailable = false,
  records,
  isLoading,
  error,
  onRetry,
}: RecentRequestsPanelProps) {
  const endpointNames = new Map(
    endpoints.map((endpoint) => [endpoint.id, endpoint.name]),
  );
  const visibleRecords = records.slice(0, MAX_RECENT_REQUESTS);
  const hasEndpoints = endpoints.length > 0;
  const sampleSummary = summarizeRecentRequests(visibleRecords);

  const outcomeChartData = [
    {
      label: "Sampled outcomes",
      ok: sampleSummary.successCount,
      redirect: sampleSummary.redirectCount,
      httpError: sampleSummary.httpErrorCount,
      networkFailure: sampleSummary.networkFailureCount,
      other: sampleSummary.otherCount,
    },
  ];

  const trackerItems: TrackerItem[] = visibleRecords.map((record) => {
    const endpointLabel =
      endpointNames.get(record.endpointId) ?? UNKNOWN_ENDPOINT_NAME;
    const statusLabel =
      record.statusCode !== null ? `HTTP ${record.statusCode}` : "No response";
    const timingLabel =
      record.delayMs > 0
        ? `${record.durationMs} ms (+${record.delayMs} ms delay)`
        : `${record.durationMs} ms`;
    return {
      key: record.id,
      status: trackerStatusForRecord(record.statusCode),
      label: `${record.httpMethod} ${record.path} · ${statusLabel}`,
      detail: `${timingLabel} · ${endpointLabel}`,
    };
  });

  return (
    <section
      aria-labelledby="recent-requests-heading"
      className="min-w-0 border border-border bg-surface p-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
        <h2
          id="recent-requests-heading"
          className="type-section-title text-foreground"
        >
          Recent Requests
        </h2>

        <div className="flex flex-wrap items-center gap-3">
          <span className="type-technical-label text-muted-foreground">
            Newest {MAX_RECENT_REQUESTS} from up to{" "}
            {MAX_RECENT_REQUESTS_ENDPOINTS} recently created endpoints
          </span>
          <Link
            href="/endpoints"
            className="inline-flex min-h-9 items-center text-xs font-medium text-accent underline underline-offset-4 transition-colors hover:text-primary-hover md:min-h-0"
          >
            View endpoints
          </Link>
        </div>
      </div>

      {!projectId ? (
        <div className="py-6 text-center">
          <h3 className="type-card-title text-foreground">
            No project selected
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Select a project to review its recent mock requests.
          </p>
        </div>
      ) : isLoading ? (
        <div role="status" className="mt-4 space-y-4">
          <span className="sr-only">Loading recent requests...</span>
          <div className="grid grid-cols-1 gap-4 border-y border-border py-4 lg:grid-cols-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="mt-4 space-y-3">
          <Alert variant="error">{error}</Alert>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : endpointsUnavailable ? (
        <div className="py-6 text-center">
          <h3 className="type-card-title text-foreground">
            Endpoint data unavailable
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Recent requests appear after the endpoint list loads. Use the
            Endpoints section to retry.
          </p>
        </div>
      ) : !hasEndpoints ? (
        <div className="py-6 text-center">
          <h3 className="type-card-title text-foreground">
            No endpoints yet
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Create an endpoint in{" "}
            <span className="font-medium text-foreground">
              {projectName ?? "this project"}
            </span>{" "}
            to start collecting request history.
          </p>
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-5 border-t border-border pt-5 lg:grid-cols-12 lg:items-center">
          <div className="space-y-2 lg:col-span-6">
            <h3 className="type-card-title text-foreground">
              No recent requests yet
            </h3>
            <p className="type-supporting max-w-lg">
              Requests sent to this project&apos;s mock endpoints will appear
              here with HTTP status, scenario match, simulated failure, and
              latency telemetry.
            </p>
            <div className="pt-2">
              <Link
                href="/tester"
                className={buttonClassName({ variant: "secondary", size: "sm" })}
              >
                Test Request
              </Link>
            </div>
          </div>

          <div className="space-y-2.5 border border-border bg-surface-inset p-4 lg:col-span-6">
            <p className="type-technical-label text-foreground">
              Observability readiness
            </p>
            <ol className="space-y-1.5 text-xs text-muted-foreground">
              <li className="flex items-baseline gap-2">
                <span className="type-code text-accent">01</span>
                <span>
                  Send a mock request via the Request Tester or an endpoint&apos;s
                  public routing URL.
                </span>
              </li>
              <li className="flex items-baseline gap-2">
                <span className="type-code text-accent">02</span>
                <span>
                  Sampled outcomes, matched scenarios, and injected delays
                  surface here automatically.
                </span>
              </li>
            </ol>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-5">
          <div
            aria-label="Sampled requests summary"
            className="grid grid-cols-1 gap-5 border-y border-border py-4 lg:grid-cols-2"
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                  Outcome distribution (Sample of {sampleSummary.total})
                </span>
                {sampleSummary.averageDurationMs !== null && (
                  <span className="type-code text-foreground">
                    avg {sampleSummary.averageDurationMs} ms
                  </span>
                )}
              </div>

              <div
                role="img"
                aria-label={`Sampled request outcomes: ${sampleSummary.successCount} ok, ${sampleSummary.redirectCount} redirect, ${sampleSummary.httpErrorCount} HTTP error, ${sampleSummary.networkFailureCount} network failure${sampleSummary.otherCount > 0 ? `, ${sampleSummary.otherCount} other` : ""}`}
                className="relative h-5 w-full"
              >
                <ChartContainer
                  config={OUTCOMES_CHART_CONFIG}
                  initialDimension={{ width: 320, height: 20 }}
                  className="h-5 w-full"
                >
                  <BarChart
                    data={outcomeChartData}
                    layout="vertical"
                    margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                    barCategoryGap={0}
                  >
                    <XAxis
                      type="number"
                      hide
                      domain={[0, Math.max(1, sampleSummary.total)]}
                    />
                    <YAxis type="category" dataKey="label" hide />
                    <ChartTooltip
                      allowEscapeViewBox={{ x: true, y: true }}
                      offset={14}
                      wrapperStyle={{ zIndex: 30, pointerEvents: "none" }}
                      content={<ChartTooltipContent />}
                    />
                    {sampleSummary.successCount > 0 && (
                      <Bar
                        dataKey="ok"
                        stackId="outcomes"
                        fill="var(--color-ok)"
                        isAnimationActive={false}
                      />
                    )}
                    {sampleSummary.redirectCount > 0 && (
                      <Bar
                        dataKey="redirect"
                        stackId="outcomes"
                        fill="var(--color-redirect)"
                        isAnimationActive={false}
                      />
                    )}
                    {sampleSummary.httpErrorCount > 0 && (
                      <Bar
                        dataKey="httpError"
                        stackId="outcomes"
                        fill="var(--color-httpError)"
                        isAnimationActive={false}
                      />
                    )}
                    {sampleSummary.networkFailureCount > 0 && (
                      <Bar
                        dataKey="networkFailure"
                        stackId="outcomes"
                        fill="var(--color-networkFailure)"
                        isAnimationActive={false}
                      />
                    )}
                    {sampleSummary.otherCount > 0 && (
                      <Bar
                        dataKey="other"
                        stackId="outcomes"
                        fill="var(--color-other)"
                        isAnimationActive={false}
                      />
                    )}
                  </BarChart>
                </ChartContainer>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5 text-success">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 bg-success"
                  />
                  <span>{sampleSummary.successCount} ok</span>
                </span>
                {sampleSummary.redirectCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-info">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 bg-info"
                    />
                    <span>{sampleSummary.redirectCount} redirect</span>
                  </span>
                )}
                {sampleSummary.httpErrorCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-warning">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 bg-warning"
                    />
                    <span>{sampleSummary.httpErrorCount} HTTP error</span>
                  </span>
                )}
                {sampleSummary.networkFailureCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-error">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 bg-error"
                    />
                    <span>
                      {sampleSummary.networkFailureCount} network failure
                    </span>
                  </span>
                )}
                {sampleSummary.otherCount > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 bg-muted-foreground/45"
                    />
                    <span>{sampleSummary.otherCount} other</span>
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                  Sampled request activity (newest first)
                </span>
                <span className="type-code text-muted-foreground">
                  {visibleRecords.length}{" "}
                  {visibleRecords.length === 1 ? "record" : "records"}
                </span>
              </div>
              <Tracker
                data={trackerItems}
                aria-label="Sampled request activity"
              />
            </div>
          </div>

          <div className="shadowapi-scrollbar w-full md:overflow-x-auto">
            <table
              aria-label="Recent requests sample"
              className="block w-full border-collapse text-left text-sm md:table md:min-w-[780px]"
            >
              <thead className="hidden md:table-header-group">
                <tr className="border-b border-border bg-surface-elevated text-left">
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Endpoint
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Request
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Execution
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Failure
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Timing
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Timestamp
                  </th>
                </tr>
              </thead>
              <tbody className="block divide-y divide-border md:table-row-group">
                {visibleRecords.map((record) => (
                  <tr
                    key={record.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3.5 transition-colors hover:bg-surface-hover md:table-row md:py-0"
                  >
                    <td className="col-start-1 row-start-1 block min-w-0 p-0 font-medium text-foreground md:table-cell md:px-3 md:py-3.5">
                      {endpointNames.has(record.endpointId) ? (
                        <Link
                          href={`/endpoints/${record.endpointId}#request-history-heading`}
                          className="inline-flex min-h-9 max-w-full items-center underline-offset-4 transition-colors hover:text-accent hover:underline md:inline md:min-h-0"
                        >
                          <span className="truncate">
                            {endpointNames.get(record.endpointId)}
                          </span>
                        </Link>
                      ) : (
                        <span className="inline-flex min-h-9 items-center md:inline md:min-h-0">
                          {UNKNOWN_ENDPOINT_NAME}
                        </span>
                      )}
                    </td>
                    <td className="col-span-2 block min-w-0 p-0 md:table-cell md:px-3 md:py-3.5">
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <span className="type-code shrink-0 font-semibold text-foreground">
                          {record.httpMethod}
                        </span>
                        <code className="type-code min-w-0 break-all text-foreground md:max-w-[200px] md:truncate md:break-normal">
                          {record.path}
                        </code>
                      </div>
                    </td>
                    <td className="col-start-2 row-start-1 block justify-self-end p-0 whitespace-nowrap md:table-cell md:px-3 md:py-3.5">
                      <Badge variant={statusBadgeVariant(record.statusCode)}>
                        {record.statusCode !== null
                          ? `HTTP ${record.statusCode}`
                          : "No response"}
                      </Badge>
                    </td>
                    <td className="col-start-1 block min-w-0 p-0 md:table-cell md:px-3 md:py-3.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={
                            record.matched
                              ? "font-medium text-foreground"
                              : "font-medium text-warning"
                          }
                        >
                          {record.matched ? "Matched" : "Unmatched"}
                        </span>
                        {record.matched && record.scenarioName && (
                          <span className="truncate text-muted-foreground md:max-w-[140px]">
                            {record.scenarioName}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="col-start-1 block min-w-0 p-0 whitespace-nowrap md:table-cell md:px-3 md:py-3.5">
                      {record.failureType ? (
                        <div className="inline-flex items-center gap-2 md:block">
                          <span className="text-xs text-muted-foreground md:hidden">
                            Failure:
                          </span>
                          <Badge variant="warning">
                            {formatFailureType(record.failureType)}
                          </Badge>
                        </div>
                      ) : (
                        <>
                          <span className="text-xs text-muted-foreground md:hidden">
                            Failure: None
                          </span>
                          <span className="hidden font-mono text-xs text-muted-foreground md:inline">
                            —
                          </span>
                        </>
                      )}
                    </td>
                    <td className="col-start-2 block justify-self-end p-0 text-right whitespace-nowrap md:table-cell md:px-3 md:py-3.5 md:text-left">
                      <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5 md:flex-col md:items-start">
                        <span className="type-code text-foreground">
                          {record.durationMs} ms
                        </span>
                        {record.delayMs > 0 && (
                          <span className="type-code text-warning">
                            +{record.delayMs} ms delay
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="type-code col-start-2 block justify-self-end p-0 text-right text-muted-foreground whitespace-nowrap md:table-cell md:px-3 md:py-3.5 md:text-left">
                      {formatEndpointTimestamp(record.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
