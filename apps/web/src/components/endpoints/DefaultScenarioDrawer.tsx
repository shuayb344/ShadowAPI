"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  api,
  isApiError,
  type Scenario,
  type ScenarioFailureType,
  type UpdateScenarioInput,
} from "../../lib/api";
import { Button } from "../ui/Button";
import { Drawer } from "../ui/Drawer";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";

export const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;
export const MAX_RESPONSE_HEADERS_COUNT = 50;
export const MAX_HEADER_NAME_BYTES = 256;
export const MAX_HEADER_VALUE_BYTES = 8 * 1024;
export const MAX_AGGREGATE_HEADER_BYTES = 256 * 1024;
export const BODYLESS_STATUS_CODES = new Set([204, 205, 304]);

const HTTP_HEADER_NAME_REGEX = /^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/;
const HTTP_HEADER_VALUE_REGEX = /^[\t\x20-\x7E\x80-\xFF]*$/;
const PROHIBITED_RESPONSE_HEADERS = new Set([
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
]);

const utf8Encoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export interface HeaderRow {
  id: number;
  name: string;
  value: string;
}

export interface DefaultScenarioDrawerProps {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenario: Scenario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (scenario: Scenario) => void;
}

type FailureOptionValue = "" | ScenarioFailureType;

function toFailureOptionValue(
  failureType: ScenarioFailureType | null | undefined,
): FailureOptionValue {
  return failureType ?? "";
}

function headersRecordToRows(
  headers: Record<string, string> | null | undefined,
  nextIdRef: { current: number },
): HeaderRow[] {
  if (!headers) {
    return [];
  }
  return Object.entries(headers).map(([name, value]) => ({
    id: ++nextIdRef.current,
    name,
    value,
  }));
}

export interface DefaultScenarioValidationResult {
  payload?: UpdateScenarioInput;
  error?: string;
}

