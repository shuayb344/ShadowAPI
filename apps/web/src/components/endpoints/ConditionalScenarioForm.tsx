"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { api, isApiError, type Scenario } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { ScenarioConditionFields } from "./ScenarioConditionFields";
import { ScenarioResponseFields } from "./ScenarioResponseFields";
import {
  MAX_CONDITIONS_COUNT,
  MAX_RESPONSE_HEADERS_COUNT,
  MAX_SCENARIO_PRIORITY,
  MIN_SCENARIO_PRIORITY,
  conditionsToDrafts,
  createConditionDraft,
  headersRecordToRows,
  toFailureOptionValue,
  validateConditionalScenarioForm,
  type ConditionDraft,
  type ConditionDraftPatch,
  type FailureOptionValue,
  type HeaderRow,
} from "./scenario-form";

export interface ConditionalScenarioFormProps {
  mode: "create" | "edit";
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenario?: Scenario | null;
  /**
   * Controls whether the form is currently active/visible. When toggled
   * (e.g. inside a drawer that stays mounted), state resets cleanly.
   */
  active?: boolean;
  /** Optional external form id so a parent drawer footer can submit the form. */
  formId?: string;
  /** Hides the inline Cancel/Submit footer when rendered inside a Drawer with its own sticky footer. */
  hideActions?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSubmittingChange?: (submitting: boolean) => void;
  onCancel?: () => void;
  onCreated?: (scenario: Scenario) => void;
  onUpdated?: (scenario: Scenario) => void;
}

function serializeFormSnapshot(params: {
  nameInput: string;
  priorityInput: string;
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
  conditionDrafts: ConditionDraft[];
}): string {
  return JSON.stringify({
    nameInput: params.nameInput,
    priorityInput: params.priorityInput,
    statusCodeInput: params.statusCodeInput,
    delayMsInput: params.delayMsInput,
    failureTypeInput: params.failureTypeInput,
    noBody: params.noBody,
    responseBodyInput: params.responseBodyInput,
    headerRows: params.headerRows.map((row) => ({
      name: row.name,
      value: row.value,
    })),
    conditionDrafts: params.conditionDrafts.map((draft) => ({
      source: draft.source,
      operator: draft.operator,
      property: draft.property,
      value: draft.value,
      bodyValueType: draft.bodyValueType,
      booleanValue: draft.booleanValue,
    })),
  });
}

function focusFieldOrAlert(
  formElement: HTMLFormElement | null,
  errorAlertElement: HTMLDivElement | null,
  errorField?: string | null,
) {
  if (errorField && formElement) {
    const target = formElement.querySelector<HTMLElement>(
      `[name="${CSS.escape(errorField)}"]`,
    );
    if (target) {
      target.scrollIntoView?.({ block: "center" });
      target.focus();
      return;
    }
  }

  if (errorAlertElement) {
    errorAlertElement.scrollIntoView?.({ block: "nearest" });
    errorAlertElement.focus();
  }
}

