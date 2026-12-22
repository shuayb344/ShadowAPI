"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Pencil,
  Power,
  Search,
  Server,
  Terminal,
  Trash2,
  X,
} from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button, buttonClassName } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";

export type EndpointStatusFilter = "all" | "enabled" | "disabled";

export interface EndpointRegistryTableProps {
  projectId: string | null;
  endpoints: Endpoint[];
  totalCount: number;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  statusFilter: EndpointStatusFilter;
  onStatusFilterChange: (filter: EndpointStatusFilter) => void;
  onClearFilters: () => void;
  togglingEndpointIds: ReadonlySet<string>;
  mutationError: string | null;
  onDismissMutationError: () => void;
  onToggleEnabled: (endpoint: Endpoint) => void;
  onRename: (endpoint: Endpoint) => void;
  onDelete: (endpoint: Endpoint) => void;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatEndpointCreatedDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return DATE_FORMATTER.format(parsed);
}

interface CopyFeedbackState {
  publicId: string;
  status: "copied" | "failed";
}

/**
 * Unified Endpoint Workbench combining search/status filtering with
 * structured endpoint rows (identity, surface-inset Public ID copy well,
 * deep links, inline enable/disable, rename/delete, and Request Tester CTA).
 */
export function EndpointRegistryTable({
  projectId,
  endpoints,
  totalCount,
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  onClearFilters,
  togglingEndpointIds,
  mutationError,
  onDismissMutationError,
  onToggleEnabled,
  onRename,
  onDelete,
}: EndpointRegistryTableProps) {
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState | null>(
    null,
  );
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(projectId);
  const copyRequestIdRef = useRef(0);

  useLayoutEffect(() => {
    activeProjectIdRef.current = projectId;
  }, [projectId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      copyRequestIdRef.current += 1;
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    copyRequestIdRef.current += 1;
    setCopyFeedback(null);
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, [projectId]);

  async function handleCopyPublicId(publicId: string) {
    const targetProjectId = projectId;
    const requestId = ++copyRequestIdRef.current;

    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(publicId);

      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      setCopyFeedback({ publicId, status: "copied" });
    } catch {
      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      setCopyFeedback({ publicId, status: "failed" });
    }

    resetTimerRef.current = setTimeout(() => {
      if (
        isMountedRef.current &&
        copyRequestIdRef.current === requestId &&
        activeProjectIdRef.current === targetProjectId
      ) {
        setCopyFeedback(null);
      }
      resetTimerRef.current = null;
    }, 2000);
  }

  const hasActiveFilter =
    searchQuery.trim().length > 0 || statusFilter !== "all";

  return (
    <section
      aria-label="Endpoint workbench"
      className="min-w-0 border border-border bg-surface"
    >
      <div
        role="region"
        aria-label="Filter endpoints"
        className="border-b border-border p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 min-[560px]:flex-row min-[560px]:items-end">
          <div className="min-w-0 flex-1">
            <Input
              label="Search endpoints"
              name="endpointSearch"
              placeholder="Search by name or public ID..."
              leadingIcon={<Search className="h-4 w-4" />}
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
            />
          </div>

          <div className="w-full min-[560px]:w-44">
            <Select
              label="Status"
              name="endpointStatusFilter"
              value={statusFilter}
              onChange={(event) =>
                onStatusFilterChange(event.target.value as EndpointStatusFilter)
              }
            >
              <option value="all">All</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </Select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="type-technical-label tabular-nums text-muted-foreground">
            Showing {NUMBER_FORMATTER.format(endpoints.length)} of{" "}
            {NUMBER_FORMATTER.format(totalCount)}
          </p>

          {hasActiveFilter && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 px-2.5 text-xs md:h-8"
              leadingIcon={<X aria-hidden="true" className="h-3.5 w-3.5" />}
              onClick={onClearFilters}
            >
              Clear Filters
            </Button>
          )}
        </div>
      </div>

      {mutationError && (
        <div className="border-b border-border p-4 sm:px-5">
          <Alert
            variant="error"
            className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs"
          >
            <span>{mutationError}</span>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={onDismissMutationError}
            >
              Dismiss
            </Button>
          </Alert>
        </div>
      )}

      {endpoints.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <h3 className="type-card-title text-foreground">
            No matching endpoints
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            No endpoints match your current search or status filter.
          </p>
          <div className="mt-4">
            <Button
              variant="secondary"
              size="sm"
              className="h-9 sm:h-8"
              onClick={onClearFilters}
            >
              Clear Filters
            </Button>
          </div>
        </div>
      ) : (
        <table
          aria-label="Endpoints"
          className="block w-full border-collapse text-left text-sm"
        >
          <tbody className="block divide-y divide-border">
            {endpoints.map((endpoint) => {
              const isCopied =
                copyFeedback?.publicId === endpoint.publicId &&
                copyFeedback.status === "copied";
              const isCopyFailed =
                copyFeedback?.publicId === endpoint.publicId &&
                copyFeedback.status === "failed";
              const isToggling = togglingEndpointIds.has(endpoint.id);

              return (
                <tr
                  key={endpoint.id}
                  className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-surface-hover min-[560px]:grid min-[560px]:grid-cols-[minmax(0,1fr)_auto] min-[560px]:items-center min-[560px]:gap-x-4 min-[560px]:gap-y-2 min-[560px]:px-5 min-[560px]:py-3.5 xl:grid-cols-[minmax(0,1fr)_auto_auto] xl:gap-4 xl:py-4"
                >
                  {/* Band 1: Endpoint identity & status */}
                  <td className="block min-w-0 p-0">
                    <div className="flex min-w-0 items-start gap-3 xl:items-center">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center border border-border xl:mt-0 ${
                          endpoint.isEnabled
                            ? "bg-surface-elevated text-primary"
                            : "bg-surface-inset text-muted-foreground opacity-70"
                        }`}
                      >
                        <Server className="h-4 w-4" />
                      </span>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <Link
                            href={`/endpoints/${endpoint.id}`}
                            className={`inline-flex min-h-9 min-w-0 max-w-full items-center font-medium underline-offset-4 transition-colors hover:text-accent hover:underline xl:min-h-0 ${
                              endpoint.isEnabled
                                ? "text-foreground"
                                : "text-muted-foreground"
                            }`}
                          >
                            <span className="truncate">{endpoint.name}</span>
                          </Link>
                          <Badge
                            variant={endpoint.isEnabled ? "success" : "outline"}
                            className="shrink-0"
                          >
                            {endpoint.isEnabled ? "Enabled" : "Disabled"}
                          </Badge>
                        </div>
                        <p className="type-code whitespace-nowrap text-muted-foreground">
                          Created {formatEndpointCreatedDate(endpoint.createdAt)}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Band 2: Public ID & copy */}
                  <td className="block min-w-0 shrink-0 p-0 min-[560px]:justify-self-end">
                    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 min-[560px]:inline-flex min-[560px]:w-auto min-[560px]:max-w-full">
                      <div className="flex w-full min-w-0 items-center border border-border bg-surface-inset pl-2.5 pr-0.5 text-foreground min-[560px]:inline-flex min-[560px]:w-auto min-[560px]:max-w-full">
                        <code
                          title={endpoint.publicId}
                          className="type-code min-w-0 flex-1 truncate min-[560px]:flex-none min-[560px]:max-w-[240px] xl:max-w-[280px]"
                        >
                          {endpoint.publicId}
                        </code>
                        <button
                          type="button"
                          aria-label={`Copy ${endpoint.publicId}`}
                          onClick={() =>
                            void handleCopyPublicId(endpoint.publicId)
                          }
                          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-surface-hover hover:text-accent"
                        >
                          {isCopied ? (
                            <Check
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0 text-success"
                            />
                          ) : (
                            <Copy
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0"
                            />
                          )}
                        </button>
                      </div>
                      {isCopied && (
                        <span
                          role="status"
                          className="text-xs font-medium text-success"
                        >
                          Copied
                        </span>
                      )}
                      {isCopyFailed && (
                        <span
                          role="status"
                          className="text-xs font-medium text-error"
                        >
                          Copy failed
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Band 3: Routes, History, management actions, and Test CTA */}
                  <td className="block shrink-0 p-0 min-[560px]:col-span-2 xl:col-span-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 xl:justify-end">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:gap-2.5">
                        <Link
                          href={`/endpoints/${endpoint.id}#endpoint-routes-heading`}
                          className="inline-flex min-h-9 items-center underline-offset-4 transition-colors hover:text-accent hover:underline xl:min-h-0"
                        >
                          Routes
                        </Link>
                        <span aria-hidden="true" className="text-border-strong">
                          /
                        </span>
                        <Link
                          href={`/endpoints/${endpoint.id}#request-history-heading`}
                          className="inline-flex min-h-9 items-center underline-offset-4 transition-colors hover:text-accent hover:underline xl:min-h-0"
                        >
                          History
                        </Link>
                      </div>

                      <div className="flex items-center gap-2 sm:gap-2.5">
                        <ActionRail emphasis>
                          <IconButton
                            tone={endpoint.isEnabled ? "warning" : "success"}
                            disabled={isToggling}
                            aria-busy={isToggling || undefined}
                            aria-label={
                              endpoint.isEnabled
                                ? `Disable ${endpoint.name}`
                                : `Enable ${endpoint.name}`
                            }
                            title={
                              endpoint.isEnabled
                                ? `Disable ${endpoint.name}`
                                : `Enable ${endpoint.name}`
                            }
                            className="h-9 w-9 xl:h-8 xl:w-8"
                            onClick={() => onToggleEnabled(endpoint)}
                          >
                            <Power
                              aria-hidden="true"
                              className="h-[15px] w-[15px]"
                            />
                          </IconButton>
                          <ActionRailDivider />
                          <IconButton
                            tone="rail"
                            aria-label={`Rename ${endpoint.name}`}
                            title={`Rename ${endpoint.name}`}
                            className="h-9 w-9 xl:h-8 xl:w-8"
                            onClick={() => onRename(endpoint)}
                          >
                            <Pencil
                              aria-hidden="true"
                              className="h-[15px] w-[15px]"
                            />
                          </IconButton>
                          <ActionRailDivider />
                          <IconButton
                            tone="destructive-hover"
                            aria-label={`Delete ${endpoint.name}`}
                            title={`Delete ${endpoint.name}`}
                            className="h-9 w-9 xl:h-8 xl:w-8"
                            onClick={() => onDelete(endpoint)}
                          >
                            <Trash2
                              aria-hidden="true"
                              className="h-[15px] w-[15px]"
                            />
                          </IconButton>
                        </ActionRail>

                        <Link
                          href={`/tester?endpointId=${endpoint.id}`}
                          className={buttonClassName({
                            variant: "primary",
                            size: "sm",
                            className: "h-9 px-2.5 sm:px-3.5 xl:h-8",
                          })}
                        >
                          <Terminal
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          <span>Test</span>
                        </Link>
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
