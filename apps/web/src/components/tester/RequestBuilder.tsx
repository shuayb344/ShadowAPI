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
  validateAndNormalizeTestMockPath,
  type Endpoint,
  type Route,
  type SupportedHttpMethod,
  type TestMockExecuteRequest,
} from "../../lib/api";
import { useProjectContext } from "../shell/ProjectProvider";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button, buttonClassName } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Skeleton } from "../ui/Skeleton";
import {
  clearRequestTesterDraft,
  loadRequestTesterDraft,
  saveRequestTesterDraft,
} from "./request-draft-storage";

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

interface RouteListState {
  projectId: string | null;
  endpointId: string | null;
  items: Route[];
  error: string | null;
  isLoading: boolean;
}

const INITIAL_ROUTE_LIST_STATE: RouteListState = {
  projectId: null,
  endpointId: null,
  items: [],
  error: null,
  isLoading: false,
};

const COMMON_HEADER_NAME_SUGGESTIONS = [
  "Content-Type",
  "Accept",
  "Authorization",
  "X-API-Key",
  "X-Request-ID",
  "Cache-Control",
  "If-None-Match",
  "User-Agent",
  "Origin",
] as const;

const COMMON_HEADER_VALUE_SUGGESTIONS = [
  "application/json",
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain",
  "application/xml",
  "*/*",
] as const;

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
  const headerNameListId = useId();
  const headerValueListId = useId();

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
  const [routesState, setRoutesState] = useState<RouteListState>(
    INITIAL_ROUTE_LIST_STATE,
  );
  const [selectedEndpointId, setSelectedEndpointId] = useState("");
  const [methodInput, setMethodInput] = useState<SupportedHttpMethod>("GET");
  const [pathInput, setPathInput] = useState("/");
  const [queryRows, setQueryRows] = useState<KeyValueRowState[]>([]);
  const [headerRows, setHeaderRows] = useState<KeyValueRowState[]>([]);
  const [bodyInput, setBodyInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [validationErrorNonce, setValidationErrorNonce] = useState(0);
  const [strippedHeadersNotice, setStrippedHeadersNotice] = useState<
    string[]
  >([]);
  const [hydratedProjectId, setHydratedProjectId] = useState<string | null>(
    null,
  );

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const preferredEndpointIdRef = useRef<string | null>(preferredEndpointId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const routesAbortControllerRef = useRef<AbortController | null>(null);
  const routesGenerationRef = useRef(0);
  const nextRowIdRef = useRef(0);
  const validationAlertRef = useRef<HTMLDivElement | null>(null);
  const shouldFocusValidationErrorRef = useRef(false);
  const skipNextSaveRef = useRef(false);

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
        if (preferredId && list.some((ep) => ep.id === preferredId)) {
          return preferredId;
        }
        if (prev && list.some((ep) => ep.id === prev)) {
          return prev;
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
    skipNextSaveRef.current = true;
    setValidationError(null);
    setStrippedHeadersNotice([]);

    if (!activeProjectId) {
      setSelectedEndpointId("");
      setMethodInput("GET");
      setPathInput("/");
      setQueryRows([]);
      setHeaderRows([]);
      setBodyInput("");
      setHydratedProjectId(null);
      return;
    }

    const draft = loadRequestTesterDraft(activeProjectId);
    if (draft) {
      setSelectedEndpointId(draft.endpointId);
      setMethodInput(draft.method);
      setPathInput(draft.path);
      setQueryRows(
        draft.queryParams.map((row) => ({
          id: ++nextRowIdRef.current,
          key: row.key,
          value: row.value,
        })),
      );
      setHeaderRows(
        draft.headers.map((row) => ({
          id: ++nextRowIdRef.current,
          key: row.key,
          value: row.value,
        })),
      );
      setBodyInput("");
    } else {
      setSelectedEndpointId("");
      setMethodInput("GET");
      setPathInput("/");
      setQueryRows([]);
      setHeaderRows([]);
      setBodyInput("");
    }
    setHydratedProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId || hydratedProjectId !== activeProjectId) {
      return;
    }
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    saveRequestTesterDraft(activeProjectId, {
      endpointId: selectedEndpointId,
      method: methodInput,
      path: pathInput,
      queryParams: queryRows.map(({ key, value }) => ({ key, value })),
      headers: headerRows.map(({ key, value }) => ({ key, value })),
    });
  }, [
    activeProjectId,
    hydratedProjectId,
    selectedEndpointId,
    methodInput,
    pathInput,
    queryRows,
    headerRows,
  ]);

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;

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

  useEffect(() => {
    if (!validationError || !shouldFocusValidationErrorRef.current) {
      return;
    }
    shouldFocusValidationErrorRef.current = false;
    validationAlertRef.current?.scrollIntoView?.({ block: "nearest" });
    validationAlertRef.current?.focus();
  }, [validationError, validationErrorNonce]);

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

  const selectedEndpointIdForRoutes = selectedEndpoint?.id ?? null;

  useEffect(() => {
    routesAbortControllerRef.current?.abort();
    routesAbortControllerRef.current = null;
    const generation = ++routesGenerationRef.current;

    if (!activeProjectId || !selectedEndpointIdForRoutes) {
      setRoutesState(INITIAL_ROUTE_LIST_STATE);
      return;
    }

    const controller = new AbortController();
    routesAbortControllerRef.current = controller;

    setRoutesState({
      projectId: activeProjectId,
      endpointId: selectedEndpointIdForRoutes,
      items: [],
      error: null,
      isLoading: true,
    });

    void api.routes
      .list(activeProjectId, selectedEndpointIdForRoutes, {
        signal: controller.signal,
      })
      .then((routes) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          routesGenerationRef.current !== generation ||
          activeProjectIdRef.current !== activeProjectId
        ) {
          return;
        }
        setRoutesState({
          projectId: activeProjectId,
          endpointId: selectedEndpointIdForRoutes,
          items: routes,
          error: null,
          isLoading: false,
        });
      })
      .catch((err: unknown) => {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          routesGenerationRef.current !== generation ||
          activeProjectIdRef.current !== activeProjectId ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }
        setRoutesState({
          projectId: activeProjectId,
          endpointId: selectedEndpointIdForRoutes,
          items: [],
          error: isApiError(err) ? err.message : "Failed to load routes.",
          isLoading: false,
        });
      })
      .finally(() => {
        if (
          isMountedRef.current &&
          routesAbortControllerRef.current === controller &&
          routesGenerationRef.current === generation
        ) {
          routesAbortControllerRef.current = null;
        }
      });

    return () => {
      controller.abort();
      if (routesAbortControllerRef.current === controller) {
        routesAbortControllerRef.current = null;
      }
      routesGenerationRef.current += 1;
    };
  }, [activeProjectId, selectedEndpointIdForRoutes]);

  const isRoutesStateStale =
    activeProjectId !== null &&
    selectedEndpointIdForRoutes !== null &&
    (routesState.projectId !== activeProjectId ||
      routesState.endpointId !== selectedEndpointIdForRoutes);
  const visibleRoutes = isRoutesStateStale ? [] : routesState.items;
  const routesError = isRoutesStateStale ? null : routesState.error;
  const showRoutesLoading =
    Boolean(activeProjectId && selectedEndpointIdForRoutes) &&
    (isRoutesStateStale || routesState.isLoading);

  const normalizedPathForRouteMatch =
    validateAndNormalizeTestMockPath(pathInput).path ?? null;
  const matchingRoute =
    normalizedPathForRouteMatch !== null && selectedEndpointIdForRoutes !== null
      ? (visibleRoutes.find(
          (route) =>
            route.endpointId === selectedEndpointIdForRoutes &&
            route.method === methodInput &&
            route.path === normalizedPathForRouteMatch,
        ) ?? null)
      : null;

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

  function handleReset() {
    const defaultEndpointId =
      preferredEndpointId &&
      visibleEndpoints.some((ep) => ep.id === preferredEndpointId)
        ? preferredEndpointId
        : (visibleEndpoints[0]?.id ?? "");

    const willChangeDraftState =
      selectedEndpointId !== defaultEndpointId ||
      methodInput !== "GET" ||
      pathInput !== "/" ||
      queryRows.length > 0 ||
      headerRows.length > 0 ||
      bodyInput !== "";

    if (willChangeDraftState) {
      skipNextSaveRef.current = true;
    }

    if (activeProjectId) {
      clearRequestTesterDraft(activeProjectId);
    }

    setSelectedEndpointId(defaultEndpointId);
    setMethodInput("GET");
    setPathInput("/");
    setQueryRows([]);
    setHeaderRows([]);
    setBodyInput("");
    setValidationError(null);
    setStrippedHeadersNotice([]);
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
      shouldFocusValidationErrorRef.current = true;
      setValidationError(result.error ?? "Invalid request configuration.");
      setValidationErrorNonce((prev) => prev + 1);
      return;
    }

    shouldFocusValidationErrorRef.current = false;
    setValidationError(null);
    onBuildValidRequest?.(result.payload, {
      endpoint: selectedEndpoint,
      strippedForbiddenHeaders: uniqueStripped,
    });
  }

  return (
    <section
      aria-labelledby="request-builder-heading"
      className="border border-border bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2
            id="request-builder-heading"
            className="type-section-title text-foreground"
          >
            Configure Mock Request
          </h2>
          <p className="type-supporting mt-1">
            {activeProject
              ? `Active project: ${activeProject.name}`
              : "Select an active project to inspect endpoints and prepare a test request."}
          </p>
        </div>
      </div>

      {isProjectsLoading && projects.length === 0 ? (
        <div role="status" className="space-y-4 py-4">
          <span className="sr-only">Loading projects...</span>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : projectsError && projects.length === 0 ? (
        <div className="mt-4 space-y-4">
          <Alert variant="error" description={projectsError} />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void refreshProjects()}
          >
            Retry
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <div className="mt-4 space-y-3 border-t border-border pt-6 text-center">
          <h3 className="type-card-title text-foreground">
            No projects yet
          </h3>
          <p className="type-supporting mx-auto max-w-md">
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
        <div className="mt-4 border-t border-border pt-6 text-center">
          <p className="type-supporting">
            Select an active project to load its endpoints.
          </p>
        </div>
      ) : showEndpointsLoading ? (
        <div role="status" className="space-y-4 py-4">
          <span className="sr-only">Loading endpoints...</span>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : visibleEndpointsError ? (
        <div className="mt-4 space-y-4">
          <Alert variant="error" description={visibleEndpointsError} />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadEndpoints(activeProjectId)}
          >
            Retry
          </Button>
        </div>
      ) : visibleEndpoints.length === 0 ? (
        <div className="mt-4 space-y-3 border-t border-border pt-6 text-center">
          <h3 className="type-card-title text-foreground">
            No endpoints yet
          </h3>
          <p className="type-supporting mx-auto max-w-md">
            Create an endpoint in{" "}
            <span className="font-medium text-foreground">
              {activeProject?.name ?? "this project"}
            </span>{" "}
            before building a test request.
          </p>
          <div>
            <Link
              href="/endpoints"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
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
            <div ref={validationAlertRef} tabIndex={-1} className="outline-none">
              <Alert variant="error" description={validationError} />
            </div>
          )}

          {strippedHeadersNotice.length > 0 && (
            <Alert variant="warning" className="py-2.5 text-xs">
              Restricted headers omitted automatically:{" "}
              <span className="font-mono">
                {strippedHeadersNotice.join(", ")}
              </span>
            </Alert>
          )}

          <div className="space-y-3">
            <Select
              label="Endpoint"
              name="endpointId"
              className="h-10 text-base sm:h-9 sm:text-sm"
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
                className="space-y-2.5 border-y border-border py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {selectedEndpoint.name}
                    </span>
                    <code className="max-w-full break-all border border-border bg-surface-inset px-2 py-0.5 font-mono text-xs text-foreground">
                      {selectedEndpoint.publicId}
                    </code>
                  </div>
                  <Badge
                    variant={selectedEndpoint.isEnabled ? "success" : "outline"}
                  >
                    {selectedEndpoint.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Link
                    href={`/endpoints/${selectedEndpoint.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    Endpoint Details
                  </Link>

                  {matchingRoute ? (
                    <Link
                      href={`/endpoints/${selectedEndpoint.id}/routes/${matchingRoute.id}`}
                      className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      Edit Route &amp; Scenarios
                    </Link>
                  ) : !showRoutesLoading &&
                    !routesError &&
                    normalizedPathForRouteMatch ? (
                    <span className="text-muted-foreground">
                      No matching route for{" "}
                      <span className="font-mono">
                        {methodInput} {normalizedPathForRouteMatch}
                      </span>
                    </span>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
            <Select
              label="Method"
              name="method"
              className="h-10 text-base sm:h-9 sm:text-sm"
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
              className="h-10 text-base sm:h-9 sm:text-sm"
              value={pathInput}
              disabled={isExecuting}
              onChange={(event) => {
                setPathInput(event.target.value);
                if (validationError) setValidationError(null);
              }}
            />
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="type-card-title text-foreground">
                  Query Parameters
                </h3>
                <p className="type-technical-label">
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
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      value={row.key}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateQueryRow(row.id, "key", event.target.value)
                      }
                    />
                    <Input
                      label={`Query param ${index + 1} value`}
                      placeholder="1"
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      value={row.value}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateQueryRow(row.id, "value", event.target.value)
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-10 w-full px-3.5 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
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

          <div className="space-y-3 border-t border-border pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="type-card-title text-foreground">
                  Custom Headers
                </h3>
                <p className="type-technical-label">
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
                      list={headerNameListId}
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      value={row.key}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateHeaderRow(row.id, "key", event.target.value)
                      }
                    />
                    <Input
                      label={`Header ${index + 1} value`}
                      placeholder="value"
                      list={headerValueListId}
                      className="h-10 text-base sm:h-9 sm:text-sm"
                      value={row.value}
                      disabled={isExecuting}
                      onChange={(event) =>
                        updateHeaderRow(row.id, "value", event.target.value)
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-10 w-full px-3.5 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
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

            <datalist id={headerNameListId}>
              {COMMON_HEADER_NAME_SUGGESTIONS.map((headerName) => (
                <option key={headerName} value={headerName} />
              ))}
            </datalist>
            <datalist id={headerValueListId}>
              {COMMON_HEADER_VALUE_SUGGESTIONS.map((headerValue) => (
                <option key={headerValue} value={headerValue} />
              ))}
            </datalist>
          </div>

          <div className="space-y-2 border-t border-border pt-5">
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
              className="w-full border border-border bg-surface p-3 font-mono text-base text-foreground placeholder:text-muted-foreground/70 transition-colors duration-150 motion-reduce:transition-none hover:border-border-strong focus:border-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border sm:text-xs"
            />
            <p id={bodyHelpId} className="text-xs text-muted-foreground">
              {isBodyDisabled
                ? `Request bodies are disabled for ${methodInput} requests.`
                : "Up to 1 MiB UTF-8 payload. Not saved in browser draft storage."}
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

            <Button
              type="button"
              variant="ghost"
              className="h-10 w-full px-4 whitespace-nowrap sm:h-9 sm:w-auto"
              disabled={isExecuting}
              onClick={handleReset}
            >
              Reset
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
