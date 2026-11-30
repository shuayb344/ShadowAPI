import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { apiKeys, endpoints, projects } from "../db/schema.js";
import {
  apiKeyParamsSchema,
  apiKeySingleParamsSchema,
  createApiKeySchema,
} from "./api-keys.schema.js";
import {
  createKeyPrefix,
  generateRawApiKey,
  hashApiKey,
} from "./api-keys.utils.js";

export interface ApiKeysRouterOptions {
  db: Database;
  auth: Auth;
}

/**
 * Creates the Express router for endpoint API key management under
 * `/api/projects/:projectId/endpoints/:endpointId/api-keys`.
 */
export function createApiKeysRouter({ db, auth }: ApiKeysRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(requireAuth(auth));

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = apiKeyParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const { projectId, endpointId } = paramsResult.data;

      const [parentEndpoint] = await db
        .select({ id: endpoints.id })
        .from(endpoints)
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      if (!parentEndpoint) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      const keys = await db
        .select({
          id: apiKeys.id,
          endpointId: apiKeys.endpointId,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          expiresAt: apiKeys.expiresAt,
          revokedAt: apiKeys.revokedAt,
          createdAt: apiKeys.createdAt,
        })
        .from(apiKeys)
        .where(eq(apiKeys.endpointId, endpointId))
        .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));

      res.status(200).json({ apiKeys: keys });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const paramsResult = apiKeyParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = createApiKeySchema.safeParse(req.body);
      if (!bodyResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: bodyResult.error.issues[0]?.message ?? "Validation failed",
          details: bodyResult.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const { projectId, endpointId } = paramsResult.data;
      const rawKey = generateRawApiKey();
      const keyHash = hashApiKey(rawKey);
      const keyPrefix = createKeyPrefix(rawKey);

      const result = await db.transaction(async (tx) => {
        const [parentEndpoint] = await tx
          .select({ id: endpoints.id })
          .from(endpoints)
          .innerJoin(projects, eq(endpoints.projectId, projects.id))
          .where(
            and(
              eq(endpoints.id, endpointId),
              eq(endpoints.projectId, projectId),
              eq(projects.ownerId, userId),
            ),
          )
          .for("key share");

        if (!parentEndpoint) {
          return { notFound: true as const, apiKey: null };
        }

        const [insertedKey] = await tx
          .insert(apiKeys)
          .values({
            endpointId,
            name: bodyResult.data.name,
            keyHash,
            keyPrefix,
            expiresAt: bodyResult.data.expiresAt,
          })
          .returning({
            id: apiKeys.id,
            endpointId: apiKeys.endpointId,
            name: apiKeys.name,
            keyPrefix: apiKeys.keyPrefix,
            expiresAt: apiKeys.expiresAt,
            revokedAt: apiKeys.revokedAt,
            createdAt: apiKeys.createdAt,
          });

        return {
          notFound: false as const,
          apiKey: {
            ...insertedKey,
            key: rawKey,
          },
        };
      });

      if (result.notFound) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(201).json({ apiKey: result.apiKey });
    } catch (error) {
      next(error);
    }
  });

  router.post("/:apiKeyId/revoke", async (req, res, next) => {
    try {
      const paramsResult = apiKeySingleParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const { projectId, endpointId, apiKeyId } = paramsResult.data;

      const endpointOwnerSubquery = db
        .select({ id: endpoints.id })
        .from(endpoints)
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      const [updatedKey] = await db
        .update(apiKeys)
        .set({
          revokedAt: sql`COALESCE(${apiKeys.revokedAt}, NOW())`,
        })
        .where(
          and(
            eq(apiKeys.id, apiKeyId),
            eq(apiKeys.endpointId, endpointId),
            inArray(apiKeys.endpointId, endpointOwnerSubquery),
          ),
        )
        .returning({
          id: apiKeys.id,
          endpointId: apiKeys.endpointId,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          expiresAt: apiKeys.expiresAt,
          revokedAt: apiKeys.revokedAt,
          createdAt: apiKeys.createdAt,
        });

      if (!updatedKey) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(200).json({ apiKey: updatedKey });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:apiKeyId", async (req, res, next) => {
    try {
      const paramsResult = apiKeySingleParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const { projectId, endpointId, apiKeyId } = paramsResult.data;

      const endpointOwnerSubquery = db
        .select({ id: endpoints.id })
        .from(endpoints)
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      const [deletedKey] = await db
        .delete(apiKeys)
        .where(
          and(
            eq(apiKeys.id, apiKeyId),
            eq(apiKeys.endpointId, endpointId),
            inArray(apiKeys.endpointId, endpointOwnerSubquery),
          ),
        )
        .returning({ id: apiKeys.id });

      if (!deletedKey) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
