"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";

import {
  api,
  isApiError,
  TEST_MOCK_SUPPORTED_METHODS,
  validateAndBuildTestMockRequest,
  type Endpoint,
  type SupportedHttpMethod,
  type TestMockExecuteRequest,
} from "../../lib/api";
import { useProjectContext } from "../shell/ProjectProvider";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";

interface KeyValueRowState {
  id: number;
  key: string;
  value: string;
}

interface EndpointListState {
  projectId: string | null;
  items: Endpoint[];
  error: string | null;
  isLoading: boolean;
}

const INITIAL_ENDPOINT_LIST_STATE: EndpointListState = {
  projectId: null,
  items: [],
  error: null,
  isLoading: false,
};

export interface BuiltTestRequestMeta {
  endpoint: Endpoint;
  strippedForbiddenHeaders: string[];
}

export interface RequestBuilderProps {
  preferredEndpointId?: string | null;
  isExecuting?: boolean;
  onBuildValidRequest?: (
    payload: TestMockExecuteRequest,
    meta: BuiltTestRequestMeta,
  ) => void;
  onCancel?: () => void;
  onCreateProject?: () => void;
}

/**
 * Renders the Request Tester request-configuration builder for the active
 * project, reusing shared endpoint listing and `validateAndBuildTestMockRequest`
 * client validation without issuing mock executions directly.
 */
