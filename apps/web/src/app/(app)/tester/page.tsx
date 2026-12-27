"use client";

import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";

import { EmptyProjectsState } from "../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../components/shell/AppShell";
import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { RequestBuilder } from "../../../components/tester/RequestBuilder";
import { ResponseInspector } from "../../../components/tester/ResponseInspector";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Skeleton } from "../../../components/ui/Skeleton";
import {
  api,
  isApiError,
  type TestMockExecuteRequest,
  type TestMockExecutionResult,
} from "../../../lib/api";

interface ExecutionState {
  projectId: string | null;
  result: TestMockExecutionResult | null;
  error: string | null;
  isExecuting: boolean;
}

const INITIAL_EXECUTION_STATE: ExecutionState = {
  projectId: null,
  result: null,
  error: null,
  isExecuting: false,
};

function RequestTesterWorkbench() {
  const searchParams = useSearchParams();
  const preferredEndpointId =
    searchParams?.get("endpointId")?.trim() || null;

  const {
    projects,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [executionState, setExecutionState] = useState<ExecutionState>(
    INITIAL_EXECUTION_STATE,
  );

  const isMountedRef = useRef(true);
  const activeProjectIdRef = useRef<string | null>(activeProjectId);
  const executionAbortRef = useRef<AbortController | null>(null);
  const executionGenerationRef = useRef(0);
  const executionStartRef = useRef(0);

  useLayoutEffect(() => {
    activeProjectIdRef.current = activeProjectId;
  }, [activeProjectId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      executionAbortRef.current?.abort();
      executionAbortRef.current = null;
      executionGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    executionAbortRef.current?.abort();
    executionAbortRef.current = null;
    executionGenerationRef.current += 1;
    setExecutionState(INITIAL_EXECUTION_STATE);
  }, [activeProjectId]);

  async function handleExecuteRequest(payload: TestMockExecuteRequest) {
    executionAbortRef.current?.abort();
    const controller = new AbortController();
    executionAbortRef.current = controller;
    const generation = ++executionGenerationRef.current;
    const targetProjectId = payload.projectId;
    executionStartRef.current = performance.now();

    setExecutionState({
      projectId: targetProjectId,
      result: null,
      error: null,
      isExecuting: true,
    });

    try {
      const result = await api.testMock.execute(payload, {
        signal: controller.signal,
      });

      if (
        !isMountedRef.current ||
        executionGenerationRef.current !== generation ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      if (controller.signal.aborted && result.outcome !== "aborted") {
        return;
      }

      setExecutionState({
        projectId: targetProjectId,
        result,
        error: null,
        isExecuting: false,
      });
    } catch (err: unknown) {
      if (
        !isMountedRef.current ||
        executionGenerationRef.current !== generation ||
        activeProjectIdRef.current !== targetProjectId
      ) {
        return;
      }

      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        setExecutionState({
          projectId: targetProjectId,
          result: {
            outcome: "aborted",
            statusCode: null,
            statusText: null,
            headers: [],
            body: null,
            durationMs: Math.max(
              0,
              Math.round(performance.now() - executionStartRef.current),
            ),
            error: "Request was cancelled by client",
          },
          error: null,
          isExecuting: false,
        });
        return;
      }

      setExecutionState({
        projectId: targetProjectId,
        result: null,
        error: isApiError(err) ? err.message : "Failed to execute test request.",
        isExecuting: false,
      });
    } finally {
      if (executionAbortRef.current === controller) {
        executionAbortRef.current = null;
      }
    }
  }

  function handleCancelRequest() {
    const controller = executionAbortRef.current;
    if (!controller) {
      return;
    }

    executionAbortRef.current = null;
    executionGenerationRef.current += 1;
    controller.abort();

    setExecutionState({
      projectId: activeProjectIdRef.current,
      result: {
        outcome: "aborted",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs: Math.max(
          0,
          Math.round(performance.now() - executionStartRef.current),
        ),
        error: "Request was cancelled by client",
      },
      error: null,
      isExecuting: false,
    });
  }

  const isExecutionStale =
    activeProjectId !== null &&
    executionState.projectId !== null &&
    executionState.projectId !== activeProjectId;
  const visibleResult = isExecutionStale ? null : executionState.result;
  const visibleError = isExecutionStale ? null : executionState.error;
  const visibleIsExecuting = isExecutionStale
    ? false
    : executionState.isExecuting;

  return (
    <div className="space-y-6">
      <section className="border-b border-border pb-6">
        <h1 className="type-page-title text-foreground">Request Tester</h1>
        <p className="type-supporting mt-2">
          Execute test requests against your active project&apos;s mock
          endpoints and inspect responses and failure simulations.
        </p>
      </section>

      {isProjectsLoading && projects.length === 0 ? (
        <section role="status" className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <span className="sr-only">Loading projects...</span>
          <div className="border border-border bg-surface p-5 space-y-4 xl:col-span-6">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <div className="border border-border bg-surface p-5 space-y-4 xl:col-span-6">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-32 w-full" />
          </div>
        </section>
      ) : projectsError && projects.length === 0 ? (
        <section className="space-y-4">
          <Alert variant="error" description={projectsError} />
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
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="xl:col-span-6">
            <RequestBuilder
              preferredEndpointId={preferredEndpointId}
              isExecuting={visibleIsExecuting}
              onBuildValidRequest={(payload) => void handleExecuteRequest(payload)}
              onCancel={handleCancelRequest}
              onCreateProject={openCreateProject}
            />
          </div>

          <div className="xl:col-span-6">
            <ResponseInspector
              result={visibleResult}
              isLoading={visibleIsExecuting}
              error={visibleError}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Authenticated Request Tester page wrapping `useSearchParams()` in a
 * Suspense boundary to preserve Next.js App Router rendering compatibility.
 */
export default function RequestTesterPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <span className="sr-only">Loading Request Tester...</span>
          <div className="border border-border bg-surface p-5 space-y-4 xl:col-span-6">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <div className="border border-border bg-surface p-5 space-y-4 xl:col-span-6">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-32 w-full" />
          </div>
        </div>
      }
    >
      <RequestTesterWorkbench />
    </Suspense>
  );
}
