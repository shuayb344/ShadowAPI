"use client";

import { useProjectContext } from "../../../components/shell/ProjectProvider";
import { useSession } from "../../../lib/auth-client";

export default function DashboardPage() {
  const { data: session } = useSession();
  const { activeProject, isLoading: isProjectsLoading } = useProjectContext();

  const user = session?.user;

  return (
    <div className="space-y-6">
      <section className="border border-border bg-surface p-6 clip-angular">
        <p className="font-mono text-xs uppercase tracking-wider text-primary">
          Overview
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-foreground">
          Dashboard
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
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
        </p>
      </section>

      <section className="border border-border bg-surface p-6 clip-angular">
        <h2 className="font-display text-lg font-semibold text-foreground">
          Account & Workspace Overview
        </h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="border border-border bg-surface-elevated p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Email
            </dt>
            <dd className="mt-1 text-sm font-medium text-foreground">
              {user?.email ?? "—"}
            </dd>
          </div>
          <div className="border border-border bg-surface-elevated p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              User ID
            </dt>
            <dd className="mt-1 font-mono text-xs text-muted-foreground">
              {user?.id ?? "—"}
            </dd>
          </div>
          <div className="border border-border bg-surface-elevated p-4">
            <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Active Project
            </dt>
            <dd className="mt-1 text-sm font-medium text-foreground">
              {isProjectsLoading
                ? "Loading..."
                : (activeProject?.name ?? "No projects yet")}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
