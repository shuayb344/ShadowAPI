import { z } from "zod";

/**
 * Route parameter validation schema for endpoint-scoped API key operations.
 * Expects `:projectId` and `:endpointId`.
 */
export const apiKeyParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
});

export type ApiKeyParams = z.infer<typeof apiKeyParamsSchema>;

/**
 * Route parameter validation schema for single API key operations (revoke, delete).
 * Expects `:projectId`, `:endpointId`, and `:apiKeyId`.
 */
export const apiKeySingleParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
  apiKeyId: z.string().uuid({ message: "Invalid API key ID format" }),
});

export type ApiKeySingleParams = z.infer<typeof apiKeySingleParamsSchema>;

/**
 * Request validation schema for creating a new API key via POST /api/projects/:projectId/endpoints/:endpointId/api-keys.
 *
 * Rules:
 * - `name`: required string, trimmed, 1 to 100 characters. Empty or whitespace-only is rejected.
 * - `expiresAt`: optional, nullable ISO 8601 string. If provided, must represent a timestamp in the future.
 *   Transforms into a `Date | null` instance.
 * - Strict object rejects any extraneous or server-managed fields (e.g. `id`, `key`, `keyHash`, `keyPrefix`, `createdAt`).
 */
export const createApiKeySchema = z.strictObject({
  name: z
    .string({ error: "API key name is required" })
    .trim()
    .min(1, "API key name cannot be empty")
    .max(100, "API key name cannot exceed 100 characters"),
  expiresAt: z
    .string()
    .datetime({ offset: true, message: "Invalid ISO 8601 date string" })
    .superRefine((val, ctx) => {
      const parsed = new Date(val);
      if (parsed.getTime() <= Date.now()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Expiration date must be in the future",
        });
      }
    })
    .transform((val) => new Date(val))
    .nullable()
    .optional()
    .transform((val) => val ?? null),
});

export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;
