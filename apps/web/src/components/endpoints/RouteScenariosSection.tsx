"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  api,
  isApiError,
  type JsonValue,
  type Route,
  type Scenario,
  type ScenarioCondition,
  type ScenarioFailureType,
} from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ConditionalScenarioForm } from "./ConditionalScenarioForm";
import { DefaultScenarioDrawer } from "./DefaultScenarioDrawer";
import { DeleteScenarioDialog } from "./DeleteScenarioDialog";

export const MAX_SCENARIOS_PER_ROUTE = 20;

export interface RouteScenariosSectionProps {
  projectId: string | null;
  endpointId: string | null;
  route: Route | null;
}

interface ScenarioListState {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  items: Scenario[];
  error: string | null;
  isLoading: boolean;
}

const INITIAL_SCENARIO_LIST_STATE: ScenarioListState = {
  projectId: null,
  endpointId: null,
  routeId: null,
  items: [],
  error: null,
  isLoading: false,
};

function formatConditionValue(value: JsonValue | null | undefined): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function formatConditionSummary(condition: ScenarioCondition): string {
  if (condition.source === "path_param") {
    return "Unsupported condition (path_param — never matches at runtime)";
  }

  const target = `${condition.source}.${condition.property}`;
  switch (condition.operator) {
    case "exists":
      return `${target} exists`;
    case "not_exists":
      return `${target} does not exist`;
    case "equals":
      return `${target} = ${formatConditionValue(condition.value)}`;
    case "not_equals":
      return `${target} != ${formatConditionValue(condition.value)}`;
  }
}

function formatFailureType(failureType: ScenarioFailureType | null): string {
  switch (failureType) {
    case "http_error":
      return "HTTP Error";
    case "timeout":
      return "Timeout (504)";
    case "connection_reset":
      return "Connection Reset";
    default:
      return "None";
  }
}