export function ConditionalScenarioForm({
  mode,
  projectId,
  endpointId,
  routeId,
  scenario = null,
  active = true,
  formId: externalFormId,
  hideActions = false,
  onDirtyChange,
  onSubmittingChange,
  onCancel,
  onCreated,
  onUpdated,
}: ConditionalScenarioFormProps) {
  const generatedFormId = useId();
  const formId = externalFormId ?? generatedFormId;
  const errorSummaryId = useId();

  const formRef = useRef<HTMLFormElement | null>(null);
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const nextHeaderRowIdRef = useRef(0);
  const nextConditionIdRef = useRef(0);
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

  const [conditionDrafts, setConditionDrafts] = useState<ConditionDraft[]>(() =>
    mode === "edit" && scenario
      ? conditionsToDrafts(scenario.conditions, nextConditionIdRef)
      : [createConditionDraft(nextConditionIdRef)],
  );

  const [initialSnapshot, setInitialSnapshot] = useState<string>(() =>
    serializeFormSnapshot({
      nameInput: scenario?.name ?? "",
      priorityInput: String(scenario?.priority ?? 100),
      statusCodeInput: String(scenario?.statusCode ?? 200),
      delayMsInput: String(scenario?.delayMs ?? 0),
      failureTypeInput: toFailureOptionValue(scenario?.failureType),
      noBody: mode === "edit" ? scenario?.responseBody === null : true,
      responseBodyInput: scenario?.responseBody ?? "",
      headerRows:
        mode === "edit"
          ? headersRecordToRows(scenario?.responseHeaders, { current: 0 })
          : [],
      conditionDrafts:
        mode === "edit" && scenario
          ? conditionsToDrafts(scenario.conditions, { current: 0 })
          : [createConditionDraft({ current: 0 })],
    }),
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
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
    onSubmittingChange?.(false);
    setValidationError(null);
    setErrorField(null);
    setApiError(null);

    if (mode === "edit" && scenario) {
      const nextName = scenario.name;
      const nextPriority = String(scenario.priority ?? 100);
      const nextStatus = String(scenario.statusCode);
      const nextDelay = String(scenario.delayMs);
      const nextFailure = toFailureOptionValue(scenario.failureType);
      const nextNoBody = scenario.responseBody === null;
      const nextBody = scenario.responseBody ?? "";
      nextHeaderRowIdRef.current = 0;
      const nextHeaders = headersRecordToRows(
        scenario.responseHeaders,
        nextHeaderRowIdRef,
      );
      nextConditionIdRef.current = 0;
      const nextConditions = conditionsToDrafts(
        scenario.conditions,
        nextConditionIdRef,
      );

      setNameInput(nextName);
      setPriorityInput(nextPriority);
      setStatusCodeInput(nextStatus);
      setDelayMsInput(nextDelay);
      setFailureTypeInput(nextFailure);
      setNoBody(nextNoBody);
      setResponseBodyInput(nextBody);
      setHeaderRows(nextHeaders);
      setConditionDrafts(nextConditions);
      setInitialSnapshot(
        serializeFormSnapshot({
          nameInput: nextName,
          priorityInput: nextPriority,
          statusCodeInput: nextStatus,
          delayMsInput: nextDelay,
          failureTypeInput: nextFailure,
          noBody: nextNoBody,
          responseBodyInput: nextBody,
          headerRows: nextHeaders,
          conditionDrafts: nextConditions,
        }),
      );
    } else if (mode === "create") {
      nextHeaderRowIdRef.current = 0;
      nextConditionIdRef.current = 0;
      const initialConditions = [createConditionDraft(nextConditionIdRef)];

      setNameInput("");
      setPriorityInput("100");
      setStatusCodeInput("200");
      setDelayMsInput("0");
      setFailureTypeInput("");
      setNoBody(true);
      setResponseBodyInput("");
      setHeaderRows([]);
      setConditionDrafts(initialConditions);
      setInitialSnapshot(
        serializeFormSnapshot({
          nameInput: "",
          priorityInput: "100",
          statusCodeInput: "200",
          delayMsInput: "0",
          failureTypeInput: "",
          noBody: true,
          responseBodyInput: "",
          headerRows: [],
          conditionDrafts: initialConditions,
        }),
      );
    }
    // Intentionally reset only when form visibility, mode, or target identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, projectId, endpointId, routeId, scenarioId]);

  const currentSnapshot = useMemo(
    () =>
      serializeFormSnapshot({
        nameInput,
        priorityInput,
        statusCodeInput,
        delayMsInput,
        failureTypeInput,
        noBody,
        responseBodyInput,
        headerRows,
        conditionDrafts,
      }),
    [
      nameInput,
      priorityInput,
      statusCodeInput,
      delayMsInput,
      failureTypeInput,
      noBody,
      responseBodyInput,
      headerRows,
      conditionDrafts,
    ],
  );

  const isDirty = active && currentSnapshot !== initialSnapshot;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const displayedError = validationError ?? apiError;

  useEffect(() => {
    if (!displayedError) {
      return;
    }
    focusFieldOrAlert(formRef.current, errorAlertRef.current, errorField);
  }, [displayedError, errorField]);

  function clearErrors() {
    if (validationError) {
      setValidationError(null);
    }
    if (errorField) {
      setErrorField(null);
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

  function handleAddCondition() {
    if (conditionDrafts.length >= MAX_CONDITIONS_COUNT) {
      return;
    }
    clearErrors();
    setConditionDrafts((prev) => [
      ...prev,
      createConditionDraft(nextConditionIdRef),
    ]);
  }

  function handleRemoveCondition(conditionId: number) {
    if (conditionDrafts.length <= 1) {
      return;
    }
    clearErrors();
    setConditionDrafts((prev) =>
      prev.filter((condition) => condition.id !== conditionId),
    );
  }

  function handleConditionChange(
    conditionId: number,
    patch: ConditionDraftPatch,
  ) {
    clearErrors();
    setConditionDrafts((prev) =>
      prev.map((condition) =>
        condition.id === conditionId ? { ...condition, ...patch } : condition,
      ),
    );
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
      conditionDrafts,
    });

    if (validation.error) {
      setValidationError(validation.error);
      setErrorField(validation.errorField ?? null);
      setApiError(null);
      focusFieldOrAlert(
        formRef.current,
        errorAlertRef.current,
        validation.errorField,
      );
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = routeId;
    const targetScenarioId = mode === "edit" ? (scenario?.id ?? null) : null;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    onSubmittingChange?.(true);
    setValidationError(null);
    setErrorField(null);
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

        setInitialSnapshot(currentSnapshot);
        onDirtyChange?.(false);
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

        setInitialSnapshot(currentSnapshot);
        onDirtyChange?.(false);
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
        onSubmittingChange?.(false);
      }
    }
  }

  const isTargetReady = Boolean(
    projectId && endpointId && routeId && (mode === "create" || scenario),
  );
  const nameInvalid = errorField === "scenarioName";
  const priorityInvalid = errorField === "scenarioPriority";

  return (
    <form
      ref={formRef}
      id={formId}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      {displayedError && (
        <div ref={errorAlertRef} tabIndex={-1} className="outline-none">
          <Alert
            id={errorSummaryId}
            variant="error"
            className="px-3 py-2 text-xs"
            description={displayedError}
          />
        </div>
      )}

      {/* A. Identity & Priority */}
      <section aria-label="Identity and Priority" className="space-y-3">
        <div className="space-y-0.5">
          <h3 className="type-card-title text-foreground">
            Identity &amp; Priority
          </h3>
          <p className="type-supporting">
            Higher priority numbers are evaluated first (1–1000). Equal
            priorities are broken deterministically by creation order.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Scenario Name"
            name="scenarioName"
            required
            placeholder="e.g. Rate limited response"
            className="h-10 text-base sm:h-9 sm:text-sm"
            value={nameInput}
            disabled={isSubmitting || !isTargetReady}
            aria-invalid={nameInvalid || undefined}
            aria-describedby={nameInvalid ? errorSummaryId : undefined}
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
            className="h-10 text-base sm:h-9 sm:text-sm"
            value={priorityInput}
            disabled={isSubmitting || !isTargetReady}
            aria-invalid={priorityInvalid || undefined}
            aria-describedby={priorityInvalid ? errorSummaryId : undefined}
            onChange={(event) => {
              clearErrors();
              setPriorityInput(event.target.value);
            }}
          />
        </div>
      </section>

      {/* B. Matching Conditions */}
      <section
        aria-label="Matching Conditions"
        className="border-t border-border pt-5"
      >
        <ScenarioConditionFields
          conditions={conditionDrafts}
          disabled={isSubmitting || !isTargetReady}
          errorField={errorField}
          errorSummaryId={errorSummaryId}
          onAddCondition={handleAddCondition}
          onRemoveCondition={handleRemoveCondition}
          onConditionChange={handleConditionChange}
        />
      </section>

      {/* C. Response & Failure */}
      <section
        aria-label="Response and Failure"
        className="space-y-3 border-t border-border pt-5"
      >
        <h3 className="type-card-title text-foreground">
          Response &amp; Failure
        </h3>

        <ScenarioResponseFields
          variant="conditional"
          statusCodeInput={statusCodeInput}
          delayMsInput={delayMsInput}
          failureTypeInput={failureTypeInput}
          noBody={noBody}
          responseBodyInput={responseBodyInput}
          headerRows={headerRows}
          disabled={isSubmitting || !isTargetReady}
          errorField={errorField}
          errorSummaryId={errorSummaryId}
          onStatusCodeChange={(value) => {
            clearErrors();
            setStatusCodeInput(value);
          }}
          onDelayMsChange={(value) => {
            clearErrors();
            setDelayMsInput(value);
          }}
          onFailureTypeChange={(value) => {
            clearErrors();
            setFailureTypeInput(value);
          }}
          onNoBodyChange={(checked) => {
            clearErrors();
            setNoBody(checked);
          }}
          onResponseBodyChange={(value) => {
            clearErrors();
            setResponseBodyInput(value);
          }}
          onAddHeaderRow={handleAddHeaderRow}
          onUpdateHeaderRow={handleUpdateHeaderRow}
          onRemoveHeaderRow={handleRemoveHeaderRow}
        />
      </section>

      {!hideActions && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          {onCancel && (
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={!isTargetReady}
            loading={isSubmitting}
            loadingText={mode === "create" ? "Creating..." : "Saving..."}
          >
            {mode === "create" ? "Create Scenario" : "Save Changes"}
          </Button>
        </div>
      )}
    </form>
  );
}
