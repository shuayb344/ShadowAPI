import { z } from "zod";

import { normalizeRoutePath, RoutePathError } from "./routes.utils.js";

export const ROUTE_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export type RouteMethod = (typeof ROUTE_METHODS)[number];

/**
 * Route parameter validation schema for route endpoints expecting `:projectId` and `:endpointId`.
 */
export const routeParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
});

export type RouteParams = z.infer<typeof routeParamsSchema>;

/**
 * Route parameter validation schema for route endpoints expecting `:projectId`, `:endpointId`, and `:routeId`.
 */
export const singleRouteParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
  routeId: z.string().uuid({ message: "Invalid route ID format" }),
});

export type SingleRouteParams = z.infer<typeof singleRouteParamsSchema>;

/**
 * Request body schema for route creation via
 * POST /api/projects/:projectId/endpoints/:endpointId/routes.
 *
 * Rules:
 * - `method`: required, one of the 7 supported HTTP methods.
 * - `path`: required string, normalized via `normalizeRoutePath()`.
 * - Strictly rejects unknown, optional, or server-managed fields (e.g. `isEnabled`, `id`).
 */
export const createRouteSchema = z.strictObject({
  method: z.enum(ROUTE_METHODS, {
    error: `Method must be one of: ${ROUTE_METHODS.join(", ")}`,
  }),
  path: z.string({ error: "Route path is required" }).transform((val, ctx) => {
    try {
      return normalizeRoutePath(val);
    } catch (err) {
      if (err instanceof RoutePathError) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err.message,
        });
        return z.NEVER;
      }
      throw err;
    }
  }),
});

export type CreateRouteInput = z.infer<typeof createRouteSchema>;

/**
 * Request body schema for route updating via
 * PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId.
 *
 * Rules:
 * - `method`: optional, one of the 7 supported HTTP methods.
 * - `path`: optional string, normalized via `normalizeRoutePath()`.
 * - `isEnabled`: optional boolean.
 * - At least one field (`method`, `path`, or `isEnabled`) must be provided.
 * - Strictly rejects unknown, server-managed, or extraneous fields (e.g. `id`, `endpointId`, `createdAt`, `updatedAt`).
 */
export const updateRouteSchema = z
  .strictObject({
    method: z
      .enum(ROUTE_METHODS, {
        error: `Method must be one of: ${ROUTE_METHODS.join(", ")}`,
      })
      .optional(),
    path: z
      .string({ error: "Route path must be a string" })
      .transform((val, ctx) => {
        try {
          return normalizeRoutePath(val);
        } catch (err) {
          if (err instanceof RoutePathError) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: err.message,
            });
            return z.NEVER;
          }
          throw err;
        }
      })
      .optional(),
    isEnabled: z.boolean({ error: "isEnabled must be a boolean" }).optional(),
  })
  .refine(
    (data) =>
      data.method !== undefined ||
      data.path !== undefined ||
      data.isEnabled !== undefined,
    {
      message: "At least one field (method, path, or isEnabled) must be provided",
    },
  );

export type UpdateRouteInput = z.infer<typeof updateRouteSchema>;
