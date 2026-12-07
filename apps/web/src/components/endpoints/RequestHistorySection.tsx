"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  api,
  isApiError,
  type HistoryPagination,
  type RequestHistoryRecord,
  type ScenarioFailureType,
} from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { formatEndpointTimestamp } from "./EndpointMetadataCard";

export const HISTORY_PAGE_SIZE = 20;

export interface RequestHistorySectionProps {
  projectId: string | null;
  endpointId: string | null;
}

interface HistoryListState {
  projectId: string | null;
  endpointId: string | null;
  offset: number;
  items: RequestHistoryRecord[];
  pagination: HistoryPagination | null;
  error: string | null;
  isLoading: boolean;
}

const INITIAL_HISTORY_STATE: HistoryListState = {
  projectId: null,
  endpointId: null,
  offset: 0,
  items: [],
  pagination: null,
  error: null,
  isLoading: false,
};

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

export function RequestHistorySection({
  projectId,
  endpointId,
}: RequestHistorySectionProps) {
  const [historyState, setHistoryState] = useState<HistoryListState>(
    INITIAL_HISTORY_STATE,
  );

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    offset: number;
  }>({ projectId, endpointId, offset: 0 });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      offset:
        activeTargetRef.current.projectId === projectId &&
        activeTargetRef.current.endpointId === endpointId
          ? activeTargetRef.current.offset
          : 0,
    };
  }, [projectId, endpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadHistory = useCallback(
    async (
      targetProjectId: string,
      targetEndpointId: string,
      targetOffset: number,
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      activeTargetRef.current = {
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        offset: targetOffset,
      };

      setHistoryState((prev) => ({
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        offset: targetOffset,
        items:
          prev.projectId === targetProjectId &&
          prev.endpointId === targetEndpointId
            ? prev.items
            : [],
        pagination:
          prev.projectId === targetProjectId &&
          prev.endpointId === targetEndpointId
            ? prev.pagination
            : null,
        error: null,
        isLoading: true,
      }));

      try {
        const response = await api.history.list(
          targetProjectId,
          targetEndpointId,
          { limit: HISTORY_PAGE_SIZE, offset: targetOffset },
          { signal: controller.signal },
        );

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          activeTargetRef.current.offset !== targetOffset
        ) {
          return;
        }

        setHistoryState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          offset: response.pagination.offset,
          items: response.history,
          pagination: response.pagination,
          error: null,
          isLoading: false,
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          activeTargetRef.current.offset !== targetOffset ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        setHistoryState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          offset: targetOffset,
          items: [],
          pagination: null,
          error: isApiError(err)
            ? err.message
            : "Failed to load request history.",
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          abortControllerRef.current === controller &&
          requestGenerationRef.current === generation
        ) {
          abortControllerRef.current = null;
          setHistoryState((prev) =>
            prev.projectId === targetProjectId &&
            prev.endpointId === targetEndpointId &&
            prev.offset === targetOffset &&
            prev.isLoading
              ? { ...prev, isLoading: false }
              : prev,
          );
        }
      }
    },
    [],
  );

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;

    if (!projectId || !endpointId) {
      activeTargetRef.current = {
        projectId: projectId ?? null,
        endpointId: endpointId ?? null,
        offset: 0,
      };
      setHistoryState(INITIAL_HISTORY_STATE);
      return;
    }

    void loadHistory(projectId, endpointId, 0);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [projectId, endpointId, loadHistory]);

  if (!projectId || !endpointId) {
    return null;
  }

  const hasCurrentTargetState =
    historyState.projectId === projectId &&
    historyState.endpointId === endpointId;

  const visibleItems = hasCurrentTargetState ? historyState.items : [];
  const visiblePagination = hasCurrentTargetState
    ? historyState.pagination
    : null;
  const visibleError = hasCurrentTargetState ? historyState.error : null;
  const visibleOffset = hasCurrentTargetState ? historyState.offset : 0;
  const showLoading = !hasCurrentTargetState || historyState.isLoading;

  const currentOffset = visiblePagination?.offset ?? visibleOffset;
  const totalCount = visiblePagination?.total ?? 0;
  const hasPrevious = currentOffset > 0;
  const hasNext = Boolean(visiblePagination?.hasMore);

  return (
    <section
      aria-labelledby="request-history-heading"
      className="space-y-4 border border-border bg-surface p-6 clip-angular"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Observability
          </p>
          <h2
            id="request-history-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            Request History
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Recent mock request metadata recorded for this endpoint.
          </p>
        </div>

        {visiblePagination && (
          <Badge variant="outline" className="self-start shrink-0 sm:self-auto">
            {totalCount} {totalCount === 1 ? "record" : "records"}
          </Badge>
        )}
      </div>

      {showLoading ? (
        <div
          role="status"
          className="py-8 text-sm font-medium text-muted-foreground"
        >
          Loading request history...
        </div>
      ) : visibleError ? (
        <div className="space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {visibleError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void loadHistory(projectId, endpointId, visibleOffset)
            }
          >
            Retry
          </Button>
        </div>
      ) : visibleItems.length === 0 ? (
        currentOffset > 0 ? (
          <div className="space-y-4 border border-border bg-surface-elevated p-6 text-center">
            <div>
              <h3 className="font-display text-base font-semibold text-foreground">
                No request history on this page
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                No records were returned for this page. Return to the previous
                page or the first page to view remaining history.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="h-9 sm:h-8"
                disabled={showLoading}
                onClick={() =>
                  void loadHistory(
                    projectId,
                    endpointId,
                    Math.max(0, currentOffset - HISTORY_PAGE_SIZE),
                  )
                }
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 sm:h-8"
                disabled={showLoading}
                onClick={() => void loadHistory(projectId, endpointId, 0)}
              >
                First Page
              </Button>
            </div>
          </div>
        ) : (
          <div className="border border-border bg-surface-elevated p-6 text-center">
            <h3 className="font-display text-base font-semibold text-foreground">
              No request history yet
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Requests sent to this mock endpoint will appear here.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="shadowapi-scrollbar overflow-x-auto border border-border">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="whitespace-nowrap px-2.5 py-3 font-medium sm:px-4">
                    Method
                  </th>
                  <th className="px-2.5 py-3 font-medium sm:px-4">Path</th>
                  <th className="whitespace-nowrap px-2.5 py-3 font-medium sm:px-4">
                    Status
                  </th>
                  <th className="hidden whitespace-nowrap px-3 py-3 font-medium xl:table-cell xl:px-4">
                    Match
                  </th>
                  <th className="hidden whitespace-nowrap px-3 py-3 font-medium xl:table-cell xl:px-4">
                    Failure
                  </th>
                  <th className="hidden whitespace-nowrap px-3 py-3 font-medium md:table-cell md:px-4">
                    Duration
                  </th>
                  <th className="hidden whitespace-nowrap px-3 py-3 font-medium xl:table-cell xl:px-4">
                    Delay
                  </th>
                  <th className="hidden whitespace-nowrap px-3 py-3 font-medium sm:table-cell sm:px-4">
                    Timestamp
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {visibleItems.map((record) => (
                  <tr
                    key={record.id}
                    className="transition-colors hover:bg-surface-elevated/60"
                  >
                    <td className="px-2.5 py-3 whitespace-nowrap sm:px-4">
                      <Badge variant="info">{record.httpMethod}</Badge>
                    </td>
                    <td className="px-2.5 py-3 sm:px-4">
                      <code className="inline-block max-w-[115px] break-all font-mono text-xs text-foreground sm:max-w-[170px] xl:max-w-[260px]">
                        {record.path}
                      </code>
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap sm:px-4">
                      <Badge variant={statusBadgeVariant(record.statusCode)}>
                        {record.statusCode !== null
                          ? `HTTP ${record.statusCode}`
                          : "No response"}
                      </Badge>
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap xl:table-cell xl:px-4">
                      <Badge variant={record.matched ? "success" : "outline"}>
                        {record.matched ? "Matched" : "Unmatched"}
                      </Badge>
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap xl:table-cell xl:px-4">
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
                    <td className="hidden px-3 py-3 whitespace-nowrap font-mono text-xs text-foreground md:table-cell md:px-4">
                      {record.durationMs} ms
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap font-mono text-xs text-muted-foreground xl:table-cell xl:px-4">
                      {record.delayMs} ms
                    </td>
                    <td className="hidden px-3 py-3 whitespace-nowrap font-mono text-xs text-muted-foreground sm:table-cell sm:px-4">
                      {formatEndpointTimestamp(record.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-xs text-muted-foreground">
              Showing {currentOffset + 1}–{currentOffset + visibleItems.length}{" "}
              of {totalCount}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="h-9 sm:h-8"
                disabled={!hasPrevious || showLoading}
                onClick={() =>
                  void loadHistory(
                    projectId,
                    endpointId,
                    Math.max(0, currentOffset - HISTORY_PAGE_SIZE),
                  )
                }
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 sm:h-8"
                disabled={!hasNext || showLoading}
                onClick={() =>
                  void loadHistory(
                    projectId,
                    endpointId,
                    currentOffset + HISTORY_PAGE_SIZE,
                  )
                }
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
