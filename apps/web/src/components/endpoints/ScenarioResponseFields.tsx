"use client";

import { useId } from "react";

import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import {
  MAX_RESPONSE_HEADERS_COUNT,
  type FailureOptionValue,
  type HeaderRow,
} from "./scenario-form";

/**
 * Retained for backward compatibility with existing callers/tests.
 * Both variants now share a single standardized field order, copy, and styling.
 */
export type ScenarioResponseFieldsVariant = "default" | "conditional";

export interface ScenarioResponseFieldsProps {
  variant?: ScenarioResponseFieldsVariant;
  /** Parent-owned disabled flag: submitting or missing form target. */
  disabled: boolean;
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
  /** Optional field key from validation (`statusCode`, `delayMs`, `responseBody`, `headerName-<id>`, `headerValue-<id>`). */
  errorField?: string | null;
  /** Optional ID of the parent summary alert for `aria-describedby`. */
  errorSummaryId?: string;
  onStatusCodeChange: (value: string) => void;
  onDelayMsChange: (value: string) => void;
  onFailureTypeChange: (value: FailureOptionValue) => void;
  onNoBodyChange: (checked: boolean) => void;
  onResponseBodyChange: (value: string) => void;
  onAddHeaderRow: () => void;
  onUpdateHeaderRow: (
    rowId: number,
    field: "name" | "value",
    value: string,
  ) => void;
  onRemoveHeaderRow: (rowId: number) => void;
}

/**
 * Shared response-configuration fields for default and conditional scenario
 * forms. The parent form owns state, validation, submission, and error
 * handling; this component only renders controls and calls back on change.
 */
