"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import Link from "next/link";

import { DashboardEndpointsPanel } from "../../../components/dashboard/DashboardEndpointsPanel";
import { DashboardOverviewStats } from "../../../components/dashboard/DashboardOverviewStats";
import {
  MAX_RECENT_REQUESTS,
  MAX_RECENT_REQUESTS_ENDPOINTS,
  RECENT_REQUESTS_PER_ENDPOINT,
  RecentRequestsPanel,
} from "../../../components/dashboard/RecentRequestsPanel";
import { RecentProjectsPanel } from "../../../components/dashboard/RecentProjectsPanel";
import { CreateEndpointDialog } from "../../../components/endpoints/CreateEndpointDialog";
import { EmptyProjectsState } from "../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { Button } from "../../../components/ui/Button";
import {
  api,
  isApiError,
  type Endpoint,
  type ProjectUsage,
  type RequestHistoryRecord,
} from "../../../lib/api";
import { useSession } from "../../../lib/auth-client";

interface ProjectScopedState<T> {
  projectId: string | null;
  data: T;
  error: string | null;
  isLoading: boolean;
}

const INITIAL_USAGE_STATE: ProjectScopedState<ProjectUsage | null> = {
  projectId: null,
  data: null,
  error: null,
  isLoading: false,
};

const INITIAL_ENDPOINTS_STATE: ProjectScopedState<Endpoint[]> = {
  projectId: null,
  data: [],
  error: null,
  isLoading: false,
};

const INITIAL_RECENT_REQUESTS_STATE: ProjectScopedState<RequestHistoryRecord[]> =
  {
    projectId: null,
    data: [],
    error: null,
    isLoading: false,
  };

/**
 * Merges sampled history records into the newest unique records by record ID.
 *
 * Orders by `createdAt DESC`, then `id DESC`, so equal timestamps always
 * produce the same order, and keeps at most `MAX_RECENT_REQUESTS` records.
 */
function parseHistoryTimestamp(isoDate: string): number | null {
  const timestamp = Date.parse(isoDate);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function mergeRecentRequests(
  records: RequestHistoryRecord[],
): RequestHistoryRecord[] {
  const sorted = [...records].sort((a, b) => {
    const timeA = parseHistoryTimestamp(a.createdAt);
    const timeB = parseHistoryTimestamp(b.createdAt);

    // Unparsable timestamps sort below every parsable timestamp.
    if (timeA !== null && timeB === null) {
      return -1;
    }
    if (timeA === null && timeB !== null) {
      return 1;
    }
    if (timeA !== null && timeB !== null && timeB !== timeA) {
      return timeB - timeA;
    }

    if (a.id === b.id) {
      return 0;
    }
    return b.id > a.id ? 1 : -1;
  });

  const seen = new Set<string>();
  const merged: RequestHistoryRecord[] = [];

  for (const record of sorted) {
    if (seen.has(record.id)) {
      continue;
    }
    seen.add(record.id);
    merged.push(record);

    if (merged.length === MAX_RECENT_REQUESTS) {
      break;
    }
  }

  return merged;
}

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
    >
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
    >
      <path d="M3 8H13M13 8L9 4M13 8L9 12" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-primary"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6.5 9.5a3.5 3.5 0 0 0 5 0l1.5-1.5a3.5 3.5 0 0 0-5-5L6.8 4.2" />
      <path d="M9.5 6.5a3.5 3.5 0 0 0-5 0L3 8a3.5 3.5 0 0 0 5 5l1.2-1.2" />
    </svg>
  );
}

function TerminalIcon() {
  return (
    <svg
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-primary"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3.5 4.5 3.5 3.5-3.5 3.5" />
      <path d="M8.5 11.5h4" />
    </svg>
  );
}

