"use client";

import type { TestMockExecutionResult, TestMockOutcome } from "../../lib/api";
import { Badge, type BadgeVariant } from "../ui/Badge";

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
  const outcomeDisplay = result ? resolveOutcomeDisplay(result) : null;
  const formattedBody =
    result && result.body !== null && result.body !== ""
      ? formatResponseBody(result.body)
      : null;

  return (
    <section
      aria-labelledby="response-inspector-heading"
      className="clip-angular-lg flex flex-col gap-5 border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            02 Response Inspector
          </p>
          <h2
            id="response-inspector-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            Execution Result
          </h2>
        </div>

        {result && outcomeDisplay && (
          <Badge variant={outcomeDisplay.variant} className="clip-angular-sm">
            {outcomeDisplay.label}
          </Badge>
        )}
      </div>

      {isLoading ? (
        <div
          role="status"
          className="py-10 text-sm font-medium text-muted-foreground"
        >
          Executing test request...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="border border-error/50 bg-error/10 p-4 text-sm text-error"
        >
          {error}
        </div>
      ) : !result ? (
        <div className="border border-border bg-surface-elevated p-8 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No response yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Configure a mock request and send it to inspect status codes,
            response headers, formatted bodies, total duration, and simulation
            errors.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="border border-border bg-surface-elevated px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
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

            <div className="border border-border bg-surface-elevated px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Outcome
              </dt>
              <dd className="mt-1 font-mono text-sm font-medium text-foreground">
                {outcomeDisplay?.label}
              </dd>
            </div>

            <div className="border border-border bg-surface-elevated px-4 py-3">
              <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                Total Duration
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-foreground">
                {NUMBER_FORMATTER.format(result.durationMs)} ms
              </dd>
            </div>
          </dl>

          {result.error && (
            <div
              role="alert"
              className="border border-error/50 bg-error/10 px-4 py-3 text-sm text-error"
            >
              {result.error}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Response Headers
              </h3>
              <span className="font-mono text-xs text-muted-foreground">
                {NUMBER_FORMATTER.format(result.headers.length)}{" "}
                {result.headers.length === 1 ? "header" : "headers"}
              </span>
            </div>

            {result.headers.length === 0 ? (
              <div className="border border-border bg-surface-elevated px-4 py-3 text-xs text-muted-foreground">
                No response headers returned.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border">
                <table
                  aria-label="Response headers"
                  className="w-full border-collapse text-left font-mono text-xs"
                >
                  <thead>
                    <tr className="border-b border-border bg-surface-elevated text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Name
                      </th>
                      <th scope="col" className="px-4 py-2.5 font-medium">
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
              <h3 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                Response Body
              </h3>
              {formattedBody && (
                <Badge variant="outline">
                  {formattedBody.kind === "json" ? "JSON" : "Text"}
                </Badge>
              )}
            </div>

            {result.body === null ? (
              <div className="border border-border bg-surface-elevated px-4 py-4 text-xs text-muted-foreground">
                No response body (empty or suppressed).
              </div>
            ) : result.body === "" ? (
              <div className="border border-border bg-surface-elevated px-4 py-4 text-xs text-muted-foreground">
                Empty response body (0 bytes).
              </div>
            ) : (
              <pre
                aria-label="Response body"
                className="shadowapi-scrollbar max-h-96 overflow-auto border border-border bg-background p-4 font-mono text-xs text-foreground"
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
