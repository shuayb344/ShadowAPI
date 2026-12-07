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
  type ConditionOperator,
  type CreateScenarioConditionInput,
  type CreateScenarioInput,
  type JsonValue,
  type Scenario,
  type ScenarioFailureType,
  type UpdateScenarioInput,
} from "../../lib/api";
import { Button } from "../ui/Button";
import { Drawer } from "../ui/Drawer";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import {
  MAX_RESPONSE_HEADERS_COUNT,
  validateDefaultScenarioForm,
  type HeaderRow,
} from "./DefaultScenarioDrawer";

export const MIN_SCENARIO_NAME_LENGTH = 1;
export const MAX_SCENARIO_NAME_LENGTH = 100;
export const MIN_SCENARIO_PRIORITY = 1;
export const MAX_SCENARIO_PRIORITY = 1000;
export const MAX_CONDITION_PROPERTY_LENGTH = 255;

export type AllowedConditionSource = "query" | "body" | "header";
export type BodyConditionValueType = "string" | "number" | "boolean" | "null";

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

export interface ConditionalScenarioDrawerProps {
  mode: "create" | "edit";
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenario?: Scenario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (scenario: Scenario) => void;
  onUpdated?: (scenario: Scenario) => void;
}

export interface ConditionalScenarioValidationResult {
  createPayload?: CreateScenarioInput;
  updatePayload?: UpdateScenarioInput;
  error?: string;
}

export function validateConditionalScenarioForm(params: {
  mode: "create" | "edit";
  nameInput: string;
  priorityInput: string;
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
  conditionSource: AllowedConditionSource;
  conditionOperator: ConditionOperator;
  conditionPropertyInput: string;
  conditionValueInput: string;
  bodyValueType: BodyConditionValueType;
  conditionBooleanValue: "true" | "false";
}): ConditionalScenarioValidationResult {
  const trimmedName = params.nameInput.trim();
  if (trimmedName.length < MIN_SCENARIO_NAME_LENGTH) {
    return { error: "Scenario name is required" };
  }
  if (trimmedName.length > MAX_SCENARIO_NAME_LENGTH) {
    return {
      error: `Scenario name must be ${MAX_SCENARIO_NAME_LENGTH} characters or fewer`,
    };
  }

  const trimmedPriority = params.priorityInput.trim();
  const parsedPriority = Number(trimmedPriority);
  if (
    !trimmedPriority ||
    !Number.isInteger(parsedPriority) ||
    parsedPriority < MIN_SCENARIO_PRIORITY ||
    parsedPriority > MAX_SCENARIO_PRIORITY
  ) {
    return {
      error: `Priority must be an integer between ${MIN_SCENARIO_PRIORITY} and ${MAX_SCENARIO_PRIORITY}`,
    };
  }

  const responseValidation = validateDefaultScenarioForm({
    statusCodeInput: params.statusCodeInput,
    delayMsInput: params.delayMsInput,
    failureTypeInput: params.failureTypeInput,
    noBody: params.noBody,
    responseBodyInput: params.responseBodyInput,
    headerRows: params.headerRows,
  });

  if (responseValidation.error || !responseValidation.payload) {
    return { error: responseValidation.error ?? "Invalid response settings" };
  }

  if (params.mode === "edit") {
    return {
      updatePayload: {
        name: trimmedName,
        priority: parsedPriority,
        statusCode: responseValidation.payload.statusCode,
        responseBody: responseValidation.payload.responseBody,
        responseHeaders: responseValidation.payload.responseHeaders,
        delayMs: responseValidation.payload.delayMs,
        failureType: responseValidation.payload.failureType,
      },
    };
  }

  const trimmedProperty = params.conditionPropertyInput.trim();
  if (!trimmedProperty) {
    return { error: "Condition property is required" };
  }
  if (trimmedProperty.length > MAX_CONDITION_PROPERTY_LENGTH) {
    return {
      error: `Condition property must be ${MAX_CONDITION_PROPERTY_LENGTH} characters or fewer`,
    };
  }

  const condition: CreateScenarioConditionInput = {
    source: params.conditionSource,
    property: trimmedProperty,
    operator: params.conditionOperator,
  };

  if (
    params.conditionOperator === "equals" ||
    params.conditionOperator === "not_equals"
  ) {
    if (
      params.conditionSource === "query" ||
      params.conditionSource === "header"
    ) {
      condition.value = params.conditionValueInput;
    } else {
      let convertedValue: JsonValue;
      switch (params.bodyValueType) {
        case "string":
          convertedValue = params.conditionValueInput;
          break;
        case "number": {
          const trimmedNumber = params.conditionValueInput.trim();
          const parsedNumber = Number(trimmedNumber);
          if (!trimmedNumber || !Number.isFinite(parsedNumber)) {
            return { error: "Condition value must be a valid finite number" };
          }
          convertedValue = parsedNumber;
          break;
        }
        case "boolean":
          convertedValue = params.conditionBooleanValue === "true";
          break;
        case "null":
          convertedValue = null;
          break;
      }
      condition.value = convertedValue;
    }
  }

  return {
    createPayload: {
      name: trimmedName,
      priority: parsedPriority,
      statusCode: responseValidation.payload.statusCode,
      responseBody: responseValidation.payload.responseBody,
      responseHeaders: responseValidation.payload.responseHeaders,
      delayMs: responseValidation.payload.delayMs,
      failureType: responseValidation.payload.failureType,
      conditions: [condition],
    },
  };
}

