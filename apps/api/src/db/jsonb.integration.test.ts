import crypto from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "./client.js";
import { getTestDatabaseUrl } from "./config.js";
import {
  endpoints,
  projects,
  routes,
  scenarioConditions,
  scenarios,
  user,
} from "./schema.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL JSONB decoding", () => {
  let connection: DatabaseConnection;
  let userId: string;
  let scenarioId: string;

  beforeAll(async () => {
    connection = createDatabaseConnection(getTestDatabaseUrl());

    const [createdUser] = await connection.db
      .insert(user)
      .values({
        id: crypto.randomUUID(),
        name: "JSONB Test User",
        email: `jsonb-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();
    userId = createdUser.id;

    const [project] = await connection.db
      .insert(projects)
      .values({
        ownerId: userId,
        name: "JSONB Test Project",
      })
      .returning();

    const [endpoint] = await connection.db
      .insert(endpoints)
      .values({
        projectId: project.id,
        name: "JSONB Test Endpoint",
        publicId: `ep_jsonb_${crypto.randomBytes(12).toString("base64url")}`,
        isEnabled: true,
      })
      .returning();

    const [route] = await connection.db
      .insert(routes)
      .values({
        endpointId: endpoint.id,
        method: "GET",
        path: "/jsonb-test",
      })
      .returning();

    const [scenario] = await connection.db
      .insert(scenarios)
      .values({
        routeId: route.id,
        name: "jsonb-fixture",
        isDefault: false,
        priority: 10,
        statusCode: 200,
        responseHeaders: { flag: "true", retries: "42", enabled: true },
      })
      .returning();
    scenarioId = scenario.id;
  });

  afterAll(async () => {
    if (connection) {
      if (userId) {
        await connection.db.delete(user).where(eq(user.id, userId));
      }
      await connection.close();
    }
  });

  const scalarCases: Array<{
    label: string;
    value: unknown;
    jsonNull?: boolean;
  }> = [
    { label: 'string "true"', value: "true" },
    { label: 'string "false"', value: "false" },
    { label: 'string "42"', value: "42" },
    { label: 'string "null"', value: "null" },
    { label: "ordinary string", value: "active" },
    { label: "boolean true", value: true },
    { label: "number 42", value: 42 },
    { label: "JSON null", value: null, jsonNull: true },
    { label: "array", value: ["true", true, 42, null] },
    {
      label: "object",
      value: { flag: "true", count: 42, nested: [false, "2"] },
    },
  ];

  it.each(scalarCases)("round-trips $label", async ({ value, jsonNull }) => {
    const [inserted] = await connection.db
      .insert(scenarioConditions)
      .values({
        scenarioId,
        source: "query",
        property: "jsonb_case",
        operator: "equals",
        value: jsonNull ? sql`'null'::jsonb` : value,
      })
      .returning({ id: scenarioConditions.id });

    const [row] = await connection.db
      .select({ value: scenarioConditions.value })
      .from(scenarioConditions)
      .where(eq(scenarioConditions.id, inserted.id));

    expect(row.value).toStrictEqual(value);
  });

  it("round-trips SQL NULL as null", async () => {
    const [inserted] = await connection.db
      .insert(scenarioConditions)
      .values({
        scenarioId,
        source: "header",
        property: "x-sql-null",
        operator: "exists",
        value: null,
      })
      .returning({ id: scenarioConditions.id });

    const [row] = await connection.db
      .select({ value: scenarioConditions.value })
      .from(scenarioConditions)
      .where(eq(scenarioConditions.id, inserted.id));

    expect(row.value).toBeNull();
  });

  it("round-trips responseHeaders with JSON-like string values", async () => {
    const [row] = await connection.db
      .select({ responseHeaders: scenarios.responseHeaders })
      .from(scenarios)
      .where(eq(scenarios.id, scenarioId));

    expect(row.responseHeaders).toStrictEqual({
      flag: "true",
      retries: "42",
      enabled: true,
    });
  });
});