async function executeProjectScopedFetch<T>({
  projectId,
  abortRef,
  generationRef,
  activeProjectIdRef,
  isMountedRef,
  initialData,
  fallbackError,
  fetcher,
  setState,
}: {
  projectId: string;
  abortRef: MutableRefObject<AbortController | null>;
  generationRef: MutableRefObject<number>;
  activeProjectIdRef: MutableRefObject<string | null>;
  isMountedRef: MutableRefObject<boolean>;
  initialData: T;
  fallbackError: string;
  fetcher: (targetProjectId: string, signal: AbortSignal) => Promise<T>;
  setState: Dispatch<SetStateAction<ProjectScopedState<T>>>;
}): Promise<void> {
  abortRef.current?.abort();
  const controller = new AbortController();
  abortRef.current = controller;
  const generation = ++generationRef.current;

  setState({
    projectId,
    data: initialData,
    error: null,
    isLoading: true,
  });

  try {
    const data = await fetcher(projectId, controller.signal);

    if (
      !isMountedRef.current ||
      controller.signal.aborted ||
      generationRef.current !== generation ||
      activeProjectIdRef.current !== projectId
    ) {
      return;
    }

    setState({
      projectId,
      data,
      error: null,
      isLoading: false,
    });
  } catch (err) {
    if (
      !isMountedRef.current ||
      controller.signal.aborted ||
      generationRef.current !== generation ||
      activeProjectIdRef.current !== projectId ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      return;
    }

    setState({
      projectId,
      data: initialData,
      error: isApiError(err) ? err.message : fallbackError,
      isLoading: false,
    });
  } finally {
    if (
      isMountedRef.current &&
      abortRef.current === controller &&
      generationRef.current === generation
    ) {
      abortRef.current = null;
      setState((prev) =>
        prev.projectId === projectId && prev.isLoading
          ? { ...prev, isLoading: false }
          : prev,
      );
    }
  }
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const {
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [usageState, setUsageState] = useState(INITIAL_USAGE_STATE);
  const [endpointsState, setEndpointsState] = useState(INITIAL_ENDPOINTS_STATE);
  const [recentRequestsState, setRecentRequestsState] = useState(
    INITIAL_RECENT_REQUESTS_STATE,
  );
  const [createEndpointOpen, setCreateEndpointOpen] = useState(false);

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);

  const usageAbortRef = useRef<AbortController | null>(null);
  const usageGenerationRef = useRef(0);

  const endpointsAbortRef = useRef<AbortController | null>(null);
  const endpointsGenerationRef = useRef(0);

  const recentRequestsAbortRef = useRef<AbortController | null>(null);
  const recentRequestsGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadUsage = useCallback((projectId: string) => {
    return executeProjectScopedFetch<ProjectUsage | null>({
      projectId,
      abortRef: usageAbortRef,
      generationRef: usageGenerationRef,
      activeProjectIdRef,
      isMountedRef,
      initialData: null,
      fallbackError: "Failed to load monthly usage.",
      fetcher: (targetProjectId, signal) =>
        api.projects.usage(targetProjectId, { signal }),
      setState: setUsageState,
    });
  }, []);

  const loadEndpoints = useCallback((projectId: string) => {
    return executeProjectScopedFetch<Endpoint[]>({
      projectId,
      abortRef: endpointsAbortRef,
      generationRef: endpointsGenerationRef,
      activeProjectIdRef,
      isMountedRef,
      initialData: [],
      fallbackError: "Failed to load endpoints.",
      fetcher: (targetProjectId, signal) =>
        api.endpoints.list(targetProjectId, { signal }),
      setState: setEndpointsState,
    });
  }, []);

  const loadRecentRequests = useCallback(
    async (projectId: string, projectEndpoints: Endpoint[]) => {
      recentRequestsAbortRef.current?.abort();
      const controller = new AbortController();
      recentRequestsAbortRef.current = controller;
      const generation = ++recentRequestsGenerationRef.current;

      const selectedEndpoints = projectEndpoints.slice(
        0,
        MAX_RECENT_REQUESTS_ENDPOINTS,
      );

      setRecentRequestsState({
        projectId,
        data: [],
        error: null,
        isLoading: true,
      });

      try {
        const responses = await Promise.all(
          selectedEndpoints.map((endpoint) =>
            api.history.list(
              projectId,
              endpoint.id,
              { limit: RECENT_REQUESTS_PER_ENDPOINT },
              { signal: controller.signal },
            ),
          ),
        );

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          recentRequestsGenerationRef.current !== generation ||
          activeProjectIdRef.current !== projectId
        ) {
          return;
        }

        setRecentRequestsState({
          projectId,
          data: mergeRecentRequests(
            responses.flatMap((response) => response.history),
          ),
          error: null,
          isLoading: false,
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          recentRequestsGenerationRef.current !== generation ||
          activeProjectIdRef.current !== projectId ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        // Abort the remaining endpoint requests of this failed fan-out.
        controller.abort();

        setRecentRequestsState({
          projectId,
          data: [],
          error: isApiError(err)
            ? err.message
            : "Failed to load recent requests.",
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          recentRequestsAbortRef.current === controller &&
          recentRequestsGenerationRef.current === generation
        ) {
          recentRequestsAbortRef.current = null;
          setRecentRequestsState((prev) =>
            prev.projectId === projectId && prev.isLoading
              ? { ...prev, isLoading: false }
              : prev,
          );
        }
      }
    },
    [],
  );

  useEffect(() => {
    usageAbortRef.current?.abort();
    usageAbortRef.current = null;
    usageGenerationRef.current += 1;

    endpointsAbortRef.current?.abort();
    endpointsAbortRef.current = null;
    endpointsGenerationRef.current += 1;

    setCreateEndpointOpen(false);

    if (!activeProjectId) {
      setUsageState(INITIAL_USAGE_STATE);
      setEndpointsState(INITIAL_ENDPOINTS_STATE);
      return;
    }

    void loadUsage(activeProjectId);
    void loadEndpoints(activeProjectId);

    return () => {
      usageAbortRef.current?.abort();
      usageAbortRef.current = null;
      usageGenerationRef.current += 1;

      endpointsAbortRef.current?.abort();
      endpointsAbortRef.current = null;
      endpointsGenerationRef.current += 1;
    };
  }, [activeProjectId, loadUsage, loadEndpoints]);

  const isUsageStale =
    activeProjectId !== null && usageState.projectId !== activeProjectId;
  const visibleUsage = isUsageStale ? null : usageState.data;
  const visibleUsageError = isUsageStale ? null : usageState.error;
  const showUsageLoading =
    Boolean(activeProjectId) && (isUsageStale || usageState.isLoading);

  useEffect(() => {
    recentRequestsAbortRef.current?.abort();
    recentRequestsAbortRef.current = null;
    recentRequestsGenerationRef.current += 1;

    if (!activeProjectId) {
      setRecentRequestsState(INITIAL_RECENT_REQUESTS_STATE);
      return;
    }

    const hasLoadedEndpoints =
      endpointsState.projectId === activeProjectId &&
      !endpointsState.isLoading &&
      !endpointsState.error;

    if (!hasLoadedEndpoints || endpointsState.data.length === 0) {
      setRecentRequestsState({
        projectId: activeProjectId,
        data: [],
        error: null,
        isLoading: false,
      });
      return;
    }

    void loadRecentRequests(activeProjectId, endpointsState.data);

    return () => {
      recentRequestsAbortRef.current?.abort();
      recentRequestsAbortRef.current = null;
      recentRequestsGenerationRef.current += 1;
    };
  }, [activeProjectId, endpointsState, loadRecentRequests]);

  const isEndpointsStale =
    activeProjectId !== null && endpointsState.projectId !== activeProjectId;
  const visibleEndpoints = isEndpointsStale ? [] : endpointsState.data;
  const visibleEndpointsError = isEndpointsStale ? null : endpointsState.error;
  const showEndpointsLoading =
    Boolean(activeProjectId) && (isEndpointsStale || endpointsState.isLoading);

  const isRecentRequestsStale =
    activeProjectId !== null &&
    recentRequestsState.projectId !== activeProjectId;
  const visibleRecentRequests = isRecentRequestsStale
    ? []
    : recentRequestsState.data;
  const visibleRecentRequestsError = isRecentRequestsStale
    ? null
    : recentRequestsState.error;
  const showRecentRequestsLoading =
    Boolean(activeProjectId) &&
    (isRecentRequestsStale ||
      recentRequestsState.isLoading ||
      showEndpointsLoading);

  function handleRetryUsage() {
    if (activeProjectIdRef.current) {
      void loadUsage(activeProjectIdRef.current);
    }
  }

  function handleRetryEndpoints() {
    if (activeProjectIdRef.current) {
      void loadEndpoints(activeProjectIdRef.current);
    }
  }

  function handleRetryRecentRequests() {
    const targetProjectId = activeProjectIdRef.current;
    if (!targetProjectId) {
      return;
    }

    if (
      endpointsState.projectId !== targetProjectId ||
      endpointsState.data.length === 0
    ) {
      void loadEndpoints(targetProjectId);
      return;
    }

    void loadRecentRequests(targetProjectId, endpointsState.data);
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

  const user = session?.user;

  return (
    <div className="space-y-8">
      <section className="clip-angular border border-border bg-surface p-6 sm:p-7 lg:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-primary">
              Overview
            </p>
            <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              Dashboard
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Welcome back
              {user ? (
                <>
                  ,{" "}
                  <span className="font-medium text-foreground">
                    {user.name || user.email}
                  </span>
                </>
              ) : null}
              .
            </p>
          </div>

          {projects.length > 0 && (
            <div
              role="group"
              aria-label="Quick Actions"
              className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0 lg:justify-end"
            >
              <Button
                variant="primary"
                size="sm"
                className="h-9 w-full sm:h-8 sm:w-auto"
                leadingIcon={<PlusIcon />}
                trailingIcon={<ArrowRightIcon />}
                onClick={openCreateProject}
              >
                Create Project
              </Button>

              <Button
                variant="secondary"
                size="sm"
                className="w-full sm:w-auto"
                leadingIcon={<LinkIcon />}
                disabled={!activeProjectId}
                onClick={() => setCreateEndpointOpen(true)}
              >
                Create Endpoint
              </Button>

              <Link
                href="/tester"
                className="inline-flex h-8 w-full items-center justify-center gap-2 border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:border-primary/70 hover:bg-surface active:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:w-auto"
              >
                <TerminalIcon />
                <span>Test Request</span>
              </Link>
            </div>
          )}
        </div>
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
            className="h-9 sm:h-8"
            onClick={() => void refreshProjects()}
          >
            Retry
          </Button>
        </section>
      ) : projects.length === 0 ? (
        <EmptyProjectsState onCreateProject={openCreateProject} />
      ) : (
        <>
          <DashboardOverviewStats
            projectName={activeProject?.name ?? null}
            projectCount={projects.length}
            usage={visibleUsage}
            usageLoading={showUsageLoading}
            usageError={visibleUsageError}
            onRetryUsage={handleRetryUsage}
            endpoints={visibleEndpoints}
            endpointsLoading={showEndpointsLoading}
            endpointsError={visibleEndpointsError}
            onRetryEndpoints={handleRetryEndpoints}
          />

          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12 2xl:gap-8">
            <RecentProjectsPanel
              projects={projects}
              activeProjectId={activeProjectId}
              activeEndpointCount={
                !showEndpointsLoading && !visibleEndpointsError
                  ? visibleEndpoints.length
                  : null
              }
              onSelectProject={setActiveProjectId}
            />

            <DashboardEndpointsPanel
              projectId={activeProjectId}
              projectName={activeProject?.name ?? null}
              endpoints={visibleEndpoints}
              isLoading={showEndpointsLoading}
              error={visibleEndpointsError}
              onRetry={handleRetryEndpoints}
              onCreateEndpoint={() => setCreateEndpointOpen(true)}
            />
          </div>

          <RecentRequestsPanel
            projectId={activeProjectId}
            projectName={activeProject?.name ?? null}
            endpoints={visibleEndpoints}
            endpointsUnavailable={Boolean(visibleEndpointsError)}
            records={visibleRecentRequests}
            isLoading={showRecentRequestsLoading}
            error={visibleRecentRequestsError}
            onRetry={handleRetryRecentRequests}
          />
        </>
      )}

      <CreateEndpointDialog
        projectId={activeProjectId}
        open={createEndpointOpen}
        onOpenChange={setCreateEndpointOpen}
        onCreated={handleEndpointCreated}
      />
    </div>
  );
}
