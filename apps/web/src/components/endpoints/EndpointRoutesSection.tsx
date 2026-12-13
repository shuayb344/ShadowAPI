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
import Link from "next/link";
import { Pencil, Power, PowerOff, Trash2 } from "lucide-react";

import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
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

  function renderRouteActions(route: Route, layout: "card" | "table") {
    const isRowToggling = togglingRouteIds.has(route.id);
    const scenariosHref = endpointId
      ? `/endpoints/${endpointId}/routes/${route.id}`
      : null;
    const scenariosLinkClassName = `inline-flex items-center justify-center gap-2 border border-border-strong bg-surface-elevated px-3 text-xs font-medium whitespace-nowrap text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover ${
      layout === "card" ? "h-10 w-full" : "h-8"
    }`;
    const cardActionClassName =
      "inline-flex h-10 w-full min-w-0 items-center justify-center gap-1.5 border bg-surface px-2 whitespace-nowrap text-xs font-medium transition-colors duration-150 select-none disabled:cursor-not-allowed disabled:opacity-50";
    const cardToggleClassName = route.isEnabled
      ? "border-warning-border text-warning hover:bg-warning-bg active:bg-warning-bg"
      : "border-success-border text-success hover:bg-success-bg active:bg-success-bg";

    return (
      <>
        {layout === "table" && scenariosHref && (
          <Link href={scenariosHref} className={scenariosLinkClassName}>
            Scenarios
          </Link>
        )}
        {layout === "card" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {scenariosHref && (
                <Link href={scenariosHref} className={scenariosLinkClassName}>
                  Scenarios
                </Link>
              )}
              <button
                type="button"
                className={`${cardActionClassName} ${cardToggleClassName}`}
                aria-label={route.isEnabled ? "Disable" : "Enable"}
                aria-busy={isRowToggling || undefined}
                title={route.isEnabled ? "Disable route" : "Enable route"}
                disabled={isRowToggling}
                onClick={() => void handleToggleRoute(route)}
              >
                {isRowToggling ? (
                  <svg
                    aria-hidden="true"
                    className="h-[15px] w-[15px] shrink-0 animate-spin"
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
                ) : route.isEnabled ? (
                  <PowerOff
                    className="h-[15px] w-[15px] shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Power
                    className="h-[15px] w-[15px] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span aria-hidden="true">
                  {route.isEnabled ? "Disable" : "Enable"}
                </span>
                {isRowToggling && (
                  <span role="status" className="sr-only">
                    {route.isEnabled ? "Disabling..." : "Enabling..."}
                  </span>
                )}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={`${cardActionClassName} border-border text-muted-foreground hover:bg-surface-hover hover:text-foreground`}
                aria-label={`Edit route ${route.path}`}
                title="Edit route"
                disabled={isRowToggling}
                onClick={() => setEditingRoute(route)}
              >
                <Pencil className="h-[15px] w-[15px] shrink-0" aria-hidden="true" />
                <span aria-hidden="true">Edit</span>
                <span className="sr-only">{" "}route {route.path}</span>
              </button>
              <button
                type="button"
                className={`${cardActionClassName} border-destructive-border text-destructive hover:bg-destructive-bg active:bg-destructive-bg`}
                aria-label={`Delete route ${route.path}`}
                title="Delete route"
                disabled={isRowToggling}
                onClick={() => setDeletingRoute(route)}
              >
                <Trash2 className="h-[15px] w-[15px] shrink-0" aria-hidden="true" />
                <span aria-hidden="true">Delete</span>
                <span className="sr-only">{" "}route {route.path}</span>
              </button>
            </div>
          </>
        ) : (
          <ActionRail emphasis>
            <IconButton
              tone={route.isEnabled ? "warning" : "success"}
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
              aria-label={`Delete route ${route.path}`}
              title="Delete route"
              disabled={isRowToggling}
              onClick={() => setDeletingRoute(route)}
            >
              <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
            </IconButton>
          </ActionRail>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="endpoint-routes-heading"
        className="space-y-4 border border-border bg-surface p-5"
      >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2
            id="endpoint-routes-heading"
            className="type-section-title text-foreground"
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
          className="border border-error-border bg-error-bg px-4 py-3 text-sm text-error"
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
        <div className="space-y-4 border border-error-border bg-error-bg p-4">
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
        <>
          <ul aria-label="Routes cards" className="space-y-3 sm:hidden">
            {visibleRoutes.map((route) => (
              <li
                key={route.id}
                className="space-y-3 border border-border bg-surface-elevated p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="info">{route.method}</Badge>
                  <Badge variant={route.isEnabled ? "success" : "outline"}>
                    {route.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>

                <code className="type-code block w-full break-all text-foreground">
                  {route.path}
                </code>

                <div className="space-y-2 border-t border-border pt-3">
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
                <tr className="border-b border-border bg-surface-elevated text-left">
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">
                    Method
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                    Path
                  </th>
                  <th scope="col" className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">
                    Status
                  </th>
                  <th
                    scope="col"
                    className="type-technical-label px-3 py-3 text-right font-semibold whitespace-nowrap"
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRoutes.map((route) => (
                  <tr
                    key={route.id}
                    className="transition-colors hover:bg-surface-hover"
                  >
                    <td className="whitespace-nowrap px-3 py-3.5">
                      <Badge variant="info">{route.method}</Badge>
                    </td>
                    <td className="px-3 py-3.5">
                      <code className="type-code inline-block max-w-[160px] break-all text-foreground lg:max-w-[180px] xl:max-w-sm">
                        {route.path}
                      </code>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <Badge variant={route.isEnabled ? "success" : "outline"}>
                        {route.isEnabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </td>
                    <td className="px-3 py-3.5 text-right">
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
    </div>
  );
}
