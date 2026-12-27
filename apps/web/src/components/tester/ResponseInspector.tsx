"use client";

import { useEffect, useState } from "react";

import type { TestMockExecutionResult, TestMockOutcome } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Badge, type BadgeVariant } from "../ui/Badge";
import { Skeleton } from "../ui/Skeleton";

export interface ResponseInspectorProps {
  result: TestMockExecutionResult | null;
  isLoading?: boolean;
  error?: string | null;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

const OUTCOME_DISPLAY: Record<
  TestMockOutcome,
  { label: string; variant: BadgeVariant }
> = {
  success: { label: "Success", variant: "success" },
  http_error: { label: "HTTP Error", variant: "warning" },
  response_too_large: { label: "Response Too Large", variant: "error" },
  connection_reset: { label: "Connection Reset", variant: "error" },
  timeout: { label: "Timeout", variant: "error" },
  aborted: { label: "Aborted", variant: "outline" },
  network_error: { label: "Network Error", variant: "error" },
};

function resolveOutcomeDisplay(result: TestMockExecutionResult): {
  label: string;
  variant: BadgeVariant;
} {
  const base = OUTCOME_DISPLAY[result.outcome];
  if (
    result.outcome === "http_error" &&
    result.statusCode !== null &&
    result.statusCode >= 500
  ) {
    return { label: base.label, variant: "error" };
  }
  return base;
}

function formatResponseBody(rawBody: string): {
  kind: "json" | "text";
  text: string;
} {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    return {
      kind: "json",
      text: JSON.stringify(parsed, null, 2),
    };
  } catch {
    return {
      kind: "text",
      text: rawBody,
    };
  }
}

/**
 * Displays the structured outcome, status, duration, headers, body, and errors
 * produced by a `TestMockExecutionResult`, plus loading, error, and initial empty states.
 */
export function ResponseInspector({
  result,
  isLoading = false,
  error = null,
}: ResponseInspectorProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      setElapsedSeconds(0);
      return;
    }

    const startedAt = Date.now();
    setElapsedSeconds(0);

    const intervalId = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isLoading]);

  const outcomeDisplay = result ? resolveOutcomeDisplay(result) : null;
  const formattedBody =
    result && result.body !== null && result.body !== ""
      ? formatResponseBody(result.body)
      : null;

  return (
    <section
      aria-labelledby="response-inspector-heading"
      className="flex flex-col gap-5 border border-border bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <h2
          id="response-inspector-heading"
          className="type-section-title text-foreground"
        >
          Execution Result
        </h2>

        {result && outcomeDisplay && (
          <Badge variant={outcomeDisplay.variant}>
            {outcomeDisplay.label}
          </Badge>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-surface-elevated px-4 py-3">
            <div
              role="status"
              className="flex items-center gap-3 text-sm font-medium text-foreground"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                className="h-4 w-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                />
              </svg>
              <span>Executing test request...</span>
            </div>

            <span
              aria-live="off"
              aria-label="Elapsed execution time"
              className="font-mono text-xs text-muted-foreground tabular-nums"
            >
              Elapsed: {elapsedSeconds}s
            </span>
          </div>

          <div aria-hidden="true" className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Skeleton rounded="none" className="h-14 w-full" />
              <Skeleton rounded="none" className="h-14 w-full" />
              <Skeleton rounded="none" className="h-14 w-full" />
            </div>
            <Skeleton rounded="none" className="h-28 w-full" />
          </div>
        </div>
      ) : error ? (
        <Alert variant="error" description={error} />
      ) : !result ? (
        <div className="py-8 text-center">
          <h3 className="type-card-title text-foreground">
            No response yet
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
            Configure a mock request and send it to inspect status codes,
            response headers, formatted bodies, total duration, and simulation
            errors.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-1 divide-y divide-border border-y border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="py-3 sm:px-4 sm:first:pl-0 sm:last:pr-0">
              <dt className="type-technical-label">
                Status
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                {result.statusCode !== null
                  ? result.statusText
                    ? `${result.statusCode} ${result.statusText}`
                    : String(result.statusCode)
                  : "Unavailable"}
              </dd>
            </div>

            <div className="py-3 sm:px-4 sm:first:pl-0 sm:last:pr-0">
              <dt className="type-technical-label">
                Outcome
              </dt>
              <dd className="mt-1 font-sans text-sm font-medium text-foreground">
                {outcomeDisplay?.label}
              </dd>
            </div>

            <div className="py-3 sm:px-4 sm:first:pl-0 sm:last:pr-0">
              <dt className="type-technical-label">
                Total Duration
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                {NUMBER_FORMATTER.format(result.durationMs)} ms
              </dd>
            </div>
          </dl>

          {result.error && (
            <Alert variant="error" description={result.error} />
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-technical-label">
                Response Headers
              </h3>
              <span className="type-technical-label">
                {NUMBER_FORMATTER.format(result.headers.length)}{" "}
                {result.headers.length === 1 ? "header" : "headers"}
              </span>
            </div>

            {result.headers.length === 0 ? (
              <div className="border-y border-border py-3 text-xs text-muted-foreground">
                No response headers returned.
              </div>
            ) : (
              <div className="shadowapi-scrollbar overflow-x-auto border border-border">
                <table
                  aria-label="Response headers"
                  className="w-full border-collapse text-left font-mono text-xs"
                >
                  <thead>
                    <tr className="border-b border-border bg-surface-elevated text-left">
                      <th scope="col" className="type-technical-label px-4 py-2.5 font-semibold">
                        Name
                      </th>
                      <th scope="col" className="type-technical-label px-4 py-2.5 font-semibold">
                        Value
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {result.headers.map((header, index) => (
                      <tr key={`${header.name}-${index}`}>
                        <td className="px-4 py-2 font-medium text-foreground">
                          {header.name}
                        </td>
                        <td className="px-4 py-2 break-all text-muted-foreground">
                          {header.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-technical-label">
                Response Body
              </h3>
              {formattedBody && (
                <Badge variant="outline">
                  {formattedBody.kind === "json" ? "JSON" : "Text"}
                </Badge>
              )}
            </div>

            {result.body === null ? (
              <div className="border-y border-border py-4 text-xs text-muted-foreground">
                No response body (empty or suppressed).
              </div>
            ) : result.body === "" ? (
              <div className="border-y border-border py-4 text-xs text-muted-foreground">
                Empty response body (0 bytes).
              </div>
            ) : (
              <pre
                aria-label="Response body"
                tabIndex={0}
                className="shadowapi-scrollbar max-h-96 overflow-auto border border-border bg-surface-inset p-4 font-mono text-xs text-foreground"
              >
                <code>{formattedBody?.text}</code>
              </pre>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
