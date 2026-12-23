"use client";

import { Pencil, Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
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
import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { OverflowMenu } from "../ui/OverflowMenu";
import { Skeleton } from "../ui/Skeleton";
import { ConditionalScenarioDrawer } from "./ConditionalScenarioDrawer";
import { DefaultScenarioDrawer } from "./DefaultScenarioDrawer";
import { DeleteScenarioDialog } from "./DeleteScenarioDialog";

export const MAX_SCENARIOS_PER_ROUTE = 20;
export const MAX_VISIBLE_CONDITIONS_SUMMARY = 4;

export interface RouteScenariosSectionProps {
  projectId: string | null;
  endpointId: string | null;
  route: Route | null;
  /** Optional scenario ID from a deep link (`?scenarioId=...`) to open automatically once loaded. */
  initialEditScenarioId?: string | null;
  onInitialEditScenarioHandled?: () => void;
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

function getStatusBadgeVariant(
  statusCode: number,
  failureType: ScenarioFailureType | null,
): "success" | "warning" | "error" | "info" | "outline" {
  if (failureType === "timeout" || failureType === "connection_reset") {
    return "error";
  }
  if (statusCode >= 200 && statusCode < 300) {
    return "success";
  }
  if (statusCode >= 300 && statusCode < 400) {
    return "info";
  }
  if (statusCode >= 400 && statusCode < 500) {
    return "warning";
  }
  if (statusCode >= 500) {
    return "error";
  }
  return "outline";
}

export function RouteScenariosSection({
  projectId,
  endpointId,
  route,
  initialEditScenarioId = null,
  onInitialEditScenarioHandled,
}: RouteScenariosSectionProps) {
  const routeId = route?.id ?? null;

  const [scenariosState, setScenariosState] = useState<ScenarioListState>(
    INITIAL_SCENARIO_LIST_STATE,
  );
  const [conditionalDrawerState, setConditionalDrawerState] = useState<
    | { mode: "create"; scenario: null }
    | { mode: "edit"; scenario: Scenario }
    | null
  >(null);
  const [editingDefaultScenario, setEditingDefaultScenario] =
    useState<Scenario | null>(null);
  const [deletingScenario, setDeletingScenario] = useState<Scenario | null>(
    null,
  );
  const [expandedConditionScenarioIds, setExpandedConditionScenarioIds] =
    useState<Set<string>>(() => new Set());
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
  }>({ projectId, endpointId, routeId });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const handledDeepLinkKeyRef = useRef<string | null>(null);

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
    handledDeepLinkKeyRef.current = null;
    setConditionalDrawerState(null);
    setEditingDefaultScenario(null);
    setDeletingScenario(null);
    setExpandedConditionScenarioIds(new Set());
    setDeepLinkNotice(null);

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

  const hasCurrentTargetState =
    projectId !== null &&
    endpointId !== null &&
    routeId !== null &&
    scenariosState.projectId === projectId &&
    scenariosState.endpointId === endpointId &&
    scenariosState.routeId === routeId;

  const visibleScenarios = hasCurrentTargetState ? scenariosState.items : [];
  const visibleError = hasCurrentTargetState ? scenariosState.error : null;
  const showLoading =
    Boolean(projectId && endpointId && routeId) &&
    (!hasCurrentTargetState || scenariosState.isLoading);

  useEffect(() => {
    if (
      !initialEditScenarioId ||
      !hasCurrentTargetState ||
      scenariosState.isLoading ||
      scenariosState.error !== null
    ) {
      return;
    }

    const deepLinkKey = `${projectId}:${endpointId}:${routeId}:${initialEditScenarioId}`;
    if (handledDeepLinkKeyRef.current === deepLinkKey) {
      return;
    }
    handledDeepLinkKeyRef.current = deepLinkKey;

    const target = visibleScenarios.find(
      (item) => item.id === initialEditScenarioId,
    );

    if (!target) {
      setDeepLinkNotice(
        "The requested scenario was not found on this route or may have been deleted.",
      );
      onInitialEditScenarioHandled?.();
      return;
    }

    setDeepLinkNotice(null);
    if (target.isDefault) {
      setEditingDefaultScenario(target);
    } else {
      setConditionalDrawerState({ mode: "edit", scenario: target });
    }
    onInitialEditScenarioHandled?.();
  }, [
    initialEditScenarioId,
    hasCurrentTargetState,
    scenariosState.isLoading,
    scenariosState.error,
    projectId,
    endpointId,
    routeId,
    visibleScenarios,
    onInitialEditScenarioHandled,
  ]);

  // Presentational split & ordering: conditional rules highest-priority first,
  // default fallback below. Does not mutate `scenariosState.items`.
  const { conditionalScenarios, defaultScenarios } = useMemo(() => {
    const conditional = visibleScenarios
      .filter((item) => !item.isDefault)
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    const fallback = visibleScenarios.filter((item) => item.isDefault);
    return { conditionalScenarios: conditional, defaultScenarios: fallback };
  }, [visibleScenarios]);

  if (!route || !projectId || !endpointId) {
    return null;
  }

  const isAtCapacity = visibleScenarios.length >= MAX_SCENARIOS_PER_ROUTE;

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

  function toggleExpandedConditions(scenarioId: string) {
    setExpandedConditionScenarioIds((prev) => {
      const next = new Set(prev);
      if (next.has(scenarioId)) {
        next.delete(scenarioId);
      } else {
        next.add(scenarioId);
      }
      return next;
    });
  }

  function renderScenarioRow(scenario: Scenario) {
    const isExpanded = expandedConditionScenarioIds.has(scenario.id);
    const hasHiddenConditions =
      !scenario.isDefault &&
      scenario.conditions.length > MAX_VISIBLE_CONDITIONS_SUMMARY;
    const displayedConditions =
      hasHiddenConditions && !isExpanded
        ? scenario.conditions.slice(0, MAX_VISIBLE_CONDITIONS_SUMMARY)
        : scenario.conditions;
    const hiddenCount =
      scenario.conditions.length - MAX_VISIBLE_CONDITIONS_SUMMARY;

    return (
      <li
        key={scenario.id}
        className="space-y-2.5 px-3 py-3.5 sm:space-y-3 sm:px-4 sm:py-4"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 break-words [overflow-wrap:anywhere] font-medium text-foreground">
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

          <div className="flex shrink-0 items-center justify-end gap-2 sm:row-span-2">
            {scenario.isDefault ? (
              <>
                <span className="hidden md:inline-flex">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-10 px-3.5 whitespace-nowrap sm:h-9 lg:h-8 lg:px-3"
                    aria-label={`Edit ${scenario.name}`}
                    onClick={() => setEditingDefaultScenario(scenario)}
                  >
                    <Pencil className="h-[14px] w-[14px]" aria-hidden="true" />
                    <span>Edit</span>
                  </Button>
                </span>

                <OverflowMenu
                  triggerLabel={`More actions for ${scenario.name}`}
                  triggerClassName="md:hidden"
                  items={[
                    {
                      id: "edit",
                      label: "Edit",
                      icon: <Pencil className="h-3.5 w-3.5 text-muted-foreground" />,
                      onSelect: () => setEditingDefaultScenario(scenario),
                    },
                  ]}
                />
              </>
            ) : (
              <>
                <span className="hidden md:inline-flex">
                  <ActionRail emphasis>
                    <IconButton
                      tone="rail"
                      className="h-10 w-10 sm:h-9 sm:w-9 lg:h-8 lg:w-8"
                      aria-label={`Edit ${scenario.name}`}
                      title={`Edit ${scenario.name}`}
                      onClick={() =>
                        setConditionalDrawerState({ mode: "edit", scenario })
                      }
                    >
                      <Pencil className="h-[15px] w-[15px]" aria-hidden="true" />
                    </IconButton>
                    <ActionRailDivider />
                    <IconButton
                      tone="destructive-hover"
                      className="h-10 w-10 sm:h-9 sm:w-9 lg:h-8 lg:w-8"
                      aria-label={`Delete ${scenario.name}`}
                      title={`Delete ${scenario.name}`}
                      onClick={() => setDeletingScenario(scenario)}
                    >
                      <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
                    </IconButton>
                  </ActionRail>
                </span>

                <OverflowMenu
                  triggerLabel={`More actions for ${scenario.name}`}
                  triggerClassName="md:hidden"
                  items={[
                    {
                      id: "edit",
                      label: "Edit",
                      icon: <Pencil className="h-3.5 w-3.5 text-muted-foreground" />,
                      onSelect: () =>
                        setConditionalDrawerState({ mode: "edit", scenario }),
                    },
                    {
                      id: "delete",
                      label: "Delete",
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      tone: "destructive",
                      separatorBefore: true,
                      onSelect: () => setDeletingScenario(scenario),
                    },
                  ]}
                />
              </>
            )}
          </div>

          <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground sm:col-span-1">
            <Badge
              variant={getStatusBadgeVariant(
                scenario.statusCode,
                scenario.failureType,
              )}
            >
              HTTP {scenario.statusCode}
            </Badge>
            <span className="font-mono">Delay: {scenario.delayMs} ms</span>
            <span className="font-mono">
              Failure: {formatFailureType(scenario.failureType)}
            </span>
          </div>
        </div>

        {scenario.isDefault ? (
          <p className="text-xs text-muted-foreground">
            Fallback response when no conditional scenario matches.
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="type-technical-label">
              Conditions (all must match — AND)
            </p>
            {scenario.conditions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No conditions configured.
              </p>
            ) : (
              <div className="space-y-2">
                <ul className="flex flex-wrap gap-2">
                  {displayedConditions.map((condition) => (
                    <li key={condition.id} className="max-w-full">
                      <code className="type-code inline-block max-w-full break-words [overflow-wrap:anywhere] border border-border bg-surface-inset px-2 py-0.5 text-foreground">
                        {formatConditionSummary(condition)}
                      </code>
                    </li>
                  ))}
                </ul>

                {hasHiddenConditions && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-expanded={isExpanded}
                      className="h-9 px-2 text-xs lg:h-7"
                      onClick={() => toggleExpandedConditions(scenario.id)}
                    >
                      {isExpanded
                        ? "Show fewer conditions"
                        : `Show ${hiddenCount} more ${hiddenCount === 1 ? "condition" : "conditions"}`}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <section
      aria-labelledby="route-scenarios-heading"
      className="space-y-5 border border-border bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="route-scenarios-heading"
              className="type-section-title text-foreground"
            >
              Scenarios
            </h2>
            <Badge variant="outline">
              {visibleScenarios.length} / {MAX_SCENARIOS_PER_ROUTE}
            </Badge>
          </div>
          <p className="type-supporting">
            Conditional scenarios are evaluated highest priority first; the
            default fallback is used when no conditional scenario matches.
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
          <Button
            variant="primary"
            size="sm"
            className="h-10 px-4 whitespace-nowrap lg:h-8 lg:px-3"
            disabled={showLoading || visibleError !== null || isAtCapacity}
            onClick={() =>
              setConditionalDrawerState({ mode: "create", scenario: null })
            }
          >
            Add Scenario
          </Button>
          {!showLoading && visibleError === null && isAtCapacity && (
            <p className="type-technical-label">
              Maximum of {MAX_SCENARIOS_PER_ROUTE} scenarios per route reached
            </p>
          )}
        </div>
      </div>

      {deepLinkNotice && (
        <Alert variant="warning" description={deepLinkNotice} />
      )}

      {showLoading ? (
        <div role="status" className="space-y-3 py-2">
          <span className="sr-only">Loading scenarios...</span>
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : visibleError ? (
        <div className="space-y-4">
          <Alert variant="error" description={visibleError} />
          <Button
            variant="secondary"
            size="sm"
            className="h-9 lg:h-8"
            onClick={() => void loadScenarios(projectId, endpointId, route.id)}
          >
            Retry
          </Button>
        </div>
      ) : visibleScenarios.length === 0 ? (
        <div className="py-8 text-center">
          <h3 className="type-card-title text-foreground">
            No scenarios found
          </h3>
          <p className="type-supporting mt-1">
            This route does not currently have any configured scenarios.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Conditional scenarios (highest priority first) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="type-technical-label">Priority-Ordered Rules</h3>
              <span className="type-technical-label">
                {conditionalScenarios.length}{" "}
                {conditionalScenarios.length === 1 ? "rule" : "rules"}
              </span>
            </div>

            {conditionalScenarios.length === 0 ? (
              <div className="border-y border-border py-5 text-xs text-muted-foreground">
                No conditional rules configured. All requests use the default
                fallback below.
              </div>
            ) : (
              <ul
                aria-label="Priority-Ordered Rules"
                className="divide-y divide-border border-y border-border"
              >
                {conditionalScenarios.map((scenario) =>
                  renderScenarioRow(scenario),
                )}
              </ul>
            )}
          </div>

          {/* 2. Default fallback scenario */}
          {defaultScenarios.length > 0 && (
            <div className="space-y-2">
              <h3 className="type-technical-label">Default Fallback</h3>
              <ul
                aria-label="Default Fallback"
                className="divide-y divide-border border border-border bg-surface-elevated/40"
              >
                {defaultScenarios.map((scenario) =>
                  renderScenarioRow(scenario),
                )}
              </ul>
            </div>
          )}
        </div>
      )}

      <ConditionalScenarioDrawer
        mode={conditionalDrawerState?.mode ?? "create"}
        projectId={projectId}
        endpointId={endpointId}
        routeId={route.id}
        route={route}
        scenario={
          conditionalDrawerState?.mode === "edit"
            ? conditionalDrawerState.scenario
            : null
        }
        open={conditionalDrawerState !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setConditionalDrawerState(null);
          }
        }}
        onCreated={handleConditionalScenarioMutated}
        onUpdated={handleConditionalScenarioMutated}
      />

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