export function RouteScenariosSection({
  projectId,
  endpointId,
  route,
}: RouteScenariosSectionProps) {
  const routeId = route?.id ?? null;

  const [scenariosState, setScenariosState] = useState<ScenarioListState>(
    INITIAL_SCENARIO_LIST_STATE,
  );
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingDefaultScenario, setEditingDefaultScenario] =
    useState<Scenario | null>(null);
  const [deletingScenario, setDeletingScenario] = useState<Scenario | null>(
    null,
  );

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
  }>({ projectId, endpointId, routeId });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeTargetRef.current = { projectId, endpointId, routeId };
  }, [projectId, endpointId, routeId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadScenarios = useCallback(
    async (
      targetProjectId: string,
      targetEndpointId: string,
      targetRouteId: string,
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      setScenariosState({
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        routeId: targetRouteId,
        items: [],
        error: null,
        isLoading: true,
      });

      try {
        const list = await api.scenarios.list(
          targetProjectId,
          targetEndpointId,
          targetRouteId,
          { signal: controller.signal },
        );

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          activeTargetRef.current.routeId !== targetRouteId
        ) {
          return;
        }

        setScenariosState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          items: list,
          error: null,
          isLoading: false,
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          activeTargetRef.current.routeId !== targetRouteId ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        setScenariosState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          items: [],
          error: isApiError(err) ? err.message : "Failed to load scenarios.",
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          abortControllerRef.current === controller &&
          requestGenerationRef.current === generation
        ) {
          abortControllerRef.current = null;
          setScenariosState((prev) =>
            prev.projectId === targetProjectId &&
            prev.endpointId === targetEndpointId &&
            prev.routeId === targetRouteId &&
            prev.isLoading
              ? { ...prev, isLoading: false }
              : prev,
          );
        }
      }
    },
    [],
  );

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;
    setIsCreateOpen(false);
    setEditingDefaultScenario(null);
    setDeletingScenario(null);

    if (!projectId || !endpointId || !routeId) {
      setScenariosState(INITIAL_SCENARIO_LIST_STATE);
      return;
    }

    void loadScenarios(projectId, endpointId, routeId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [projectId, endpointId, routeId, loadScenarios]);

  if (!route || !projectId || !endpointId) {
    return null;
  }

  const hasCurrentTargetState =
    scenariosState.projectId === projectId &&
    scenariosState.endpointId === endpointId &&
    scenariosState.routeId === route.id;

  const visibleScenarios = hasCurrentTargetState ? scenariosState.items : [];
  const visibleError = hasCurrentTargetState ? scenariosState.error : null;
  const showLoading = !hasCurrentTargetState || scenariosState.isLoading;

  function handleScenarioUpdated(updated: Scenario) {
    if (
      !isMountedRef.current ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== endpointId ||
      activeTargetRef.current.routeId !== updated.routeId
    ) {
      return;
    }

    setScenariosState((prev) =>
      prev.projectId === projectId &&
      prev.endpointId === endpointId &&
      prev.routeId === updated.routeId
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : prev,
    );
  }

  function handleConditionalScenarioMutated(mutated: Scenario) {
    if (
      !projectId ||
      !endpointId ||
      !route ||
      !isMountedRef.current ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== endpointId ||
      activeTargetRef.current.routeId !== mutated.routeId
    ) {
      return;
    }

    // Reload from the backend so priority descending and tie-breaking order remain authoritative.
    void loadScenarios(projectId, endpointId, route.id);
  }

  function handleScenarioDeleted(deletedScenarioId: string) {
    if (
      !route ||
      !isMountedRef.current ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== endpointId ||
      activeTargetRef.current.routeId !== route.id
    ) {
      return;
    }

    setScenariosState((prev) =>
      prev.projectId === projectId &&
      prev.endpointId === endpointId &&
      prev.routeId === route.id
        ? {
            ...prev,
            items: prev.items.filter((item) => item.id !== deletedScenarioId),
          }
        : prev,
    );
  }

  return (
    <section
      aria-labelledby="route-scenarios-heading"
      className="space-y-4 border border-border bg-surface p-4 sm:p-6 clip-angular"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Scenarios
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h2
              id="route-scenarios-heading"
              className="font-display text-lg font-semibold text-foreground"
            >
              Scenarios for
            </h2>
            <Badge variant="info">{route.method}</Badge>
            <code className="max-w-full break-all border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground">
              {route.path}
            </code>
            <Badge variant={route.isEnabled ? "success" : "outline"}>
              {route.isEnabled ? "Enabled" : "Disabled"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Conditional scenarios are evaluated by priority; the default
            scenario is used as the fallback when no conditional scenario matches.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5 sm:gap-2">
          <Badge variant="outline">
            {visibleScenarios.length} / {MAX_SCENARIOS_PER_ROUTE}
          </Badge>
          <Button
            variant="primary"
            size="sm"
            className="h-10 px-4 whitespace-nowrap sm:h-8 sm:px-3"
            aria-expanded={isCreateOpen}
            disabled={
              showLoading ||
              visibleError !== null ||
              visibleScenarios.length >= MAX_SCENARIOS_PER_ROUTE
            }
            onClick={() => setIsCreateOpen(true)}
          >
            Add Scenario
          </Button>
        </div>
      </div>

      {showLoading ? (
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading scenarios...
        </div>
      ) : visibleError ? (
        <div className="space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {visibleError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadScenarios(projectId, endpointId, route.id)}
          >
            Retry
          </Button>
        </div>
      ) : visibleScenarios.length === 0 ? (
        <div className="border border-border bg-surface-elevated p-6 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No scenarios found
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            This route does not currently have any configured scenarios.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleScenarios.map((scenario) => (
            <li
              key={scenario.id}
              className="space-y-3 border border-border bg-surface-elevated p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words font-medium text-foreground">
                    {scenario.name}
                  </span>
                  {scenario.isDefault ? (
                    <Badge variant="default">Default</Badge>
                  ) : (
                    <>
                      <Badge variant="info">Conditional</Badge>
                      <Badge variant="outline">
                        Priority {scenario.priority ?? "—"}
                      </Badge>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs text-muted-foreground sm:gap-2">
                  <Badge variant="outline">HTTP {scenario.statusCode}</Badge>
                  <span>Delay: {scenario.delayMs} ms</span>
                  <span>Failure: {formatFailureType(scenario.failureType)}</span>
                  {scenario.isDefault ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-9 px-3.5 whitespace-nowrap sm:h-8 sm:px-3"
                      onClick={() => setEditingDefaultScenario(scenario)}
                    >
                      Edit
                    </Button>
                  ) : (
                    <>
                      <Link
                        href={`/endpoints/${encodeURIComponent(endpointId)}/routes/${encodeURIComponent(route.id)}/scenarios/${encodeURIComponent(scenario.id)}`}
                        className="inline-flex h-9 items-center justify-center gap-2 border border-border-strong bg-surface-elevated px-3.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-8 sm:px-3"
                      >
                        Edit
                      </Link>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-9 px-3.5 whitespace-nowrap sm:h-8 sm:px-3"
                        onClick={() => setDeletingScenario(scenario)}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {scenario.isDefault ? (
                <p className="text-xs text-muted-foreground">
                  Fallback response when no conditional scenario matches.
                </p>
              ) : (
                <div className="space-y-1.5">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                    Conditions (all must match — AND)
                  </p>
                  {scenario.conditions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No conditions configured.
                    </p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {scenario.conditions.map((condition) => (
                        <li key={condition.id} className="max-w-full">
                          <code className="inline-block max-w-full break-all border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground">
                            {formatConditionSummary(condition)}
                          </code>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {isCreateOpen && (
        <section
          aria-labelledby="create-conditional-scenario-heading"
          className="space-y-5 border border-border-strong bg-background p-4 sm:p-6"
        >
          <div className="space-y-1 border-b border-border pb-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
              New Conditional Scenario
            </p>
            <h3
              id="create-conditional-scenario-heading"
              className="font-display text-base font-semibold text-foreground"
            >
              Create Conditional Scenario
            </h3>
            <p className="text-xs text-muted-foreground">
              Configure a priority-ordered conditional scenario and its matching
              rules.
            </p>
          </div>

          <ConditionalScenarioForm
            mode="create"
            projectId={projectId}
            endpointId={endpointId}
            routeId={route.id}
            active={isCreateOpen}
            onCancel={() => setIsCreateOpen(false)}
            onCreated={(created) => {
              setIsCreateOpen(false);
              handleConditionalScenarioMutated(created);
            }}
          />
        </section>
      )}

      <DefaultScenarioDrawer
        projectId={projectId}
        endpointId={endpointId}
        routeId={route.id}
        scenario={editingDefaultScenario}
        open={editingDefaultScenario !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setEditingDefaultScenario(null);
          }
        }}
        onUpdated={handleScenarioUpdated}
      />

      <DeleteScenarioDialog
        projectId={projectId}
        endpointId={endpointId}
        routeId={route.id}
        scenario={deletingScenario}
        open={deletingScenario !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDeletingScenario(null);
          }
        }}
        onDeleted={handleScenarioDeleted}
      />
    </section>
  );
}
