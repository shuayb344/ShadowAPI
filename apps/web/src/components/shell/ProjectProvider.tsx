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

import {
  api,
  isApiError,
  type CreateProjectInput,
  type Project,
  type UpdateProjectInput,
} from "../../lib/api";

export const ACTIVE_PROJECT_STORAGE_KEY = "shadowapi.activeProjectId";

export interface ProjectContextValue {
  projects: Project[];
  activeProject: Project | null;
  activeProjectId: string | null;
  setActiveProjectId: (projectId: string | null) => void;
  isLoading: boolean;
  error: string | null;
  refreshProjects: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<Project>;
  renameProject: (
    projectId: string,
    input: UpdateProjectInput,
  ) => Promise<Project>;
  deleteProject: (projectId: string) => Promise<void>;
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

function sortProjectsByBackendOrder(list: Project[]): Project[] {
  return [...list].sort((a, b) => {
    const timeA = Date.parse(a.createdAt);
    const timeB = Date.parse(b.createdAt);
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeB !== timeA) {
      return timeB - timeA;
    }
    if (b.createdAt !== a.createdAt) {
      return b.createdAt > a.createdAt ? 1 : -1;
    }
    if (b.id !== a.id) {
      return b.id > a.id ? 1 : -1;
    }
    return 0;
  });
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const projectsRef = useRef<Project[]>([]);
  const activeProjectIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  const setProjectsSynced = useCallback((nextProjects: Project[]) => {
    projectsRef.current = nextProjects;
    setProjects(nextProjects);
  }, []);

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

  const invalidateInFlightLoads = useCallback(() => {
    requestGenerationRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
  }, []);

  const loadProjects = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const generation = ++requestGenerationRef.current;

    setIsLoading(true);
    setError(null);

    try {
      const loadedProjects = await api.projects.list({
        signal: controller.signal,
      });

      if (
        controller.signal.aborted ||
        requestGenerationRef.current !== generation
      ) {
        return;
      }

      setProjectsSynced(loadedProjects);
      const preferredId =
        activeProjectIdRef.current ?? readStoredProjectId();
      const resolvedId = resolveActiveProjectId(loadedProjects, preferredId);
      applyResolvedProjectId(resolvedId);
    } catch (err) {
      if (
        controller.signal.aborted ||
        requestGenerationRef.current !== generation ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return;
      }

      const message = isApiError(err)
        ? err.message
        : "Failed to load projects.";
      setError(message);
    } finally {
      if (
        abortControllerRef.current === controller &&
        requestGenerationRef.current === generation
      ) {
        abortControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [applyResolvedProjectId, setProjectsSynced]);

  const createProject = useCallback(
    async (input: CreateProjectInput): Promise<Project> => {
      invalidateInFlightLoads();
      const created = await api.projects.create({ name: input.name.trim() });
      invalidateInFlightLoads();

      const nextProjects = sortProjectsByBackendOrder([
        created,
        ...projectsRef.current.filter((project) => project.id !== created.id),
      ]);
      setProjectsSynced(nextProjects);
      applyResolvedProjectId(created.id);
      return created;
    },
    [applyResolvedProjectId, invalidateInFlightLoads, setProjectsSynced],
  );

  const renameProject = useCallback(
    async (projectId: string, input: UpdateProjectInput): Promise<Project> => {
      invalidateInFlightLoads();
      const updated = await api.projects.update(projectId, {
        name: input.name.trim(),
      });
      invalidateInFlightLoads();

      const nextProjects = projectsRef.current.map((project) =>
        project.id === projectId ? updated : project,
      );
      setProjectsSynced(nextProjects);
      return updated;
    },
    [invalidateInFlightLoads, setProjectsSynced],
  );

  const deleteProject = useCallback(
    async (projectId: string): Promise<void> => {
      invalidateInFlightLoads();
      await api.projects.delete(projectId);
      invalidateInFlightLoads();

      const nextProjects = projectsRef.current.filter(
        (project) => project.id !== projectId,
      );
      setProjectsSynced(nextProjects);

      if (activeProjectIdRef.current === projectId) {
        const nextActiveId = resolveActiveProjectId(nextProjects, null);
        applyResolvedProjectId(nextActiveId);
      }
    },
    [applyResolvedProjectId, invalidateInFlightLoads, setProjectsSynced],
  );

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
      createProject,
      renameProject,
      deleteProject,
    }),
    [
      projects,
      activeProject,
      activeProjectId,
      setActiveProjectId,
      isLoading,
      error,
      loadProjects,
      createProject,
      renameProject,
      deleteProject,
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
