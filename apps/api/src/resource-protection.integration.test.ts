import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "./db/client.js";
import { getTestDatabaseUrl } from "./db/config.js";
import { user } from "./db/schema.js";
import {
  DEFAULT_RESOURCE_LIMITS,
  type ResourceLimits,
} from "./limits/resource-limits.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

interface TestIdentity {
  cookie: string;
  userId: string;
}

describeWithDatabase("Resource protection", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  const createdUserIds: string[] = [];

  async function signUp(
    app: ReturnType<typeof createApp>,
    prefix: string,
  ): Promise<TestIdentity> {
    const res = await request(app)
      .post("/api/auth/sign-up/email")
      .send({
        email: `${prefix}-${Date.now()}-${randomUUID()}@example.com`,
        password: "Password123!",
        name: prefix,
      });

    expect(res.status).toBe(200);
    createdUserIds.push(res.body.user.id);

    return { cookie: extractCookies(res), userId: res.body.user.id };
  }

  function buildApp(overrides: {
    limits?: Partial<ResourceLimits>;
    managementMax?: number;
  } = {}) {
    return createApp({
      auth,
      db: connection.db,
      authRateLimit: { enabled: false },
      managementRateLimit:
        overrides.managementMax === undefined
          ? { enabled: false }
          : { maxRequests: overrides.managementMax, windowMs: 60_000 },
      resourceLimits: {
        ...DEFAULT_RESOURCE_LIMITS,
        ...overrides.limits,
      },
    });
  }

  async function createProject(
    app: ReturnType<typeof createApp>,
    identity: TestIdentity,
    name = "Project",
  ): Promise<string> {
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", identity.cookie)
      .send({ name });

    expect(res.status).toBe(201);
    return res.body.project.id as string;
  }

  async function createEndpoint(
    app: ReturnType<typeof createApp>,
    identity: TestIdentity,
    projectId: string,
    name = "Endpoint",
  ): Promise<string> {
    const res = await request(app)
      .post(`/api/projects/${projectId}/endpoints`)
      .set("Cookie", identity.cookie)
      .send({ name });

    expect(res.status).toBe(201);
    return res.body.endpoint.id as string;
  }

  beforeAll(() => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);
    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-resource-protection-suite",
      google: null,
    });
  });

  afterAll(async () => {
    if (connection) {
      for (const userId of createdUserIds) {
        await connection.db.delete(user).where(eq(user.id, userId));
      }
      await connection.close();
    }
  });

  describe("pagination", () => {
    it("returns default metadata, honors limit/offset, and reports totals", async () => {
      const app = buildApp();
      const identity = await signUp(app, "pagination");
      const projectId = await createProject(app, identity, "Paged");

      for (const name of ["one", "two", "three"]) {
        await createProject(app, identity, name);
      }

      const first = await request(app)
        .get("/api/projects?limit=2")
        .set("Cookie", identity.cookie);

      expect(first.status).toBe(200);
      expect(first.body.projects).toHaveLength(2);
      expect(first.body.pagination).toEqual({
        limit: 2,
        offset: 0,
        total: 4,
        hasMore: true,
      });

      const second = await request(app)
        .get("/api/projects?limit=2&offset=2")
        .set("Cookie", identity.cookie);

      expect(second.body.projects).toHaveLength(2);
      expect(second.body.pagination).toEqual({
        limit: 2,
        offset: 2,
        total: 4,
        hasMore: false,
      });
      expect(second.body.projects.map((p: { id: string }) => p.id)).not.toContain(
        first.body.projects[0].id,
      );

      const lastPage = await request(app)
        .get("/api/projects?limit=3&offset=3")
        .set("Cookie", identity.cookie);

      expect(lastPage.body.projects).toHaveLength(1);
      expect(lastPage.body.pagination.hasMore).toBe(false);

      const defaults = await request(app)
        .get("/api/projects")
        .set("Cookie", identity.cookie);

      expect(defaults.body.pagination).toEqual({
        limit: 50,
        offset: 0,
        total: 4,
        hasMore: false,
      });

      // Project list is scoped to the owner.
      expect(projectId).toBeDefined();
    });

    it("accepts the maximum offset of 1,000,000 and returns an empty page", async () => {
      const app = buildApp();
      const identity = await signUp(app, "pagination-max-offset");
      await createProject(app, identity, "Paged");

      const res = await request(app)
        .get("/api/projects?offset=1000000")
        .set("Cookie", identity.cookie);

      expect(res.status).toBe(200);
      expect(res.body.projects).toEqual([]);
      expect(res.body.pagination).toEqual({
        limit: 50,
        offset: 1_000_000,
        total: 1,
        hasMore: false,
      });
    });

    it.each([
      "/api/projects?limit=101",
      "/api/projects?limit=0",
      "/api/projects?limit=1.5",
      "/api/projects?offset=-1",
      "/api/projects?offset=0.5",
      "/api/projects?offset=abc",
      "/api/projects?offset=1000001",
      "/api/projects?offset=1000000000000000000000",
      "/api/projects?offset=9223372036854775808",
    ])(
      "rejects invalid pagination query %s",
      async (path) => {
        const app = buildApp();
        const identity = await signUp(app, "pagination-invalid");

        const res = await request(app).get(path).set("Cookie", identity.cookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.details).toBeDefined();
      },
    );

    it("paginates nested collections with parent-scoped totals", async () => {
      const app = buildApp();
      const identity = await signUp(app, "pagination-nested");
      const projectId = await createProject(app, identity);
      const endpointId = await createEndpoint(app, identity, projectId);

      for (const path of ["GET /users", "GET /orders", "GET /items"]) {
        const [method, routePath] = path.split(" ");
        const res = await request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
          .set("Cookie", identity.cookie)
          .send({ method, path: routePath });
        expect(res.status).toBe(201);
      }

      const routesRes = await request(app)
        .get(
          `/api/projects/${projectId}/endpoints/${endpointId}/routes?limit=2&offset=2`,
        )
        .set("Cookie", identity.cookie);

      expect(routesRes.status).toBe(200);
      expect(routesRes.body.routes).toHaveLength(1);
      expect(routesRes.body.pagination).toEqual({
        limit: 2,
        offset: 2,
        total: 3,
        hasMore: false,
      });

      const emptyKeys = await request(app)
        .get(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
        .set("Cookie", identity.cookie);

      expect(emptyKeys.body).toEqual({
        apiKeys: [],
        pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
      });
    });
  });

  describe("creation caps", () => {
    it("rejects a project beyond the per-user cap with HTTP 409", async () => {
      const app = buildApp({ limits: { maxProjectsPerUser: 2 } });
      const identity = await signUp(app, "cap-project");

      await createProject(app, identity, "One");
      await createProject(app, identity, "Two");

      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", identity.cookie)
        .send({ name: "Three" });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: "Conflict",
        message: "Limit reached: at most 2 projects are allowed per user",
      });
    });

    it("rejects endpoints beyond the per-project cap and allows exactly one concurrent create at the boundary", async () => {
      const app = buildApp({ limits: { maxEndpointsPerProject: 3 } });
      const identity = await signUp(app, "cap-endpoint");
      const projectId = await createProject(app, identity);

      await createEndpoint(app, identity, projectId, "One");
      await createEndpoint(app, identity, projectId, "Two");

      const attempts = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          request(app)
            .post(`/api/projects/${projectId}/endpoints`)
            .set("Cookie", identity.cookie)
            .send({ name: `Concurrent ${index}` }),
        ),
      );

      const created = attempts.filter((res) => res.status === 201);
      const rejected = attempts.filter((res) => res.status === 409);

      expect(created).toHaveLength(1);
      expect(rejected).toHaveLength(4);
      expect(rejected[0]?.body).toEqual({
        error: "Conflict",
        message: "Limit reached: at most 3 endpoints are allowed per project",
      });

      const list = await request(app)
        .get(`/api/projects/${projectId}/endpoints`)
        .set("Cookie", identity.cookie);

      expect(list.body.pagination.total).toBe(3);
    });

    it("rejects routes beyond the per-endpoint cap", async () => {
      const app = buildApp({ limits: { maxRoutesPerEndpoint: 2 } });
      const identity = await signUp(app, "cap-route");
      const projectId = await createProject(app, identity);
      const endpointId = await createEndpoint(app, identity, projectId);

      for (const path of ["/one", "/two"]) {
        const created = await request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
          .set("Cookie", identity.cookie)
          .send({ method: "GET", path });
        expect(created.status).toBe(201);
      }

      const res = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
        .set("Cookie", identity.cookie)
        .send({ method: "GET", path: "/three" });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        "Limit reached: at most 2 routes are allowed per endpoint",
      );
    });

    it("rejects API keys beyond the per-endpoint cap", async () => {
      const app = buildApp({ limits: { maxApiKeysPerEndpoint: 2 } });
      const identity = await signUp(app, "cap-key");
      const projectId = await createProject(app, identity);
      const endpointId = await createEndpoint(app, identity, projectId);

      for (const name of ["One", "Two"]) {
        const created = await request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
          .set("Cookie", identity.cookie)
          .send({ name });
        expect(created.status).toBe(201);
      }

      const res = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
        .set("Cookie", identity.cookie)
        .send({ name: "Three" });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        "Limit reached: at most 2 API keys are allowed per endpoint",
      );
    });

    it("rejects CORS rules beyond the per-endpoint cap", async () => {
      const app = buildApp({ limits: { maxCorsRulesPerEndpoint: 2 } });
      const identity = await signUp(app, "cap-cors");
      const projectId = await createProject(app, identity);
      const endpointId = await createEndpoint(app, identity, projectId);

      for (const origin of ["https://a.example.com", "https://b.example.com"]) {
        const created = await request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/cors`)
          .set("Cookie", identity.cookie)
          .send({ origin, allowCredentials: false });
        expect(created.status).toBe(201);
      }

      const res = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/cors`)
        .set("Cookie", identity.cookie)
        .send({ origin: "https://c.example.com", allowCredentials: false });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        "Limit reached: at most 2 CORS rules are allowed per endpoint",
      );
    });

    it("preserves ownership checks ahead of the cap", async () => {
      const app = buildApp({ limits: { maxEndpointsPerProject: 1 } });
      const owner = await signUp(app, "cap-owner");
      const stranger = await signUp(app, "cap-stranger");
      const projectId = await createProject(app, owner);

      const res = await request(app)
        .post(`/api/projects/${projectId}/endpoints`)
        .set("Cookie", stranger.cookie)
        .send({ name: "Nope" });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe("Project not found");
    });
  });

  describe("management rate limiting", () => {
    it("returns 429 with headers after the limit and isolates users", async () => {
      const app = buildApp({ managementMax: 3 });
      const first = await signUp(app, "rate-first");
      const second = await signUp(app, "rate-second");

      for (let index = 0; index < 3; index += 1) {
        const res = await request(app)
          .get("/api/projects")
          .set("Cookie", first.cookie);
        expect(res.status).toBe(200);
        expect(res.headers["ratelimit-remaining"]).toBe(String(2 - index));
      }

      const blocked = await request(app)
        .get("/api/projects")
        .set("Cookie", first.cookie);

      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual({
        error: "Too Many Requests",
        message: "Too many management requests, please try again later",
      });
      expect(blocked.headers["ratelimit-limit"]).toBe("3");
      expect(blocked.headers["ratelimit-remaining"]).toBe("0");
      expect(blocked.headers["retry-after"]).toBe("60");

      // A second authenticated user is unaffected.
      expect(
        (await request(app).get("/api/projects").set("Cookie", second.cookie))
          .status,
      ).toBe(200);

      // Health, auth, and unauthenticated requests are not limited by it.
      expect((await request(app).get("/health")).status).toBe(200);
      expect((await request(app).get("/api/auth/get-session")).status).toBe(200);
      expect((await request(app).get("/api/projects")).status).toBe(401);
    });
  });

  describe("scenario body parsing", () => {
    const scenarioPath = `/api/projects/${randomUUID()}/endpoints/${randomUUID()}/routes/${randomUUID()}/scenarios`;
    const oversized = JSON.stringify({ name: "big", responseBody: "x".repeat(9 * 1024 * 1024) });

    it("rejects an unauthenticated oversized scenario body with 401 before parsing", async () => {
      const app = buildApp();

      const res = await request(app)
        .post(scenarioPath)
        .set("Content-Type", "application/json")
        .send(oversized);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("keeps the existing 413 for an authenticated oversized scenario body", async () => {
      const app = buildApp();
      const identity = await signUp(app, "scenario-body");

      const res = await request(app)
        .post(scenarioPath)
        .set("Cookie", identity.cookie)
        .set("Content-Type", "application/json")
        .send(oversized);

      expect(res.status).toBe(413);
      expect(res.body).toEqual({
        error: "Payload Too Large",
        message: "Request payload exceeds size limit",
      });
    });
  });
});
