import { and, desc, eq } from "drizzle-orm";
import { Router } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { projects } from "../db/schema.js";
import { getProjectUsage } from "../quota/quota.service.js";
import {
  createProjectSchema,
  projectParamsSchema,
  updateProjectSchema,
} from "./projects.schema.js";

export interface ProjectsRouterOptions {
  db: Database;
  auth: Auth;
}

/**
 * Creates the Express router for project management endpoints under `/api/projects`.
 *
 * All routes are protected by `requireAuth`, enforcing session validation and
 * deriving the owner ID exclusively from the authenticated user's session.
 */
export function createProjectsRouter({ db, auth }: ProjectsRouterOptions): Router {
  const router = Router();

  router.use(requireAuth(auth));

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

      const userProjects = await db
        .select()
        .from(projects)
        .where(eq(projects.ownerId, userId))
        .orderBy(desc(projects.createdAt), desc(projects.id));

      res.status(200).json({ projects: userProjects });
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

      const [project] = await db
        .insert(projects)
        .values({
          name: result.data.name,
          ownerId: userId,
        })
        .returning();

      res.status(201).json({ project });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
