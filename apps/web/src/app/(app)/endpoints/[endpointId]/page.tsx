"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { DeleteEndpointDialog } from "../../../../components/endpoints/DeleteEndpointDialog";
import { EndpointApiKeysSection } from "../../../../components/endpoints/EndpointApiKeysSection";
import { EndpointMetadataCard } from "../../../../components/endpoints/EndpointMetadataCard";
import { EndpointRoutesSection } from "../../../../components/endpoints/EndpointRoutesSection";
import { RenameEndpointDialog } from "../../../../components/endpoints/RenameEndpointDialog";
import { RequestHistorySection } from "../../../../components/endpoints/RequestHistorySection";
import { EmptyProjectsState } from "../../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../components/shell/ProjectProvider";
import { Badge } from "../../../../components/ui/Badge";
import { Button } from "../../../../components/ui/Button";
import { api, isApiError, type Endpoint } from "../../../../lib/api";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EndpointDetailErrorKind = "not_found" | "invalid" | "server";

interface EndpointDetailState {
  projectId: string | null;
  endpointId: string | null;
  endpoint: Endpoint | null;
  error: string | null;
  errorKind: EndpointDetailErrorKind | null;
  isLoading: boolean;
}

const INITIAL_ENDPOINT_DETAIL_STATE: EndpointDetailState = {
  projectId: null,
  endpointId: null,
  endpoint: null,
  error: null,
  errorKind: null,
  isLoading: false,
};

function resolveEndpointIdParam(
  param: string | string[] | undefined,
): string {
  if (typeof param === "string") {
    return param;
  }
  if (Array.isArray(param)) {
    return param[0] ?? "";
  }
  return "";
}

