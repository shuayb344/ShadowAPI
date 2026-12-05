"use client";

import type { Project } from "../../lib/api";
import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { useProjectContext } from "./ProjectProvider";

export interface ProjectSwitcherProps {
  onCreateProject?: () => void;
  onRenameProject?: (project: Project) => void;
  onDeleteProject?: (project: Project) => void;
}

export function ProjectSwitcher({
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectSwitcherProps) {
  const {
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    isLoading,
    error,
    refreshProjects,
  } = useProjectContext();

  if (isLoading && projects.length === 0) {
    return (
      <div role="status" aria-label="Loading projects">
        <Select
          aria-label="Active project"
          disabled
          defaultValue=""
          placeholder="Loading projects..."
        />
      </div>
    );
  }

  if (error && projects.length === 0) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void refreshProjects()}
          className="w-full"
        >
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {projects.length === 0 ? (
        <Select
          aria-label="Active project"
          disabled
          value=""
          placeholder="No projects available"
        />
      ) : (
        <Select
          aria-label="Active project"
          value={activeProjectId ?? ""}
          onChange={(event) => {
            const nextId = event.target.value;
            setActiveProjectId(nextId || null);
          }}
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
      )}

      {onCreateProject && (
        <Button
          variant="primary"
          size="sm"
          className="w-full"
          onClick={onCreateProject}
        >
          New Project
        </Button>
      )}

      {activeProject && (onRenameProject || onDeleteProject) && (
        <div className="grid grid-cols-2 gap-2">
          {onRenameProject && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRenameProject(activeProject)}
            >
              Rename
            </Button>
          )}
          {onDeleteProject && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => onDeleteProject(activeProject)}
            >
              Delete
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
