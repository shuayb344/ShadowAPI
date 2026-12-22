"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Plus } from "lucide-react";

import { CreateEndpointDialog } from "../../../components/endpoints/CreateEndpointDialog";
import { DeleteEndpointDialog } from "../../../components/endpoints/DeleteEndpointDialog";
import {
  EndpointRegistryTable,
  type EndpointStatusFilter,
} from "../../../components/endpoints/EndpointRegistryTable";
import { RenameEndpointDialog } from "../../../components/endpoints/RenameEndpointDialog";
import { EmptyProjectsState } from "../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Skeleton } from "../../../components/ui/Skeleton";
import { api, isApiError, type Endpoint } from "../../../lib/api";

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

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

function PlusIcon() {
  return <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
}

export default function EndpointsPage() {
  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [endpointsState, setEndpointsState] = useState<EndpointListState>(
    INITIAL_ENDPOINT_LIST_STATE,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<EndpointStatusFilter>("all");
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Endpoint | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Endpoint | null>(null);
  const [togglingEndpointIds, setTogglingEndpointIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [mutationError, setMutationError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const togglingIdsRef = useRef<Set<string>>(new Set());
  const toggleGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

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
    toggleGenerationRef.current += 1;
    togglingIdsRef.current.clear();

    setCreateDialogOpen(false);
    setRenameTarget(null);
    setDeleteTarget(null);
    setTogglingEndpointIds(new Set());
    setMutationError(null);
    setSearchQuery("");
    setStatusFilter("all");

    if (!activeProjectId) {
      setEndpointsState(INITIAL_ENDPOINT_LIST_STATE);
      return;
    }

    void loadEndpoints(activeProjectId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
      toggleGenerationRef.current += 1;
      togglingIdsRef.current.clear();
    };
  }, [activeProjectId, loadEndpoints]);

  const isProjectStateStale =
    activeProjectId !== null && endpointsState.projectId !== activeProjectId;
  const visibleEndpoints = isProjectStateStale ? [] : endpointsState.items;
  const visibleEndpointsError = isProjectStateStale
    ? null
    : endpointsState.error;
  const showEndpointsLoading =
    Boolean(activeProjectId) &&
    (isProjectStateStale || endpointsState.isLoading);

  const telemetry = useMemo(() => {
    const total = visibleEndpoints.length;
    let enabled = 0;
    for (const endpoint of visibleEndpoints) {
      if (endpoint.isEnabled) {
        enabled += 1;
      }
    }
    const disabled = total - enabled;
    const enabledRatio = total > 0 ? Math.round((enabled / total) * 100) : 0;
    const disabledRatio = total > 0 ? 100 - enabledRatio : 0;
    return { total, enabled, disabled, enabledRatio, disabledRatio };
  }, [visibleEndpoints]);

  const filteredEndpoints = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return visibleEndpoints.filter((endpoint) => {
      if (statusFilter === "enabled" && !endpoint.isEnabled) {
        return false;
      }
      if (statusFilter === "disabled" && endpoint.isEnabled) {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }

      return (
        endpoint.name.toLowerCase().includes(normalizedQuery) ||
        endpoint.publicId.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [visibleEndpoints, searchQuery, statusFilter]);

  function handleClearFilters() {
    setSearchQuery("");
    setStatusFilter("all");
  }

  function handleEndpointCreated(created: Endpoint) {
    if (
      !isMountedRef.current ||
      created.projectId !== activeProjectIdRef.current
    ) {
      return;
    }

    void loadEndpoints(created.projectId);
  }

  function handleEndpointRenamed(updated: Endpoint) {
    if (
      !isMountedRef.current ||
      updated.projectId !== activeProjectIdRef.current
    ) {
      return;
    }

    setMutationError(null);
    setEndpointsState((prev) =>
      prev.projectId === updated.projectId
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : prev,
    );
  }

  function handleEndpointDeleted(deletedId: string) {
    const currentProjectId = activeProjectIdRef.current;
    if (!isMountedRef.current || !currentProjectId) {
      return;
    }

    setMutationError(null);
    setEndpointsState((prev) =>
      prev.projectId === currentProjectId
        ? {
            ...prev,
            items: prev.items.filter((item) => item.id !== deletedId),
          }
        : prev,
    );
  }

  async function handleToggleEnabled(endpoint: Endpoint) {
    const targetProjectId = activeProjectIdRef.current;
    if (
      !targetProjectId ||
      endpoint.projectId !== targetProjectId ||
      togglingIdsRef.current.has(endpoint.id)
    ) {
      return;
    }

    const toggleGen = toggleGenerationRef.current;
    togglingIdsRef.current.add(endpoint.id);
    setTogglingEndpointIds(new Set(togglingIdsRef.current));
    setMutationError(null);

    try {
      const updated = await api.endpoints.update(targetProjectId, endpoint.id, {
        isEnabled: !endpoint.isEnabled,
      });

      if (
        !isMountedRef.current ||
        toggleGenerationRef.current !== toggleGen ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      setEndpointsState((prev) =>
        prev.projectId === targetProjectId
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : prev,
      );
    } catch (err) {
      if (
        !isMountedRef.current ||
        toggleGenerationRef.current !== toggleGen ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      setMutationError(
        isApiError(err) ? err.message : "Failed to update endpoint status.",
      );
    } finally {
      if (
        isMountedRef.current &&
        toggleGenerationRef.current === toggleGen &&
        activeProjectIdRef.current === targetProjectId
      ) {
        togglingIdsRef.current.delete(endpoint.id);
        setTogglingEndpointIds(new Set(togglingIdsRef.current));
      }
    }
  }

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="type-page-title text-foreground">Endpoints</h1>
            <div className="type-supporting mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                Manage mock API endpoints and inspect their public routing
                identifiers.
              </span>
              {activeProject && (
                <>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <span className="type-technical-label min-w-0 truncate text-muted-foreground">
                    Active workspace:{" "}
                    <span className="font-medium text-foreground">
                      {activeProject.name}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>

          {projects.length > 0 && visibleEndpoints.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              className="h-9 w-full shrink-0 sm:h-8 sm:w-auto"
              leadingIcon={<PlusIcon />}
              disabled={!activeProjectId}
              onClick={() => setCreateDialogOpen(true)}
            >
              Create Endpoint
            </Button>
          )}
        </div>
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section role="status" className="space-y-6">
          <span className="sr-only">Loading projects...</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="space-y-3 border border-border bg-surface p-5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-1.5 w-full" />
              </div>
            ))}
          </div>
          <div className="border border-border bg-surface p-5 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </section>
      ) : projectsError && projects.length === 0 ? (
        <section className="space-y-3">
          <Alert variant="error">{projectsError}</Alert>
          <Button
            variant="secondary"
            size="sm"
            className="h-9 sm:h-8"
            onClick={() => void refreshProjects()}
          >
            Retry
          </Button>
        </section>
      ) : projects.length === 0 ? (
        <EmptyProjectsState onCreateProject={openCreateProject} />
      ) : showEndpointsLoading ? (
        <section role="status" className="space-y-6">
          <span className="sr-only">Loading endpoints...</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="space-y-3 border border-border bg-surface p-5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-1.5 w-full" />
              </div>
            ))}
          </div>
          <div className="border border-border bg-surface p-5 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </section>
      ) : visibleEndpointsError ? (
        <section className="space-y-3">
          <Alert variant="error">{visibleEndpointsError}</Alert>
          <Button
            variant="secondary"
            size="sm"
            className="h-9 sm:h-8"
            onClick={() => {
              if (activeProjectId) {
                void loadEndpoints(activeProjectId);
              }
            }}
          >
            Retry
          </Button>
        </section>
      ) : visibleEndpoints.length === 0 ? (
        <section
          aria-labelledby="empty-endpoints-heading"
          className="border border-border bg-surface p-6 sm:p-8"
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
            <div className="space-y-2 lg:col-span-7">
              <h2
                id="empty-endpoints-heading"
                className="type-section-title text-foreground"
              >
                No endpoints yet
              </h2>
              <p className="type-supporting max-w-xl break-words">
                Create your first mock endpoint in{" "}
                <span className="font-medium break-words text-foreground">
                  {activeProject?.name ?? "this project"}
                </span>{" "}
                to generate a stable public routing ID, configure routes and
                scenarios, and verify responses in the Request Tester.
              </p>
              <div className="pt-2">
                <Button
                  variant="primary"
                  size="sm"
                  className="h-9 w-full sm:h-8 sm:w-auto"
                  leadingIcon={<PlusIcon />}
                  onClick={() => setCreateDialogOpen(true)}
                >
                  Create Endpoint
                </Button>
              </div>
            </div>

            <div className="border-t border-border pt-4 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <p className="type-technical-label text-foreground">
                Endpoint setup workflow
              </p>
              <ul className="mt-2.5 space-y-2 text-xs text-muted-foreground">
                <li>
                  <span className="font-medium text-foreground">
                    1. Public routing ID
                  </span>{" "}
                  — generated automatically (<code className="type-code">ep_...</code>)
                </li>
                <li>
                  <span className="font-medium text-foreground">
                    2. Routes &amp; scenarios
                  </span>{" "}
                  — define HTTP methods, delays, and failure simulations
                </li>
                <li>
                  <span className="font-medium text-foreground">
                    3. Request Tester
                  </span>{" "}
                  — execute live checks and inspect history
                </li>
              </ul>
            </div>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          <section
            aria-label="Endpoint telemetry"
            className="grid grid-cols-1 gap-4 sm:grid-cols-3"
          >
            <article
              aria-label="Total Endpoints"
              className="flex flex-col justify-between gap-3 border border-border bg-surface p-5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="type-card-title text-foreground">
                  Total Endpoints
                </p>
                <span className="type-technical-label text-muted-foreground">
                  Project total
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                  {NUMBER_FORMATTER.format(telemetry.total)}
                </span>
                <span className="type-supporting">
                  {telemetry.total === 1 ? "endpoint" : "endpoints"}
                </span>
              </div>
            </article>

            <article
              aria-label="Enabled Endpoints"
              className="flex flex-col justify-between gap-3 border border-border bg-surface p-5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="type-card-title text-foreground">Enabled</p>
                <span className="type-code tabular-nums text-success">
                  {telemetry.enabledRatio}% active
                </span>
              </div>
              <div className="space-y-2">
                <span className="block text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                  {NUMBER_FORMATTER.format(telemetry.enabled)}
                </span>
                <div className="h-1.5 w-full overflow-hidden bg-surface-elevated">
                  <div
                    className="h-full bg-success"
                    style={{ width: `${telemetry.enabledRatio}%` }}
                  />
                </div>
              </div>
            </article>

            <article
              aria-label="Disabled Endpoints"
              className="flex flex-col justify-between gap-3 border border-border bg-surface p-5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="type-card-title text-foreground">Disabled</p>
                <span className="type-code tabular-nums text-muted-foreground">
                  {telemetry.disabledRatio}% paused
                </span>
              </div>
              <div className="space-y-2">
                <span className="block text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                  {NUMBER_FORMATTER.format(telemetry.disabled)}
                </span>
                <div className="h-1.5 w-full overflow-hidden bg-surface-elevated">
                  <div
                    className="h-full bg-border-strong"
                    style={{ width: `${telemetry.disabledRatio}%` }}
                  />
                </div>
              </div>
            </article>
          </section>

          <EndpointRegistryTable
            projectId={activeProjectId}
            endpoints={filteredEndpoints}
            totalCount={telemetry.total}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            onClearFilters={handleClearFilters}
            togglingEndpointIds={togglingEndpointIds}
            mutationError={mutationError}
            onDismissMutationError={() => setMutationError(null)}
            onToggleEnabled={(endpoint) => void handleToggleEnabled(endpoint)}
            onRename={(endpoint) => setRenameTarget(endpoint)}
            onDelete={(endpoint) => setDeleteTarget(endpoint)}
          />
        </div>
      )}

      <CreateEndpointDialog
        projectId={activeProjectId}
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={handleEndpointCreated}
      />

      <RenameEndpointDialog
        projectId={activeProjectId}
        endpoint={renameTarget}
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRenameTarget(null);
          }
        }}
        onRenamed={handleEndpointRenamed}
      />

      <DeleteEndpointDialog
        projectId={activeProjectId}
        endpoint={deleteTarget}
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onDeleted={handleEndpointDeleted}
      />
    </div>
  );
}
