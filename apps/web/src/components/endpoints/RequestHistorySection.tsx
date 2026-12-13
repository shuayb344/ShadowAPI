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
  type ListHistoryParams,
  type RequestHistoryRecord,
  type RouteMethod,
  type ScenarioFailureType,
} from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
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

  return (
    <section
      aria-labelledby="request-history-heading"
      className="space-y-4 border border-border bg-surface p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2
            id="request-history-heading"
            className="type-section-title text-foreground"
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

      <div className="-mx-5 border-y border-border px-5 py-3">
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
          <Button type="submit" variant="secondary" size="sm" className="h-9 whitespace-nowrap px-3 text-xs">
            Apply Filters
          </Button>
          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 whitespace-nowrap px-3 text-xs"
              onClick={handleClearFilters}
            >
              Clear Filters
            </Button>
          )}
        </div>
      </form>
      </div>

      {showLoading ? (
        <div
          role="status"
          className="py-8 text-sm font-medium text-muted-foreground"
        >
          Loading request history...
        </div>
      ) : visibleError ? (
        <div className="space-y-4 border border-error-border bg-error-bg p-4">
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
            <h3 className="type-card-title text-foreground">
              No request history yet
            </h3>
            <p className="type-supporting mt-1">
              Requests sent to this mock endpoint will appear here.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="shadowapi-scrollbar overflow-x-auto border border-border">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-elevated text-left">
                  <th className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">
                    Method
                  </th>
                  <th className="type-technical-label px-3 py-3 font-semibold">Path</th>
                  <th className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">
                    Status
                  </th>
                  <th className="type-technical-label hidden whitespace-nowrap px-3 py-3 font-semibold xl:table-cell">
                    Match
                  </th>
                  <th className="type-technical-label hidden whitespace-nowrap px-3 py-3 font-semibold xl:table-cell">
                    Failure
                  </th>
                  <th className="type-technical-label hidden whitespace-nowrap px-3 py-3 font-semibold md:table-cell">
                    Duration
                  </th>
                  <th className="type-technical-label hidden whitespace-nowrap px-3 py-3 font-semibold xl:table-cell">
                    Delay
                  </th>
                  <th className="type-technical-label hidden whitespace-nowrap px-3 py-3 font-semibold sm:table-cell">
                    Timestamp
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {visibleItems.map((record) => (
                  <tr
                    key={record.id}
                    className="transition-colors hover:bg-surface-hover"
                  >
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <Badge variant="info">{record.httpMethod}</Badge>
                    </td>
                    <td className="px-3 py-3.5">
                      <code className="type-code inline-block max-w-[115px] break-all text-foreground sm:max-w-[170px] xl:max-w-[260px]">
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
                    <td className="hidden px-3 py-3.5 whitespace-nowrap xl:table-cell">
                      <Badge variant={record.matched ? "success" : "outline"}>
                        {record.matched ? "Matched" : "Unmatched"}
                      </Badge>
                    </td>
                    <td className="hidden px-3 py-3.5 whitespace-nowrap xl:table-cell">
                      {record.failureType ? (
                        <Badge variant="warning">
                          {formatFailureType(record.failureType)}
                        </Badge>
                      ) : (
                        <span className="type-code text-muted-foreground">
                          —
                        </span>
                      )}
                    </td>
                    <td className="type-code hidden px-3 py-3.5 whitespace-nowrap text-foreground md:table-cell">
                      {record.durationMs} ms
                    </td>
                    <td className="type-code hidden px-3 py-3.5 whitespace-nowrap text-muted-foreground xl:table-cell">
                      {record.delayMs} ms
                    </td>
                    <td className="type-code hidden px-3 py-3.5 whitespace-nowrap text-muted-foreground sm:table-cell">
                      {formatEndpointTimestamp(record.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="type-code text-muted-foreground">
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
