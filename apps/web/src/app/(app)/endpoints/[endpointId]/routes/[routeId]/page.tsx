"use client";

import Link from "next/link";
import { Pencil, Terminal, Trash2 } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { RouteScenariosSection } from "../../../../../../components/endpoints/RouteScenariosSection";
import {
  DeleteRouteDialog,
  EditRouteDialog,
} from "../../../../../../components/endpoints/RouteDialogs";
import { EmptyProjectsState } from "../../../../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../components/shell/ProjectProvider";
import { Badge } from "../../../../../../components/ui/Badge";
import { Button, buttonClassName } from "../../../../../../components/ui/Button";
import { OverflowMenu } from "../../../../../../components/ui/OverflowMenu";
import { Skeleton } from "../../../../../../components/ui/Skeleton";
import {
  api,
  isApiError,
  type Endpoint,
  type Route,
} from "../../../../../../lib/api";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteDetailErrorKind = "not_found" | "invalid" | "server";

interface RouteDetailState {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  endpoint: Endpoint | null;
  endpointError: string | null;
  endpointErrorKind: RouteDetailErrorKind | null;
  route: Route | null;
  routeError: string | null;
  routeErrorKind: RouteDetailErrorKind | null;
  isLoading: boolean;
}

const INITIAL_ROUTE_DETAIL_STATE: RouteDetailState = {
  projectId: null,
  endpointId: null,
  routeId: null,
  endpoint: null,
  endpointError: null,
  endpointErrorKind: null,
  route: null,
  routeError: null,
  routeErrorKind: null,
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

function resolveErrorKind(err: unknown): RouteDetailErrorKind {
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

function RouteDetailContent() {
  const params = useParams<{
    endpointId?: string | string[];
    routeId?: string | string[];
  }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialEditScenarioId = searchParams?.get("scenarioId") ?? null;
  const endpointId = resolveParam(params?.endpointId);
  const routeId = resolveParam(params?.routeId);
  const isEndpointIdValid = UUID_REGEX.test(endpointId);
  const isRouteIdValid = UUID_REGEX.test(routeId);

  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [routeState, setRouteState] = useState<RouteDetailState>(
    INITIAL_ROUTE_DETAIL_STATE,
  );
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string;
    routeId: string;
  }>({
    projectId: activeProjectId,
    endpointId,
    routeId,
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId: activeProjectId,
      endpointId,
      routeId,
    };
  }, [activeProjectId, endpointId, routeId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadRouteWorkspace = useCallback(
    async (
      projectId: string,
      targetEndpointId: string,
      targetRouteId: string,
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
        activeTargetRef.current.routeId !== targetRouteId;

      setRouteState({
        projectId,
        endpointId: targetEndpointId,
        routeId: targetRouteId,
        endpoint: null,
        endpointError: null,
        endpointErrorKind: null,
        route: null,
        routeError: null,
        routeErrorKind: null,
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

        setRouteState({
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          endpoint: null,
          endpointError: resolveErrorMessage(err, "Failed to load endpoint."),
          endpointErrorKind: resolveErrorKind(err),
          route: null,
          routeError: null,
          routeErrorKind: null,
          isLoading: false,
        });
        return;
      }

      if (isStale()) {
        return;
      }

      // Resource relationship check: the endpoint must belong to the active project.
      if (endpoint.projectId !== projectId) {
        setRouteState({
          projectId,
          endpointId: targetEndpointId,
          routeId: targetRouteId,
          endpoint: null,
          endpointError: null,
          endpointErrorKind: "not_found",
          route: null,
          routeError: null,
          routeErrorKind: null,
          isLoading: false,
        });
        return;
      }

      setRouteState((prev) =>
        prev.projectId === projectId &&
        prev.endpointId === targetEndpointId &&
        prev.routeId === targetRouteId
          ? { ...prev, endpoint }
          : prev,
      );

      let route: Route;
      try {
        route = await api.routes.get(projectId, targetEndpointId, targetRouteId, {
          signal: controller.signal,
        });
      } catch (err) {
        if (isStale() || (err instanceof Error && err.name === "AbortError")) {
          return;
        }

        setRouteState((prev) =>
          prev.projectId === projectId &&
          prev.endpointId === targetEndpointId &&
          prev.routeId === targetRouteId
            ? {
                ...prev,
                route: null,
                routeError: resolveErrorMessage(err, "Failed to load route."),
                routeErrorKind: resolveErrorKind(err),
                isLoading: false,
              }
            : prev,
        );
        return;
      }

      if (isStale()) {
        return;
      }

      // Resource relationship check: the route must belong to the loaded endpoint.
      if (route.endpointId !== endpoint.id) {
        setRouteState((prev) =>
          prev.projectId === projectId &&
          prev.endpointId === targetEndpointId &&
          prev.routeId === targetRouteId
            ? {
                ...prev,
                route: null,
                routeError: null,
                routeErrorKind: "not_found",
                isLoading: false,
              }
            : prev,
        );
        return;
      }

      setRouteState({
        projectId,
        endpointId: targetEndpointId,
        routeId: targetRouteId,
        endpoint,
        endpointError: null,
        endpointErrorKind: null,
        route,
        routeError: null,
        routeErrorKind: null,
        isLoading: false,
      });
    },
    [],
  );

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;
    setEditDialogOpen(false);
    setDeleteDialogOpen(false);

    if (!activeProjectId || !isEndpointIdValid || !isRouteIdValid) {
      setRouteState(INITIAL_ROUTE_DETAIL_STATE);
      return;
    }

    void loadRouteWorkspace(activeProjectId, endpointId, routeId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [
    activeProjectId,
    endpointId,
    routeId,
    isEndpointIdValid,
    isRouteIdValid,
    loadRouteWorkspace,
  ]);

  const hasCurrentTargetState =
    activeProjectId !== null &&
    isEndpointIdValid &&
    isRouteIdValid &&
    routeState.projectId === activeProjectId &&
    routeState.endpointId === endpointId &&
    routeState.routeId === routeId;

  const visibleEndpoint = hasCurrentTargetState ? routeState.endpoint : null;
  const visibleEndpointError = hasCurrentTargetState
    ? routeState.endpointError
    : null;
  const visibleEndpointErrorKind = hasCurrentTargetState
    ? routeState.endpointErrorKind
    : null;
  const visibleRoute = hasCurrentTargetState ? routeState.route : null;
  const visibleRouteError = hasCurrentTargetState ? routeState.routeError : null;
  const visibleRouteErrorKind = hasCurrentTargetState
    ? routeState.routeErrorKind
    : null;
  const showLoading =
    Boolean(activeProjectId && isEndpointIdValid && isRouteIdValid) &&
    (!hasCurrentTargetState || routeState.isLoading);

  function handleRouteUpdated(updated: Route) {
    if (
      !isMountedRef.current ||
      !visibleEndpoint ||
      activeTargetRef.current.projectId !== visibleEndpoint.projectId ||
      activeTargetRef.current.endpointId !== updated.endpointId ||
      activeTargetRef.current.routeId !== updated.id
    ) {
      return;
    }

    setRouteState((prev) =>
      prev.projectId === activeProjectId &&
      prev.endpointId === endpointId &&
      prev.routeId === updated.id
        ? { ...prev, route: updated }
        : prev,
    );
  }

  function handleRouteDeleted(deletedRouteId: string) {
    if (
      !isMountedRef.current ||
      !visibleEndpoint ||
      activeTargetRef.current.projectId !== activeProjectId ||
      activeTargetRef.current.endpointId !== visibleEndpoint.id ||
      activeTargetRef.current.routeId !== deletedRouteId
    ) {
      return;
    }

    router.push(`/endpoints/${visibleEndpoint.id}`);
  }

  const backHref = `/endpoints/${endpointId}`;

  const mobileContextLabel = [activeProject?.name, visibleEndpoint?.name]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <section
        aria-label="Route header"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2.5 border-b border-border pb-4 md:gap-x-4 md:gap-y-4 md:pb-6"
      >
        <Link
          href={backHref}
          className="col-start-1 row-start-1 inline-flex min-h-[40px] shrink-0 items-center gap-1.5 justify-self-start whitespace-nowrap py-1.5 text-xs font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline md:min-h-0 md:py-0.5"
        >
          <span aria-hidden="true">&larr;</span>
          <span>Back to Endpoint</span>
        </Link>

        <p className="type-technical-label hidden min-w-0 max-w-full truncate text-right md:col-start-2 md:row-start-1 md:block md:justify-self-end">
          {activeProject ? `Project: ${activeProject.name}` : "Route Details"}
        </p>

        <div className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:row-start-2">
          {visibleEndpoint && (
            <p className="type-technical-label hidden break-words md:block">
              Endpoint: {visibleEndpoint.name}
            </p>
          )}

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 md:mt-1 md:justify-start md:gap-x-3 md:gap-y-2">
            <h1 className="type-page-title order-1 min-w-0 break-words text-2xl leading-tight text-foreground md:text-[2rem] md:leading-[2.375rem]">
              Route Details
            </h1>
            {visibleRoute && (
              <>
                <span className="order-3 flex w-full min-w-0 flex-wrap items-center gap-2 md:order-2 md:w-auto">
                  <Badge variant="info" className="shrink-0">
                    {visibleRoute.method}
                  </Badge>
                  <code className="type-code min-w-0 max-w-full break-all text-foreground">
                    {visibleRoute.path}
                  </code>
                </span>
                <Badge
                  variant={visibleRoute.isEnabled ? "success" : "outline"}
                  className="order-2 shrink-0 md:order-3"
                >
                  {visibleRoute.isEnabled ? "Enabled" : "Disabled"}
                </Badge>
              </>
            )}
          </div>
        </div>

        {visibleRoute && visibleEndpoint && (
          <div
            role="group"
            aria-label="Route actions"
            className="col-start-2 row-start-1 flex shrink-0 items-center justify-end gap-2 justify-self-end md:col-span-2 md:col-start-1 md:row-start-3 md:justify-start md:justify-self-start lg:col-span-1 lg:col-start-2 lg:row-start-2 lg:justify-end lg:justify-self-end lg:self-start"
          >
            <div className="hidden items-center gap-2 md:flex">
              <Link
                href={`/tester?endpointId=${encodeURIComponent(visibleEndpoint.id)}`}
                className={buttonClassName({
                  variant: "secondary",
                  size: "sm",
                  className: "h-9 px-3.5 whitespace-nowrap lg:h-8 lg:px-3",
                })}
              >
                <Terminal
                  className="h-[15px] w-[15px] shrink-0"
                  aria-hidden="true"
                />
                <span>Request Tester</span>
              </Link>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 px-3.5 whitespace-nowrap lg:h-8 lg:px-3"
                aria-label={`Edit route ${visibleRoute.path}`}
                title="Edit route"
                onClick={() => setEditDialogOpen(true)}
              >
                <Pencil className="h-[15px] w-[15px]" aria-hidden="true" />
                <span>Edit</span>
              </Button>
              <Button
                variant="destructive"
                size="sm"
                className="h-9 px-3.5 whitespace-nowrap lg:h-8 lg:px-3"
                aria-label={`Delete route ${visibleRoute.path}`}
                title="Delete route"
                onClick={() => setDeleteDialogOpen(true)}
              >
                <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
                <span>Delete</span>
              </Button>
            </div>
            <OverflowMenu
              triggerLabel={`More actions for route ${visibleRoute.path}`}
              triggerClassName="md:hidden"
              items={[
                {
                  id: "request-tester",
                  label: "Request Tester",
                  href: `/tester?endpointId=${encodeURIComponent(visibleEndpoint.id)}`,
                  icon: (
                    <Terminal
                      className="h-3.5 w-3.5 text-muted-foreground"
                    />
                  ),
                },
                {
                  id: "edit",
                  label: "Edit",
                  icon: <Pencil className="h-3.5 w-3.5 text-muted-foreground" />,
                  separatorBefore: true,
                  onSelect: () => setEditDialogOpen(true),
                },
                {
                  id: "delete",
                  label: "Delete",
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  tone: "destructive",
                  separatorBefore: true,
                  onSelect: () => setDeleteDialogOpen(true),
                },
              ]}
            />
          </div>
        )}

        {mobileContextLabel && (
          <p className="type-technical-label col-span-2 row-start-3 min-w-0 leading-snug break-words md:hidden">
            {mobileContextLabel}
          </p>
        )}
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section role="status" className="space-y-6">
          <span className="sr-only">Loading projects...</span>
          <div className="border border-border bg-surface p-5 space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </section>
      ) : projectsError && projects.length === 0 ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {projectsError}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void refreshProjects()}>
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
            Select a project from the workspace switcher to view route details.
          </p>
          <div>
            <Link
              href="/endpoints"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : !isEndpointIdValid || !isRouteIdValid ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">Invalid route ID</h2>
          <p className="type-supporting">
            The requested route or endpoint identifier is malformed. Return to
            the endpoint detail page to select a valid route.
          </p>
          <div>
            <Link
              href={backHref}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : showLoading ? (
        <section role="status" className="space-y-6">
          <span className="sr-only">Loading route...</span>
          <div className="border border-border bg-surface p-5 space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </section>
      ) : visibleEndpointErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">Endpoint not found</h2>
          <p className="type-supporting break-words">
            This endpoint does not exist in{" "}
            <span className="font-medium break-words text-foreground">
              {activeProject?.name ?? "the active project"}
            </span>
            or may have been deleted.
          </p>
          <div>
            <Link
              href="/endpoints"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleEndpointErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">Invalid endpoint ID</h2>
          <p className="type-supporting">
            The requested endpoint identifier is malformed. Return to the
            endpoint registry to select a valid endpoint.
          </p>
          <div>
            <Link
              href="/endpoints"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleEndpointError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {visibleEndpointError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeProjectId && isEndpointIdValid && isRouteIdValid) {
                void loadRouteWorkspace(activeProjectId, endpointId, routeId);
              }
            }}
          >
            Retry
          </Button>
        </section>
      ) : visibleRouteErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">Route not found</h2>
          <p className="type-supporting break-words">
            This route does not belong to{" "}
            <span className="font-medium break-words text-foreground">
              {visibleEndpoint?.name ?? "this endpoint"}
            </span>{" "}
            or may have been deleted.
          </p>
          <div>
            <Link
              href={backHref}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : visibleRouteErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">Invalid route ID</h2>
          <p className="type-supporting">
            The requested route identifier is malformed. Return to the endpoint
            detail page to select a valid route.
          </p>
          <div>
            <Link
              href={backHref}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              Back to Endpoint
            </Link>
          </div>
        </section>
      ) : visibleRouteError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
          <p role="alert" className="text-sm text-error">
            {visibleRouteError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeProjectId && isEndpointIdValid && isRouteIdValid) {
                void loadRouteWorkspace(activeProjectId, endpointId, routeId);
              }
            }}
          >
            Retry
          </Button>
        </section>
      ) : visibleEndpoint && visibleRoute && activeProjectId ? (
        <RouteScenariosSection
          projectId={activeProjectId}
          endpointId={visibleEndpoint.id}
          route={visibleRoute}
          initialEditScenarioId={initialEditScenarioId}
        />
      ) : null}

      <EditRouteDialog
        projectId={activeProjectId}
        endpointId={visibleEndpoint?.id ?? null}
        route={visibleRoute}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        onUpdated={handleRouteUpdated}
      />

      <DeleteRouteDialog
        projectId={activeProjectId}
        endpointId={visibleEndpoint?.id ?? null}
        route={visibleRoute}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onDeleted={handleRouteDeleted}
      />
    </div>
  );
}

export default function RouteDetailPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="space-y-4">
          <span className="sr-only">Loading route...</span>
          <div className="border border-border bg-surface p-5 space-y-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      }
    >
      <RouteDetailContent />
    </Suspense>
  );
}
