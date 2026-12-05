"use client";

import { Button } from "../ui/Button";
import { Select } from "../ui/Select";
import { useProjectContext } from "./ProjectProvider";

export function ProjectSwitcher() {
  const {
    projects,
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

  if (projects.length === 0) {
    return (
      <Select
        aria-label="Active project"
        disabled
        value=""
        placeholder="No projects available"
      />
    );
  }

  return (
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
  );
}
