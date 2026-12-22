"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { EmptyProjectsState } from "../../../../../../../../components/projects/EmptyProjectsState";
import { useProjectDialogs } from "../../../../../../../../components/shell/AppShell";
import { useProjectContext } from "../../../../../../../../components/shell/ProjectProvider";
import { Button } from "../../../../../../../../components/ui/Button";
import { Skeleton } from "../../../../../../../../components/ui/Skeleton";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveParam(param: string | string[] | undefined): string {
  if (typeof param === "string") {
    return param;
  }
  if (Array.isArray(param)) {
    return param[0] ?? "";
  }
  return "";
}

const SECONDARY_LINK_CLASS =
  "inline-flex h-9 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors duration-150 select-none hover:bg-surface-hover active:bg-surface-hover lg:h-8";

/**
 * Direct-URL compatibility route for `/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`.
 * Preserves project/UUID guards and redirects valid targets to the route workspace
 * with `?scenarioId=` so the unified scenario drawer opens without redundant API waterfalls.
 */
export default function EditScenarioPage() {
  const params = useParams<{
    endpointId?: string | string[];
    routeId?: string | string[];
    scenarioId?: string | string[];
  }>();
  const router = useRouter();

  const endpointId = resolveParam(params?.endpointId);
  const routeId = resolveParam(params?.routeId);
  const scenarioId = resolveParam(params?.scenarioId);

  const isEndpointIdValid = UUID_REGEX.test(endpointId);
  const isRouteIdValid = UUID_REGEX.test(routeId);
  const isScenarioIdValid = UUID_REGEX.test(scenarioId);
  const areParamsValid =
    isEndpointIdValid && isRouteIdValid && isScenarioIdValid;

  const {
    projects,
    activeProjectId,
    isLoading: isProjectsLoading,
    error: projectsError,
    refreshProjects,
  } = useProjectContext();
  const { openCreateProject } = useProjectDialogs();

  const endpointHref = `/endpoints/${encodeURIComponent(endpointId)}`;
  const routeHref = `/endpoints/${encodeURIComponent(endpointId)}/routes/${encodeURIComponent(routeId)}`;
  const deepLinkHref = `${routeHref}?scenarioId=${encodeURIComponent(scenarioId)}`;

  useEffect(() => {
    if (!activeProjectId || !areParamsValid) {
      return;
    }
    router.replace(deepLinkHref);
  }, [activeProjectId, areParamsValid, deepLinkHref, router]);

  if (isProjectsLoading && projects.length === 0) {
    return (
      <div role="status" className="border border-border bg-surface p-5 space-y-3">
        <span className="sr-only">Loading projects...</span>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  if (projectsError && projects.length === 0) {
    return (
      <section className="space-y-4 border border-error-border bg-error-bg p-4">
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
    );
  }

  if (projects.length === 0) {
    return <EmptyProjectsState onCreateProject={openCreateProject} />;
  }

  if (!activeProjectId) {
    return (
      <section className="space-y-4 border border-border bg-surface p-5">
        <h1 className="type-section-title text-foreground">
          No active project selected
        </h1>
        <p className="type-supporting">
          Select a project from the workspace switcher to edit scenarios.
        </p>
        <div>
          <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
            Back to Endpoints
          </Link>
        </div>
      </section>
    );
  }

  if (!isEndpointIdValid) {
    return (
      <section className="space-y-4 border border-border bg-surface p-5">
        <h1 className="type-section-title text-foreground">
          Invalid endpoint ID
        </h1>
        <p className="type-supporting">
          The requested endpoint identifier is malformed. Return to the endpoint
          registry to select a valid endpoint.
        </p>
        <div>
          <Link href="/endpoints" className={SECONDARY_LINK_CLASS}>
            Back to Endpoints
          </Link>
        </div>
      </section>
    );
  }

  if (!isRouteIdValid) {
    return (
      <section className="space-y-4 border border-border bg-surface p-5">
        <h1 className="type-section-title text-foreground">Invalid route ID</h1>
        <p className="type-supporting">
          The requested route identifier is malformed. Return to the endpoint
          detail page to select a valid route.
        </p>
        <div>
          <Link href={endpointHref} className={SECONDARY_LINK_CLASS}>
            Back to Endpoint
          </Link>
        </div>
      </section>
    );
  }

  if (!isScenarioIdValid) {
    return (
      <section className="space-y-4 border border-border bg-surface p-5">
        <h1 className="type-section-title text-foreground">
          Invalid scenario ID
        </h1>
        <p className="type-supporting">
          The requested scenario identifier is malformed. Return to the route
          detail page to select a valid scenario.
        </p>
        <div>
          <Link href={routeHref} className={SECONDARY_LINK_CLASS}>
            Back to Route
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div role="status" className="border border-border bg-surface p-5 space-y-3">
      <span className="sr-only">Opening scenario editor...</span>
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
