"use client";

import {
  useCallback,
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

function serializeDefaultSnapshot(params: {
  statusCodeInput: string;
  delayMsInput: string;
  failureTypeInput: FailureOptionValue;
  noBody: boolean;
  responseBodyInput: string;
  headerRows: HeaderRow[];
}): string {
  return JSON.stringify({
    statusCodeInput: params.statusCodeInput,
    delayMsInput: params.delayMsInput,
    failureTypeInput: params.failureTypeInput,
    noBody: params.noBody,
    responseBodyInput: params.responseBodyInput,
    headerRows: params.headerRows.map((row) => ({
      name: row.name,
      value: row.value,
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
  const errorSummaryId = useId();

  const formRef = useRef<HTMLFormElement | null>(null);
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const discardAlertRef = useRef<HTMLDivElement | null>(null);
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
  const [initialSnapshot, setInitialSnapshot] = useState<string>(() =>
    serializeDefaultSnapshot({
      statusCodeInput: String(scenario?.statusCode ?? 200),
      delayMsInput: String(scenario?.delayMs ?? 0),
      failureTypeInput: toFailureOptionValue(scenario?.failureType),
      noBody: scenario ? scenario.responseBody === null : true,
      responseBodyInput: scenario?.responseBody ?? "",
      headerRows: headersRecordToRows(scenario?.responseHeaders, {
        current: 0,
      }),
    }),
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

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
    setErrorField(null);
    setApiError(null);
    setDiscardConfirmOpen(false);

    if (scenario) {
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

      setStatusCodeInput(nextStatus);
      setDelayMsInput(nextDelay);
      setFailureTypeInput(nextFailure);
      setNoBody(nextNoBody);
      setResponseBodyInput(nextBody);
      setHeaderRows(nextHeaders);
      setInitialSnapshot(
        serializeDefaultSnapshot({
          statusCodeInput: nextStatus,
          delayMsInput: nextDelay,
          failureTypeInput: nextFailure,
          noBody: nextNoBody,
          responseBodyInput: nextBody,
          headerRows: nextHeaders,
        }),
      );
    } else {
      nextHeaderRowIdRef.current = 0;
      setStatusCodeInput("200");
      setDelayMsInput("0");
      setFailureTypeInput("");
      setNoBody(true);
      setResponseBodyInput("");
      setHeaderRows([]);
      setInitialSnapshot(
        serializeDefaultSnapshot({
          statusCodeInput: "200",
          delayMsInput: "0",
          failureTypeInput: "",
          noBody: true,
          responseBodyInput: "",
          headerRows: [],
        }),
      );
    }
  }, [open, projectId, endpointId, routeId, scenario?.id]);

  const currentSnapshot = useMemo(
    () =>
      serializeDefaultSnapshot({
        statusCodeInput,
        delayMsInput,
        failureTypeInput,
        noBody,
        responseBodyInput,
        headerRows,
      }),
    [
      statusCodeInput,
      delayMsInput,
      failureTypeInput,
      noBody,
      responseBodyInput,
      headerRows,
    ],
  );

  const isDirty = open && currentSnapshot !== initialSnapshot;
  const displayedError = apiError ?? validationError;

  useEffect(() => {
    if (!displayedError) {
      return;
    }
    focusFieldOrAlert(formRef.current, errorAlertRef.current, errorField);
  }, [displayedError, errorField]);

  useEffect(() => {
    if (discardConfirmOpen) {
      discardAlertRef.current?.querySelector("button")?.focus();
    }
  }, [discardConfirmOpen]);

  const handleDrawerOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        onOpenChange(true);
        return;
      }

      if (isSubmittingRef.current) {
        return;
      }

      if (isDirty) {
        setDiscardConfirmOpen(true);
        return;
      }

      setDiscardConfirmOpen(false);
      onOpenChange(false);
    },
    [isDirty, onOpenChange],
  );

  function handleConfirmDiscard() {
    setDiscardConfirmOpen(false);
    setInitialSnapshot(currentSnapshot);
    onOpenChange(false);
  }

  function clearErrors() {
    if (validationError) setValidationError(null);
    if (errorField) setErrorField(null);
    if (apiError) setApiError(null);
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

  function handleRemoveHeaderRow(rowId: number) {
    clearErrors();
    setHeaderRows((prev) => prev.filter((row) => row.id !== rowId));
  }

  function handleUpdateHeaderRow(
    rowId: number,
    field: "name" | "value",
    nextValue: string,
  ) {
    clearErrors();
    setHeaderRows((prev) =>
      prev.map((row) =>
        row.id === rowId ? { ...row, [field]: nextValue } : row,
      ),
    );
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
    const targetScenarioId = scenario.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setValidationError(null);
    setErrorField(null);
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

      setDiscardConfirmOpen(false);
      setInitialSnapshot(currentSnapshot);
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

  const inputsDisabled =
    isSubmitting || !projectId || !endpointId || !routeId || !scenario;

  return (
    <Drawer
      open={open}
      onOpenChange={handleDrawerOpenChange}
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
            type="button"
            variant="secondary"
            className="h-10 sm:h-9"
            disabled={isSubmitting}
            onClick={() => handleDrawerOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            className="h-10 sm:h-9"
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
        ref={formRef}
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {discardConfirmOpen && (
          <div ref={discardAlertRef}>
            <Alert
              variant="warning"
              title="Unsaved changes"
              className="px-3 py-2.5 text-xs"
            >
              <div className="space-y-2.5">
                <p>
                  You have unsaved changes. Are you sure you want to discard
                  them?
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-9 sm:h-8"
                    onClick={() => setDiscardConfirmOpen(false)}
                  >
                    Keep Editing
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-9 sm:h-8"
                    onClick={handleConfirmDiscard}
                  >
                    Discard Changes
                  </Button>
                </div>
              </div>
            </Alert>
          </div>
        )}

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

        <ScenarioResponseFields
          variant="default"
          statusCodeInput={statusCodeInput}
          delayMsInput={delayMsInput}
          failureTypeInput={failureTypeInput}
          noBody={noBody}
          responseBodyInput={responseBodyInput}
          headerRows={headerRows}
          disabled={inputsDisabled}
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
      </form>
    </Drawer>
  );
}