export function ScenarioResponseFields({
  disabled,
  statusCodeInput,
  delayMsInput,
  failureTypeInput,
  noBody,
  responseBodyInput,
  headerRows,
  errorField = null,
  errorSummaryId,
  onStatusCodeChange,
  onDelayMsChange,
  onFailureTypeChange,
  onNoBodyChange,
  onResponseBodyChange,
  onAddHeaderRow,
  onUpdateHeaderRow,
  onRemoveHeaderRow,
}: ScenarioResponseFieldsProps) {
  const bodyFieldId = useId();
  const bodyHelperId = useId();
  const noBodyCheckboxId = useId();

  const isFailureOverride =
    failureTypeInput === "timeout" || failureTypeInput === "connection_reset";
  const overriddenClass = isFailureOverride ? "opacity-60 transition-opacity" : "";

  const statusInvalid = errorField === "statusCode";
  const delayInvalid = errorField === "delayMs";
  const bodyInvalid = errorField === "responseBody";

  const bodyDescribedBy = [
    bodyHelperId,
    bodyInvalid ? errorSummaryId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-5">
      {/* 1. Response Status & Timing */}
      <div className={`space-y-3 ${overriddenClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="type-technical-label">Response Status &amp; Timing</h4>
          {isFailureOverride && (
            <span className="type-technical-label text-warning">
              Ignored while simulated failure is active
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="HTTP Status Code"
            name="statusCode"
            type="number"
            min={200}
            max={599}
            step={1}
            required
            className="h-10 text-base sm:h-9 sm:text-sm"
            value={statusCodeInput}
            disabled={disabled}
            aria-invalid={statusInvalid || undefined}
            aria-describedby={statusInvalid ? errorSummaryId : undefined}
            onChange={(event) => onStatusCodeChange(event.target.value)}
          />

          <Input
            label="Artificial Delay (ms)"
            name="delayMs"
            type="number"
            min={0}
            max={30000}
            step={1}
            required
            className="h-10 text-base sm:h-9 sm:text-sm"
            value={delayMsInput}
            disabled={disabled}
            aria-invalid={delayInvalid || undefined}
            aria-describedby={delayInvalid ? errorSummaryId : undefined}
            onChange={(event) => onDelayMsChange(event.target.value)}
          />
        </div>
      </div>

      {/* 2. Failure Behavior */}
      <div className="space-y-2.5 border-t border-border pt-4">
        <Select
          label="Failure Behavior"
          name="failureType"
          className="h-10 text-base sm:h-9 sm:text-sm"
          value={failureTypeInput}
          disabled={disabled}
          onChange={(event) =>
            onFailureTypeChange(event.target.value as FailureOptionValue)
          }
        >
          <option value="">None (normal response)</option>
          <option value="http_error">HTTP Error</option>
          <option value="timeout">Simulated Timeout</option>
          <option value="connection_reset">Connection Reset</option>
        </Select>

        {failureTypeInput === "timeout" && (
          <Alert
            variant="warning"
            className="px-3 py-2 text-xs"
            description="Simulated timeout waits for the fixed simulated timeout duration (5 seconds by default) and returns HTTP 504 Gateway Timeout. Configured delay, status code, response headers, and response body are ignored (existing values are preserved)."
          />
        )}

        {failureTypeInput === "connection_reset" && (
          <Alert
            variant="warning"
            className="px-3 py-2 text-xs"
            description="Connection reset abruptly destroys the underlying socket without sending an HTTP response. Configured delay, status code, response headers, and response body are ignored (existing values are preserved)."
          />
        )}
      </div>

      {/* 3. Response Body */}
      <div className={`space-y-2 border-t border-border pt-4 ${overriddenClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={bodyFieldId}
            className="text-sm font-medium text-foreground"
          >
            Response Body
          </label>

          <label
            htmlFor={noBodyCheckboxId}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs text-foreground sm:min-h-0"
          >
            <input
              id={noBodyCheckboxId}
              type="checkbox"
              checked={noBody}
              disabled={disabled}
              onChange={(event) => onNoBodyChange(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>No response body (null)</span>
          </label>
        </div>

        <textarea
          id={bodyFieldId}
          name="responseBody"
          rows={6}
          value={responseBodyInput}
          disabled={disabled || noBody}
          aria-invalid={bodyInvalid || undefined}
          aria-describedby={bodyDescribedBy || undefined}
          placeholder={
            noBody
              ? "Response body is null (no body will be sent)"
              : '{\n  "ok": true\n}'
          }
          onChange={(event) => onResponseBodyChange(event.target.value)}
          className={`w-full border bg-surface-inset px-3 py-2 font-mono text-base text-foreground placeholder:text-muted-foreground/70 transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs ${
            bodyInvalid
              ? "border-error focus:border-error"
              : "border-border hover:border-border-strong focus:border-primary disabled:hover:border-border"
          }`}
        />

        <p id={bodyHelperId} className="text-xs text-muted-foreground">
          Maximum 1 MiB UTF-8. Status codes 204, 205, and 304 require{" "}
          <span className="font-medium text-foreground">
            No response body (null)
          </span>
          . Uncheck to send a JSON or text body (including an empty string).
        </p>
      </div>

      {/* 4. Response Headers */}
      <div className={`space-y-3 border-t border-border pt-4 ${overriddenClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-2">
              <h4 className="type-card-title text-foreground">
                Response Headers
              </h4>
              <Badge variant="outline">
                {headerRows.length} / {MAX_RESPONSE_HEADERS_COUNT}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Up to {MAX_RESPONSE_HEADERS_COUNT} custom headers. Hop-by-hop and
              framing headers are rejected.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 px-3 sm:h-8"
            disabled={
              disabled || headerRows.length >= MAX_RESPONSE_HEADERS_COUNT
            }
            onClick={onAddHeaderRow}
          >
            Add Header
          </Button>
        </div>

        {headerRows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No response headers configured (sends null).
          </p>
        ) : (
          <div className="divide-y divide-border border-y border-border">
            {headerRows.map((row, index) => {
              const nameInvalid = errorField === `headerName-${row.id}`;
              const valueInvalid = errorField === `headerValue-${row.id}`;

              return (
                <div
                  key={row.id}
                  className="grid grid-cols-1 gap-2.5 py-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                >
                  <Input
                    label={`Header ${index + 1} Name`}
                    aria-label={`Header ${index + 1} Name`}
                    placeholder="content-type"
                    className="h-10 text-base sm:h-9 sm:text-sm"
                    value={row.name}
                    disabled={disabled}
                    aria-invalid={nameInvalid || undefined}
                    aria-describedby={nameInvalid ? errorSummaryId : undefined}
                    onChange={(event) =>
                      onUpdateHeaderRow(row.id, "name", event.target.value)
                    }
                  />
                  <Input
                    label={`Header ${index + 1} Value`}
                    aria-label={`Header ${index + 1} Value`}
                    placeholder="application/json"
                    className="h-10 text-base sm:h-9 sm:text-sm"
                    value={row.value}
                    disabled={disabled}
                    aria-invalid={valueInvalid || undefined}
                    aria-describedby={valueInvalid ? errorSummaryId : undefined}
                    onChange={(event) =>
                      onUpdateHeaderRow(row.id, "value", event.target.value)
                    }
                  />
                  <div className="flex justify-end sm:block">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-10 px-3 sm:h-9"
                      disabled={disabled}
                      aria-label={`Remove Header ${index + 1}`}
                      onClick={() => onRemoveHeaderRow(row.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
