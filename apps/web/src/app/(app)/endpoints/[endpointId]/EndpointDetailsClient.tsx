"use client";

import Link from "next/link";
import { Pencil, Play, Trash2 } from "lucide-react";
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
import {
  EndpointMetadataCard,
  formatEndpointTimestamp,
} from "../../../../components/endpoints/EndpointMetadataCard";
import { EndpointRoutesSection } from "../../../../components/endpoints/EndpointRoutesSection";
import { RenameEndpointDialog } from "../../../../components/endpoints/RenameEndpointDialog";
import { RequestHistorySection } from "../../../../components/endpoints/RequestHistorySection";
import { CorsRuleList } from "../../../../components/endpoints/CorsRuleList";
import { EmptyProjectsState } from "../../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../components/shell/ProjectProvider";
import { Badge } from "../../../../components/ui/Badge";
import { Button } from "../../../../components/ui/Button";
import {
  ActionRail,
  ActionRailDivider,
} from "../../../../components/ui/ActionRail";
import { IconButton } from "../../../../components/ui/IconButton";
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

export interface EndpointDetailsClientProps {
  apiBaseUrl?: string | null;
}

export function EndpointDetailsClient({
  apiBaseUrl = null,
}: EndpointDetailsClientProps) {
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
        prev.projectId === targetProjectId && prev.endpointId === targetEndpointId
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
      <section className="space-y-4 border-b border-border pb-6">
        <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <Link
            href="/endpoints"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap py-1.5 text-xs font-medium text-primary underline-offset-4 transition-colors hover:text-primary-hover hover:underline sm:min-h-0 sm:py-0.5"
          >
            <span aria-hidden="true">&larr;</span>
            <span>Back to Endpoints</span>
          </Link>

          <p className="type-technical-label min-w-0 max-w-full truncate sm:text-right">
            {activeProject ? `Project: ${activeProject.name}` : "Endpoint Details"}
          </p>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="type-page-title min-w-0 break-words text-foreground">
                {visibleEndpoint ? visibleEndpoint.name : "Endpoint Details"}
              </h1>
              {visibleEndpoint && (
                <span className="inline-flex shrink-0 items-center gap-2">
                  <Badge variant={visibleEndpoint.isEnabled ? "success" : "outline"} className="shrink-0">
                    {visibleEndpoint.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={visibleEndpoint.isEnabled}
                    aria-label={`Endpoint ${visibleEndpoint.name} ${visibleEndpoint.isEnabled ? "enabled" : "disabled"}`}
                    title={visibleEndpoint.isEnabled ? "Disable endpoint" : "Enable endpoint"}
                    disabled={isToggling}
                    aria-busy={isToggling || undefined}
                    onClick={() => void handleToggleEnabled()}
                    className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-150 motion-reduce:transition-none ${
                      visibleEndpoint.isEnabled
                        ? "justify-end border-primary bg-primary hover:bg-primary-hover"
                        : "justify-start border-border-strong bg-surface-elevated hover:bg-surface-hover"
                    } ${isToggling ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-4 w-4 rounded-full ${
                        visibleEndpoint.isEnabled
                          ? "bg-primary-foreground"
                          : "bg-muted-foreground"
                      }`}
                    />
                  </button>
                </span>
              )}
            </div>

            {visibleEndpoint && (
              <p className="type-supporting mt-2 break-words">
                Created {formatEndpointTimestamp(visibleEndpoint.createdAt)}
              </p>
            )}
          </div>

          {visibleEndpoint && (
            <div role="group" aria-label="Endpoint actions" className="flex items-center gap-2 lg:shrink-0">
              <Link
                href={`/tester?endpointId=${visibleEndpoint.id}`}
                aria-label={`Test ${visibleEndpoint.name}`}
                title="Test endpoint"
                className="inline-flex h-8 items-center justify-center gap-1.5 bg-primary px-3 text-xs font-semibold whitespace-nowrap text-primary-foreground clip-angular-sm transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-primary-hover active:bg-primary-hover"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Test</span>
              </Link>
              <ActionRail>
                <IconButton tone="neutral" aria-label={`Rename ${visibleEndpoint.name}`} title="Rename endpoint" disabled={isToggling} onClick={() => setRenameDialogOpen(true)}>
                  <Pencil className="h-[15px] w-[15px]" aria-hidden="true" />
                </IconButton>
                <ActionRailDivider />
                <IconButton tone="destructive-hover" aria-label={`Delete ${visibleEndpoint.name}`} title="Delete endpoint" disabled={isToggling} onClick={() => setDeleteDialogOpen(true)}>
                  <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
                </IconButton>
              </ActionRail>
            </div>
          )}
        </div>
      </section>

      {toggleError && (
        <div
          role="alert"
          className="border border-error-border bg-error-bg px-4 py-3 text-sm text-error"
        >
          {toggleError}
        </div>
      )}

      {isProjectsLoading && projects.length === 0 ? (
        <section>
          <div role="status" className="py-2 text-sm font-medium text-muted-foreground">
            Loading projects...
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
            Select a project from the workspace switcher to view endpoint
            details.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : !isEndpointIdValid || visibleErrorKind === "invalid" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Invalid endpoint ID
          </h2>
          <p className="type-supporting">
            The requested endpoint identifier is malformed. Return to the
            endpoint registry to select a valid endpoint.
          </p>
          <div>
            <Link
              href="/endpoints"
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : showLoading ? (
        <section>
          <div role="status" className="py-2 text-sm font-medium text-muted-foreground">
            Loading endpoint...
          </div>
        </section>
      ) : visibleErrorKind === "not_found" ? (
        <section className="space-y-4 border border-border bg-surface p-5">
          <h2 className="type-section-title text-foreground">
            Endpoint not found
          </h2>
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
              className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover"
            >
              Back to Endpoints
            </Link>
          </div>
        </section>
      ) : visibleError ? (
        <section className="space-y-4 border border-error-border bg-error-bg p-4">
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
          <EndpointMetadataCard endpoint={visibleEndpoint} apiBaseUrl={apiBaseUrl} />
          <EndpointRoutesSection
            projectId={activeProjectId}
            endpointId={visibleEndpoint.id}
          />
          <section
            aria-labelledby="endpoint-access-heading"
            className="border border-border bg-surface p-5"
          >
            <div className="border-b border-border pb-4">
              <h2
                id="endpoint-access-heading"
                className="type-section-title text-foreground"
              >
                Access
              </h2>
              <p className="type-supporting mt-1">
                API keys and CORS rules belong to this endpoint, not to your
                account or project. They control who can call this mock
                endpoint and which browser origins may reach it.
              </p>
            </div>
            <div className="mt-6">
              <EndpointApiKeysSection
                projectId={activeProjectId}
                endpointId={visibleEndpoint.id}
              />
              <CorsRuleList
                projectId={activeProjectId}
                endpointId={visibleEndpoint.id}
              />
            </div>
          </section>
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