import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "./client.js";
import { getTestDatabaseUrl } from "./config.js";

const describeWithDatabase = process.env.TEST_DATABASE_URL
  ? describe
  : describe.skip;

describeWithDatabase("PostgreSQL connection", () => {
  let connection: DatabaseConnection;

  beforeAll(() => {
    // Validates the URL, the _test suffix, and the host allowlist before any
    // connection is opened.
    connection = createDatabaseConnection(getTestDatabaseUrl());
  });

  afterAll(async () => {
    await connection?.close();
  });

  it("executes SELECT 1 through Drizzle", async () => {
    const result = await connection.db.execute(sql`select 1 as value`);

    expect(result.rows).toEqual([{ value: 1 }]);
  });
});