export function ConditionalScenarioDrawer({
  mode,
  projectId,
  endpointId,
  routeId,
  scenario = null,
  open,
  onOpenChange,
  onCreated,
  onUpdated,
}: ConditionalScenarioDrawerProps) {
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
    scenarioId: mode === "edit" ? (scenario?.id ?? null) : null,
  });

  const [nameInput, setNameInput] = useState(scenario?.name ?? "");
  const [priorityInput, setPriorityInput] = useState(
    String(scenario?.priority ?? 100),
  );
  const [statusCodeInput, setStatusCodeInput] = useState(
    String(scenario?.statusCode ?? 200),
  );
  const [delayMsInput, setDelayMsInput] = useState(
    String(scenario?.delayMs ?? 0),
  );
  const [failureTypeInput, setFailureTypeInput] = useState<FailureOptionValue>(
    toFailureOptionValue(scenario?.failureType),
  );
  const [noBody, setNoBody] = useState(
    mode === "edit" ? scenario?.responseBody === null : true,
  );
  const [responseBodyInput, setResponseBodyInput] = useState(
    scenario?.responseBody ?? "",
  );
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>(() =>
    mode === "edit"
      ? headersRecordToRows(scenario?.responseHeaders, nextHeaderRowIdRef)
      : [],
  );

  const [conditionSource, setConditionSource] =
    useState<AllowedConditionSource>("query");
  const [conditionOperator, setConditionOperator] =
    useState<ConditionOperator>("equals");
  const [conditionPropertyInput, setConditionPropertyInput] = useState("");
  const [conditionValueInput, setConditionValueInput] = useState("");
  const [bodyValueType, setBodyValueType] =
    useState<BodyConditionValueType>("string");
  const [conditionBooleanValue, setConditionBooleanValue] = useState<
    "true" | "false"
  >("true");

  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const scenarioId = mode === "edit" ? (scenario?.id ?? null) : null;

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      routeId,
      scenarioId,
    };
  }, [projectId, endpointId, routeId, scenarioId]);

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

    if (mode === "edit" && scenario) {
      setNameInput(scenario.name);
      setPriorityInput(String(scenario.priority ?? 100));
      setStatusCodeInput(String(scenario.statusCode));
      setDelayMsInput(String(scenario.delayMs));
      setFailureTypeInput(toFailureOptionValue(scenario.failureType));
      setNoBody(scenario.responseBody === null);
      setResponseBodyInput(scenario.responseBody ?? "");
      setHeaderRows(
        headersRecordToRows(scenario.responseHeaders, nextHeaderRowIdRef),
      );
    } else if (mode === "create") {
      setNameInput("");
      setPriorityInput("100");
      setStatusCodeInput("200");
      setDelayMsInput("0");
      setFailureTypeInput("");
      setNoBody(true);
      setResponseBodyInput("");
      setHeaderRows([]);
      setConditionSource("query");
      setConditionOperator("equals");
      setConditionPropertyInput("");
      setConditionValueInput("");
      setBodyValueType("string");
      setConditionBooleanValue("true");
    }
    // Intentionally reset only when drawer visibility, mode, or target identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, projectId, endpointId, routeId, scenarioId]);

  function clearErrors() {
    if (validationError) {
      setValidationError(null);
    }
    if (apiError) {
      setApiError(null);
    }
  }

  function handleAddHeaderRow() {
    if (headerRows.length >= MAX_RESPONSE_HEADERS_COUNT) {
      return;
    }
    clearErrors();
    setHeaderRows((prev) => [
      ...prev,
      { id: ++nextHeaderRowIdRef.current, name: "", value: "" },
    ]);
  }

  function handleUpdateHeaderRow(
    id: number,
    field: "name" | "value",
    nextValue: string,
  ) {
    clearErrors();
    setHeaderRows((prev) =>
      prev.map((row) =>
        row.id === id ? { ...row, [field]: nextValue } : row,
      ),
    );
  }

  function handleRemoveHeaderRow(id: number) {
    clearErrors();
    setHeaderRows((prev) => prev.filter((row) => row.id !== id));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !projectId ||
      !endpointId ||
      !routeId ||
      (mode === "edit" && !scenario) ||
      isSubmittingRef.current
    ) {
      return;
    }

    const validation = validateConditionalScenarioForm({
      mode,
      nameInput,
      priorityInput,
      statusCodeInput,
      delayMsInput,
      failureTypeInput,
      noBody,
      responseBodyInput,
      headerRows,
      conditionSource,
      conditionOperator,
      conditionPropertyInput,
      conditionValueInput,
      bodyValueType,
      conditionBooleanValue,
    });

    if (validation.error) {
      setValidationError(validation.error);
      setApiError(null);
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = routeId;
    const targetScenarioId = mode === "edit" ? (scenario?.id ?? null) : null;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setValidationError(null);
    setApiError(null);

    try {
      if (mode === "create" && validation.createPayload) {
        const created = await api.scenarios.create(
          targetProjectId,
          targetEndpointId,
          targetRouteId,
          validation.createPayload,
        );

        const isCurrentRequest =
          isMountedRef.current &&
          requestIdRef.current === requestId &&
          activeTargetRef.current.projectId === targetProjectId &&
          activeTargetRef.current.endpointId === targetEndpointId &&
          activeTargetRef.current.routeId === targetRouteId;

        if (!isCurrentRequest) {
          return;
        }

        onOpenChange(false);
        onCreated?.(created);
      } else if (
        mode === "edit" &&
        targetScenarioId &&
        validation.updatePayload
      ) {
        const updated = await api.scenarios.update(
          targetProjectId,
          targetEndpointId,
          targetRouteId,
          targetScenarioId,
          validation.updatePayload,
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
      }
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId &&
        (mode === "create" ||
          activeTargetRef.current.scenarioId === targetScenarioId);

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : mode === "create"
              ? "Failed to create conditional scenario. Please try again."
              : "Failed to update conditional scenario. Please try again.",
        );
      }
    } finally {
      if (isMountedRef.current && requestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  const displayedError = validationError ?? apiError;
  const isTargetReady = Boolean(
    projectId && endpointId && routeId && (mode === "create" || scenario),
  );
  const isEqualityOperator =
    conditionOperator === "equals" || conditionOperator === "not_equals";

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      eyebrow="Conditional Scenario"
      title={
        mode === "create"
          ? "Create Conditional Scenario"
          : "Edit Conditional Scenario"
      }
      description={
        mode === "create"
          ? "Configure a priority-ordered conditional scenario and its matching rule."
          : "Update the scenario name, priority, and response configuration. Existing conditions are preserved."
      }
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
            disabled={!isTargetReady}
            loading={isSubmitting}
            loadingText={mode === "create" ? "Creating..." : "Saving..."}
          >
            {mode === "create" ? "Create Scenario" : "Save Changes"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="space-y-6"
      >
        {displayedError && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {displayedError}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Scenario Name"
            name="scenarioName"
            required
            placeholder="e.g. Rate limited response"
            value={nameInput}
            disabled={isSubmitting || !isTargetReady}
            onChange={(event) => {
              clearErrors();
              setNameInput(event.target.value);
            }}
          />

          <Input
            label="Priority (1–1000)"
            name="scenarioPriority"
            type="number"
            min={MIN_SCENARIO_PRIORITY}
            max={MAX_SCENARIO_PRIORITY}
            step={1}
            required
            value={priorityInput}
            disabled={isSubmitting || !isTargetReady}
            onChange={(event) => {
              clearErrors();
              setPriorityInput(event.target.value);
            }}
          />
        </div>

        {mode === "create" ? (
          <div className="space-y-4 border border-border bg-surface-elevated p-4">
            <div className="space-y-1">
              <h3 className="font-mono text-xs font-medium uppercase tracking-wider text-foreground">
                Matching Condition
              </h3>
              <p className="text-xs text-muted-foreground">
                All conditions are evaluated using strict AND semantics. This
                editor configures one condition; the API supports multiple
                conditions and a future update will expand multi-condition
                editing.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Condition Source"
                name="conditionSource"
                value={conditionSource}
                disabled={isSubmitting || !isTargetReady}
                onChange={(event) => {
                  clearErrors();
                  setConditionSource(
                    event.target.value as AllowedConditionSource,
                  );
                }}
              >
                <option value="query">Query parameter (query)</option>
                <option value="body">Request body (body)</option>
                <option value="header">Request header (header)</option>
              </Select>

              <Select
                label="Condition Operator"
                name="conditionOperator"
                value={conditionOperator}
                disabled={isSubmitting || !isTargetReady}
                onChange={(event) => {
                  clearErrors();
                  setConditionOperator(event.target.value as ConditionOperator);
                }}
              >
                <option value="equals">Equals (equals)</option>
                <option value="not_equals">Not equals (not_equals)</option>
                <option value="exists">Exists (exists)</option>
                <option value="not_exists">Does not exist (not_exists)</option>
              </Select>
            </div>

            <Input
              label="Condition Property"
              name="conditionProperty"
              required
              placeholder={
                conditionSource === "body"
                  ? "user.role"
                  : conditionSource === "header"
                    ? "x-api-version"
                    : "role"
              }
              value={conditionPropertyInput}
              disabled={isSubmitting || !isTargetReady}
              onChange={(event) => {
                clearErrors();
                setConditionPropertyInput(event.target.value);
              }}
            />

            {isEqualityOperator && (
              <div className="space-y-3">
                {conditionSource === "body" && (
                  <Select
                    label="Condition Value Type"
                    name="conditionValueType"
                    value={bodyValueType}
                    disabled={isSubmitting || !isTargetReady}
                    onChange={(event) => {
                      clearErrors();
                      setBodyValueType(
                        event.target.value as BodyConditionValueType,
                      );
                    }}
                  >
                    <option value="string">String</option>
                    <option value="number">Number</option>
                    <option value="boolean">Boolean</option>
                    <option value="null">Null</option>
                  </Select>
                )}

                {conditionSource === "body" && bodyValueType === "boolean" ? (
                  <Select
                    label="Condition Value"
                    name="conditionBooleanValue"
                    value={conditionBooleanValue}
                    disabled={isSubmitting || !isTargetReady}
                    onChange={(event) => {
                      clearErrors();
                      setConditionBooleanValue(
                        event.target.value as "true" | "false",
                      );
                    }}
                  >
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </Select>
                ) : conditionSource === "body" && bodyValueType === "null" ? (
                  <p className="border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
                    Condition value will be sent as JSON <code className="text-foreground">null</code>.
                  </p>
                ) : (
                  <Input
                    label="Condition Value"
                    name="conditionValue"
                    type={
                      conditionSource === "body" && bodyValueType === "number"
                        ? "number"
                        : "text"
                    }
                    placeholder={
                      conditionSource === "body" && bodyValueType === "number"
                        ? "e.g. 42"
                        : "e.g. admin"
                    }
                    value={conditionValueInput}
                    disabled={isSubmitting || !isTargetReady}
                    onChange={(event) => {
                      clearErrors();
                      setConditionValueInput(event.target.value);
                    }}
                  />
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="border border-border bg-surface-elevated px-3 py-2.5 text-xs text-muted-foreground">
            Existing conditions ({scenario?.conditions.length ?? 0}) are
            evaluated using strict AND semantics and will be preserved unchanged
            when saving.
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="HTTP Status Code"
            name="statusCode"
            type="number"
            min={200}
            max={599}
            step={1}
            required
            value={statusCodeInput}
            disabled={isSubmitting || !isTargetReady}
            onChange={(event) => {
              clearErrors();
              setStatusCodeInput(event.target.value);
            }}
          />

          <Input
            label="Artificial Delay (ms)"
            name="delayMs"
            type="number"
            min={0}
            max={30000}
            step={1}
            required
            value={delayMsInput}
            disabled={isSubmitting || !isTargetReady}
            onChange={(event) => {
              clearErrors();
              setDelayMsInput(event.target.value);
            }}
          />
        </div>

        <div className="space-y-2">
          <Select
            label="Failure Behavior"
            name="failureType"
            value={failureTypeInput}
            disabled={isSubmitting || !isTargetReady}
            onChange={(event) => {
              clearErrors();
              setFailureTypeInput(event.target.value as FailureOptionValue);
            }}
          >
            <option value="">None (normal response)</option>
            <option value="http_error">HTTP Error</option>
            <option value="timeout">Simulated Timeout</option>
            <option value="connection_reset">Connection Reset</option>
          </Select>

          {failureTypeInput === "timeout" && (
            <p className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              Simulated timeout waits for the fixed simulated timeout duration
              (5 seconds by default) and returns HTTP 504 Gateway Timeout.
              Configured delay, status code, response headers, and response body
              are ignored.
            </p>
          )}

          {failureTypeInput === "connection_reset" && (
            <p className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              Connection reset abruptly destroys the underlying socket without
              sending an HTTP response. Configured delay, status code, response
              headers, and response body are ignored.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={bodyFieldId}
              className="block font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              Response Body
            </label>

            <label
              htmlFor={noBodyCheckboxId}
              className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
            >
              <input
                id={noBodyCheckboxId}
                type="checkbox"
                checked={noBody}
                disabled={isSubmitting || !isTargetReady}
                onChange={(event) => {
                  clearErrors();
                  setNoBody(event.target.checked);
                }}
                className="h-4 w-4 accent-primary"
              />
              <span>No response body (null)</span>
            </label>
          </div>

          <textarea
            id={bodyFieldId}
            name="responseBody"
            rows={7}
            value={responseBodyInput}
            disabled={isSubmitting || !isTargetReady || noBody}
            placeholder={
              noBody
                ? "Response body is null (no body will be sent)"
                : '{\n  "ok": true\n}'
            }
            onChange={(event) => {
              clearErrors();
              setResponseBodyInput(event.target.value);
            }}
            className="w-full border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground/60 transition-colors focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
          />
          <p className="text-[11px] text-muted-foreground">
            Uncheck &ldquo;No response body (null)&rdquo; to send a text or JSON
            body (including an empty string). Maximum size: 1 MiB UTF-8.
          </p>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Response Headers
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Up to {MAX_RESPONSE_HEADERS_COUNT} custom headers. Hop-by-hop
                and framing headers are disallowed.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 shrink-0 sm:h-8"
              disabled={
                isSubmitting ||
                !isTargetReady ||
                headerRows.length >= MAX_RESPONSE_HEADERS_COUNT
              }
              onClick={handleAddHeaderRow}
            >
              Add Header
            </Button>
          </div>

          {headerRows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No custom response headers configured.
            </p>
          ) : (
            <div className="space-y-2">
              {headerRows.map((row, index) => (
                <div
                  key={row.id}
                  className="grid grid-cols-1 gap-2 border border-border bg-surface-elevated p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                >
                  <Input
                    label={`Header ${index + 1} Name`}
                    aria-label={`Header ${index + 1} Name`}
                    placeholder="Content-Type"
                    value={row.name}
                    disabled={isSubmitting || !isTargetReady}
                    onChange={(event) =>
                      handleUpdateHeaderRow(row.id, "name", event.target.value)
                    }
                  />
                  <Input
                    label={`Header ${index + 1} Value`}
                    aria-label={`Header ${index + 1} Value`}
                    placeholder="application/json"
                    value={row.value}
                    disabled={isSubmitting || !isTargetReady}
                    onChange={(event) =>
                      handleUpdateHeaderRow(row.id, "value", event.target.value)
                    }
                  />
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-9 sm:h-8"
                    disabled={isSubmitting || !isTargetReady}
                    onClick={() => handleRemoveHeaderRow(row.id)}
                    aria-label={`Remove Header ${index + 1}`}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </form>
    </Drawer>
  );
}