export function validateDefaultScenarioForm(params: {
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
}): DefaultScenarioValidationResult {
  const trimmedStatus = params.statusCodeInput.trim();
  const parsedStatus = Number(trimmedStatus);
  if (
    !trimmedStatus ||
    !Number.isInteger(parsedStatus) ||
    parsedStatus < 200 ||
    parsedStatus > 599
  ) {
    return { error: "Status code must be an integer between 200 and 599" };
  }

  const trimmedDelay = params.delayMsInput.trim();
  const parsedDelay = Number(trimmedDelay);
  if (
    !trimmedDelay ||
    !Number.isInteger(parsedDelay) ||
    parsedDelay < 0 ||
    parsedDelay > 30000
  ) {
    return { error: "Delay must be an integer between 0 and 30000 ms" };
  }

  if (BODYLESS_STATUS_CODES.has(parsedStatus) && !params.noBody) {
    return {
      error: `Status code ${parsedStatus} cannot have a response body. Check "No response body (null)" to continue.`,
    };
  }

  const responseBody = params.noBody ? null : params.responseBodyInput;
  if (
    responseBody !== null &&
    utf8ByteLength(responseBody) > MAX_RESPONSE_BODY_BYTES
  ) {
    return { error: "Response body cannot exceed 1 MiB" };
  }

  if (params.headerRows.length > MAX_RESPONSE_HEADERS_COUNT) {
    return {
      error: `Response headers cannot exceed ${MAX_RESPONSE_HEADERS_COUNT} entries`,
    };
  }

  let responseHeaders: Record<string, string> | null = null;
  if (params.headerRows.length > 0) {
    const seenNames = new Set<string>();
    let totalHeaderBytes = 0;
    const record: Record<string, string> = {};

    for (const row of params.headerRows) {
      if (!row.name.trim()) {
        return { error: "Header name is required for all header rows" };
      }

      if (!HTTP_HEADER_NAME_REGEX.test(row.name)) {
        return { error: `Invalid HTTP header name: "${row.name}"` };
      }

      const lowerName = row.name.toLowerCase();
      if (PROHIBITED_RESPONSE_HEADERS.has(lowerName)) {
        return { error: `HTTP header "${row.name}" is not allowed` };
      }

      if (seenNames.has(lowerName)) {
        return {
          error: `Duplicate HTTP header name (case-insensitive): "${row.name}"`,
        };
      }
      seenNames.add(lowerName);

      const nameBytes = utf8ByteLength(row.name);
      if (nameBytes > MAX_HEADER_NAME_BYTES) {
        return {
          error: `HTTP header name "${row.name}" exceeds maximum size of 256 bytes`,
        };
      }

      if (!HTTP_HEADER_VALUE_REGEX.test(row.value)) {
        return {
          error: `Invalid character in HTTP header "${row.name}" value`,
        };
      }

      const valueBytes = utf8ByteLength(row.value);
      if (valueBytes > MAX_HEADER_VALUE_BYTES) {
        return {
          error: `HTTP header "${row.name}" value exceeds maximum size of 8 KiB`,
        };
      }

      totalHeaderBytes += nameBytes + valueBytes;
      // Define as an ordinary own property so special keys like "__proto__" are preserved
      Object.defineProperty(record, row.name, {
        value: row.value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    if (totalHeaderBytes > MAX_AGGREGATE_HEADER_BYTES) {
      return { error: "Aggregate response headers cannot exceed 256 KiB" };
    }

    responseHeaders = record;
  }

  return {
    payload: {
      statusCode: parsedStatus,
      responseBody,
      responseHeaders,
      delayMs: parsedDelay,
      failureType:
        params.failureTypeInput === "" ? null : params.failureTypeInput,
    },
  };
}

export function DefaultScenarioDrawer({
  projectId,
  endpointId,
  routeId,
  scenario,
  open,
  onOpenChange,
  onUpdated,
}: DefaultScenarioDrawerProps) {
  const formId = useId();
  const bodyFieldId = useId();
  const noBodyCheckboxId = useId();

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const nextHeaderRowIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
    scenarioId: string | null;
  }>({
    projectId,
    endpointId,
    routeId,
    scenarioId: scenario?.id ?? null,
  });

  const [statusCodeInput, setStatusCodeInput] = useState(
    String(scenario?.statusCode ?? 200),
  );
  const [delayMsInput, setDelayMsInput] = useState(
    String(scenario?.delayMs ?? 0),
  );
  const [failureTypeInput, setFailureTypeInput] = useState<FailureOptionValue>(
    toFailureOptionValue(scenario?.failureType),
  );
  const [noBody, setNoBody] = useState<boolean>(
    scenario ? scenario.responseBody === null : true,
  );
  const [responseBodyInput, setResponseBodyInput] = useState<string>(
    scenario?.responseBody ?? "",
  );
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>(() =>
    headersRecordToRows(scenario?.responseHeaders, nextHeaderRowIdRef),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      routeId,
      scenarioId: scenario?.id ?? null,
    };
  }, [projectId, endpointId, routeId, scenario?.id]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setValidationError(null);
    setApiError(null);

    if (scenario) {
      setStatusCodeInput(String(scenario.statusCode));
      setDelayMsInput(String(scenario.delayMs));
      setFailureTypeInput(toFailureOptionValue(scenario.failureType));
      setNoBody(scenario.responseBody === null);
      setResponseBodyInput(scenario.responseBody ?? "");
      setHeaderRows(
        headersRecordToRows(scenario.responseHeaders, nextHeaderRowIdRef),
      );
    } else {
      setStatusCodeInput("200");
      setDelayMsInput("0");
      setFailureTypeInput("");
      setNoBody(true);
      setResponseBodyInput("");
      setHeaderRows([]);
    }
  }, [open, projectId, endpointId, routeId, scenario?.id]);

  function handleAddHeaderRow() {
    if (headerRows.length >= MAX_RESPONSE_HEADERS_COUNT) {
      return;
    }
    setHeaderRows((prev) => [
      ...prev,
      { id: ++nextHeaderRowIdRef.current, name: "", value: "" },
    ]);
    if (validationError) {
      setValidationError(null);
    }
  }

  function handleRemoveHeaderRow(rowId: number) {
    setHeaderRows((prev) => prev.filter((row) => row.id !== rowId));
    if (validationError) {
      setValidationError(null);
    }
  }

  function handleUpdateHeaderRow(
    rowId: number,
    field: "name" | "value",
    nextValue: string,
  ) {
    setHeaderRows((prev) =>
      prev.map((row) =>
        row.id === rowId ? { ...row, [field]: nextValue } : row,
      ),
    );
    if (validationError) {
      setValidationError(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !projectId ||
      !endpointId ||
      !routeId ||
      !scenario ||
      isSubmittingRef.current
    ) {
      return;
    }

    const validation = validateDefaultScenarioForm({
      statusCodeInput,
      delayMsInput,
      failureTypeInput,
      noBody,
      responseBodyInput,
      headerRows,
    });

    if (validation.error || !validation.payload) {
      setValidationError(validation.error ?? "Invalid scenario configuration");
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = routeId;
    const targetScenarioId = scenario.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setValidationError(null);
    setApiError(null);

    try {
      const updated = await api.scenarios.update(
        targetProjectId,
        targetEndpointId,
        targetRouteId,
        targetScenarioId,
        validation.payload,
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId &&
        activeTargetRef.current.scenarioId === targetScenarioId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onUpdated?.(updated);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId &&
        activeTargetRef.current.scenarioId === targetScenarioId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to update default scenario. Please try again.",
        );
      }
    } finally {
      if (isMountedRef.current && requestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  const displayedError = apiError ?? validationError;
  const inputsDisabled =
    isSubmitting || !projectId || !endpointId || !routeId || !scenario;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      eyebrow="Default Scenario"
      title={scenario ? `Edit ${scenario.name}` : "Edit Default Scenario"}
      description="Configure the fallback response when no conditional scenario matches."
      closeOnEscape={!isSubmitting}
      closeOnBackdropClick={!isSubmitting}
      hideCloseButton={isSubmitting}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={inputsDisabled}
            loading={isSubmitting}
            loadingText="Saving..."
          >
            Save Changes
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="space-y-5"
      >
        {displayedError && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {displayedError}
          </div>
        )}

        <div className="space-y-3">
          <Select
            label="Failure Behavior"
            name="failureType"
            value={failureTypeInput}
            disabled={inputsDisabled}
            onChange={(event) => {
              setFailureTypeInput(event.target.value as FailureOptionValue);
              if (validationError) setValidationError(null);
            }}
          >
            <option value="">None</option>
            <option value="http_error">HTTP Error</option>
            <option value="timeout">Simulated Timeout</option>
            <option value="connection_reset">Connection Reset</option>
          </Select>

          {failureTypeInput === "timeout" && (
            <div className="border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              The runtime waits for its fixed simulated timeout and returns HTTP
              504. Configured delay, status, headers, and body are ignored.
            </div>
          )}

          {failureTypeInput === "connection_reset" && (
            <div className="border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              The runtime drops the connection without an HTTP response.
              Configured delay, status, headers, and body are ignored.
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="HTTP Status Code"
            name="statusCode"
            type="number"
            min={200}
            max={599}
            required
            value={statusCodeInput}
            disabled={inputsDisabled}
            onChange={(event) => {
              setStatusCodeInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
          />

          <Input
            label="Artificial Delay (ms)"
            name="delayMs"
            type="number"
            min={0}
            max={30000}
            required
            value={delayMsInput}
            disabled={inputsDisabled}
            onChange={(event) => {
              setDelayMsInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
          />
        </div>

        <div className="space-y-3 border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-medium text-foreground">
                Response Headers
              </h3>
              <p className="text-xs text-muted-foreground">
                Up to {MAX_RESPONSE_HEADERS_COUNT} headers. Prohibited
                framing/hop-by-hop headers are rejected.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="h-9 shrink-0 sm:h-8"
              disabled={
                inputsDisabled || headerRows.length >= MAX_RESPONSE_HEADERS_COUNT
              }
              onClick={handleAddHeaderRow}
            >
              Add Header
            </Button>
          </div>

          {headerRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No response headers configured (sends null).
            </p>
          ) : (
            <div className="space-y-2">
              {headerRows.map((row, index) => (
                <div
                  key={row.id}
                  className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                >
                  <Input
                    label={`Header ${index + 1} Name`}
                    placeholder="content-type"
                    value={row.name}
                    disabled={inputsDisabled}
                    onChange={(event) =>
                      handleUpdateHeaderRow(row.id, "name", event.target.value)
                    }
                  />
                  <Input
                    label={`Header ${index + 1} Value`}
                    placeholder="application/json"
                    value={row.value}
                    disabled={inputsDisabled}
                    onChange={(event) =>
                      handleUpdateHeaderRow(row.id, "value", event.target.value)
                    }
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 sm:h-8"
                    disabled={inputsDisabled}
                    aria-label={`Remove header ${index + 1}`}
                    onClick={() => handleRemoveHeaderRow(row.id)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={bodyFieldId}
              className="text-sm font-medium text-foreground"
            >
              Response Body
            </label>

            <label
              htmlFor={noBodyCheckboxId}
              className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground"
            >
              <input
                id={noBodyCheckboxId}
                type="checkbox"
                checked={noBody}
                disabled={inputsDisabled}
                onChange={(event) => {
                  setNoBody(event.target.checked);
                  if (validationError) setValidationError(null);
                }}
                className="h-4 w-4 accent-primary"
              />
              No response body (null)
            </label>
          </div>

          <textarea
            id={bodyFieldId}
            rows={7}
            disabled={inputsDisabled || noBody}
            value={responseBodyInput}
            placeholder='{"ok": true}'
            onChange={(event) => {
              setResponseBodyInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
            className="w-full border border-border-strong bg-background px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground/70 transition-colors focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />

          <p className="text-xs text-muted-foreground">
            Maximum 1 MiB UTF-8. Status codes 204, 205, and 304 require{" "}
            <span className="font-medium text-foreground">
              No response body (null)
            </span>
            .
          </p>
        </div>
      </form>
    </Drawer>
  );
}
