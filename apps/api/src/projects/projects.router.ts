import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type RequestHandler } from "express";

import type { Auth } from "../auth/auth.js";
import { createMethodScopeGuard, requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { projects, user } from "../db/schema.js";
import {
  capReachedMessage,
  DEFAULT_RESOURCE_LIMITS,
  isAtCap,
  type ResourceLimits,
} from "../limits/resource-limits.js";
import {
  buildPagination,
  paginationQuerySchema,
} from "../pagination/pagination.js";
import { getProjectUsage } from "../quota/quota.service.js";
import {
  createProjectSchema,
  projectParamsSchema,
  updateProjectSchema,
} from "./projects.schema.js";

export interface ProjectsRouterOptions {
  db: Database;
  auth: Auth;
  /** Optional shared authentication middleware configured by createApp(). */
  authMiddleware?: RequestHandler;
  /** Optional authenticated per-user rate limiter, mounted after auth. */
  rateLimit?: RequestHandler;
  /** Creation caps; defaults to the approved production values. */
  limits?: ResourceLimits;
}

/**
 * Creates the Express router for project management endpoints under `/api/projects`.
 *
 * All routes are protected by `requireAuth`, enforcing session validation and
 * deriving the owner ID exclusively from the authenticated user's session.
 */
export function createProjectsRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
  limits = DEFAULT_RESOURCE_LIMITS,
}: ProjectsRouterOptions): Router {
  const router = Router();

  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(
    createMethodScopeGuard({
      read: "projects:read",
      write: "projects:write",
    }),
  );

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.get("/", async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const queryResult = paginationQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: queryResult.error.issues[0]?.message ?? "Validation failed",
          details: queryResult.error.issues,
        });
        return;
      }

      const { limit, offset } = queryResult.data;
      const ownerFilter = eq(projects.ownerId, userId);

      // Parent-scoped count: never load the collection to compute metadata.
      const [countResult] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(projects)
        .where(ownerFilter);
      const total = countResult?.count ?? 0;

      const userProjects = await db
        .select()
        .from(projects)
        .where(ownerFilter)
        .orderBy(desc(projects.createdAt), desc(projects.id))
        .limit(limit)
        .offset(offset);

      res.status(200).json({
        projects: userProjects,
        pagination: buildPagination(limit, offset, total, userProjects.length),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:projectId/usage", async (req, res, next) => {
    try {
      const paramsResult = projectParamsSchema.safeParse(req.params);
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

      const usage = await getProjectUsage(db, { projectId });

      res.status(200).json(usage);
    } catch (error) {
      next(error);
    }
  });

  router.get("/:projectId", async (req, res, next) => {
    try {
      const paramsResult = projectParamsSchema.safeParse(req.params);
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
        .select()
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

      res.status(200).json({ project });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:projectId", async (req, res, next) => {
    try {
      const paramsResult = projectParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = updateProjectSchema.safeParse(req.body);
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

      const [updatedProject] = await db
        .update(projects)
        .set({
          name: bodyResult.data.name,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.ownerId, userId),
          ),
        )
        .returning();

      if (!updatedProject) {
        res.status(404).json({
          error: "Not Found",
          message: "Project not found",
        });
        return;
      }

      res.status(200).json({ project: updatedProject });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:projectId", async (req, res, next) => {
    try {
      const paramsResult = projectParamsSchema.safeParse(req.params);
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

      const [deletedProject] = await db
        .delete(projects)
        .where(
          and(
            eq(projects.id, projectId),
            eq(projects.ownerId, userId),
          ),
        )
        .returning();

      if (!deletedProject) {
        res.status(404).json({
          error: "Not Found",
          message: "Project not found",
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
      const result = createProjectSchema.safeParse(req.body);

      if (!result.success) {
        res.status(400).json({
          error: "Bad Request",
          message: result.error.issues[0]?.message ?? "Validation failed",
          details: result.error.issues,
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

      // The user row is the authoritative parent for "projects per user". Lock it
      // so concurrent creates serialize and the cap cannot be overshot.
      const creation = await db.transaction(async (tx) => {
        const [owner] = await tx
          .select({ id: user.id })
          .from(user)
          .where(eq(user.id, userId))
          .for("update");

        if (!owner) {
          return { kind: "owner_missing" as const, project: null };
        }

        const [countResult] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(projects)
          .where(eq(projects.ownerId, userId));

        if (isAtCap(countResult?.count ?? 0, limits.maxProjectsPerUser)) {
          return { kind: "cap_reached" as const, project: null };
        }

        const [project] = await tx
          .insert(projects)
          .values({
            name: result.data.name,
            ownerId: userId,
          })
          .returning();

        return { kind: "created" as const, project };
      });

      if (creation.kind === "owner_missing") {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      if (creation.kind === "cap_reached") {
        res.status(409).json({
          error: "Conflict",
          message: capReachedMessage(
            "project",
            limits.maxProjectsPerUser,
            "user",
          ),
        });
        return;
      }

      res.status(201).json({ project: creation.project });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
