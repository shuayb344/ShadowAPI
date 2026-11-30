import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { getAuthConfig } from "./auth/config.js";
import type { Database } from "./db/client.js";
import * as schema from "./db/schema.js";

function fakeEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "a-test-secret-value",
    ...overrides,
  };
}

function makeDrizzleDatabase(): Database {
  return drizzle.mock({ schema }) as unknown as Database;
}

function createTestApp() {
  const config = getAuthConfig(fakeEnv());
  const db = makeDrizzleDatabase();
  const auth = createAuth(db, config);
  return createApp({ auth });
}

describe("GET /health", () => {
  it("responds with HTTP 200 and a healthy JSON body when auth is configured", async () => {
    const app = createTestApp();
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({ status: "ok", service: "shadowapi-api" });
  });
});

describe("Better Auth endpoints (/api/auth/*)", () => {
  it("reaches Better Auth and returns 200 for the ok health probe", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/auth/ok");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it("returns HTTP 404 for an unknown Better Auth endpoint", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/auth/unknown-endpoint");

    expect(response.status).toBe(404);
  });
});

describe("JSON 404 fallback", () => {
  it("returns HTTP 404 JSON for unknown /api/* routes", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/nonexistent-route");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({
      error: "Not Found",
      message: "Route not found",
    });
  });

  it("returns HTTP 404 JSON for unknown non-GET /api/* requests", async () => {
    const app = createTestApp();
    const response = await request(app).post("/api/unknown/resource").send({ test: true });

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({
      error: "Not Found",
      message: "Route not found",
    });
  });
});
