"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  History,
  Pencil,
  Power,
  Route,
  Search,
  Server,
  Terminal,
  Trash2,
  X,
} from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button, buttonClassName } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { Input } from "../ui/Input";
import { OverflowMenu } from "../ui/OverflowMenu";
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
 * primary Request Tester CTA, and a single OverflowMenu for management).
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
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 px-4 py-2.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-x-4 md:gap-y-2 md:px-5 md:py-3.5 xl:grid-cols-[minmax(0,1fr)_auto_auto] xl:gap-4 xl:py-4"
                >
                  {/* Band 1: Endpoint identity & status */}
                  <td className="col-start-1 row-start-1 block min-w-0 p-0 md:col-auto md:row-auto">
                    <div className="flex min-w-0 items-start gap-3 xl:items-center">
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 hidden h-8 w-8 shrink-0 items-center justify-center border border-border md:inline-flex xl:mt-0 ${
                          endpoint.isEnabled
                            ? "bg-surface-elevated text-primary"
                            : "bg-surface-inset text-muted-foreground opacity-70"
                        }`}
                      >
                        <Server className="h-4 w-4" />
                      </span>

                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 md:block md:space-y-0.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:flex-nowrap">
                          <Link
                            href={`/endpoints/${endpoint.id}`}
                            className={`inline-flex min-h-10 min-w-0 max-w-full items-center font-medium underline-offset-4 transition-colors hover:text-accent hover:underline md:min-h-0 ${
                              endpoint.isEnabled
                                ? "text-foreground"
                                : "text-muted-foreground"
                            }`}
                          >
                            <span className="min-w-0 [overflow-wrap:anywhere] md:truncate">
                              {endpoint.name}
                            </span>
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
                  <td className="col-start-1 row-start-2 block min-w-0 self-center p-0 md:col-auto md:row-auto md:shrink-0 md:justify-self-end">
                    <div className="flex min-w-0 items-center gap-1.5 md:inline-flex md:w-auto md:max-w-full md:flex-wrap md:gap-2">
                      <div className="flex min-w-0 items-center gap-1 text-muted-foreground md:inline-flex md:w-auto md:max-w-full md:gap-0 md:border md:border-border md:bg-surface-inset md:pl-2.5 md:pr-0.5 md:text-foreground">
                        <code
                          title={endpoint.publicId}
                          className="type-code min-w-0 truncate md:flex-none md:max-w-[240px] xl:max-w-[280px]"
                        >
                          {endpoint.publicId}
                        </code>
                        <IconButton
                          tone="neutral"
                          aria-label={`Copy ${endpoint.publicId}`}
                          title={`Copy ${endpoint.publicId}`}
                          onClick={() =>
                            void handleCopyPublicId(endpoint.publicId)
                          }
                          className="h-10 w-10 shrink-0 hover:text-accent md:h-9 md:w-9 lg:h-8 lg:w-8"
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
                        </IconButton>
                      </div>
                      {isCopied && (
                        <span
                          role="status"
                          className="shrink-0 text-xs font-medium text-success"
                        >
                          Copied
                        </span>
                      )}
                      {isCopyFailed && (
                        <span
                          role="status"
                          className="shrink-0 text-xs font-medium text-error"
                        >
                          Copy failed
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Band 3: Primary Test CTA and OverflowMenu */}
                  <td className="contents p-0 md:col-span-2 md:block md:shrink-0 xl:col-span-1">
                    <div className="contents md:flex md:items-center md:justify-end md:gap-2 sm:gap-2.5">
                      <Link
                        href={`/tester?endpointId=${endpoint.id}`}
                        className={buttonClassName({
                          variant: "primary",
                          size: "sm",
                          className:
                            "col-start-2 row-start-2 justify-self-end self-center h-10 px-3.5 md:col-auto md:row-auto md:h-9 xl:h-8",
                        })}
                      >
                        <Terminal
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>Test</span>
                      </Link>

                      <OverflowMenu
                        triggerLabel={`More actions for ${endpoint.name}`}
                        triggerClassName="col-start-2 row-start-1 justify-self-end md:col-auto md:row-auto"
                        items={[
                          {
                            id: "routes",
                            label: "Routes",
                            icon: <Route className="h-3.5 w-3.5 text-muted-foreground" />,
                            href: `/endpoints/${endpoint.id}#endpoint-routes-heading`,
                          },
                          {
                            id: "history",
                            label: "History",
                            icon: <History className="h-3.5 w-3.5 text-muted-foreground" />,
                            href: `/endpoints/${endpoint.id}#request-history-heading`,
                          },
                          {
                            id: "toggle",
                            label: endpoint.isEnabled ? "Disable" : "Enable",
                            icon: <Power className="h-3.5 w-3.5 text-muted-foreground" />,
                            disabled: isToggling,
                            separatorBefore: true,
                            onSelect: () => onToggleEnabled(endpoint),
                          },
                          {
                            id: "rename",
                            label: "Rename",
                            icon: <Pencil className="h-3.5 w-3.5 text-muted-foreground" />,
                            onSelect: () => onRename(endpoint),
                          },
                          {
                            id: "delete",
                            label: "Delete",
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            tone: "destructive",
                            separatorBefore: true,
                            onSelect: () => onDelete(endpoint),
                          },
                        ]}
                      />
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
