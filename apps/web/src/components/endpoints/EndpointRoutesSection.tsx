"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { api, isApiError, type Route } from "../../lib/api";
import { Badge } from "../ui/Badge";
import Link from "next/link";
import { Pencil, Power, PowerOff, Trash2 } from "lucide-react";

import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { Skeleton } from "../ui/Skeleton";
import {
  CreateRouteDialog,
  DeleteRouteDialog,
  EditRouteDialog,
} from "./RouteDialogs";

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

function renderWrappableRoutePath(routePath: string) {
  const segments = routePath.split("/");
  return segments.map((segment, index) => (
    <Fragment key={`${index}-${segment}`}>
      {index > 0 && (
        <>
          /<wbr />
        </>
      )}
      {segment}
    </Fragment>
  ));
}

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
    setRoutesState((prev) =>
      prev.projectId === projectId && prev.endpointId === endpointId
        ? {
            ...prev,
            items: prev.items.filter((item) => item.id !== deletedRouteId),
          }
        : prev,
    );
  }

  function renderRouteActions(route: Route) {
    const isRowToggling = togglingRouteIds.has(route.id);
    const scenariosHref = endpointId
      ? `/endpoints/${endpointId}/routes/${route.id}`
      : null;

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap lg:justify-end">
        {scenariosHref && (
          <Link
            href={scenariosHref}
            className="inline-flex h-9 items-center justify-center gap-2 border border-border-strong bg-surface-elevated px-3 text-xs font-medium whitespace-nowrap text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover lg:h-8"
          >
            Scenarios
          </Link>
        )}

        <ActionRail emphasis>
          <IconButton
            tone={route.isEnabled ? "warning" : "success"}
            className="h-9 w-9 lg:h-8 lg:w-8"
            aria-label={`${route.isEnabled ? "Disable" : "Enable"} route ${route.path}`}
            title={route.isEnabled ? "Disable route" : "Enable route"}
            disabled={isRowToggling}
            aria-busy={isRowToggling || undefined}
            onClick={() => void handleToggleRoute(route)}
          >
            {isRowToggling ? (
              <>
                <svg
                  aria-hidden="true"
                  className="h-[15px] w-[15px] animate-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="3"
                  />
                  <path
                    className="opacity-90"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                  />
                </svg>
                <span role="status" className="sr-only">
                  {route.isEnabled ? "Disabling..." : "Enabling..."}
                </span>
              </>
            ) : route.isEnabled ? (
              <PowerOff className="h-[15px] w-[15px]" aria-hidden="true" />
            ) : (
              <Power className="h-[15px] w-[15px]" aria-hidden="true" />
            )}
          </IconButton>
          <ActionRailDivider />
          <IconButton
            tone="rail"
            className="h-9 w-9 lg:h-8 lg:w-8"
            aria-label={`Edit route ${route.path}`}
            title="Edit route"
            disabled={isRowToggling}
            onClick={() => setEditingRoute(route)}
          >
            <Pencil className="h-[15px] w-[15px]" aria-hidden="true" />
          </IconButton>
          <ActionRailDivider />
          <IconButton
            tone="destructive-hover"
            className="h-9 w-9 lg:h-8 lg:w-8"
            aria-label={`Delete route ${route.path}`}
            title="Delete route"
            disabled={isRowToggling}
            onClick={() => setDeletingRoute(route)}
          >
            <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
          </IconButton>
        </ActionRail>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="endpoint-routes-heading"
      className="min-w-0 border border-border bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <h2
            id="endpoint-routes-heading"
            className="type-section-title scroll-mt-20 text-foreground"
          >
            Routes
          </h2>
          <p className="type-supporting mt-1">
            Define HTTP methods and normalized paths served under this endpoint.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:w-auto sm:px-3 lg:h-8"
          disabled={!projectId || !endpointId}
          onClick={() => setCreateDialogOpen(true)}
        >
          Add Route
        </Button>
      </div>

      {mutationError && (
        <div className="border-b border-border p-4 sm:px-5">
          <Alert variant="error">{mutationError}</Alert>
        </div>
      )}

      {showLoading ? (
        <div role="status" className="divide-y divide-border">
          <span className="sr-only">Loading routes...</span>
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
              <div className="flex items-center gap-3">
                <Skeleton className="h-6 w-14" />
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="h-8 w-28" />
            </div>
          ))}
        </div>
      ) : visibleError ? (
        <div className="space-y-4 p-4 sm:p-5">
          <Alert variant="error">{visibleError}</Alert>
          <Button
            variant="secondary"
            size="sm"
            className="h-9 sm:h-8"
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
        <div className="px-5 py-10 text-center">
          <h3 className="type-card-title text-foreground">
            No routes yet
          </h3>
          <p className="type-supporting mx-auto mt-1 max-w-md">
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
        <table
          role="table"
          aria-label="Routes"
          className="block w-full border-collapse text-left text-sm"
        >
          <thead role="rowgroup" className="sr-only">
            <tr role="row">
              <th role="columnheader" scope="col">
                Method, Path, and Status
              </th>
              <th role="columnheader" scope="col">
                Actions
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-border">
            {visibleRoutes.map((route) => (
              <tr
                key={route.id}
                role="row"
                className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors hover:bg-surface-hover sm:px-5 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-4"
              >
                <td role="cell" className="block min-w-0 p-0">
                  <div className="flex min-w-0 items-start justify-between gap-3 lg:items-center">
                    <div className="flex min-w-0 flex-1 items-start gap-2 lg:items-center lg:gap-2.5 lg:rounded-control lg:border lg:border-border lg:bg-surface-inset lg:px-2.5 lg:py-1.5">
                      <Badge
                        variant="info"
                        className="shrink-0 lg:w-[4.5rem] lg:justify-center"
                      >
                        {route.method}
                      </Badge>
                      <code
                        title={route.path}
                        className="type-code min-w-0 flex-1 whitespace-normal break-words text-foreground lg:truncate"
                      >
                        {renderWrappableRoutePath(route.path)}
                      </code>
                    </div>
                    <Badge
                      variant={route.isEnabled ? "success" : "outline"}
                      className="shrink-0"
                    >
                      {route.isEnabled ? "Enabled" : "Disabled"}
                    </Badge>
                  </div>
                </td>

                <td
                  role="cell"
                  className="block shrink-0 border-t border-border/50 pt-2.5 p-0 lg:border-t-0 lg:pt-0"
                >
                  {renderRouteActions(route)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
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
  );
}
