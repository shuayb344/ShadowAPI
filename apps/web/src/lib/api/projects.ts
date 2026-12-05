import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  CreateProjectInput,
  Project,
  ProjectUsage,
  RequestOptions,
  UpdateProjectInput,
} from "./types";

function projectPath(projectId: string): string {
  return `/api/projects/${encodePathSegment(projectId)}`;
}

export async function listProjects(options?: RequestOptions): Promise<Project[]> {
  const data = await requestJson<{ projects: Project[] }>("/api/projects", options);
  return data.projects;
}

export async function getProject(
  projectId: string,
  options?: RequestOptions,
): Promise<Project> {
  const data = await requestJson<{ project: Project }>(
    projectPath(projectId),
    options,
  );
  return data.project;
}

export async function createProject(
  input: CreateProjectInput,
  options?: RequestOptions,
): Promise<Project> {
  const data = await requestJson<{ project: Project }>("/api/projects", {
    ...options,
    method: "POST",
    body: input,
  });
  return data.project;
}

export async function updateProject(
  projectId: string,
  input: UpdateProjectInput,
  options?: RequestOptions,
): Promise<Project> {
  const data = await requestJson<{ project: Project }>(projectPath(projectId), {
    ...options,
    method: "PATCH",
    body: input,
  });
  return data.project;
}

export function deleteProject(
  projectId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(projectPath(projectId), {
    ...options,
    method: "DELETE",
  });
}

/**
 * Project usage is returned directly by the API without a wrapper envelope.
 */
export function getProjectUsage(
  projectId: string,
  options?: RequestOptions,
): Promise<ProjectUsage> {
  return requestJson<ProjectUsage>(`${projectPath(projectId)}/usage`, options);
}
