"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { api, isApiError, type Route } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import {
  CreateRouteDialog,
  DeleteRouteDialog,
  EditRouteDialog,
} from "./RouteDialogs";
import { RouteScenariosSection } from "./RouteScenariosSection";

export interface EndpointRoutesSectionProps {
  projectId: string | null;
  endpointId: string | null;
}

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

export function EndpointRoutesSection({
  projectId,
  endpointId,
}: EndpointRoutesSectionProps) {
  const [routesState, setRoutesState] = useState<RouteListState>(
    INITIAL_ROUTE_LIST_STATE,
  );
  const [togglingRouteIds, setTogglingRouteIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<Route | null>(null);
  const [deletingRoute, setDeletingRoute] = useState<Route | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({ projectId, endpointId });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const toggleGenerationRef = useRef(0);
  const togglingRouteIdsRef = useRef<Set<string>>(new Set());

  useLayoutEffect(() => {
    activeTargetRef.current = { projectId, endpointId };
  }, [projectId, endpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadRoutes = useCallback(
    async (targetProjectId: string, targetEndpointId: string) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      setRoutesState({
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        items: [],
        error: null,
        isLoading: true,
      });

      try {
        const list = await api.routes.list(targetProjectId, targetEndpointId, {
          signal: controller.signal,
        });

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId
        ) {
          return;
        }

        setRoutesState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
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
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        setRoutesState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          items: [],
          error: isApiError(err) ? err.message : "Failed to load routes.",
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          abortControllerRef.current === controller &&
          requestGenerationRef.current === generation
        ) {
          abortControllerRef.current = null;
          setRoutesState((prev) =>
            prev.projectId === targetProjectId &&
            prev.endpointId === targetEndpointId &&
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
    toggleGenerationRef.current += 1;

    togglingRouteIdsRef.current = new Set();
    setTogglingRouteIds(new Set());
    setMutationError(null);
    setCreateDialogOpen(false);
    setEditingRoute(null);
    setDeletingRoute(null);
    setSelectedRouteId(null);

    if (!projectId || !endpointId) {
      setRoutesState(INITIAL_ROUTE_LIST_STATE);
      return;
    }

    void loadRoutes(projectId, endpointId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
      toggleGenerationRef.current += 1;
    };
  }, [projectId, endpointId, loadRoutes]);

  const hasCurrentTargetState =
    projectId !== null &&
    endpointId !== null &&
    routesState.projectId === projectId &&
    routesState.endpointId === endpointId;

  const visibleRoutes = hasCurrentTargetState ? routesState.items : [];
  const visibleError = hasCurrentTargetState ? routesState.error : null;
  const showLoading =
    Boolean(projectId && endpointId) &&
    (!hasCurrentTargetState || routesState.isLoading);
  const selectedRoute =
    selectedRouteId !== null
      ? visibleRoutes.find((item) => item.id === selectedRouteId) ?? null
      : null;

  async function handleToggleRoute(route: Route) {
    if (
      !projectId ||
      !endpointId ||
      togglingRouteIdsRef.current.has(route.id)
    ) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = route.id;
    const generation = toggleGenerationRef.current;

    togglingRouteIdsRef.current.add(targetRouteId);
    setTogglingRouteIds(new Set(togglingRouteIdsRef.current));
    setMutationError(null);

    try {
      const updated = await api.routes.update(
        targetProjectId,
        targetEndpointId,
        targetRouteId,
        { isEnabled: !route.isEnabled },
      );

      const isCurrentTarget =
        isMountedRef.current &&
        toggleGenerationRef.current === generation &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentTarget) {
        return;
      }

      setRoutesState((prev) =>
        prev.projectId === targetProjectId &&
        prev.endpointId === targetEndpointId
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : prev,
      );
    } catch (err) {
      const isCurrentTarget =
        isMountedRef.current &&
        toggleGenerationRef.current === generation &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (isCurrentTarget) {
        setMutationError(
          isApiError(err)
            ? err.message
            : "Failed to update route status. Please try again.",
        );
      }
    } finally {
      if (isMountedRef.current && toggleGenerationRef.current === generation) {
        togglingRouteIdsRef.current.delete(targetRouteId);
        setTogglingRouteIds(new Set(togglingRouteIdsRef.current));
      }
    }
  }

  function handleRouteCreated(created: Route) {
    if (
      !isMountedRef.current ||
      !activeTargetRef.current.projectId ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== created.endpointId
    ) {
      return;
    }

    setMutationError(null);
    setRoutesState((prev) =>
      prev.projectId === projectId && prev.endpointId === created.endpointId
        ? {
            ...prev,
            items: [
              created,
              ...prev.items.filter((item) => item.id !== created.id),
            ],
          }
        : prev,
    );
  }

  function handleRouteUpdated(updated: Route) {
    if (
      !isMountedRef.current ||
      !activeTargetRef.current.projectId ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== updated.endpointId
    ) {
      return;
    }

    setMutationError(null);
    setRoutesState((prev) =>
      prev.projectId === projectId && prev.endpointId === updated.endpointId
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : prev,
    );
  }

  function handleRouteDeleted(deletedRouteId: string) {
    if (
      !isMountedRef.current ||
      !activeTargetRef.current.projectId ||
      activeTargetRef.current.projectId !== projectId ||
      activeTargetRef.current.endpointId !== endpointId
    ) {
      return;
    }

    setMutationError(null);
    setSelectedRouteId((prev) => (prev === deletedRouteId ? null : prev));
    setRoutesState((prev) =>
      prev.projectId === projectId && prev.endpointId === endpointId
        ? {
            ...prev,
            items: prev.items.filter((item) => item.id !== deletedRouteId),
          }
        : prev,
    );
  }

  function renderRouteActions(route: Route, layout: "card" | "table") {
    const isRowToggling = togglingRouteIds.has(route.id);
    const isSelected = selectedRoute?.id === route.id;
    const buttonClassName =
      layout === "card"
        ? "h-10 w-full whitespace-nowrap"
        : "whitespace-nowrap";

    return (
      <>
        <Button
          variant={isSelected ? "primary" : "secondary"}
          size="sm"
          className={buttonClassName}
          aria-pressed={isSelected}
          onClick={() => setSelectedRouteId(route.id)}
        >
          Scenarios
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className={buttonClassName}
          loading={isRowToggling}
          loadingText={route.isEnabled ? "Disabling..." : "Enabling..."}
          onClick={() => void handleToggleRoute(route)}
        >
          {route.isEnabled ? "Disable" : "Enable"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className={buttonClassName}
          disabled={isRowToggling}
          onClick={() => setEditingRoute(route)}
        >
          Edit
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className={buttonClassName}
          disabled={isRowToggling}
          onClick={() => setDeletingRoute(route)}
        >
          Delete
        </Button>
      </>
    );
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="endpoint-routes-heading"
        className="space-y-4 border border-border bg-surface p-4 sm:p-6 clip-angular"
      >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Routing
          </p>
          <h2
            id="endpoint-routes-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            Routes
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Define HTTP methods and normalized paths served under this endpoint.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
          disabled={!projectId || !endpointId}
          onClick={() => setCreateDialogOpen(true)}
        >
          Add Route
        </Button>
      </div>

      {mutationError && (
        <div
          role="alert"
          className="border border-error/50 bg-error/10 px-4 py-3 text-sm text-error"
        >
          {mutationError}
        </div>
      )}

      {showLoading ? (
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading routes...
        </div>
      ) : visibleError ? (
        <div className="space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {visibleError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (projectId && endpointId) {
                void loadRoutes(projectId, endpointId);
              }
            }}
          >
            Retry
          </Button>
        </div>
      ) : visibleRoutes.length === 0 ? (
        <div className="border border-border bg-surface-elevated p-8 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No routes yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            Add your first HTTP route to configure mock paths and response
            availability for this endpoint.
          </p>
          <div className="mt-4">
            <Button
              variant="primary"
              size="sm"
              className="h-10 w-full px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
              onClick={() => setCreateDialogOpen(true)}
            >
              Add Route
            </Button>
          </div>
        </div>
      ) : (
        <>
          <ul aria-label="Routes cards" className="space-y-3 sm:hidden">
            {visibleRoutes.map((route) => (
              <li
                key={route.id}
                className="space-y-3 border border-border bg-surface-elevated p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="info">{route.method}</Badge>
                  <Badge variant={route.isEnabled ? "success" : "outline"}>
                    {route.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>

                <code className="block w-full break-all border border-border bg-background px-2.5 py-1.5 font-mono text-sm font-medium text-foreground">
                  {route.path}
                </code>

                <div className="grid grid-cols-2 gap-2">
                  {renderRouteActions(route, "card")}
                </div>
              </li>
            ))}
          </ul>

          <div className="shadowapi-scrollbar hidden overflow-x-auto border border-border sm:block">
            <table
              aria-label="Routes"
              className="w-full border-collapse text-left text-sm"
            >
              <thead>
                <tr className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                    Method
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Path
                  </th>
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                    Status
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 text-right font-medium"
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRoutes.map((route) => (
                  <tr
                    key={route.id}
                    className="transition-colors hover:bg-surface-elevated/60"
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge variant="info">{route.method}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <code className="inline-block max-w-[160px] break-all border border-border bg-background px-2 py-0.5 font-mono text-xs text-foreground lg:max-w-[180px] xl:max-w-sm">
                        {route.path}
                      </code>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Badge variant={route.isEnabled ? "success" : "outline"}>
                        {route.isEnabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2 xl:flex-nowrap">
                        {renderRouteActions(route, "table")}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <CreateRouteDialog
        projectId={projectId}
        endpointId={endpointId}
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={handleRouteCreated}
      />

      <EditRouteDialog
        projectId={projectId}
        endpointId={endpointId}
        route={editingRoute}
        open={editingRoute !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setEditingRoute(null);
          }
        }}
        onUpdated={handleRouteUpdated}
      />

      <DeleteRouteDialog
        projectId={projectId}
        endpointId={endpointId}
        route={deletingRoute}
        open={deletingRoute !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDeletingRoute(null);
          }
        }}
        onDeleted={handleRouteDeleted}
      />
      </section>

      {selectedRoute && (
        <RouteScenariosSection
          projectId={projectId}
          endpointId={endpointId}
          route={selectedRoute}
        />
      )}
    </div>
  );
}
