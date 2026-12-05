"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api, isApiError, type Project } from "../../lib/api";

export const ACTIVE_PROJECT_STORAGE_KEY = "shadowapi.activeProjectId";

export interface ProjectContextValue {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: string | null;
  setActiveProjectId: (projectId: string | null) => void;
  isLoading: boolean;
  error: string | null;
  refreshProjects: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

function readStoredProjectId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const value = window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

function writeStoredProjectId(projectId: string | null): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    if (projectId === null) {
      window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, projectId);
    }
  } catch {
    // Ignore storage access failures (e.g. private browsing or quota limits).
  }
}

function resolveActiveProjectId(
  projects: Project[],
  preferredId: string | null,
): string | null {
  if (projects.length === 0) {
    return null;
  }

  if (preferredId && projects.some((project) => project.id === preferredId)) {
    return preferredId;
  }

  return projects[0].id;
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const activeProjectIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const applyResolvedProjectId = useCallback((nextId: string | null) => {
    activeProjectIdRef.current = nextId;
    setActiveProjectIdState(nextId);
    writeStoredProjectId(nextId);
  }, []);

  const setActiveProjectId = useCallback(
    (projectId: string | null) => {
      applyResolvedProjectId(projectId);
    },
    [applyResolvedProjectId],
  );

  const loadProjects = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const loadedProjects = await api.projects.list({
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        return;
      }

      setProjects(loadedProjects);
      const preferredId =
        activeProjectIdRef.current ?? readStoredProjectId();
      const resolvedId = resolveActiveProjectId(loadedProjects, preferredId);
      applyResolvedProjectId(resolvedId);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }

      const message = isApiError(err)
        ? err.message
        : "Failed to load projects.";
      setError(message);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [applyResolvedProjectId]);

  useEffect(() => {
    void loadProjects();

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [loadProjects]);

  const activeProject = useMemo(
    () =>
      projects.find((project) => project.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const value = useMemo<ProjectContextValue>(
    () => ({
      projects,
      activeProject,
      activeProjectId,
      setActiveProjectId,
      isLoading,
      error,
      refreshProjects: loadProjects,
    }),
    [
      projects,
      activeProject,
      activeProjectId,
      setActiveProjectId,
      isLoading,
      error,
      loadProjects,
    ],
  );

  return (
    <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
  );
}

export function useProjectContext(): ProjectContextValue {
  const context = useContext(ProjectContext);
  if (!context) {
    throw new Error("useProjectContext must be used within a ProjectProvider");
  }
  return context;
}
