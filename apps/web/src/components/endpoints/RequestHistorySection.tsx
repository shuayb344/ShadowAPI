"use client";

import {
  Fragment,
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
  type ListHistoryParams,
  type RequestHistoryRecord,
  type RouteMethod,
  type ScenarioFailureType,
} from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Skeleton } from "../ui/Skeleton";
import { Tracker, type TrackerItem, type TrackerStatus } from "../ui/Tracker";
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

const HISTORY_METHODS: RouteMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

const HISTORY_FAILURE_TYPES: ScenarioFailureType[] = [
  "http_error",
  "timeout",
  "connection_reset",
];

interface HistoryFilters {
  httpMethod: RouteMethod | "";
  failureType: ScenarioFailureType | "";
  statusCodeInput: string;
}

const INITIAL_HISTORY_FILTERS: HistoryFilters = {
  httpMethod: "",
  failureType: "",
  statusCodeInput: "",
};

function buildHistoryParams(
  offset: number,
  filters: HistoryFilters,
): ListHistoryParams {
  const params: ListHistoryParams = { limit: HISTORY_PAGE_SIZE, offset };
  const trimmedStatus = filters.statusCodeInput.trim();
  const statusCode =
    trimmedStatus === "" ? undefined : Number.parseInt(trimmedStatus, 10);

  if (filters.httpMethod !== "") {
    params.httpMethod = filters.httpMethod;
  }
  if (filters.failureType !== "") {
    params.failureType = filters.failureType;
  }
  if (
    statusCode !== undefined &&
    Number.isInteger(statusCode) &&
    statusCode >= 100 &&
    statusCode <= 599
  ) {
    params.statusCode = statusCode;
  }

  return params;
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

function formatDelaySummary(delayMs: number): string {
  return delayMs > 0 ? `+${delayMs} ms delay` : "0 ms delay";
}

function trackerStatusForRecord(statusCode: number | null): TrackerStatus {
  if (statusCode === null || statusCode >= 500) {
    return "error";
  }
  if (statusCode >= 400) {
    return "warning";
  }
  return "success";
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

function renderWrappablePath(requestPath: string) {
  const segments = requestPath.split("/");
  return segments.map((segment, index) => (
    <Fragment key={`${index}-${segment}`}>
      {index > 0 && (
        <>
          /<wbr />
        </>
      )}
      {segment}
    </Fragment>
  ));
}

export function RequestHistorySection({
  projectId,
  endpointId,
}: RequestHistorySectionProps) {
  const [historyState, setHistoryState] = useState<HistoryListState>(
    INITIAL_HISTORY_STATE,
  );
  const [filters, setFilters] = useState<HistoryFilters>(
    INITIAL_HISTORY_FILTERS,
  );
  const [statusCodeError, setStatusCodeError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    offset: number;
    filtersKey: string;
  }>({
    projectId,
    endpointId,
    offset: 0,
    filtersKey: "",
  });
  const filtersRef = useRef<HistoryFilters>(filters);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    const filterKey = JSON.stringify(filters);
    const isSameTarget =
      activeTargetRef.current.projectId === projectId &&
      activeTargetRef.current.endpointId === endpointId;
    const areSameFilters = activeTargetRef.current.filtersKey === filterKey;

    activeTargetRef.current = {
      projectId,
      endpointId,
      offset: isSameTarget && areSameFilters ? activeTargetRef.current.offset : 0,
      filtersKey: filterKey,
    };
    filtersRef.current = filters;
  }, [projectId, endpointId, filters]);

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
      targetFilters?: HistoryFilters,
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      const effectiveFilters = targetFilters ?? filtersRef.current;
      activeTargetRef.current = {
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        offset: targetOffset,
        filtersKey: JSON.stringify(effectiveFilters),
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
          buildHistoryParams(targetOffset, effectiveFilters),
          { signal: controller.signal },
        );

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          activeTargetRef.current.offset !== targetOffset ||
          activeTargetRef.current.filtersKey !==
            JSON.stringify(effectiveFilters)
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
          activeTargetRef.current.filtersKey !==
            JSON.stringify(effectiveFilters) ||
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
        filtersKey: JSON.stringify(INITIAL_HISTORY_FILTERS),
      };
      setHistoryState(INITIAL_HISTORY_STATE);
      return;
    }

    setFilters(INITIAL_HISTORY_FILTERS);
    setStatusCodeError(null);
    filtersRef.current = INITIAL_HISTORY_FILTERS;
    void loadHistory(projectId, endpointId, 0, INITIAL_HISTORY_FILTERS);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [projectId, endpointId, loadHistory]);

  function handleApplyFilters() {
    if (!projectId || !endpointId) {
      return;
    }

    const trimmed = filters.statusCodeInput.trim();
    if (trimmed !== "") {
      const parsed = Number(trimmed);
      if (
        !Number.isInteger(parsed) ||
        parsed < 100 ||
        parsed > 599
      ) {
        setStatusCodeError("Enter a status code between 100 and 599.");
        return;
      }
    }

    setStatusCodeError(null);
    void loadHistory(projectId, endpointId, 0, filters);
  }

  function handleClearFilters() {
    if (!projectId || !endpointId) {
      return;
    }

    setFilters(INITIAL_HISTORY_FILTERS);
    setStatusCodeError(null);
    filtersRef.current = INITIAL_HISTORY_FILTERS;
    void loadHistory(projectId, endpointId, 0, INITIAL_HISTORY_FILTERS);
  }

  const hasActiveFilters =
    filters.httpMethod !== "" ||
    filters.failureType !== "" ||
    filters.statusCodeInput.trim() !== "";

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

  const trackerItems: TrackerItem[] = visibleItems.map((record) => {
    const statusLabel =
      record.statusCode !== null ? `HTTP ${record.statusCode}` : "No response";
    const timingLabel =
      record.delayMs > 0
        ? `${record.durationMs} ms (${formatDelaySummary(record.delayMs)})`
        : `${record.durationMs} ms`;
    return {
      key: record.id,
      status: trackerStatusForRecord(record.statusCode),
      label: `${record.httpMethod} ${record.path} · ${statusLabel}`,
      detail: record.scenarioName
        ? `${timingLabel} · ${record.scenarioName}`
        : timingLabel,
    };
  });

  return (
    <section
      aria-labelledby="request-history-heading"
      className="min-w-0 border border-border bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <h2
            id="request-history-heading"
            className="type-section-title scroll-mt-20 text-foreground"
          >
            Request History
          </h2>
          <p className="type-supporting mt-1">
            Recent mock request metadata recorded for this endpoint.
          </p>
        </div>

        {visiblePagination && (
          <Badge variant="outline" className="self-start shrink-0 sm:self-auto">
            {totalCount} {totalCount === 1 ? "record" : "records"}
          </Badge>
        )}
      </div>

      <div className="border-b border-border p-4 sm:px-5">
        <form
          aria-label="Filter request history"
          className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            handleApplyFilters();
          }}
        >
          <div className="w-full sm:w-36">
            <Select
              label="Method"
              name="historyMethodFilter"
              value={filters.httpMethod}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  httpMethod: event.target.value as RouteMethod | "",
                }))
              }
            >
              <option value="">All methods</option>
              {HISTORY_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-full sm:w-28">
            <Input
              label="Status code"
              name="historyStatusFilter"
              inputMode="numeric"
              placeholder="e.g. 200"
              value={filters.statusCodeInput}
              error={statusCodeError ?? undefined}
              onChange={(event) => {
                setStatusCodeError(null);
                setFilters((prev) => ({
                  ...prev,
                  statusCodeInput: event.target.value,
                }));
              }}
            />
          </div>

          <div className="w-full sm:w-40">
            <Select
              label="Failure"
              name="historyFailureFilter"
              value={filters.failureType}
              onChange={(event) =>
                setFilters((prev) => ({
                  ...prev,
                  failureType: event.target.value as ScenarioFailureType | "",
                }))
              }
            >
              <option value="">All outcomes</option>
              {HISTORY_FAILURE_TYPES.map((failureType) => (
                <option key={failureType} value={failureType}>
                  {formatFailureType(failureType)}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="h-9 whitespace-nowrap px-3 text-xs lg:h-8"
            >
              Apply Filters
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 whitespace-nowrap px-3 text-xs lg:h-8"
                onClick={handleClearFilters}
              >
                Clear Filters
              </Button>
            )}
          </div>
        </form>
      </div>

      {showLoading ? (
        <div role="status" className="divide-y divide-border">
          <span className="sr-only">Loading request history...</span>
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
              <div className="flex items-center gap-3">
                <Skeleton className="h-5 w-14" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
      ) : visibleError ? (
        <div className="space-y-4 p-4 sm:p-5">
          <Alert variant="error" description={visibleError} />
          <Button
            variant="secondary"
            size="sm"
            className="h-9 lg:h-8"
            onClick={() =>
              void loadHistory(projectId, endpointId, visibleOffset)
            }
          >
            Retry
          </Button>
        </div>
      ) : visibleItems.length === 0 ? (
        currentOffset > 0 ? (
          <div className="space-y-4 px-5 py-10 text-center">
            <div>
              <h3 className="type-card-title text-foreground">
                No request history on this page
              </h3>
              <p className="type-supporting mt-1">
                No records were returned for this page. Return to the previous
                page or the first page to view remaining history.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="h-9 lg:h-8"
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
                className="h-9 lg:h-8"
                disabled={showLoading}
                onClick={() => void loadHistory(projectId, endpointId, 0)}
              >
                First Page
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-5 py-10 text-center">
            <h3 className="type-card-title text-foreground">
              No request history yet
            </h3>
            <p className="type-supporting mt-1">
              Requests sent to this mock endpoint will appear here.
            </p>
          </div>
        )
      ) : (
        <>
          <div className="border-b border-border px-4 py-3 sm:px-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="type-technical-label text-muted-foreground">
                Current page outcome distribution
              </span>
              <span className="type-code text-muted-foreground">
                {visibleItems.length}{" "}
                {visibleItems.length === 1 ? "record" : "records"} on this page
              </span>
            </div>
            <Tracker
              data={trackerItems}
              aria-label="Current page request outcomes"
            />
          </div>

          <table
            role="table"
            aria-label="Request history"
            className="block w-full border-collapse text-left text-sm lg:table"
          >
            <thead
              role="rowgroup"
              className="hidden lg:table-header-group"
            >
              <tr
                role="row"
                className="border-b border-border bg-surface-elevated text-left"
              >
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold lg:px-2 xl:px-3"
                >
                  Request
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold whitespace-nowrap lg:px-2 xl:px-3"
                >
                  Status
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold whitespace-nowrap lg:px-2 xl:px-3"
                >
                  Execution
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold whitespace-nowrap lg:px-2 xl:px-3"
                >
                  Failure
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold whitespace-nowrap lg:px-2 xl:px-3"
                >
                  Timing
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  className="type-technical-label py-3 font-semibold whitespace-nowrap lg:px-2 xl:px-3"
                >
                  Timestamp
                </th>
              </tr>
            </thead>
            <tbody
              role="rowgroup"
              className="block divide-y divide-border lg:table-row-group"
            >
              {visibleItems.map((record) => (
                <tr
                  key={record.id}
                  role="row"
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3.5 transition-colors hover:bg-surface-hover sm:px-5 lg:table-row lg:px-0 lg:py-0"
                >
                  <td
                    role="cell"
                    className="col-start-1 row-start-1 block min-w-0 p-0 lg:table-cell lg:px-2 lg:py-3.5 xl:px-3"
                  >
                    <div className="flex min-w-0 items-start gap-2.5 lg:items-center lg:gap-2">
                      <span className="type-code shrink-0 font-semibold text-foreground">
                        {record.httpMethod}
                      </span>
                      <code
                        title={record.path}
                        className="type-code min-w-0 flex-1 whitespace-normal break-words text-foreground lg:max-w-[115px] lg:truncate xl:max-w-[190px] 2xl:max-w-[260px]"
                      >
                        {renderWrappablePath(record.path)}
                      </code>
                    </div>
                  </td>

                  <td
                    role="cell"
                    className="col-start-2 row-start-1 block justify-self-end p-0 whitespace-nowrap lg:table-cell lg:px-2 lg:py-3.5 xl:px-3"
                  >
                    <Badge variant={statusBadgeVariant(record.statusCode)}>
                      {record.statusCode !== null
                        ? `HTTP ${record.statusCode}`
                        : "No response"}
                    </Badge>
                  </td>

                  <td
                    role="cell"
                    className="col-span-2 block min-w-0 p-0 lg:table-cell lg:px-2 lg:py-3.5 xl:px-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={record.matched ? "success" : "outline"}
                        className="shrink-0"
                      >
                        {record.matched ? "Matched" : "Unmatched"}
                      </Badge>
                      {record.scenarioName && (
                        <span
                          title={record.scenarioName}
                          className="truncate text-xs text-muted-foreground lg:max-w-[110px]"
                        >
                          {record.scenarioName}
                        </span>
                      )}
                      <span className="lg:hidden">
                        {record.failureType ? (
                          <Badge variant="warning" className="shrink-0">
                            {formatFailureType(record.failureType)}
                          </Badge>
                        ) : (
                          <span className="text-xs whitespace-nowrap text-muted-foreground">
                            Failure: None
                          </span>
                        )}
                      </span>
                    </div>
                  </td>

                  <td
                    role="cell"
                    className="hidden p-0 whitespace-nowrap lg:table-cell lg:px-2 lg:py-3.5 xl:px-3"
                  >
                    {record.failureType ? (
                      <Badge variant="warning">
                        {formatFailureType(record.failureType)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Failure: None
                      </span>
                    )}
                  </td>

                  <td
                    role="cell"
                    className="col-span-2 block p-0 lg:table-cell lg:px-2 lg:py-3.5 xl:px-3"
                  >
                    <div className="type-code flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground lg:block lg:whitespace-nowrap">
                      <div className="flex items-center gap-2 lg:flex-col lg:items-start lg:gap-0.5">
                        <span className="text-foreground">
                          {record.durationMs} ms
                        </span>
                        <span className="text-muted-foreground">
                          ({formatDelaySummary(record.delayMs)})
                        </span>
                      </div>
                      <time
                        dateTime={record.createdAt}
                        className="whitespace-nowrap lg:hidden"
                      >
                        {formatEndpointTimestamp(record.createdAt)}
                      </time>
                    </div>
                  </td>

                  <td
                    role="cell"
                    className="type-code hidden text-muted-foreground lg:table-cell lg:px-2 lg:py-3.5 xl:px-3 xl:whitespace-nowrap"
                  >
                    <time dateTime={record.createdAt}>
                      {formatEndpointTimestamp(record.createdAt)}
                    </time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="type-code text-muted-foreground">
              Showing {currentOffset + 1}–{currentOffset + visibleItems.length}{" "}
              of {totalCount}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="h-9 lg:h-8"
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
                className="h-9 lg:h-8"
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
        </>
      )}
    </section>
  );
}
