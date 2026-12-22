"use client";

import { Button } from "../ui/Button";

export interface EmptyProjectsStateProps {
  onCreateProject: () => void;
}

export function EmptyProjectsState({
  onCreateProject,
}: EmptyProjectsStateProps) {
  return (
    <section
      aria-labelledby="empty-projects-heading"
      className="mx-auto flex max-w-xl flex-col items-center border border-border bg-surface px-6 py-12 text-center"
    >
      <p className="type-technical-label">Projects</p>
      <h2
        id="empty-projects-heading"
        className="type-section-title mt-2 text-foreground"
      >
        Create your first project
      </h2>
      <p className="type-supporting mt-2 max-w-md">
        You do not have any projects yet. Create a project workspace to manage
        mock endpoints, routes, failure scenarios, and request history.
      </p>
      <div className="mt-6">
        <Button variant="primary" size="lg" onClick={onCreateProject}>
          Create Project
        </Button>
      </div>
    </section>
  );
}
