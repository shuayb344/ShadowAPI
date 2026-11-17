import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  endpoints,
  projects,
  requestHistory,
  routes,
  scenarios,
  user,
} from "../db/schema.js";
import {
  recordMockRequestHistory,
  waitForHistoryRecord,
} from "./history.service.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase("History Service Integration Tests", () => {
  let connection: DatabaseConnection;
  let testUserId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    testUserId = crypto.randomUUID();
    await connection.db.insert(user).values({
      id: testUserId,
      name: "History Test User",
      email: `history-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    if (connection) {
      if (testUserId) {
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
      await connection.close();
    }
  });

  async function createTestProjectAndEndpoint() {
    const projectId = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectId,
      name: `hist-proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: testUserId,
    });

    const endpointId = crypto.randomUUID();
    const publicId = `ep_hist_${crypto.randomBytes(12).toString("base64url")}`;
    await connection.db.insert(endpoints).values({
      id: endpointId,
      projectId,
      name: "History Endpoint",
      publicId,
      isEnabled: true,
    });

    return { projectId, endpointId, publicId };
  }

  it("persists a complete request history record with metadata only", async () => {
    const { projectId, endpointId } = await createTestProjectAndEndpoint();

    const record = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      httpMethod: "get",
      path: "/users?secret_token=super-secret",
      statusCode: 200,
      durationMs: 42,
      delayMs: 15,
      matched: true,
      failureType: null,
      scenarioName: "Default Success",
    });

    expect(record.id).toBeDefined();
    expect(record.projectId).toBe(projectId);
    expect(record.endpointId).toBe(endpointId);
    expect(record.httpMethod).toBe("GET");
    expect(record.path).toBe("/users"); // Query string stripped!
    expect(record.statusCode).toBe(200);
    expect(record.durationMs).toBe(42);
    expect(record.delayMs).toBe(15);
    expect(record.matched).toBe(true);
    expect(record.failureType).toBeNull();
    expect(record.scenarioName).toBe("Default Success");
    expect(record.createdAt).toBeInstanceOf(Date);

    // Verify row in database
    const [row] = await connection.db
      .select()
      .from(requestHistory)
      .where(eq(requestHistory.id, record.id));

    expect(row).toBeDefined();
    expect(row.path).toBe("/users");
    expect(row.statusCode).toBe(200);
  });

  it("persists failure simulation metadata (http_error, timeout, connection_reset)", async () => {
    const { projectId, endpointId } = await createTestProjectAndEndpoint();

    // 1. http_error
    const recError = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      httpMethod: "POST",
      path: "/items",
      statusCode: 503,
      durationMs: 25,
      matched: true,
      failureType: "http_error",
    });
    expect(recError.statusCode).toBe(503);
    expect(recError.failureType).toBe("http_error");

    // 2. timeout
    const recTimeout = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      httpMethod: "GET",
      path: "/slow",
      statusCode: 504,
      durationMs: 5005,
      matched: true,
      failureType: "timeout",
    });
    expect(recTimeout.statusCode).toBe(504);
    expect(recTimeout.failureType).toBe("timeout");

    // 3. connection_reset: statusCode must be null
    const recReset = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      httpMethod: "GET",
      path: "/broken",
      statusCode: null,
      durationMs: 2,
      matched: true,
      failureType: "connection_reset",
    });
    expect(recReset.statusCode).toBeNull();
    expect(recReset.failureType).toBe("connection_reset");
  });

  it("preserves history record with ON DELETE SET NULL when route and scenario are deleted", async () => {
    const { projectId, endpointId } = await createTestProjectAndEndpoint();

    const [route] = await connection.db
      .insert(routes)
      .values({
        endpointId,
        method: "GET",
        path: "/ephemeral",
      })
      .returning();

    const [scenario] = await connection.db
      .insert(scenarios)
      .values({
        routeId: route.id,
        name: "Temporary Scenario",
        statusCode: 200,
        isDefault: true,
      })
      .returning();

    const record = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      routeId: route.id,
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      httpMethod: "GET",
      path: "/ephemeral",
      statusCode: 200,
      durationMs: 10,
      matched: true,
    });

    // Delete the scenario and route
    await connection.db.delete(scenarios).where(eq(scenarios.id, scenario.id));
    await connection.db.delete(routes).where(eq(routes.id, route.id));

    // Verify row still exists in request_history with routeId and scenarioId set to NULL
    const [row] = await connection.db
      .select()
      .from(requestHistory)
      .where(eq(requestHistory.id, record.id));

    expect(row).toBeDefined();
    expect(row.routeId).toBeNull();
    expect(row.scenarioId).toBeNull();
    expect(row.scenarioName).toBe("Temporary Scenario"); // Scenario name preserved!
  });

  it("cascades deletion of history records when endpoint is deleted", async () => {
    const { projectId, endpointId } = await createTestProjectAndEndpoint();

    const record = await recordMockRequestHistory(connection.db, {
      projectId,
      endpointId,
      httpMethod: "GET",
      path: "/delete-endpoint-test",
      statusCode: 200,
      durationMs: 10,
      matched: true,
    });

    // Delete endpoint
    await connection.db.delete(endpoints).where(eq(endpoints.id, endpointId));

    // History record should be cascade deleted
    const rows = await connection.db
      .select()
      .from(requestHistory)
      .where(eq(requestHistory.id, record.id));

    expect(rows).toHaveLength(0);
  });

  it("waitForHistoryRecord successfully synchronizes and returns record", async () => {
    const { projectId, endpointId } = await createTestProjectAndEndpoint();

    // Asynchronously insert after a short delay to simulate background write
    setTimeout(async () => {
      await recordMockRequestHistory(connection.db, {
        projectId,
        endpointId,
        httpMethod: "GET",
        path: "/async-sync-test",
        statusCode: 200,
        durationMs: 15,
        matched: true,
      });
    }, 50);

    const record = await waitForHistoryRecord(connection.db, {
      projectId,
      endpointId,
      timeoutMs: 1000,
    });

    expect(record).toBeDefined();
    expect(record.path).toBe("/async-sync-test");
    expect(record.statusCode).toBe(200);
  });
});
