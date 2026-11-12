import { desc, eq } from "drizzle-orm";
import { Router } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { projects } from "../db/schema.js";
import { createProjectSchema } from "./projects.schema.js";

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

      res.status(201).json(project);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
