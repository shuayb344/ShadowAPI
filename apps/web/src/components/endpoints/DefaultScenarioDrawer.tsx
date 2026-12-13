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
import { Drawer } from "../ui/Drawer";
import { ScenarioResponseFields } from "./ScenarioResponseFields";
import {
  MAX_RESPONSE_HEADERS_COUNT,
  headersRecordToRows,
  toFailureOptionValue,
  validateDefaultScenarioForm,
  type FailureOptionValue,
  type HeaderRow,
} from "./scenario-form";

// Re-exported for backward compatibility. These helpers used to live in this module.
export {
  BODYLESS_STATUS_CODES,
  MAX_AGGREGATE_HEADER_BYTES,
  MAX_HEADER_NAME_BYTES,
  MAX_HEADER_VALUE_BYTES,
  MAX_RESPONSE_BODY_BYTES,
  MAX_RESPONSE_HEADERS_COUNT,
  headersRecordToRows,
  toFailureOptionValue,
  validateDefaultScenarioForm,
  type DefaultScenarioValidationResult,
  type FailureOptionValue,
  type HeaderRow,
} from "./scenario-form";

export interface DefaultScenarioDrawerProps {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenario: Scenario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (scenario: Scenario) => void;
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
        className="space-y-4"
      >
        {displayedError && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {displayedError}
          </div>
        )}

        <ScenarioResponseFields
          statusCodeInput={statusCodeInput}
          delayMsInput={delayMsInput}
          failureTypeInput={failureTypeInput}
          noBody={noBody}
          responseBodyInput={responseBodyInput}
          headerRows={headerRows}
          disabled={inputsDisabled}
          onStatusCodeChange={(value) => {
            setStatusCodeInput(value);
            if (validationError) setValidationError(null);
          }}
          onDelayMsChange={(value) => {
            setDelayMsInput(value);
            if (validationError) setValidationError(null);
          }}
          onFailureTypeChange={(value) => {
            setFailureTypeInput(value);
            if (validationError) setValidationError(null);
          }}
          onNoBodyChange={(checked) => {
            setNoBody(checked);
            if (validationError) setValidationError(null);
          }}
          onResponseBodyChange={(value) => {
            setResponseBodyInput(value);
            if (validationError) setValidationError(null);
          }}
          onAddHeaderRow={handleAddHeaderRow}
          onUpdateHeaderRow={handleUpdateHeaderRow}
          onRemoveHeaderRow={handleRemoveHeaderRow}
        />
      </form>
    </Drawer>
  );
}
