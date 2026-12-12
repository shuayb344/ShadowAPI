import Link from "next/link";

import type {
  Endpoint,
  RequestHistoryRecord,
  ScenarioFailureType,
} from "../../lib/api";
import { formatEndpointTimestamp } from "../endpoints/EndpointMetadataCard";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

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

function statusBadgeVariant(
  statusCode: number | null,
): "success" | "warning" | "error" | "outline" {
  if (statusCode === null) {
    return "outline";
  }
  if (statusCode >= 500) {
    return "error";
  }
  if (statusCode >= 400) {
    return "warning";
  }
  if (statusCode >= 200 && statusCode < 300) {
    return "success";
  }
  return "outline";
}

/**
 * Renders Section 04 (Recent Requests) on the dashboard overview as a recent
 * sample of mock request metadata for the active project. It is presentational:
 * the dashboard page loads, merges, and orders the records.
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

  return (
    <section
      aria-labelledby="recent-requests-heading"
      className="clip-angular-lg flex flex-col gap-6 border border-border bg-surface p-6 lg:p-7"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold tracking-[0.12em] text-primary">
            04
          </span>
          <h2
            id="recent-requests-heading"
            className="font-display text-xl font-bold tracking-tight text-foreground"
          >
            Recent Requests
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-xs text-muted-foreground">
            Newest {MAX_RECENT_REQUESTS} from up to{" "}
            {MAX_RECENT_REQUESTS_ENDPOINTS} recently created endpoints
          </span>
          <Link
            href="/endpoints"
            className="font-mono text-xs font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
          >
            View endpoints
          </Link>
        </div>
      </div>

      {!projectId ? (
        <div className="border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No project selected
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Select a project to review its recent mock requests.
          </p>
        </div>
      ) : isLoading ? (
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading recent requests...
        </div>
      ) : error ? (
        <div className="space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : endpointsUnavailable ? (
        <div className="border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            Endpoint data unavailable
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Recent requests appear after the endpoint list loads. Use the
            Endpoints section to retry.
          </p>
        </div>
      ) : !hasEndpoints ? (
        <div className="border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No endpoints yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Create an endpoint in{" "}
            <span className="font-medium text-foreground">
              {projectName ?? "this project"}
            </span>{" "}
            to start collecting request history.
          </p>
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No recent requests yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Requests sent to this project&apos;s mock endpoints will appear
            here.
          </p>
          <div className="mt-4">
            <Link
              href="/tester"
              className="inline-flex h-8 items-center justify-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:border-primary/70 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Test Request
            </Link>
          </div>
        </div>
      ) : (
        <div className="shadowapi-scrollbar overflow-x-auto border border-border">
          <table
            aria-label="Recent requests sample"
            className="w-full min-w-[720px] border-collapse text-left text-sm"
          >
            <thead>
              <tr className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Endpoint
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Method
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Path
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Status
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Failure
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Duration
                </th>
                <th scope="col" className="px-3 py-3.5 font-medium 2xl:px-4">
                  Timestamp
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleRecords.map((record) => (
                <tr
                  key={record.id}
                  className="transition-colors hover:bg-surface-elevated/60"
                >
                  <td className="px-3 py-3.5 font-medium text-foreground 2xl:px-4">
                    {endpointNames.get(record.endpointId) ??
                      UNKNOWN_ENDPOINT_NAME}
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap 2xl:px-4">
                    <Badge variant="info">{record.httpMethod}</Badge>
                  </td>
                  <td className="px-3 py-3.5 2xl:px-4">
                    <code className="inline-block max-w-[220px] break-all font-mono text-xs text-foreground">
                      {record.path}
                    </code>
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap 2xl:px-4">
                    <Badge variant={statusBadgeVariant(record.statusCode)}>
                      {record.statusCode !== null
                        ? `HTTP ${record.statusCode}`
                        : "No response"}
                    </Badge>
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap 2xl:px-4">
                    {record.failureType ? (
                      <Badge variant="warning">
                        {formatFailureType(record.failureType)}
                      </Badge>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">
                        —
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap font-mono text-xs text-foreground 2xl:px-4">
                    {record.durationMs} ms
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap font-mono text-xs text-muted-foreground 2xl:px-4">
                    {formatEndpointTimestamp(record.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
