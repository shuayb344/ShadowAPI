import {
  encodePathSegment,
  requestAllPages,
  requestJson,
  requestVoid,
} from "./client";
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

export function listProjects(options?: RequestOptions): Promise<Project[]> {
  // The API paginates; load all pages so the UI never truncates the collection.
  return requestAllPages<Project>("/api/projects", "projects", options);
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
