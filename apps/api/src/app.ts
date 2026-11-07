import express, { type Express } from "express";
import { toNodeHandler } from "better-auth/node";

import type { Auth } from "./auth/auth.js";

export interface AppOptions {
  auth: Auth;
}

/**
 * Creates the Express application with all routes registered.
 *
 * Better Auth is mounted on `/api/auth/*splat` ahead of any body-parsing
 * middleware, preserving the incoming request stream. The application is
 * exported as a factory accepting its dependencies so tests can exercise HTTP
 * handling without binding a port or creating live database connections.
 */
export function createApp(options: AppOptions): Express {
  const app = express();

  // Better Auth handler must be mounted before any body-parsing middleware
  // so the raw request stream is not consumed beforehand.
  app.all("/api/auth/*splat", toNodeHandler(options.auth));

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "shadowapi-api" });
  });

  return app;
}
