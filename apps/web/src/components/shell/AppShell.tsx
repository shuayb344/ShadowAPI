"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import type { Project } from "../../lib/api";
import { useSession } from "../../lib/auth-client";
import { CreateProjectDialog } from "../projects/CreateProjectDialog";
import { DeleteProjectDialog } from "../projects/DeleteProjectDialog";
import { RenameProjectDialog } from "../projects/RenameProjectDialog";
import { MobileNav } from "./MobileNav";
import { ProjectProvider } from "./ProjectProvider";
import {
  SIDEBAR_CONTENT_OFFSET_CLASSES,
  SIDEBAR_STORAGE_KEY,
  Sidebar,
} from "./Sidebar";
import { Topbar } from "./Topbar";

export interface ProjectDialogActions {
  openCreateProject: () => void;
  openRenameProject: (project: Project) => void;
  openDeleteProject: (project: Project) => void;
}

const ProjectDialogsContext = createContext<ProjectDialogActions | null>(null);

export function useProjectDialogs(): ProjectDialogActions {
  const context = useContext(ProjectDialogsContext);
  if (!context) {
    throw new Error("useProjectDialogs must be used within AppShell");
  }
  return context;
}

type ActiveProjectDialog =
  | { type: "create" }
  | { type: "rename"; project: Project }
  | { type: "delete"; project: Project }
  | null;

interface AuthenticatedShellProps {
  user: {
    name?: string | null;
    email: string;
  };
  children: ReactNode;
}

function AuthenticatedShell({ user, children }: AuthenticatedShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isSidebarPreferenceLoaded, setIsSidebarPreferenceLoaded] =
    useState(false);
  const [activeDialog, setActiveDialog] = useState<ActiveProjectDialog>(null);
  const mobileNavId = useId();

  // Restore the saved preference after mount so the first paint is expanded and
  // the server and client markup match.
  useEffect(() => {
    try {
      if (
        window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true"
      ) {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage access failures (e.g. private browsing or quota limits).
    } finally {
      setIsSidebarPreferenceLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!isSidebarPreferenceLoaded) {
      return;
    }

    try {
      window.localStorage.setItem(
        SIDEBAR_STORAGE_KEY,
        String(sidebarCollapsed),
      );
    } catch {
      // Ignore storage access failures (e.g. private browsing or quota limits).
    }
  }, [isSidebarPreferenceLoaded, sidebarCollapsed]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((previous) => !previous);
  }, []);

  const openCreateProject = useCallback(() => {
    setActiveDialog({ type: "create" });
  }, []);

  const openRenameProject = useCallback((project: Project) => {
    setActiveDialog({ type: "rename", project });
  }, []);

  const openDeleteProject = useCallback((project: Project) => {
    setActiveDialog({ type: "delete", project });
  }, []);

  const dialogActions = useMemo<ProjectDialogActions>(
    () => ({
      openCreateProject,
      openRenameProject,
      openDeleteProject,
    }),
    [openCreateProject, openRenameProject, openDeleteProject],
  );

  return (
    <ProjectDialogsContext.Provider value={dialogActions}>
      <div className="min-h-screen bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-background"
        >
          Skip to main content
        </a>

        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapsed={toggleSidebarCollapsed}
          onCreateProject={openCreateProject}
          onRenameProject={openRenameProject}
          onDeleteProject={openDeleteProject}
        />
        <MobileNav
          id={mobileNavId}
          open={mobileNavOpen}
          onOpenChange={setMobileNavOpen}
          onCreateProject={openCreateProject}
          onRenameProject={openRenameProject}
          onDeleteProject={openDeleteProject}
        />
        <Topbar
          user={user}
          sidebarCollapsed={sidebarCollapsed}
          mobileNavOpen={mobileNavOpen}
          mobileNavId={mobileNavId}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <div
          className={`transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
            sidebarCollapsed
              ? SIDEBAR_CONTENT_OFFSET_CLASSES.collapsed
              : SIDEBAR_CONTENT_OFFSET_CLASSES.expanded
          }`}
        >
          <main id="main-content" className="min-h-screen pt-16">
            <div className="mx-auto w-full max-w-[1680px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 2xl:px-10">
              {children}
            </div>
          </main>
        </div>

        <CreateProjectDialog
          open={activeDialog?.type === "create"}
          onOpenChange={(open) => {
            if (!open) {
              setActiveDialog(null);
            }
          }}
        />
        <RenameProjectDialog
          project={activeDialog?.type === "rename" ? activeDialog.project : null}
          open={activeDialog?.type === "rename"}
          onOpenChange={(open) => {
            if (!open) {
              setActiveDialog(null);
            }
          }}
        />
        <DeleteProjectDialog
          project={activeDialog?.type === "delete" ? activeDialog.project : null}
          open={activeDialog?.type === "delete"}
          onOpenChange={(open) => {
            if (!open) {
              setActiveDialog(null);
            }
          }}
        />
      </div>
    </ProjectDialogsContext.Provider>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data: session, isPending, error } = useSession();

  useEffect(() => {
    if (!isPending && !session?.user && !error) {
      router.replace("/sign-in");
    }
  }, [isPending, session, error, router]);

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div role="status" className="text-sm font-medium text-muted-foreground">
          Loading session...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div
          role="alert"
          className="w-full max-w-md border border-error/40 bg-error/10 p-6 text-center text-sm text-error clip-angular"
        >
          Failed to verify session. Please try refreshing or signing in again.
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div role="status" className="text-sm font-medium text-muted-foreground">
          Redirecting to sign in...
        </div>
      </div>
    );
  }

  return (
    <ProjectProvider>
      <AuthenticatedShell user={session.user}>{children}</AuthenticatedShell>
    </ProjectProvider>
  );
}
