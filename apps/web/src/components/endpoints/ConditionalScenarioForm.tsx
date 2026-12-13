"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { api, isApiError, type Scenario } from "../../lib/api";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { ScenarioConditionFields } from "./ScenarioConditionFields";
import { ScenarioResponseFields } from "./ScenarioResponseFields";
import {
  MAX_CONDITIONS_COUNT,
  MAX_RESPONSE_HEADERS_COUNT,
  MAX_SCENARIO_PRIORITY,
  MIN_SCENARIO_PRIORITY,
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
  onCancel?: () => void;
  onCreated?: (scenario: Scenario) => void;
  onUpdated?: (scenario: Scenario) => void;
}

export function ConditionalScenarioForm({
  mode,
  projectId,
  endpointId,
  routeId,
  scenario = null,
  active = true,
  onCancel,
  onCreated,
  onUpdated,
}: ConditionalScenarioFormProps) {
  const formId = useId();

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

  const [conditionDrafts, setConditionDrafts] = useState<ConditionDraft[]>(
    () => [createConditionDraft(nextConditionIdRef)],
  );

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
      nextConditionIdRef.current = 0;
      setConditionDrafts([createConditionDraft(nextConditionIdRef)]);
    }
    // Intentionally reset only when form visibility, mode, or target identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, projectId, endpointId, routeId, scenarioId]);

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

  return (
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
        <ScenarioConditionFields
          conditions={conditionDrafts}
          disabled={isSubmitting || !isTargetReady}
          onAddCondition={handleAddCondition}
          onRemoveCondition={handleRemoveCondition}
          onConditionChange={handleConditionChange}
        />
      ) : (
        <div className="border border-border bg-surface-elevated px-3 py-2.5 text-xs text-muted-foreground">
          Existing conditions ({scenario?.conditions.length ?? 0}) are
          evaluated using strict AND semantics and will be preserved unchanged
          when saving.
        </div>
      )}

      <ScenarioResponseFields
        variant="conditional"
        statusCodeInput={statusCodeInput}
        delayMsInput={delayMsInput}
        failureTypeInput={failureTypeInput}
        noBody={noBody}
        responseBodyInput={responseBodyInput}
        headerRows={headerRows}
        disabled={isSubmitting || !isTargetReady}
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
    </form>
  );
}
