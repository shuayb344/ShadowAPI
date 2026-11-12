import { z } from "zod";

/**
 * Request validation schema for creating a new project via POST /api/projects.
 *
 * Rules:
 * - `name`: required string, trimmed, 1 to 100 characters.
 * - Empty or whitespace-only strings are rejected.
 * - Non-string values are rejected.
 * - Strict object rejects any additional properties (including `ownerId`).
 */
export const createProjectSchema = z.strictObject({
  name: z
    .string({ error: "Project name is required" })
    .trim()
    .min(1, "Project name cannot be empty")
    .max(100, "Project name must be at most 100 characters"),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

/**
 * Route parameter validation schema for endpoints expecting `:projectId`.
 *
 * Rules:
 * - `projectId`: required string, valid UUID format.
 * - Strict object rejects any extraneous parameters.
 */
export const projectParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
});

export type ProjectParams = z.infer<typeof projectParamsSchema>;

/**
 * Request validation schema for updating an existing project via PATCH /api/projects/:projectId.
 *
 * Rules:
 * - `name`: required string, trimmed, 1 to 100 characters.
 * - Empty or whitespace-only strings are rejected.
 * - Non-string values are rejected.
 * - Strict object rejects any additional properties (including `ownerId`).
 */
export const updateProjectSchema = z.strictObject({
  name: z
    .string({ error: "Project name is required" })
    .trim()
    .min(1, "Project name cannot be empty")
    .max(100, "Project name must be at most 100 characters"),
});

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
