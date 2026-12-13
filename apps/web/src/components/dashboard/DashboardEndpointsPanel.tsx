"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";

import type { Endpoint } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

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

function CopyIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
      <path d="M10.5 3.5h-7a1 1 0 0 0-1 1v7" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-success"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  );
}

/**
 * Renders Endpoints on the dashboard overview, showing up to six endpoints
 * for the active project with inline Public ID copy controls and deep links
 * to Routes and Request History sections.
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

  return (
    <section
      aria-labelledby="dashboard-endpoints-heading"
      className="min-w-0 border border-border bg-surface p-5 xl:col-span-7 2xl:col-span-8"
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
                className="text-xs font-medium text-primary underline underline-offset-4 transition-colors hover:text-primary-hover"
              >
                View all
              </Link>
            )}
          </div>
        )}
      </div>

      {isLoading ? (
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading endpoints summary...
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
      ) : visibleEndpoints.length === 0 ? (
        <div className="py-6 text-center">
          <h3 className="type-card-title text-foreground">
            No endpoints yet
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Create an endpoint in{" "}
            <span className="font-medium text-foreground">
              {projectName ?? "this project"}
            </span>{" "}
            to generate a public routing ID and configure routes.
          </p>
          <div className="mt-4">
            <Button
              variant="primary"
              size="sm"
              disabled={!projectId}
              onClick={onCreateEndpoint}
            >
              Create Endpoint
            </Button>
          </div>
        </div>
      ) : (
        <div className="shadowapi-scrollbar mt-4 w-full overflow-x-auto">
          <table
            aria-label="Endpoints summary"
            className="w-full min-w-[480px] border-collapse text-left text-sm"
          >
            <thead>
              <tr className="border-b border-border bg-surface-elevated text-left">
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Endpoint Name
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Public ID
                </th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                  Status
                </th>
                <th
                  scope="col"
                  className="type-technical-label px-3 py-3 text-right font-semibold"
                >
                  Quick Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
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
                    className="transition-colors hover:bg-surface-hover"
                  >
                    <td className="px-3 py-3.5 font-medium text-foreground">
                      {endpoint.name}
                    </td>

                    <td className="px-3 py-3.5">
                      <div className="inline-flex items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 bg-surface-inset px-2 py-1 text-xs text-foreground">
                          <code>{endpoint.publicId}</code>
                          <button
                            type="button"
                            aria-label={`Copy ${endpoint.publicId}`}
                            onClick={() =>
                              void handleCopyPublicId(endpoint.publicId)
                            }
                            className="cursor-pointer p-0.5 text-muted-foreground transition-colors hover:text-primary"
                          >
                            {isCopied ? <CheckIcon /> : <CopyIcon />}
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

                    <td className="px-3 py-3.5">
                      <Badge
                        variant={endpoint.isEnabled ? "success" : "outline"}
                      >
                        {endpoint.isEnabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </td>

                    <td className="px-3 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/endpoints/${endpoint.id}#endpoint-routes-heading`}
                          className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                        >
                          Routes
                        </Link>
                        <Link
                          href={`/endpoints/${endpoint.id}#request-history-heading`}
                          className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                        >
                          History
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