export default function EndpointDetailsPage() {
  const params = useParams<{ endpointId?: string | string[] }>();
  const router = useRouter();
  const endpointId = resolveEndpointIdParam(params?.endpointId);
  const isEndpointIdValid = UUID_REGEX.test(endpointId);

  const {
    projects,
    activeProject,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const [endpointState, setEndpointState] = useState<EndpointDetailState>(
    INITIAL_ENDPOINT_DETAIL_STATE,
  );
  const [isToggling, setIsToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string;
  }>({
    projectId: activeProjectId,
    endpointId,
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const toggleGenerationRef = useRef(0);
  const isTogglingRef = useRef(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId: activeProjectId,
      endpointId,
    };
  }, [activeProjectId, endpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadEndpoint = useCallback(
    async (projectId: string, targetEndpointId: string) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      setEndpointState({
        projectId,
        endpointId: targetEndpointId,
        endpoint: null,
        error: null,
        errorKind: null,
        isLoading: true,
      });

      try {
        const fetched = await api.endpoints.get(projectId, targetEndpointId, {
          signal: controller.signal,
        });

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== projectId ||
          activeTargetRef.current.endpointId !== targetEndpointId
        ) {
          return;
        }

        setEndpointState({
          projectId,
          endpointId: targetEndpointId,
          endpoint: fetched,
          error: null,
          errorKind: null,
          isLoading: false,
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== projectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        let errorKind: EndpointDetailErrorKind = "server";
        let message = "Failed to load endpoint.";

        if (isApiError(err)) {
          message = err.message;
          if (err.status === 404) {
            errorKind = "not_found";
          } else if (err.status === 400) {
            errorKind = "invalid";
          }
        }

        setEndpointState({
          projectId,
          endpointId: targetEndpointId,
          endpoint: null,
          error: message,
          errorKind,
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          abortControllerRef.current === controller &&
          requestGenerationRef.current === generation
        ) {
          abortControllerRef.current = null;
          setEndpointState((prev) =>
            prev.projectId === projectId &&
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

    isTogglingRef.current = false;
    setIsToggling(false);
    setToggleError(null);
    setRenameDialogOpen(false);
    setDeleteDialogOpen(false);

    if (!activeProjectId || !isEndpointIdValid) {
      setEndpointState(INITIAL_ENDPOINT_DETAIL_STATE);
      return;
    }

    void loadEndpoint(activeProjectId, endpointId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
      toggleGenerationRef.current += 1;
    };
  }, [activeProjectId, endpointId, isEndpointIdValid, loadEndpoint]);

  const hasCurrentTargetState =
    activeProjectId !== null &&
    isEndpointIdValid &&
    endpointState.projectId === activeProjectId &&
    endpointState.endpointId === endpointId;

  const visibleEndpoint = hasCurrentTargetState ? endpointState.endpoint : null;
  const visibleError = hasCurrentTargetState ? endpointState.error : null;
  const visibleErrorKind = hasCurrentTargetState
    ? endpointState.errorKind
    : null;
  const showLoading =
    Boolean(activeProjectId && isEndpointIdValid) &&
    (!hasCurrentTargetState || endpointState.isLoading);

  async function handleToggleEnabled() {
    if (!activeProjectId || !visibleEndpoint || isTogglingRef.current) {
      return;
    }

    const targetProjectId = activeProjectId;
    const targetEndpointId = visibleEndpoint.id;
    const generation = ++toggleGenerationRef.current;

    isTogglingRef.current = true;
    setIsToggling(true);
    setToggleError(null);

    try {
      const updated = await api.endpoints.update(
        targetProjectId,
        targetEndpointId,
        { isEnabled: !visibleEndpoint.isEnabled },
      );

      const isCurrentTarget =
        isMountedRef.current &&
        toggleGenerationRef.current === generation &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentTarget) {
        return;
      }

      setEndpointState((prev) =>
        prev.projectId === targetProjectId &&
        prev.endpointId === targetEndpointId
          ? { ...prev, endpoint: updated }
          : prev,
      );
    } catch (err) {
      const isCurrentTarget =
        isMountedRef.current &&
        toggleGenerationRef.current === generation &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (isCurrentTarget) {
        setToggleError(
          isApiError(err)
            ? err.message
            : "Failed to update endpoint status. Please try again.",
        );
      }
    } finally {
      if (isMountedRef.current && toggleGenerationRef.current === generation) {
        isTogglingRef.current = false;
        setIsToggling(false);
      }
    }
  }

  function handleRenamed(updated: Endpoint) {
    if (
      !isMountedRef.current ||
      activeTargetRef.current.projectId !== updated.projectId ||
      activeTargetRef.current.endpointId !== updated.id
    ) {
      return;
    }

    setEndpointState((prev) =>
      prev.projectId === updated.projectId && prev.endpointId === updated.id
        ? { ...prev, endpoint: updated }
        : prev,
    );
  }

  function handleDeleted(deletedEndpointId: string) {
    if (
      !isMountedRef.current ||
      !activeTargetRef.current.projectId ||
      activeTargetRef.current.projectId !== visibleEndpoint?.projectId ||
      activeTargetRef.current.endpointId !== deletedEndpointId
    ) {
      return;
    }

    router.push("/endpoints");
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3 border border-border bg-surface p-4 clip-angular sm:space-y-4 sm:p-6">
        <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <Link
            href="/endpoints"
            className="inline-flex min-h-[36px] shrink-0 items-center whitespace-nowrap py-1.5 font-mono text-xs uppercase tracking-wider text-muted-foreground transition-colors hover:text-primary sm:min-h-0 sm:py-0.5"
          >
            &larr; Back to Endpoints
          </Link>

          <p className="min-w-0 max-w-full truncate font-mono text-xs uppercase tracking-wider text-primary sm:text-right">
            {activeProject ? `Project: ${activeProject.name}` : "Endpoint Details"}
          </p>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 sm:gap-3">
            <h1 className="min-w-0 break-words font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              {visibleEndpoint ? visibleEndpoint.name : "Endpoint Details"}
            </h1>
            {visibleEndpoint && (
              <Badge
                variant={visibleEndpoint.isEnabled ? "success" : "outline"}
                className="shrink-0"
              >
                {visibleEndpoint.isEnabled ? "Enabled" : "Disabled"}
              </Badge>
            )}
          </div>

          {visibleEndpoint && (
            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <Button
                variant="secondary"
                size="sm"
                className="h-9 whitespace-nowrap sm:h-8"
                loading={isToggling}
                loadingText={
                  visibleEndpoint.isEnabled ? "Disabling..." : "Enabling..."
                }
                onClick={() => void handleToggleEnabled()}
              >
                {visibleEndpoint.isEnabled ? "Disable" : "Enable"}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="h-9 whitespace-nowrap sm:h-8"
                disabled={isToggling}
                onClick={() => setRenameDialogOpen(true)}
              >
                Rename
              </Button>
              <Button
                variant="destructive"
                size="sm"
                className="h-9 whitespace-nowrap sm:h-8"
                disabled={isToggling}
                onClick={() => setDeleteDialogOpen(true)}
              >
                Delete
              </Button>
            </div>
          )}
        </div>
      </section>

      {toggleError && (
        <div
          role="alert"
          className="border border-error/50 bg-error/10 px-4 py-3 text-sm text-error"
        >
          {toggleError}
        </div>
      )}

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
      ) : !activeProjectId ? (
        <section className="space-y-4 border border-border bg-surface p-6 clip-angular">
          <h2 className="font-display text-lg font-semibold text-foreground">
            No active project selected
          </h2>
          <p className="text-sm text-muted-foreground">
            Select a project from the workspace switcher to view endpoint
            details.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/70 hover:text-primary"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : !isEndpointIdValid || visibleErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-6 clip-angular">
          <h2 className="font-display text-lg font-semibold text-foreground">
            Invalid endpoint ID
          </h2>
          <p className="text-sm text-muted-foreground">
            The requested endpoint identifier is malformed. Return to the
            endpoint registry to select a valid endpoint.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/70 hover:text-primary"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : showLoading ? (
        <section className="border border-border bg-surface p-6 clip-angular">
          <div
            role="status"
            className="text-sm font-medium text-muted-foreground"
          >
            Loading endpoint...
          </div>
        </section>
      ) : visibleErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-6 clip-angular">
          <h2 className="font-display text-lg font-semibold text-foreground">
            Endpoint not found
          </h2>
          <p className="break-words text-sm text-muted-foreground">
            This endpoint does not exist in{" "}
            <span className="font-medium break-words text-foreground">
              {activeProject?.name ?? "the active project"}
            </span>{" "}
            or may have been deleted.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/70 hover:text-primary"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleError ? (
        <section className="space-y-4 border border-error/40 bg-error/10 p-6 clip-angular">
          <p role="alert" className="text-sm text-error">
            {visibleError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeProjectId && isEndpointIdValid) {
                void loadEndpoint(activeProjectId, endpointId);
              }
            }}
          >
            Retry
          </Button>
        </section>
      ) : visibleEndpoint ? (
        <>
          <EndpointMetadataCard endpoint={visibleEndpoint} />
          <EndpointRoutesSection
            projectId={activeProjectId}
            endpointId={visibleEndpoint.id}
          />
          <EndpointApiKeysSection
            projectId={activeProjectId}
            endpointId={visibleEndpoint.id}
          />
          <RequestHistorySection
            projectId={activeProjectId}
            endpointId={visibleEndpoint.id}
          />
        </>
      ) : null}

      <RenameEndpointDialog
        projectId={activeProjectId}
        endpoint={visibleEndpoint}
        open={renameDialogOpen}
        onOpenChange={setRenameDialogOpen}
        onRenamed={handleRenamed}
      />

      <DeleteEndpointDialog
        projectId={activeProjectId}
        endpoint={visibleEndpoint}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onDeleted={handleDeleted}
      />
    </div>
  );
}
