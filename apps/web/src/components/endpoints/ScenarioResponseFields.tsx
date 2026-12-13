"use client";

import { useId } from "react";

import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import {
  MAX_RESPONSE_HEADERS_COUNT,
  type FailureOptionValue,
  type HeaderRow,
} from "./scenario-form";

/**
 * The two scenario editors share the same response fields but differ in
 * field order, labels, helper copy, and control styling. The variant keeps
 * the existing presentation of each editor unchanged.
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
  variant = "default",
  disabled,
  statusCodeInput,
  delayMsInput,
  failureTypeInput,
  noBody,
  responseBodyInput,
  headerRows,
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
  const noBodyCheckboxId = useId();
  const isConditional = variant === "conditional";

  const statusAndDelayFields = (
    <div
      className={
        isConditional
          ? "grid gap-4 sm:grid-cols-2"
          : "grid grid-cols-1 gap-4 sm:grid-cols-2"
      }
    >
      <Input
        label="HTTP Status Code"
        name="statusCode"
        type="number"
        min={200}
        max={599}
        step={isConditional ? 1 : undefined}
        required
        value={statusCodeInput}
        disabled={disabled}
        onChange={(event) => onStatusCodeChange(event.target.value)}
      />

      <Input
        label="Artificial Delay (ms)"
        name="delayMs"
        type="number"
        min={0}
        max={30000}
        step={isConditional ? 1 : undefined}
        required
        value={delayMsInput}
        disabled={disabled}
        onChange={(event) => onDelayMsChange(event.target.value)}
      />
    </div>
  );

  const failureFields = (
    <div className="space-y-2">
      <Select
        label="Failure Behavior"
        name="failureType"
        value={failureTypeInput}
        disabled={disabled}
        onChange={(event) =>
          onFailureTypeChange(event.target.value as FailureOptionValue)
        }
      >
        <option value="">
          {isConditional ? "None (normal response)" : "None"}
        </option>
        <option value="http_error">HTTP Error</option>
        <option value="timeout">Simulated Timeout</option>
        <option value="connection_reset">Connection Reset</option>
      </Select>

      {failureTypeInput === "timeout" &&
        (isConditional ? (
          <p className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
            Simulated timeout waits for the fixed simulated timeout duration
            (5 seconds by default) and returns HTTP 504 Gateway Timeout.
            Configured delay, status code, response headers, and response body
            are ignored.
          </p>
        ) : (
          <div className="border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
            The runtime waits for its fixed simulated timeout and returns HTTP
            504. Configured delay, status, headers, and body are ignored.
          </div>
        ))}

      {failureTypeInput === "connection_reset" &&
        (isConditional ? (
          <p className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
            Connection reset abruptly destroys the underlying socket without
            sending an HTTP response. Configured delay, status code, response
            headers, and response body are ignored.
          </p>
        ) : (
          <div className="border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
            The runtime drops the connection without an HTTP response.
            Configured delay, status, headers, and body are ignored.
          </div>
        ))}
    </div>
  );

  const responseBodyFields = (
    <div
      className={
        isConditional ? "space-y-2" : "space-y-2 border border-border bg-surface p-4"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={bodyFieldId}
          className={
            isConditional
              ? "block font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
              : "text-sm font-medium text-foreground"
          }
        >
          Response Body
        </label>

        <label
          htmlFor={noBodyCheckboxId}
          className={
            isConditional
              ? "flex cursor-pointer items-center gap-2 text-xs text-foreground"
              : "inline-flex cursor-pointer items-center gap-2 text-xs text-foreground"
          }
        >
          <input
            id={noBodyCheckboxId}
            type="checkbox"
            checked={noBody}
            disabled={disabled}
            onChange={(event) => onNoBodyChange(event.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          {isConditional ? (
            <span>No response body (null)</span>
          ) : (
            "No response body (null)"
          )}
        </label>
      </div>

      <textarea
        id={bodyFieldId}
        name={isConditional ? "responseBody" : undefined}
        rows={7}
        value={responseBodyInput}
        disabled={disabled || noBody}
        placeholder={
          isConditional
            ? noBody
              ? "Response body is null (no body will be sent)"
              : '{\n  "ok": true\n}'
            : '{"ok": true}'
        }
        onChange={(event) => onResponseBodyChange(event.target.value)}
        className={
          isConditional
            ? "w-full border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground/60 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            : "w-full border border-border-strong bg-background px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground/70 transition-colors focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        }
      />

      {isConditional ? (
        <p className="text-[11px] text-muted-foreground">
          Uncheck &ldquo;No response body (null)&rdquo; to send a text or JSON
          body (including an empty string). Maximum size: 1 MiB UTF-8.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Maximum 1 MiB UTF-8. Status codes 204, 205, and 304 require{" "}
          <span className="font-medium text-foreground">
            No response body (null)
          </span>
          .
        </p>
      )}
    </div>
  );

  const headerFields = (
    <div
      className={
        isConditional
          ? "space-y-3 border-t border-border pt-4"
          : "space-y-2 border border-border bg-surface p-4"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3
            className={
              isConditional
                ? "font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
                : "text-sm font-medium text-foreground"
            }
          >
            Response Headers
          </h3>
          <p
            className={
              isConditional
                ? "text-[11px] text-muted-foreground"
                : "text-xs text-muted-foreground"
            }
          >
            {isConditional ? (
              <>
                Up to {MAX_RESPONSE_HEADERS_COUNT} custom headers. Hop-by-hop
                and framing headers are disallowed.
              </>
            ) : (
              <>
                Up to {MAX_RESPONSE_HEADERS_COUNT} headers. Prohibited
                framing/hop-by-hop headers are rejected.
              </>
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-9 shrink-0 sm:h-8"
          disabled={disabled || headerRows.length >= MAX_RESPONSE_HEADERS_COUNT}
          onClick={onAddHeaderRow}
        >
          Add Header
        </Button>
      </div>

      {headerRows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {isConditional
            ? "No custom response headers configured."
            : "No response headers configured (sends null)."}
        </p>
      ) : (
        <div className="space-y-2">
          {headerRows.map((row, index) => (
            <div
              key={row.id}
              className={
                isConditional
                  ? "grid grid-cols-1 gap-2 border border-border bg-surface-elevated p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                  : "grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              }
            >
              <Input
                label={`Header ${index + 1} Name`}
                aria-label={
                  isConditional ? `Header ${index + 1} Name` : undefined
                }
                placeholder={isConditional ? "Content-Type" : "content-type"}
                value={row.name}
                disabled={disabled}
                onChange={(event) =>
                  onUpdateHeaderRow(row.id, "name", event.target.value)
                }
              />
              <Input
                label={`Header ${index + 1} Value`}
                aria-label={
                  isConditional ? `Header ${index + 1} Value` : undefined
                }
                placeholder="application/json"
                value={row.value}
                disabled={disabled}
                onChange={(event) =>
                  onUpdateHeaderRow(row.id, "value", event.target.value)
                }
              />
              <Button
                type="button"
                variant={isConditional ? "destructive" : "ghost"}
                size="sm"
                className="h-9 sm:h-8"
                disabled={disabled}
                aria-label={
                  isConditional
                    ? `Remove Header ${index + 1}`
                    : `Remove header ${index + 1}`
                }
                onClick={() => onRemoveHeaderRow(row.id)}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (isConditional) {
    return (
      <>
        {statusAndDelayFields}
        {failureFields}
        {responseBodyFields}
        {headerFields}
      </>
    );
  }

  return (
    <>
      {failureFields}
      {statusAndDelayFields}
      {headerFields}
      {responseBodyFields}
    </>
  );
}
