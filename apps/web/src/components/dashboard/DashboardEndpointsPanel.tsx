"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, History, Route, Server, SlidersHorizontal, Terminal } from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button, buttonClassName } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { OverflowMenu } from "../ui/OverflowMenu";
import { Skeleton } from "../ui/Skeleton";

export const MAX_DASHBOARD_ENDPOINTS = 6;

export interface DashboardEndpointsPanelProps {
  projectId: string | null;
  projectName: string | null;
  endpoints: Endpoint[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onCreateEndpoint: () => void;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

interface CopyFeedbackState {
  publicId: string;
  status: "copied" | "failed";
}

/**
 * Renders Endpoints on the dashboard overview as a three-zone Endpoint
 * Workbench (identity, Public ID copy-well, and Test/Routes/History actions)
 * while preserving accessible table semantics and all clipboard/navigation guards.
 */
export function DashboardEndpointsPanel({
  projectId,
  projectName,
  endpoints,
  isLoading,
  error,
  onRetry,
  onCreateEndpoint,
}: DashboardEndpointsPanelProps) {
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

  const visibleEndpoints = endpoints.slice(0, MAX_DASHBOARD_ENDPOINTS);
  const hasMoreEndpoints = endpoints.length > MAX_DASHBOARD_ENDPOINTS;
  const primaryEndpoint = visibleEndpoints[0] ?? null;

  return (
    <section
      aria-labelledby="dashboard-endpoints-heading"
      className="flex h-full min-w-0 flex-col border border-border bg-surface p-5 xl:col-span-8"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2
          id="dashboard-endpoints-heading"
          className="type-section-title text-foreground"
        >
          Endpoints
        </h2>

        {!isLoading && !error && (
          <div className="flex items-center gap-3">
            <span className="type-technical-label text-muted-foreground">
              Showing {NUMBER_FORMATTER.format(visibleEndpoints.length)} of{" "}
              {NUMBER_FORMATTER.format(endpoints.length)}
            </span>
            {hasMoreEndpoints && (
              <Link
                href="/endpoints"
                className="text-xs font-medium text-accent underline underline-offset-4 transition-colors hover:text-primary-hover"
              >
                View all
              </Link>
            )}
          </div>
        )}
      </div>

      {isLoading ? (
        <div role="status" className="mt-4 divide-y divide-border border-t border-border">
          <span className="sr-only">Loading endpoints summary...</span>
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="flex flex-col gap-3 px-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-center gap-3">
                <Skeleton rounded="none" className="h-8 w-8 shrink-0" />
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-5 w-16" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="h-7 w-28" />
                <Skeleton className="h-8 w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="mt-4 space-y-3">
          <Alert variant="error">{error}</Alert>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : visibleEndpoints.length === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-12 sm:items-center">
          <div className="space-y-1.5 sm:col-span-8">
            <h3 className="type-card-title text-foreground">
              No endpoints yet
            </h3>
            <p className="type-supporting">
              Create an endpoint in{" "}
              <span className="font-medium text-foreground">
                {projectName ?? "this project"}
              </span>{" "}
              to generate a public routing ID for mock routes, conditional
              scenario matching, and failure simulation.
            </p>
          </div>
          <div className="flex sm:col-span-4 sm:justify-end">
            <Button
              variant="primary"
              size="sm"
              className="h-9 w-full sm:w-auto"
              disabled={!projectId}
              onClick={onCreateEndpoint}
            >
              Create Endpoint
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col">
          <table
            aria-label="Endpoints summary"
            className="block w-full border-collapse text-left text-sm"
          >
            <tbody className="block divide-y divide-border border-t border-border">
              {visibleEndpoints.map((endpoint) => {
                const isCopied =
                  copyFeedback?.publicId === endpoint.publicId &&
                  copyFeedback.status === "copied";
                const isCopyFailed =
                  copyFeedback?.publicId === endpoint.publicId &&
                  copyFeedback.status === "failed";

                return (
                  <tr
                    key={endpoint.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 px-2 py-2.5 md:flex md:flex-row md:flex-wrap md:items-center md:justify-between md:py-3.5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center lg:gap-4"
                  >
                    {/* 1. Endpoint identity */}
                    <td className="col-start-1 row-start-1 block min-w-0 p-0 md:col-auto md:row-auto">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`hidden h-8 w-8 shrink-0 items-center justify-center border border-border md:inline-flex ${
                            endpoint.isEnabled
                              ? "bg-surface-elevated text-primary"
                              : "bg-surface-inset text-muted-foreground opacity-70"
                          }`}
                        >
                          <Server className="h-4 w-4" />
                        </span>

                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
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
                      </div>
                    </td>

                    {/* 2. Public ID */}
                    <td className="col-start-1 row-start-2 block min-w-0 self-center p-0 md:col-auto md:row-auto md:shrink-0">
                      <div className="flex min-w-0 items-center gap-1.5 md:inline-flex md:flex-wrap md:gap-2">
                        <div className="flex min-w-0 items-center gap-1 text-muted-foreground md:inline-flex md:gap-0 md:border md:border-border md:bg-surface-inset md:pl-2.5 md:pr-0.5 md:text-foreground">
                          <code
                            title={endpoint.publicId}
                            className="type-code min-w-0 truncate md:max-w-[220px]"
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

                    {/* 3. Actions */}
                    <td className="contents p-0 md:block md:shrink-0">
                      <div className="contents md:flex md:items-center md:justify-end md:gap-2 sm:gap-2.5">
                        <Link
                          href={`/tester?endpointId=${endpoint.id}`}
                          className={buttonClassName({
                            variant: "primary",
                            size: "sm",
                            className:
                              "col-start-2 row-start-2 justify-self-end self-center h-10 px-3.5 md:col-auto md:row-auto md:h-9",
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
                              id: "copy-id",
                              label: "Copy Public ID",
                              icon: <Copy className="h-3.5 w-3.5 text-muted-foreground" />,
                              separatorBefore: true,
                              onSelect: () => void handleCopyPublicId(endpoint.publicId),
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

          <div
            aria-label="Endpoint workflow"
            className="border-t border-border pt-4"
          >
            <p className="type-technical-label text-muted-foreground">
              Endpoint workflow
            </p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex items-start gap-2.5">
                <Route
                  aria-hidden="true"
                  className="mt-2.5 h-4 w-4 shrink-0 text-primary md:mt-0.5"
                />
                <div className="min-w-0 space-y-1">
                  <Link
                    href={
                      primaryEndpoint
                        ? `/endpoints/${primaryEndpoint.id}#endpoint-routes-heading`
                        : "/endpoints"
                    }
                    className="flex min-h-9 items-center text-xs font-medium text-foreground underline-offset-4 transition-colors hover:text-accent hover:underline md:block md:min-h-0"
                  >
                    1. Configure routes
                  </Link>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Map HTTP methods and path templates on any endpoint.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <SlidersHorizontal
                  aria-hidden="true"
                  className="mt-2.5 h-4 w-4 shrink-0 text-primary md:mt-0.5"
                />
                <div className="min-w-0 space-y-1">
                  <Link
                    href={
                      primaryEndpoint
                        ? `/endpoints/${primaryEndpoint.id}`
                        : "/endpoints"
                    }
                    className="flex min-h-9 items-center text-xs font-medium text-foreground underline-offset-4 transition-colors hover:text-accent hover:underline md:block md:min-h-0"
                  >
                    2. Add scenarios
                  </Link>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Define 2xx payloads, artificial delays, and failure modes.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Terminal
                  aria-hidden="true"
                  className="mt-2.5 h-4 w-4 shrink-0 text-primary md:mt-0.5"
                />
                <div className="min-w-0 space-y-1">
                  <Link
                    href={
                      primaryEndpoint
                        ? `/tester?endpointId=${primaryEndpoint.id}`
                        : "/tester"
                    }
                    className="flex min-h-9 items-center text-xs font-medium text-foreground underline-offset-4 transition-colors hover:text-accent hover:underline md:block md:min-h-0"
                  >
                    3. Test &amp; inspect
                  </Link>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Send requests and inspect headers, status, and timing.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
