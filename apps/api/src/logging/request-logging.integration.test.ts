import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createAuth } from "../auth/auth.js";
import { getAuthConfig } from "../auth/config.js";
import type { Database } from "../db/client.js";
import * as schema from "../db/schema.js";
import { createLogger } from "./logger.js";

const FIXED_TIME = new Date("2026-03-04T05:06:07.008Z");

interface Capture {
  stdout: Record<string, unknown>[];
  stderr: Record<string, unknown>[];
}

function createCapture(): { capture: Capture; logger: ReturnType<typeof createLogger> } {
  const capture: Capture = { stdout: [], stderr: [] };
  const logger = createLogger({
    level: "debug",
    now: () => FIXED_TIME,
    writeStdout: (line) => capture.stdout.push(JSON.parse(line) as Record<string, unknown>),
    writeStderr: (line) => capture.stderr.push(JSON.parse(line) as Record<string, unknown>),
  });

  return { capture, logger };
}

function fakeEnv(): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "development",
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  };
}

function makeDatabase(): Database {
  return drizzle.mock({ schema }) as unknown as Database;
}

/**
 * A database whose first query rejects, so the `/mock` router forwards the
 * failure to the application error handler.
 */
function makeFailingDatabase(error: unknown): Database {
  return {
    select: () => ({
      from: () => ({
        where: () => Promise.reject(error),
      }),
    }),
  } as unknown as Database;
}

/** A database that finds no endpoint, so `/mock` answers 404 quickly. */
function makeEmptyLookupDatabase(): Database {
  const emptyPromise = Promise.resolve([]);
  const queryBuilder = { from: () => ({ where: () => emptyPromise }) };

  return { select: () => queryBuilder } as unknown as Database;
}

function createTestApp(options: {
  db?: Database;
  logger: ReturnType<typeof createLogger>;
  mockRateLimit?: { windowMs: number; maxRequests: number };
}) {
  const auth = createAuth(makeDatabase(), getAuthConfig(fakeEnv()));

  return createApp({
    auth,
    ...(options.db === undefined ? {} : { db: options.db }),
    logger: options.logger,
    ...(options.mockRateLimit === undefined
      ? {}
      : { mockRateLimit: options.mockRateLimit }),
  });
}

function connectionRefusedError(): Error {
  return Object.assign(
    new Error("connect ECONNREFUSED 10.1.2.3:5432 password=secret"),
    {
      code: "ECONNREFUSED",
      errno: -111,
      syscall: "connect",
      address: "10.1.2.3",
      port: 5432,
    },
  );
}

function recordsFor(capture: Capture, event: string): Record<string, unknown>[] {
  return [...capture.stdout, ...capture.stderr].filter(
    (record) => record.event === event,
  );
}

describe("request identifier exposure", () => {
  it("adds X-Request-Id to success and error responses", async () => {
    const { logger } = createCapture();
    const app = createTestApp({
      db: makeFailingDatabase(connectionRefusedError()),
      logger,
    });

    const health = await request(app).get("/health");
    const ready = await request(app).get("/ready");
    const notFound = await request(app).get("/api/unknown-route");
    const database = await request(app).get("/mock/ep_database_error");

    for (const response of [health, ready, notFound, database]) {
      expect(response.headers["x-request-id"]).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    }

    expect(health.status).toBe(200);
    expect(ready.status).toBe(503);
    expect(notFound.status).toBe(404);
    expect(database.status).toBe(503);
  });

  it("reuses a valid incoming identifier in responses and records", async () => {
    const { capture, logger } = createCapture();
    const app = createTestApp({ db: makeEmptyLookupDatabase(), logger });

    const response = await request(app)
      .get("/api/unknown-route")
      .set("X-Request-Id", "correlation-id-1");

    expect(response.headers["x-request-id"]).toBe("correlation-id-1");

    const completed = recordsFor(capture, "request_completed");
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      requestId: "correlation-id-1",
      method: "GET",
      path: "/api/unknown-route",
      statusCode: 404,
    });
  });

  it("replaces an invalid incoming identifier", async () => {
    const { logger } = createCapture();
    const app = createTestApp({ db: makeEmptyLookupDatabase(), logger });

    const response = await request(app)
      .get("/api/unknown-route")
      .set("X-Request-Id", "not valid!");

    expect(response.headers["x-request-id"]).not.toBe("not valid!");
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("keeps the header on a 413 payload-too-large response", async () => {
    const { logger } = createCapture();
    const app = createTestApp({ db: makeEmptyLookupDatabase(), logger });

    const response = await request(app)
      .post("/api/projects")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ data: "a".repeat(1_100_000) }));

    expect(response.status).toBe(413);
    expect(response.headers["x-request-id"]).toBeDefined();
    expect(response.body).toEqual({
      error: "Payload Too Large",
      message: "Request payload exceeds size limit",
    });
  });

  it("keeps the header on a 429 rate-limit response", async () => {
    const { logger } = createCapture();
    const app = createTestApp({
      db: makeEmptyLookupDatabase(),
      logger,
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    const first = await request(app).get("/mock/ep_limited");
    const second = await request(app).get("/mock/ep_limited");

    expect(first.status).toBe(404);
    expect(second.status).toBe(429);
    expect(second.headers["x-request-id"]).toBeDefined();
    expect(second.body).toEqual({
      error: "Too Many Requests",
      message: "Too many mock requests, please try again later",
    });
  });
});

