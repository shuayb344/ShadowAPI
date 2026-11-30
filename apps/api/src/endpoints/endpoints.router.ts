import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Router } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { endpoints, projects } from "../db/schema.js";
import {
  createEndpointSchema,
  endpointParamsSchema,
  endpointProjectParamsSchema,
  updateEndpointSchema,
} from "./endpoints.schema.js";

export const ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT = "endpoints_public_id_unique";
export const PG_UNIQUE_VIOLATION_CODE = "23505";
export const MAX_CREATION_ATTEMPTS = 3;

interface DatabaseConstraintError {
  code?: string;
  constraint?: string;
  cause?: {
    code?: string;
    constraint?: string;
  };
}

/**
 * Checks whether an error is a PostgreSQL 23505 unique constraint violation
 * specifically on endpoints.public_id.
 */
export function isEndpointPublicIdCollision(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const err = error as DatabaseConstraintError;
  const code = err.cause?.code ?? err.code;
  const constraint = err.cause?.constraint ?? err.constraint;

  return (
    code === PG_UNIQUE_VIOLATION_CODE &&
    constraint === ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT
  );
}

/**
 * Default production public ID generator for endpoints.
 * Produces 'ep_' followed by 16 cryptographically random bytes encoded as Base64URL.
 */
export function defaultGenerateEndpointPublicId(): string {
  return `ep_${crypto.randomBytes(16).toString("base64url")}`;
}

export interface EndpointsRouterOptions {
  db: Database;
  auth: Auth;
  generatePublicId?: () => string;
}

/**
 * Creates the Express router for endpoint management under `/api/projects/:projectId/endpoints`.
 *
 * All routes are protected by `requireAuth`, enforcing session validation and
 * deriving the owner ID exclusively from the authenticated user's session.
 */
export function createEndpointsRouter({
  db,
  auth,
  generatePublicId = defaultGenerateEndpointPublicId,
}: EndpointsRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(requireAuth(auth));

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = endpointProjectParamsSchema.safeParse(req.params);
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

      const { projectId } = paramsResult.data;

      const [project] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      if (!project) {
        res.status(404).json({
          error: "Not Found",
          message: "Project not found",
        });
        return;
      }

      const projectEndpoints = await db
        .select({
          id: endpoints.id,
          projectId: endpoints.projectId,
          name: endpoints.name,
          publicId: endpoints.publicId,
          isEnabled: endpoints.isEnabled,
          createdAt: endpoints.createdAt,
          updatedAt: endpoints.updatedAt,
        })
        .from(endpoints)
        .where(eq(endpoints.projectId, projectId))
        .orderBy(desc(endpoints.createdAt), desc(endpoints.id));

      res.status(200).json({ endpoints: projectEndpoints });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:endpointId", async (req, res, next) => {
    try {
      const paramsResult = endpointParamsSchema.safeParse(req.params);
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

      const [endpoint] = await db
        .select({
          id: endpoints.id,
          projectId: endpoints.projectId,
          name: endpoints.name,
          publicId: endpoints.publicId,
          isEnabled: endpoints.isEnabled,
          createdAt: endpoints.createdAt,
          updatedAt: endpoints.updatedAt,
        })
        .from(endpoints)
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      if (!endpoint) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(200).json({ endpoint });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:endpointId", async (req, res, next) => {
    try {
      const paramsResult = endpointParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = updateEndpointSchema.safeParse(req.body);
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

      const projectOwnerSubquery = db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      const [updatedEndpoint] = await db
        .update(endpoints)
        .set({
          ...(bodyResult.data.name !== undefined ? { name: bodyResult.data.name } : {}),
          ...(bodyResult.data.isEnabled !== undefined ? { isEnabled: bodyResult.data.isEnabled } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            inArray(endpoints.projectId, projectOwnerSubquery),
          ),
        )
        .returning({
          id: endpoints.id,
          projectId: endpoints.projectId,
          name: endpoints.name,
          publicId: endpoints.publicId,
          isEnabled: endpoints.isEnabled,
          createdAt: endpoints.createdAt,
          updatedAt: endpoints.updatedAt,
        });

      if (!updatedEndpoint) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(200).json({ endpoint: updatedEndpoint });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:endpointId", async (req, res, next) => {
    try {
      const paramsResult = endpointParamsSchema.safeParse(req.params);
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

      const projectOwnerSubquery = db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      const [deletedEndpoint] = await db
        .delete(endpoints)
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            inArray(endpoints.projectId, projectOwnerSubquery),
          ),
        )
        .returning({ id: endpoints.id });

      if (!deletedEndpoint) {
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

  router.post("/", async (req, res, next) => {
    try {
      const paramsResult = endpointProjectParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = createEndpointSchema.safeParse(req.body);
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

      const { projectId } = paramsResult.data;

      let lastError: unknown;
      for (let attempt = 1; attempt <= MAX_CREATION_ATTEMPTS; attempt++) {
        let publicId: string;
        try {
          publicId = generatePublicId();
        } catch (genError) {
          next(genError);
          return;
        }

        try {
          const result = await db.transaction(async (tx) => {
            const [project] = await tx
              .select({ id: projects.id })
              .from(projects)
              .where(
                and(
                  eq(projects.id, projectId),
                  eq(projects.ownerId, userId),
                ),
              )
              .for("key share");

            if (!project) {
              return { notFound: true as const, endpoint: null };
            }

            const [endpoint] = await tx
              .insert(endpoints)
              .values({
                projectId,
                name: bodyResult.data.name,
                publicId,
                isEnabled: true,
              })
              .returning();

            return { notFound: false as const, endpoint };
          });

          if (result.notFound) {
            res.status(404).json({
              error: "Not Found",
              message: "Project not found",
            });
            return;
          }

          res.status(201).json({ endpoint: result.endpoint });
          return;
        } catch (error) {
          lastError = error;
          if (!isEndpointPublicIdCollision(error) || attempt >= MAX_CREATION_ATTEMPTS) {
            next(error);
            return;
          }
        }
      }

      if (lastError) {
        next(lastError);
      }
    } catch (outerError) {
      next(outerError);
    }
  });

  return router;
}
