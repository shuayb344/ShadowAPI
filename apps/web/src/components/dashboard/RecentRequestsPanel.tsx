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
            className="text-xs font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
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
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading recent requests...
        </div>
      ) : error ? (
        <div className="mt-4 space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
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
        <div className="py-6 text-center">
          <h3 className="type-card-title text-foreground">
            No recent requests yet
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Requests sent to this project&apos;s mock endpoints will appear
            here.
          </p>
          <div className="mt-4">
            <Link
              href="/tester"
              className="inline-flex h-8 items-center justify-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover"
            >
              Test Request
            </Link>
          </div>
        </div>
      ) : (
        <div className="shadowapi-scrollbar mt-4 w-full overflow-x-auto">
          <table
            aria-label="Recent requests sample"
            className="w-full min-w-[720px] border-collapse text-left text-sm"
          >
            <thead>
              <tr className="border-b border-border bg-surface-elevated text-left">
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Endpoint
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Method
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Path
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Status
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Failure
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Duration
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Timestamp
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visibleRecords.map((record) => (
                <tr
                  key={record.id}
                  className="transition-colors hover:bg-surface-hover"
                >
                  <td className="px-3 py-3.5 font-medium text-foreground">
                    {endpointNames.get(record.endpointId) ??
                      UNKNOWN_ENDPOINT_NAME}
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap">
                    <Badge variant="info">{record.httpMethod}</Badge>
                  </td>
                  <td className="px-3 py-3.5">
                    <code className="type-code inline-block max-w-[220px] break-all text-foreground">
                      {record.path}
                    </code>
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap">
                    <Badge variant={statusBadgeVariant(record.statusCode)}>
                      {record.statusCode !== null
                        ? `HTTP ${record.statusCode}`
                        : "No response"}
                    </Badge>
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap">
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
                  <td className="type-code px-3 py-3.5 text-foreground whitespace-nowrap">
                    {record.durationMs} ms
                  </td>
                  <td className="type-code px-3 py-3.5 text-muted-foreground whitespace-nowrap">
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