describe("request completion records", () => {
  it("writes one record per request and no record for /health", async () => {
    const { capture, logger } = createCapture();
    const app = createTestApp({ db: makeEmptyLookupDatabase(), logger });

    await request(app).get("/health");
    await request(app).get("/ready");
    await request(app).get("/api/unknown-route?token=secret-value");

    const completed = recordsFor(capture, "request_completed");

    expect(completed).toHaveLength(2);
    expect(completed.map((record) => record.path)).toEqual([
      "/ready",
      "/api/unknown-route",
    ]);
    expect(completed.map((record) => record.statusCode)).toEqual([503, 404]);

    for (const record of completed) {
      expect(record).toHaveProperty("durationMs");
      expect(record).toHaveProperty("requestId");
      expect(record).not.toHaveProperty("headers");
      expect(record).not.toHaveProperty("body");
      expect(record).not.toHaveProperty("ip");
    }

    expect(JSON.stringify(capture)).not.toContain("secret-value");
  });
});

describe("error records", () => {
  it("logs request_failed with the ID, error name, message, and stack, but never returns them", async () => {
    const { capture, logger } = createCapture();
    const app = createTestApp({
      db: makeFailingDatabase(new Error("cannot read properties of undefined")),
      logger,
    });

    const response = await request(app)
      .get("/mock/ep_failure")
      .set("X-Request-Id", "failed-request-id");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: "Internal Server Error",
      message: "An unexpected error occurred",
    });
    expect(response.text).not.toContain("cannot read properties");
    expect(response.text).not.toContain("at ");

    const failed = recordsFor(capture, "request_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      level: "error",
      event: "request_failed",
      requestId: "failed-request-id",
      errorName: "Error",
      message: "cannot read properties of undefined",
    });
    expect(failed[0]?.stack).toBeTypeOf("string");
    expect(failed[0]?.stack).toContain("Error");
  });

  it("redacts credentials in the logged error message and stack", async () => {
    const { capture, logger } = createCapture();
    const app = createTestApp({
      db: makeFailingDatabase(
        new Error(
          "upload failed for postgresql://shadowapi:hunter2@db.internal:5432/prod with Bearer abc123token and sh_live_abcdef123456",
        ),
      ),
      logger,
    });

    const response = await request(app).get("/mock/ep_secret_failure");

    expect(response.status).toBe(500);

    const serialized = JSON.stringify(capture.stderr);
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("db.internal");
    expect(serialized).not.toContain("abc123token");
    expect(serialized).not.toContain("abcdef123456");
    expect(serialized).toContain("[REDACTED]");
  });

  it("keeps the database-unavailable 503 and logs the code only", async () => {
    const { capture, logger } = createCapture();
    const app = createTestApp({
      db: makeFailingDatabase(connectionRefusedError()),
      logger,
    });

    const response = await request(app).get("/mock/ep_database_error");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: "Service Unavailable",
      message: "Database temporarily unavailable",
    });

    const unavailable = recordsFor(capture, "database_unavailable");
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0]).toMatchObject({
      level: "error",
      event: "database_unavailable",
      databaseError: "code ECONNREFUSED",
    });
    expect(recordsFor(capture, "request_failed")).toHaveLength(0);

    const serialized = JSON.stringify(capture.stderr);
    expect(serialized).not.toContain("connect ECONNREFUSED");
    expect(serialized).not.toContain("10.1.2.3");
    expect(serialized).not.toContain(":5432");
    expect(serialized).not.toContain("password");
  });
});
