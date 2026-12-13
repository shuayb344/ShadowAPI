"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ConditionalScenarioForm } from "../../../../../../../../components/endpoints/ConditionalScenarioForm";
import { EmptyProjectsState } from "../../../../../../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../../../components/shell/ProjectProvider";
import { Badge } from "../../../../../../../../components/ui/Badge";
import { Button } from "../../../../../../../../components/ui/Button";
import {
  api,
  isApiError,
  type Endpoint,
  type Route,
  type Scenario,
} from "../../../../../../../../lib/api";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ResourceErrorKind = "not_found" | "invalid" | "server";
type ScenarioErrorKind = ResourceErrorKind | "default_scenario";

interface ScenarioEditState {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenarioId: string | null;
  endpoint: Endpoint | null;
  endpointError: string | null;
  endpointErrorKind: ResourceErrorKind | null;
  route: Route | null;
  routeError: string | null;
  routeErrorKind: ResourceErrorKind | null;
  scenario: Scenario | null;
  scenarioError: string | null;
  scenarioErrorKind: ScenarioErrorKind | null;
  isLoading: boolean;
}

const INITIAL_SCENARIO_EDIT_STATE: ScenarioEditState = {
  projectId: null,
  endpointId: null,
  routeId: null,
  scenarioId: null,
  endpoint: null,
  endpointError: null,
  endpointErrorKind: null,
  route: null,
  routeError: null,
  routeErrorKind: null,
  scenario: null,
  scenarioError: null,
  scenarioErrorKind: null,
  isLoading: false,
};

function resolveParam(param: string | string[] | undefined): string {
  if (typeof param === "string") {
    return param;
  }
  if (Array.isArray(param)) {
    return param[0] ?? "";
  }
  return "";
}

function resolveErrorKind(err: unknown): ResourceErrorKind {
  if (isApiError(err)) {
    if (err.status === 404) {
      return "not_found";
    }
    if (err.status === 400) {
      return "invalid";
    }
  }
  return "server";
}

function resolveErrorMessage(err: unknown, fallback: string): string {
  return isApiError(err) ? err.message : fallback;
}

const SECONDARY_LINK_CLASS =
  "inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover";

