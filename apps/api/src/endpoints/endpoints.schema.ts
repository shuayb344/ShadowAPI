import { z } from "zod";

/**
 * Route parameter validation schema for endpoints expecting `:projectId`.
 *
 * Rules:
 * - `projectId`: required string, valid UUID format.
 * - Strict object rejects any extraneous parameters.
 */
export const endpointProjectParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
});

export type EndpointProjectParams = z.infer<typeof endpointProjectParamsSchema>;

/**
 * Route parameter validation schema for endpoints expecting `:projectId` and `:endpointId`.
 *
 * Rules:
 * - `projectId`: required string, valid UUID format.
 * - `endpointId`: required string, valid UUID format.
 * - Strict object rejects any extraneous parameters.
 */
export const endpointParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
});

export type EndpointParams = z.infer<typeof endpointParamsSchema>;

/**
 * Request validation schema for creating a new endpoint via POST /api/projects/:projectId/endpoints.
 *
 * Rules:
 * - `name`: required string, trimmed, 3 to 50 characters.
 * - Empty or whitespace-only strings are rejected (min length 3 after trim).
 * - Non-string values are rejected.
 * - Strict object rejects any additional properties (e.g. server-managed fields like id,
 *   projectId, publicId, isEnabled, createdAt, updatedAt, ownerId).
 */
export const createEndpointSchema = z.strictObject({
  name: z
    .string({ error: "Endpoint name is required" })
    .trim()
    .min(3, "Endpoint name must be at least 3 characters")
    .max(50, "Endpoint name must be at most 50 characters"),
});

export type CreateEndpointInput = z.infer<typeof createEndpointSchema>;
