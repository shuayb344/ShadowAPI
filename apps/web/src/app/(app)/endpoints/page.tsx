"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { CreateEndpointDialog } from "../../../components/endpoints/CreateEndpointDialog";
import { EndpointRegistryTable } from "../../../components/endpoints/EndpointRegistryTable";
import { EmptyProjectsState } from "../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { api, isApiError, type Endpoint } from "../../../lib/api";

type EndpointStatusFilter = "all" | "enabled" | "disabled";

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

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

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

    setCreateDialogOpen(false);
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

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border border-border bg-surface p-6 clip-angular sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-xs uppercase tracking-wider text-primary">
            {activeProject ? `Project: ${activeProject.name}` : "Registry"}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-foreground">
            Endpoints
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage mock API endpoints and inspect their public routing identifiers.
          </p>
        </div>

        <Button
          variant="primary"
          className="w-full shrink-0 sm:w-auto"
          disabled={!activeProjectId}
          onClick={() => setCreateDialogOpen(true)}
        >
          Create Endpoint
        </Button>
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section className="border border-border bg-surface p-6 clip-angular">
          <div
            role="status"
            className="text-sm font-medium text-muted-foreground"
          >
            Loading projects...
          </div>
        </section>
      ) : projectsError && projects.length === 0 ? (
        <section className="space-y-4 border border-error/40 bg-error/10 p-6 clip-angular">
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
      ) : showEndpointsLoading ? (
        <section className="border border-border bg-surface p-6 clip-angular">
          <div
            role="status"
            className="text-sm font-medium text-muted-foreground"
          >
            Loading endpoints...
          </div>
        </section>
      ) : visibleEndpointsError ? (
        <section className="space-y-4 border border-error/40 bg-error/10 p-6 clip-angular">
          <p role="alert" className="text-sm text-error">
            {visibleEndpointsError}
          </p>
          <Button
            variant="secondary"
            size="sm"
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
          className="clip-angular-lg mx-auto flex max-w-xl flex-col items-center border border-border bg-surface px-6 py-12 text-center"
        >
          <p className="font-mono text-xs uppercase tracking-wider text-primary">
            Endpoints
          </p>
          <h2
            id="empty-endpoints-heading"
            className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground"
          >
            No endpoints yet
          </h2>
          <p className="mt-2 max-w-md break-words text-sm text-muted-foreground">
            Create your first mock endpoint in{" "}
            <span className="font-medium break-words text-foreground">
              {activeProject?.name ?? "this project"}
            </span>{" "}
            to generate a public routing ID and configure routes.
          </p>
          <div className="mt-6">
            <Button
              variant="primary"
              size="lg"
              onClick={() => setCreateDialogOpen(true)}
            >
              Create Endpoint
            </Button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          <section
            aria-label="Filter endpoints"
            className="flex flex-col gap-3 border border-border bg-surface p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <Input
                label="Search endpoints"
                name="endpointSearch"
                placeholder="Search by name or public ID..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>

            <div className="w-full sm:w-48">
              <Select
                label="Status"
                name="endpointStatusFilter"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as EndpointStatusFilter)
                }
              >
                <option value="all">All</option>
                <option value="enabled">Enabled</option>
                <option value="disabled">Disabled</option>
              </Select>
            </div>
          </section>

          {filteredEndpoints.length === 0 ? (
            <section className="space-y-4 border border-border bg-surface p-8 text-center clip-angular">
              <p className="text-sm text-muted-foreground">
                No endpoints match your current search or status filter.
              </p>
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleClearFilters}
                >
                  Clear Filters
                </Button>
              </div>
            </section>
          ) : (
            <EndpointRegistryTable endpoints={filteredEndpoints} />
          )}
        </div>
      )}

      <CreateEndpointDialog
        projectId={activeProjectId}
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={handleEndpointCreated}
      />
    </div>
  );
}