export default function EditScenarioPage() {
  const params = useParams<{
    endpointId?: string | string[];
    routeId?: string | string[];
    scenarioId?: string | string[];
  }>();
  const router = useRouter();

  const endpointId = resolveParam(params?.endpointId);
  const routeId = resolveParam(params?.routeId);
  const scenarioId = resolveParam(params?.scenarioId);

  const isEndpointIdValid = UUID_REGEX.test(endpointId);
  const isRouteIdValid = UUID_REGEX.test(routeId);
  const isScenarioIdValid = UUID_REGEX.test(scenarioId);
  const areParamsValid =
    isEndpointIdValid && isRouteIdValid && isScenarioIdValid;

  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [editorState, setEditorState] = useState<ScenarioEditState>(
    INITIAL_SCENARIO_EDIT_STATE,
  );

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string;
    routeId: string;
    scenarioId: string;
  }>({
    projectId: activeProjectId,
    endpointId,
    routeId,
    scenarioId,
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId: activeProjectId,
      endpointId,
      routeId,
      scenarioId,
    };
  }, [activeProjectId, endpointId, routeId, scenarioId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadScenarioEditor = useCallback(
    async (
      projectId: string,
      targetEndpointId: string,
      targetRouteId: string,
      targetScenarioId: string,
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      const isStale = () =>
        !isMountedRef.current ||
        controller.signal.aborted ||
        requestGenerationRef.current !== generation ||
        activeTargetRef.current.projectId !== projectId ||
        activeTargetRef.current.endpointId !== targetEndpointId ||
        activeTargetRef.current.routeId !== targetRouteId ||
        activeTargetRef.current.scenarioId !== targetScenarioId;

      setEditorState({
        projectId,
        endpointId: targetEndpointId,
        routeId: targetRouteId,
        scenarioId: targetScenarioId,
        endpoint: null,
        endpointError: null,
        endpointErrorKind: null,
        route: null,
        routeError: null,
        routeErrorKind: null,
        scenario: null,
        scenarioError: null,
        scenarioErrorKind: null,
        isLoading: true,
      });

      let endpoint: Endpoint;
      try {
        endpoint = await api.endpoints.get(projectId, targetEndpointId, {
          signal: controller.signal,
        });
      } catch (err) {
        if (isStale() || (err instanceof Error && err.name === "AbortError")) {
          return;
        }

        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpointError: resolveErrorMessage(err, "Failed to load endpoint."),
          endpointErrorKind: resolveErrorKind(err),
          isLoading: false,
        });
        return;
      }

      if (isStale()) {
        return;
      }

      // Ownership check 1: endpoint must belong to the active project.
      if (endpoint.projectId !== projectId) {
        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpointErrorKind: "not_found",
          isLoading: false,
        });
        return;
      }

      let route: Route;
      try {
        route = await api.routes.get(projectId, targetEndpointId, targetRouteId, {
          signal: controller.signal,
        });
      } catch (err) {
        if (isStale() || (err instanceof Error && err.name === "AbortError")) {
          return;
        }

        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpoint,
          routeError: resolveErrorMessage(err, "Failed to load route."),
          routeErrorKind: resolveErrorKind(err),
          isLoading: false,
        });
        return;
      }

      if (isStale()) {
        return;
      }

      // Ownership check 2: route must belong to the verified endpoint.
      if (route.endpointId !== endpoint.id) {
        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpoint,
          routeErrorKind: "not_found",
          isLoading: false,
        });
        return;
      }

      let scenario: Scenario;
      try {
        scenario = await api.scenarios.get(
          projectId,
          targetEndpointId,
          targetRouteId,
          targetScenarioId,
          { signal: controller.signal },
        );
      } catch (err) {
        if (isStale() || (err instanceof Error && err.name === "AbortError")) {
          return;
        }

        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpoint,
          route,
          scenarioError: resolveErrorMessage(err, "Failed to load scenario."),
          scenarioErrorKind: resolveErrorKind(err),
          isLoading: false,
        });
        return;
      }

      if (isStale()) {
        return;
      }

      // Ownership check 3: scenario must belong to the verified route.
      if (scenario.routeId !== route.id) {
        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpoint,
          route,
          scenarioErrorKind: "not_found",
          isLoading: false,
        });
        return;
      }

      // Guard 4: default scenarios cannot be edited on the conditional scenario page.
      if (scenario.isDefault) {
        setEditorState({
          ...INITIAL_SCENARIO_EDIT_STATE,
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          scenarioId: targetScenarioId,
          endpoint,
          route,
          scenarioError:
            "Default scenarios cannot be edited on this page. Use Route Details to configure the default fallback response.",
          scenarioErrorKind: "default_scenario",
          isLoading: false,
        });
        return;
      }

      setEditorState({
        projectId,
        endpointId: targetEndpointId,
        routeId: targetRouteId,
        scenarioId: targetScenarioId,
        endpoint,
        endpointError: null,
        endpointErrorKind: null,
        route,
        routeError: null,
        routeErrorKind: null,
        scenario,
        scenarioError: null,
        scenarioErrorKind: null,
        isLoading: false,
      });
    },
    [],
  );

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;

    if (!activeProjectId || !areParamsValid) {
      setEditorState(INITIAL_SCENARIO_EDIT_STATE);
      return;
    }

    void loadScenarioEditor(activeProjectId, endpointId, routeId, scenarioId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [
    activeProjectId,
    endpointId,
    routeId,
    scenarioId,
    areParamsValid,
    loadScenarioEditor,
  ]);

  const hasCurrentTargetState =
    activeProjectId !== null &&
    areParamsValid &&
    editorState.projectId === activeProjectId &&
    editorState.endpointId === endpointId &&
    editorState.routeId === routeId &&
    editorState.scenarioId === scenarioId;

  const visibleEndpoint = hasCurrentTargetState ? editorState.endpoint : null;
  const visibleEndpointError = hasCurrentTargetState
    ? editorState.endpointError
    : null;
  const visibleEndpointErrorKind = hasCurrentTargetState
    ? editorState.endpointErrorKind
    : null;
  const visibleRoute = hasCurrentTargetState ? editorState.route : null;
  const visibleRouteError = hasCurrentTargetState
    ? editorState.routeError
    : null;
  const visibleRouteErrorKind = hasCurrentTargetState
    ? editorState.routeErrorKind
    : null;
  const visibleScenario = hasCurrentTargetState ? editorState.scenario : null;
  const visibleScenarioError = hasCurrentTargetState
    ? editorState.scenarioError
    : null;
  const visibleScenarioErrorKind = hasCurrentTargetState
    ? editorState.scenarioErrorKind
    : null;

  const showLoading =
    Boolean(activeProjectId && areParamsValid) &&
    (!hasCurrentTargetState || editorState.isLoading);

  const endpointHref = `/endpoints/${endpointId}`;
  const routeHref = `/endpoints/${endpointId}/routes/${routeId}`;

  function handleRetry() {
    if (activeProjectId && areParamsValid) {
      void loadScenarioEditor(activeProjectId, endpointId, routeId, scenarioId);
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 border-b border-border pb-6">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link
              href="/endpoints"
              className="font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
            >
              Endpoints
            </Link>
            <span aria-hidden="true">/</span>
            {isEndpointIdValid ? (
              <Link
                href={endpointHref}
                className="font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
              >
                {visibleEndpoint?.name ?? "Endpoint"}
              </Link>
            ) : (
              <span>Endpoint</span>
            )}
            <span aria-hidden="true">/</span>
            {isEndpointIdValid && isRouteIdValid ? (
              <Link
                href={routeHref}
                className="font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline"
              >
                {visibleRoute
                  ? `${visibleRoute.method} ${visibleRoute.path}`
                  : "Route"}
              </Link>
            ) : (
              <span>Route</span>
            )}
            <span aria-hidden="true">/</span>
            <span className="text-foreground" aria-current="page">
              Edit scenario
            </span>
          </nav>

          <p className="type-technical-label min-w-0 max-w-full truncate sm:text-right">
            {activeProject ? `Project: ${activeProject.name}` : "Edit Scenario"}
          </p>
        </div>

        <div className="min-w-0 space-y-1.5">
          {visibleEndpoint && visibleRoute && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-technical-label break-words">
                {visibleEndpoint.name}
              </span>
              <Badge variant="info">{visibleRoute.method}</Badge>
              <code className="type-code max-w-full break-all text-foreground">
                {visibleRoute.path}
              </code>
            </div>
          )}

          <h1 className="type-page-title min-w-0 break-words text-foreground">
            Edit scenario
          </h1>

          <p className="text-sm text-muted-foreground">
            {visibleScenario
              ? `Update the name, priority, and response settings for "${visibleScenario.name}". Existing conditions (${visibleScenario.conditions.length}) are preserved.`
              : "Update the scenario name, priority, and response configuration."}
          </p>
        </div>
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section>
          <div
            role="status"
            className="py-2 text-sm font-medium text-muted-foreground"
          >
            Loading projects...
          </div>
        </section>
      ) : projectsError && projects.length === 0 ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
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
        </section>
      ) : projects.length === 0 ? (
        <EmptyProjectsState onCreateProject={openCreateProject} />
      ) : !activeProjectId ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            No active project selected
          </h2>
          <p className="type-supporting">
            Select a project from the workspace switcher to edit scenarios.
          </p>
          <div>
            <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : !isEndpointIdValid ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid endpoint ID
          </h2>
          <p className="type-supporting">
            The requested endpoint identifier is malformed. Return to the
            endpoint registry to select a valid endpoint.
          </p>
          <div>
            <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : !isRouteIdValid ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid route ID
          </h2>
          <p className="type-supporting">
            The requested route identifier is malformed. Return to the endpoint
            detail page to select a valid route.
          </p>
          <div>
            <Link href={endpointHref} className={SECONDARY_LINK_CLASS}>
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : !isScenarioIdValid ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid scenario ID
          </h2>
          <p className="type-supporting">
            The requested scenario identifier is malformed. Return to the route
            detail page to select a valid scenario.
          </p>
          <div>
            <Link href={routeHref} className={SECONDARY_LINK_CLASS}>
              Back to Route
            </Link>
          </div>
        </section>
      ) : showLoading ? (
        <section>
          <div
            role="status"
            className="py-2 text-sm font-medium text-muted-foreground"
          >
            Loading scenario...
          </div>
        </section>
      ) : visibleEndpointErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Endpoint not found
          </h2>
          <p className="type-supporting break-words">
            This endpoint does not exist in{" "}
            <span className="font-medium break-words text-foreground">
              {activeProject?.name ?? "the active project"}
            </span>{" "}
            or may have been deleted.
          </p>
          <div>
            <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleEndpointErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid endpoint ID
          </h2>
          <p className="type-supporting">
            The requested endpoint identifier is malformed. Return to the
            endpoint registry to select a valid endpoint.
          </p>
          <div>
            <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleEndpointError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {visibleEndpointError}
          </p>
          <Button variant="secondary" size="sm" onClick={handleRetry}>
            Retry
          </Button>
        </section>
      ) : visibleRouteErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Route not found
          </h2>
          <p className="type-supporting break-words">
            This route does not belong to{" "}
            <span className="font-medium break-words text-foreground">
              {visibleEndpoint?.name ?? "this endpoint"}
            </span>{" "}
            or may have been deleted.
          </p>
          <div>
            <Link href={endpointHref} className={SECONDARY_LINK_CLASS}>
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : visibleRouteErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid route ID
          </h2>
          <p className="type-supporting">
            The requested route identifier is malformed. Return to the endpoint
            detail page to select a valid route.
          </p>
          <div>
            <Link href={endpointHref} className={SECONDARY_LINK_CLASS}>
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : visibleRouteError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {visibleRouteError}
          </p>
          <Button variant="secondary" size="sm" onClick={handleRetry}>
            Retry
          </Button>
        </section>
      ) : visibleScenarioErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Scenario not found
          </h2>
          <p className="type-supporting break-words">
            This scenario does not belong to this route or may have been
            deleted.
          </p>
          <div>
            <Link href={routeHref} className={SECONDARY_LINK_CLASS}>
              Back to Route
            </Link>
          </div>
        </section>
      ) : visibleScenarioErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid scenario ID
          </h2>
          <p className="type-supporting">
            The requested scenario identifier is malformed. Return to the route
            detail page to select a valid scenario.
          </p>
          <div>
            <Link href={routeHref} className={SECONDARY_LINK_CLASS}>
              Back to Route
            </Link>
          </div>
        </section>
      ) : visibleScenarioErrorKind === "default_scenario" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Default scenario cannot be edited here
          </h2>
          <p className="type-supporting">{visibleScenarioError}</p>
          <div>
            <Link href={routeHref} className={SECONDARY_LINK_CLASS}>
              Back to Route
            </Link>
          </div>
        </section>
      ) : visibleScenarioError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {visibleScenarioError}
          </p>
          <Button variant="secondary" size="sm" onClick={handleRetry}>
            Retry
          </Button>
        </section>
      ) : visibleEndpoint && visibleRoute && visibleScenario && activeProjectId ? (
        <section className="border border-border bg-surface p-4 sm:p-6">
          <ConditionalScenarioForm
            mode="edit"
            projectId={activeProjectId}
            endpointId={visibleEndpoint.id}
            routeId={visibleRoute.id}
            scenario={visibleScenario}
            onCancel={() => router.push(routeHref)}
            onUpdated={() => router.push(routeHref)}
          />
        </section>
      ) : null}
    </div>
  );
}