export function RequestBuilder({
  preferredEndpointId = null,
  isExecuting = false,
  onBuildValidRequest,
  onCancel,
  onCreateProject,
}: RequestBuilderProps) {
  const formId = useId();
  const bodyFieldId = useId();
  const bodyHelpId = useId();

  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();

  const [endpointsState, setEndpointsState] = useState<EndpointListState>(
    INITIAL_ENDPOINT_LIST_STATE,
  );
  const [selectedEndpointId, setSelectedEndpointId] = useState("");
  const [methodInput, setMethodInput] = useState<SupportedHttpMethod>("GET");
  const [pathInput, setPathInput] = useState("/");
  const [queryRows, setQueryRows] = useState<KeyValueRowState[]>([]);
  const [headerRows, setHeaderRows] = useState<KeyValueRowState[]>([]);
  const [bodyInput, setBodyInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [strippedHeadersNotice, setStrippedHeadersNotice] = useState<
    string[]
  >([]);

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const preferredEndpointIdRef = useRef<string | null>(preferredEndpointId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const nextRowIdRef = useRef(0);

  useLayoutEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useLayoutEffect(() => {
    preferredEndpointIdRef.current = preferredEndpointId;
  }, [preferredEndpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadEndpoints = useCallback(async (projectId: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const generation = ++requestGenerationRef.current;

    setEndpointsState({
      projectId,
      items: [],
      error: null,
      isLoading: true,
    });

    try {
      const list = await api.endpoints.list(projectId, {
        signal: controller.signal,
      });

      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        requestGenerationRef.current !== generation ||
        activeProjectIdRef.current !== projectId
      ) {
        return;
      }

      setEndpointsState({
        projectId,
        items: list,
        error: null,
        isLoading: false,
      });
      const preferredId = preferredEndpointIdRef.current;
      setSelectedEndpointId((prev) => {
        if (prev && list.some((ep) => ep.id === prev)) {
          return prev;
        }
        if (preferredId && list.some((ep) => ep.id === preferredId)) {
          return preferredId;
        }
        return list[0]?.id ?? "";
      });
    } catch (err) {
      if (
        !isMountedRef.current ||
        controller.signal.aborted ||
        requestGenerationRef.current !== generation ||
        activeProjectIdRef.current !== projectId ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }

      setEndpointsState({
        projectId,
        items: [],
        error: isApiError(err) ? err.message : "Failed to load endpoints.",
        isLoading: false,
      });
    } finally {
      if (
        isMountedRef.current &&
        abortControllerRef.current === controller &&
        requestGenerationRef.current === generation
      ) {
        abortControllerRef.current = null;
        setEndpointsState((prev) =>
          prev.projectId === projectId && prev.isLoading
            ? { ...prev, isLoading: false }
            : prev,
        );
      }
    }
  }, []);

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;

    setSelectedEndpointId("");
    setValidationError(null);
    setStrippedHeadersNotice([]);

    if (!activeProjectId) {
      setEndpointsState(INITIAL_ENDPOINT_LIST_STATE);
      return;
    }

    void loadEndpoints(activeProjectId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [activeProjectId, loadEndpoints]);

  useEffect(() => {
    if (
      preferredEndpointId &&
      activeProjectId &&
      endpointsState.projectId === activeProjectId &&
      endpointsState.items.some((ep) => ep.id === preferredEndpointId)
    ) {
      setSelectedEndpointId(preferredEndpointId);
    }
  }, [
    preferredEndpointId,
    activeProjectId,
    endpointsState.projectId,
    endpointsState.items,
  ]);

  const isProjectStateStale =
    activeProjectId !== null && endpointsState.projectId !== activeProjectId;
  const visibleEndpoints = isProjectStateStale ? [] : endpointsState.items;
  const visibleEndpointsError = isProjectStateStale
    ? null
    : endpointsState.error;
  const showEndpointsLoading =
    Boolean(activeProjectId) &&
    (isProjectStateStale || endpointsState.isLoading);

  const selectedEndpoint =
    visibleEndpoints.find((ep) => ep.id === selectedEndpointId) ??
    visibleEndpoints[0] ??
    null;

  const isBodyDisabled = methodInput === "GET" || methodInput === "HEAD";
  const canSend =
    Boolean(activeProjectId) &&
    Boolean(selectedEndpoint) &&
    !showEndpointsLoading &&
    !visibleEndpointsError &&
    !isExecuting;

  function addQueryRow() {
    setQueryRows((prev) => [
      ...prev,
      { id: ++nextRowIdRef.current, key: "", value: "" },
    ]);
    if (validationError) setValidationError(null);
  }

  function updateQueryRow(id: number, field: "key" | "value", value: string) {
    setQueryRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
    if (validationError) setValidationError(null);
  }

  function removeQueryRow(id: number) {
    setQueryRows((prev) => prev.filter((row) => row.id !== id));
    if (validationError) setValidationError(null);
  }

  function addHeaderRow() {
    setHeaderRows((prev) => [
      ...prev,
      { id: ++nextRowIdRef.current, key: "", value: "" },
    ]);
    if (validationError) setValidationError(null);
    if (strippedHeadersNotice.length > 0) setStrippedHeadersNotice([]);
  }

  function updateHeaderRow(id: number, field: "key" | "value", value: string) {
    setHeaderRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );
    if (validationError) setValidationError(null);
    if (strippedHeadersNotice.length > 0) setStrippedHeadersNotice([]);
  }

  function removeHeaderRow(id: number) {
    setHeaderRows((prev) => prev.filter((row) => row.id !== id));
    if (validationError) setValidationError(null);
    if (strippedHeadersNotice.length > 0) setStrippedHeadersNotice([]);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!activeProjectId || !selectedEndpoint || isExecuting) {
      return;
    }

    const result = validateAndBuildTestMockRequest({
      projectId: activeProjectId,
      endpointId: selectedEndpoint.id,
      path: pathInput,
      method: methodInput,
      queryRows: queryRows.map(({ key, value }) => ({ key, value })),
      headerRows: headerRows.map(({ key, value }) => ({ key, value })),
      body: isBodyDisabled ? undefined : bodyInput,
    });

    const uniqueStripped = Array.from(new Set(result.strippedForbiddenHeaders));
    setStrippedHeadersNotice(uniqueStripped);

    if (result.error || !result.payload) {
      setValidationError(result.error ?? "Invalid request configuration.");
      return;
    }

    setValidationError(null);
    onBuildValidRequest?.(result.payload, {
      endpoint: selectedEndpoint,
      strippedForbiddenHeaders: uniqueStripped,
    });
  }

  return (
    <section
      aria-labelledby="request-builder-heading"
      className="clip-angular-lg border border-border bg-surface p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            01 Request Builder
          </p>
          <h2
            id="request-builder-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            Configure Mock Request
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {activeProject
              ? `Active project: ${activeProject.name}`
              : "Select an active project to inspect endpoints and prepare a test request."}
          </p>
        </div>
      </div>

      {isProjectsLoading && projects.length === 0 ? (
        <div
          role="status"
          className="py-8 text-sm font-medium text-muted-foreground"
        >
          Loading projects...
        </div>
      ) : projectsError && projects.length === 0 ? (
        <div className="mt-4 space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {projectsError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refreshProjects()}
          >
            Retry
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <div className="mt-4 space-y-3 border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No projects yet
          </h3>
          <p className="mx-auto max-w-md text-xs text-muted-foreground">
            Create a project and at least one endpoint before building a test
            request.
          </p>
          {onCreateProject && (
            <div>
              <Button variant="primary" size="sm" onClick={onCreateProject}>
                Create Project
              </Button>
            </div>
          )}
        </div>
      ) : !activeProjectId ? (
        <div className="mt-4 border border-border bg-surface-elevated p-6 text-center">
          <p className="text-sm text-muted-foreground">
            Select an active project to load its endpoints.
          </p>
        </div>
      ) : showEndpointsLoading ? (
        <div
          role="status"
          className="py-8 text-sm font-medium text-muted-foreground"
        >
          Loading endpoints...
        </div>
      ) : visibleEndpointsError ? (
        <div className="mt-4 space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {visibleEndpointsError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadEndpoints(activeProjectId)}
          >
            Retry
          </Button>
        </div>
      ) : visibleEndpoints.length === 0 ? (
        <div className="mt-4 space-y-3 border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No endpoints yet
          </h3>
          <p className="mx-auto max-w-md text-xs text-muted-foreground">
            Create an endpoint in{" "}
            <span className="font-medium text-foreground">
              {activeProject?.name ?? "this project"}
            </span>{" "}
            before building a test request.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center justify-center border border-border-strong bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/70 hover:text-primary"
            >
              Manage Endpoints
            </Link>
          </div>
        </div>
      ) : (
        <form
          id={formId}
          noValidate
          onSubmit={handleSubmit}
          className="mt-5 space-y-5"
        >
          {validationError && (
            <div
              role="alert"
              className="border border-error/50 bg-error/10 px-4 py-3 text-sm text-error"
            >
              {validationError}
            </div>
          )}

          {strippedHeadersNotice.length > 0 && (
            <div
              role="status"
              className="border border-warning/40 bg-warning/10 px-4 py-2.5 text-xs text-foreground"
            >
              Restricted headers omitted automatically:{" "}
              <span className="font-mono">
                {strippedHeadersNotice.join(", ")}
              </span>
            </div>
          )}

          <div className="space-y-3">
            <Select
              label="Endpoint"
              name="endpointId"
              value={selectedEndpoint?.id ?? ""}
              disabled={isExecuting}
              onChange={(event) => {
                setSelectedEndpointId(event.target.value);
                if (validationError) setValidationError(null);
              }}
            >
              {visibleEndpoints.map((endpoint) => (
                <option key={endpoint.id} value={endpoint.id}>
                  {endpoint.name} ({endpoint.publicId})
                  {endpoint.isEnabled ? "" : " — Disabled"}
                </option>
              ))}
            </Select>

            {selectedEndpoint && (
              <div
                aria-label="Selected endpoint details"
                className="flex flex-wrap items-center justify-between gap-2 border border-border bg-surface-elevated px-3.5 py-2.5"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {selectedEndpoint.name}
                  </span>
                  <code className="border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground">
                    {selectedEndpoint.publicId}
                  </code>
                </div>
                <Badge
                  variant={selectedEndpoint.isEnabled ? "success" : "outline"}
                  className="clip-angular-sm"
                >
                  {selectedEndpoint.isEnabled ? "Enabled" : "Disabled"}
                </Badge>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
            <Select
              label="Method"
              name="method"
              value={methodInput}
              disabled={isExecuting}
              onChange={(event) => {
                setMethodInput(event.target.value as SupportedHttpMethod);
                if (validationError) setValidationError(null);
              }}
            >
              {TEST_MOCK_SUPPORTED_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </Select>

            <Input
              label="Path"
              name="path"
              placeholder="/users"
              value={pathInput}
              disabled={isExecuting}
              onChange={(event) => {
                setPathInput(event.target.value);
                if (validationError) setValidationError(null);
              }}
            />
          </div>

          <div className="space-y-3 border border-border bg-surface-elevated p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-foreground">
                  Query Parameters
                </h3>
                <p className="text-xs text-muted-foreground">
                  Repeated keys are preserved cleanly.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
                disabled={isExecuting}
                onClick={addQueryRow}
              >
                Add Query Param
              </Button>
            </div>

            {queryRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No query parameters added.
              </p>
            ) : (
              <div className="space-y-2">
                {queryRows.map((row, index) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                  >
                    <Input
                      label={`Query param ${index + 1} key`}
                      placeholder="page"
                      value={row.key}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateQueryRow(row.id, "key", event.target.value)
                      }
                    />
                    <Input
                      label={`Query param ${index + 1} value`}
                      placeholder="1"
                      value={row.value}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateQueryRow(row.id, "value", event.target.value)
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 w-full px-3.5 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
                      disabled={isExecuting}
                      aria-label={`Remove query param ${index + 1}`}
                      onClick={() => removeQueryRow(row.id)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3 border border-border bg-surface-elevated p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-medium text-foreground">
                  Custom Headers
                </h3>
                <p className="text-xs text-muted-foreground">
                  Cookie and hop-by-hop headers are omitted automatically.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
                disabled={isExecuting}
                onClick={addHeaderRow}
              >
                Add Header
              </Button>
            </div>

            {headerRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No custom headers added.
              </p>
            ) : (
              <div className="space-y-2">
                {headerRows.map((row, index) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                  >
                    <Input
                      label={`Header ${index + 1} name`}
                      placeholder="x-api-key"
                      value={row.key}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateHeaderRow(row.id, "key", event.target.value)
                      }
                    />
                    <Input
                      label={`Header ${index + 1} value`}
                      placeholder="value"
                      value={row.value}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateHeaderRow(row.id, "value", event.target.value)
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 w-full px-3.5 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
                      disabled={isExecuting}
                      aria-label={`Remove header ${index + 1}`}
                      onClick={() => removeHeaderRow(row.id)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border border-border bg-surface-elevated p-4">
            <label
              htmlFor={bodyFieldId}
              className="block text-sm font-medium text-foreground"
            >
              Request Body
            </label>
            <textarea
              id={bodyFieldId}
              rows={6}
              disabled={isBodyDisabled || isExecuting}
              aria-describedby={bodyHelpId}
              placeholder={
                isBodyDisabled
                  ? `Request body is disabled for ${methodInput}`
                  : '{"key":"value"}'
              }
              value={bodyInput}
              onChange={(event) => {
                setBodyInput(event.target.value);
                if (validationError) setValidationError(null);
              }}
              className="w-full border border-border-strong bg-surface p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <p id={bodyHelpId} className="text-xs text-muted-foreground">
              {isBodyDisabled
                ? `Request bodies are disabled for ${methodInput} requests.`
                : "Up to 1 MiB UTF-8 payload."}
            </p>
          </div>

          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:pt-1">
            <Button
              type="submit"
              variant="primary"
              className="h-11 w-full px-5 whitespace-nowrap sm:h-9 sm:w-auto sm:px-4"
              disabled={!canSend}
              loading={isExecuting}
              loadingText="Sending..."
            >
              Send
            </Button>

            <Button
              type="button"
              variant="secondary"
              className="h-10 w-full px-4 whitespace-nowrap sm:h-9 sm:w-auto"
              disabled={!isExecuting}
              onClick={() => onCancel?.()}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
