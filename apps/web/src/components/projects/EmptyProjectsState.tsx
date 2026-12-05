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
      className="clip-angular-lg mx-auto flex max-w-xl flex-col items-center border border-border bg-surface px-6 py-12 text-center"
    >
      <p className="font-mono text-xs uppercase tracking-wider text-primary">
        Projects
      </p>
      <h2
        id="empty-projects-heading"
        className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground"
      >
        Create your first project
      </h2>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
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
