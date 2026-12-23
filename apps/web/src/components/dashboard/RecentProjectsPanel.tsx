import type { Project } from "../../lib/api";

export const MAX_RECENT_PROJECTS = 5;

export interface RecentProjectsPanelProps {
  projects: Project[];
  activeProjectId: string | null;
  activeEndpointCount: number | null;
  onSelectProject: (projectId: string) => void;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");

const UTC_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function parseTimestamp(isoDate: string): number | null {
  const timestamp = Date.parse(isoDate);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function getLatestProjectTimestamp(project: Project): number | null {
  const updated = parseTimestamp(project.updatedAt);
  const created = parseTimestamp(project.createdAt);
  if (updated !== null && created !== null) {
    return Math.max(updated, created);
  }
  return updated ?? created;
}

export function formatUpdatedDateUtc(project: Project): string {
  const updatedMs = parseTimestamp(project.updatedAt);
  const targetIso =
    updatedMs !== null ? project.updatedAt : project.createdAt;
  const parsed = new Date(targetIso);
  if (Number.isNaN(parsed.getTime())) {
    return "Date unavailable";
  }
  return `${UTC_DATE_FORMATTER.format(parsed)} UTC`;
}

export function selectRecentProjects(
  projects: Project[],
  activeProjectId: string | null,
  maxItems: number = MAX_RECENT_PROJECTS,
): Project[] {
  const sorted = [...projects].sort((a, b) => {
    const timeA = getLatestProjectTimestamp(a);
    const timeB = getLatestProjectTimestamp(b);

    if (timeA !== null && timeB !== null) {
      if (timeB !== timeA) {
        return timeB - timeA;
      }
    } else if (timeA !== timeB) {
      return timeB !== null ? 1 : -1;
    }

    if (b.id !== a.id) {
      return b.id > a.id ? 1 : -1;
    }
    return 0;
  });

  if (sorted.length <= maxItems) {
    return sorted;
  }

  const top = sorted.slice(0, maxItems);
  if (
    !activeProjectId ||
    top.some((project) => project.id === activeProjectId)
  ) {
    return top;
  }

  const activeProject = sorted.find(
    (project) => project.id === activeProjectId,
  );
  if (!activeProject) {
    return top;
  }

  return [...sorted.slice(0, maxItems - 1), activeProject];
}

/**
 * Renders Recent Projects on the dashboard overview, showing up to five
 * projects sorted by latest timestamp while keeping the active project
 * visible and allowing accessible project switching via ProjectProvider.
 */
export function RecentProjectsPanel({
  projects,
  activeProjectId,
  activeEndpointCount,
  onSelectProject,
}: RecentProjectsPanelProps) {
  const recentProjects = selectRecentProjects(
    projects,
    activeProjectId,
    MAX_RECENT_PROJECTS,
  );

  return (
    <section
      aria-labelledby="recent-projects-heading"
      className="flex h-full min-w-0 flex-col border border-border bg-surface p-5 xl:col-span-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2
          id="recent-projects-heading"
          className="type-section-title text-foreground"
        >
          Recent Projects
        </h2>

        <span className="type-technical-label text-muted-foreground">
          {NUMBER_FORMATTER.format(projects.length)} total
        </span>
      </div>

      <ul className="mt-4 divide-y divide-border border-y border-border">
        {recentProjects.map((project) => {
          const isActive = project.id === activeProjectId;
          const updatedLabel = `Updated ${formatUpdatedDateUtc(project)}`;
          const endpointCountLabel =
            isActive && activeEndpointCount !== null
              ? `${NUMBER_FORMATTER.format(activeEndpointCount)} ${
                  activeEndpointCount === 1 ? "endpoint" : "endpoints"
                }`
              : null;

          return (
            <li key={project.id}>
              <button
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  if (!isActive) {
                    onSelectProject(project.id);
                  }
                }}
                className={
                  isActive
                    ? "flex w-full items-start justify-between gap-3 border-l-2 border-primary bg-surface-elevated px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
                    : "group flex w-full cursor-pointer items-start justify-between gap-3 border-l-2 border-transparent px-3.5 py-3 text-left transition-colors hover:bg-surface-hover-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
                }
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 ${
                        isActive ? "bg-primary" : "bg-border-strong"
                      }`}
                    />
                    <span
                      className={`truncate text-sm text-foreground ${
                        isActive ? "font-semibold" : "font-medium"
                      }`}
                    >
                      {project.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-4 text-[13px] leading-[1.375rem] text-muted-foreground">
                    <span>{updatedLabel}</span>
                    {endpointCountLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="type-code text-foreground">
                          {endpointCountLabel}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <span
                  className={`shrink-0 pt-0.5 text-xs tracking-wider ${
                    isActive
                      ? "font-semibold text-accent"
                      : "font-medium text-muted-foreground transition-colors group-hover:text-accent"
                  }`}
                >
                  {isActive ? "ACTIVE" : "SWITCH"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
