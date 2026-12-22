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
import { Link2, Plus, Terminal } from "lucide-react";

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
import { Alert } from "../../../components/ui/Alert";
import { Button, buttonClassName } from "../../../components/ui/Button";
import { Skeleton } from "../../../components/ui/Skeleton";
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
  return <Plus aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />;
}

function LinkIcon() {
  return (
    <Link2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-primary" />
  );
}

function TerminalIcon() {
  return (
    <Terminal
      aria-hidden="true"
      className="h-3.5 w-3.5 shrink-0 text-primary"
    />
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
    <div className="space-y-6">
      <section className="border-b border-border pb-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="type-page-title text-foreground">Dashboard</h1>
            <div className="type-supporting mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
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
              </span>
              {activeProject && (
                <>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <span className="type-technical-label text-muted-foreground">
                    Active workspace:{" "}
                    <span className="font-medium text-foreground">
                      {activeProject.name}
                    </span>
                  </span>
                </>
              )}
            </div>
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
                onClick={openCreateProject}
              >
                Create Project
              </Button>

              <Button
                variant="secondary"
                size="sm"
                className="h-9 w-full sm:h-8 sm:w-auto"
                leadingIcon={<LinkIcon />}
                disabled={!activeProjectId}
                onClick={() => setCreateEndpointOpen(true)}
              >
                Create Endpoint
              </Button>

              <Link
                href="/tester"
                className={buttonClassName({
                  variant: "secondary",
                  size: "sm",
                  className: "h-9 w-full sm:h-8 sm:w-auto",
                })}
              >
                <TerminalIcon />
                <span>Test Request</span>
              </Link>
            </div>
          )}
        </div>
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section role="status" className="space-y-6">
          <span className="sr-only">Loading projects...</span>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="border border-border bg-surface p-6 xl:col-span-7">
              <Skeleton className="h-4 w-32" />
              <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row">
                <Skeleton rounded="full" className="h-[120px] w-[120px] shrink-0" />
                <div className="w-full flex-1 space-y-3">
                  <Skeleton className="h-8 w-40" />
                  <Skeleton className="h-4 w-56" />
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:col-span-5 xl:grid-cols-1">
              <div className="border border-border bg-surface p-5 space-y-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-3 w-full" />
              </div>
              <div className="border border-border bg-surface p-5 space-y-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="border border-border bg-surface p-5 space-y-3 xl:col-span-4">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
            <div className="border border-border bg-surface p-5 space-y-3 xl:col-span-8">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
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
      ) : (
        <>
          <DashboardOverviewStats
            projectName={activeProject?.name ?? null}
            projectCount={projects.length}
            projects={projects}
            activeProjectId={activeProjectId}
            usage={visibleUsage}
            usageLoading={showUsageLoading}
            usageError={visibleUsageError}
            onRetryUsage={handleRetryUsage}
            endpoints={visibleEndpoints}
            endpointsLoading={showEndpointsLoading}
            endpointsError={visibleEndpointsError}
            onRetryEndpoints={handleRetryEndpoints}
          />

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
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
