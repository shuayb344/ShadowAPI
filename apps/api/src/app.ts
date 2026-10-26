import express, { type Express } from "express";

/**
 * Creates the Express application with all routes registered.
 *
 * The application is exported separately from the server bootstrap so that
 * tests can exercise HTTP handling without binding a port.
 */
export function createApp(): Express {
  const app = express();

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "shadowapi-api" });
  });

  return app;
}

export const app = createApp();

export default app;
