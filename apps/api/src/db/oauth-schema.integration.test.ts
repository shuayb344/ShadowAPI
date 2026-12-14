import crypto from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseConnection, type DatabaseConnection } from "./client.js";
import { getTestDatabaseUrl } from "./config.js";
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
} from "./schema.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

const EXPECTED_OAUTH_TABLES = [
  "jwks",
  "oauth_access_token",
  "oauth_client",
  "oauth_client_assertion",
  "oauth_client_resource",
  "oauth_consent",
  "oauth_refresh_token",
  "oauth_resource",
] as const;

describeWithDatabase("OAuth auth-schema integration (PostgreSQL)", () => {
  let connection: DatabaseConnection;
  const createdUserIds: string[] = [];
  const createdClientIds: string[] = [];
  const createdResourceIds: string[] = [];
  const createdAssertionIds: string[] = [];

  function uniqueId(prefix: string): string {
    return `${prefix}_${crypto.randomUUID()}`;
  }

  beforeAll(() => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);
  });

  afterAll(async () => {
    if (!connection) {
      return;
    }

    try {
      if (createdAssertionIds.length > 0) {
        await connection.db
          .delete(oauthClientAssertion)
          .where(inArray(oauthClientAssertion.id, createdAssertionIds));
      }
      if (createdClientIds.length > 0) {
        await connection.db
          .delete(oauthClient)
          .where(inArray(oauthClient.clientId, createdClientIds));
      }
      if (createdResourceIds.length > 0) {
        await connection.db
          .delete(oauthResource)
          .where(inArray(oauthResource.identifier, createdResourceIds));
      }
      if (createdUserIds.length > 0) {
        await connection.db
          .delete(user)
          .where(inArray(user.id, createdUserIds));
      }
    } finally {
      await connection.close();
    }
  });

  it("contains all 8 OAuth/JWT tables in the auth schema with expected PK types", async () => {
    const tablesResult = await connection.pool.query<{ table_name: string }>(
      `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'auth'
        AND table_name = ANY($1::text[])
      ORDER BY table_name
      `,
      [EXPECTED_OAUTH_TABLES],
    );

    expect(tablesResult.rows.map((r) => r.table_name)).toEqual([
      ...EXPECTED_OAUTH_TABLES,
    ]);

    const pkResult = await connection.pool.query<{
      table_name: string;
      column_name: string;
      data_type: string;
    }>(
      `
      SELECT tc.table_name, kcu.column_name, c.data_type
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
      JOIN information_schema.columns c
        ON c.table_schema = tc.table_schema
       AND c.table_name = tc.table_name
       AND c.column_name = kcu.column_name
      WHERE tc.table_schema = 'auth'
        AND tc.constraint_type = 'PRIMARY KEY'
        AND tc.table_name = ANY($1::text[])
      ORDER BY tc.table_name
      `,
      [EXPECTED_OAUTH_TABLES],
    );

    const pkMap = new Map(
      pkResult.rows.map((r) => [r.table_name, `${r.column_name}:${r.data_type}`]),
    );

    expect(pkMap.get("jwks")).toBe("id:uuid");
    expect(pkMap.get("oauth_client")).toBe("id:uuid");
    expect(pkMap.get("oauth_resource")).toBe("id:uuid");
    expect(pkMap.get("oauth_client_resource")).toBe("id:uuid");
    expect(pkMap.get("oauth_refresh_token")).toBe("id:uuid");
    expect(pkMap.get("oauth_access_token")).toBe("id:uuid");
    expect(pkMap.get("oauth_consent")).toBe("id:uuid");
    expect(pkMap.get("oauth_client_assertion")).toBe("id:text");
  });

  it("enforces non-UUID text PK on oauth_client_assertion", async () => {
    const digestId = `sha256:${crypto.randomBytes(16).toString("hex")}`;
    createdAssertionIds.push(digestId);

    const [inserted] = await connection.db
      .insert(oauthClientAssertion)
      .values({
        id: digestId,
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning();

    expect(inserted.id).toBe(digestId);
  });

  it("enforces all 12 foreign-key deletion policies in pg_constraint", async () => {
    const fkResult = await connection.pool.query<{
      source_table: string;
      source_column: string;
      target_table: string;
      confdeltype: string;
    }>(
      `
      SELECT
        src.relname AS source_table,
        src_att.attname AS source_column,
        tgt.relname AS target_table,
        c.confdeltype::text AS confdeltype
      FROM pg_constraint c
      JOIN pg_class src ON src.oid = c.conrelid
      JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
      JOIN pg_attribute src_att
        ON src_att.attrelid = c.conrelid
       AND src_att.attnum = c.conkey[1]
      JOIN pg_class tgt ON tgt.oid = c.confrelid
      WHERE c.contype = 'f'
        AND src_ns.nspname = 'auth'
        AND src.relname = ANY($1::text[])
      ORDER BY src.relname, src_att.attname
      `,
      [EXPECTED_OAUTH_TABLES],
    );

    const actualFks = new Map(
      fkResult.rows.map((r) => [
        `${r.source_table}.${r.source_column}->${r.target_table}`,
        r.confdeltype,
      ]),
    );

    // 'c' = CASCADE, 'n' = SET NULL
    expect(actualFks.get("oauth_client.user_id->user")).toBe("n");
    expect(actualFks.get("oauth_client_resource.client_id->oauth_client")).toBe("c");
    expect(actualFks.get("oauth_client_resource.resource_id->oauth_resource")).toBe("c");
    expect(actualFks.get("oauth_refresh_token.client_id->oauth_client")).toBe("c");
    expect(actualFks.get("oauth_refresh_token.user_id->user")).toBe("c");
    expect(actualFks.get("oauth_refresh_token.session_id->session")).toBe("n");
    expect(actualFks.get("oauth_access_token.client_id->oauth_client")).toBe("c");
    expect(actualFks.get("oauth_access_token.user_id->user")).toBe("c");
    expect(actualFks.get("oauth_access_token.session_id->session")).toBe("n");
    expect(actualFks.get("oauth_access_token.refresh_id->oauth_refresh_token")).toBe("c");
    expect(actualFks.get("oauth_consent.client_id->oauth_client")).toBe("c");
    expect(actualFks.get("oauth_consent.user_id->user")).toBe("c");
    expect(actualFks.size).toBe(12);
  });

  it("enforces partial unique indexes on oauth_consent (null and non-null referenceId, including concurrent inserts)", async () => {
    const email = `${uniqueId("consent")}@example.com`;
    const clientId = uniqueId("client");

    const [createdUser] = await connection.db
      .insert(user)
      .values({ name: "Consent User", email })
      .returning();
    createdUserIds.push(createdUser.id);

    await connection.db.insert(oauthClient).values({
      clientId,
      redirectUris: ["https://client.example.com/callback"],
    });
    createdClientIds.push(clientId);

    // Concurrent inserts with referenceId = NULL: exactly 1 succeeds, 1 fails with 23505
    const concurrentResults = await Promise.allSettled([
      connection.db.insert(oauthConsent).values({
        clientId,
        userId: createdUser.id,
        referenceId: null,
        scopes: ["projects:read"],
      }),
      connection.db.insert(oauthConsent).values({
        clientId,
        userId: createdUser.id,
        referenceId: null,
        scopes: ["projects:read"],
      }),
    ]);

    const fulfilledCount = concurrentResults.filter(
      (r) => r.status === "fulfilled",
    ).length;
    const rejectedResults = concurrentResults.filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(fulfilledCount).toBe(1);
    expect(rejectedResults).toHaveLength(1);

    // Distinct non-null referenceIds for the same (userId, clientId) are permitted
    await connection.db.insert(oauthConsent).values({
      clientId,
      userId: createdUser.id,
      referenceId: "org-a",
      scopes: ["projects:read"],
    });
    await connection.db.insert(oauthConsent).values({
      clientId,
      userId: createdUser.id,
      referenceId: "org-b",
      scopes: ["projects:read"],
    });

    // Duplicate (userId, clientId, referenceId) with same non-null referenceId is rejected
    await expect(
      connection.db.insert(oauthConsent).values({
        clientId,
        userId: createdUser.id,
        referenceId: "org-a",
        scopes: ["endpoints:read"],
      }),
    ).rejects.toThrow();
  });

  it("cascades user deletion to tokens/consents while setting oauth_client.user_id to NULL", async () => {
    const [owner] = await connection.db
      .insert(user)
      .values({
        name: "Owner User",
        email: `${uniqueId("owner")}@example.com`,
      })
      .returning();
    createdUserIds.push(owner.id);

    const clientId = uniqueId("owned-client");
    await connection.db.insert(oauthClient).values({
      clientId,
      userId: owner.id,
      redirectUris: ["https://client.example.com/callback"],
    });
    createdClientIds.push(clientId);

    const [createdSession] = await connection.db
      .insert(session)
      .values({
        userId: owner.id,
        token: uniqueId("sess"),
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();

    const [refreshRow] = await connection.db
      .insert(oauthRefreshToken)
      .values({
        token: uniqueId("rt"),
        clientId,
        userId: owner.id,
        sessionId: createdSession.id,
        scopes: ["projects:read"],
      })
      .returning();

    await connection.db.insert(oauthAccessToken).values({
      token: uniqueId("at"),
      clientId,
      userId: owner.id,
      sessionId: createdSession.id,
      refreshId: refreshRow.id,
      scopes: ["projects:read"],
    });

    await connection.db.insert(oauthConsent).values({
      clientId,
      userId: owner.id,
      scopes: ["projects:read"],
    });

    // Delete user
    await connection.db.delete(user).where(eq(user.id, owner.id));

    // OAuth client survives with userId = NULL
    const [survivingClient] = await connection.db
      .select()
      .from(oauthClient)
      .where(eq(oauthClient.clientId, clientId));
    expect(survivingClient).toBeDefined();
    expect(survivingClient.userId).toBeNull();

    // User-owned tokens and consents cascaded
    expect(
      await connection.db
        .select()
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.clientId, clientId)),
    ).toHaveLength(0);
    expect(
      await connection.db
        .select()
        .from(oauthAccessToken)
        .where(eq(oauthAccessToken.clientId, clientId)),
    ).toHaveLength(0);
    expect(
      await connection.db
        .select()
        .from(oauthConsent)
        .where(eq(oauthConsent.clientId, clientId)),
    ).toHaveLength(0);
  });

  it("sets token session_id to NULL on session deletion and cascades refresh token deletion to access tokens", async () => {
    const [testUser] = await connection.db
      .insert(user)
      .values({
        name: "Session User",
        email: `${uniqueId("sess-user")}@example.com`,
      })
      .returning();
    createdUserIds.push(testUser.id);

    const clientId = uniqueId("sess-client");
    await connection.db.insert(oauthClient).values({
      clientId,
      redirectUris: ["https://client.example.com/callback"],
    });
    createdClientIds.push(clientId);

    const [createdSession] = await connection.db
      .insert(session)
      .values({
        userId: testUser.id,
        token: uniqueId("sess"),
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();

    const [refreshRow] = await connection.db
      .insert(oauthRefreshToken)
      .values({
        token: uniqueId("rt"),
        clientId,
        userId: testUser.id,
        sessionId: createdSession.id,
        scopes: ["projects:read"],
      })
      .returning();

    const [accessRow] = await connection.db
      .insert(oauthAccessToken)
      .values({
        token: uniqueId("at"),
        clientId,
        userId: testUser.id,
        sessionId: createdSession.id,
        refreshId: refreshRow.id,
        scopes: ["projects:read"],
      })
      .returning();

    // Delete session -> sessionId becomes NULL on both tokens
    await connection.db.delete(session).where(eq(session.id, createdSession.id));

    const [rtAfterSessionDelete] = await connection.db
      .select()
      .from(oauthRefreshToken)
      .where(eq(oauthRefreshToken.id, refreshRow.id));
    expect(rtAfterSessionDelete).toBeDefined();
    expect(rtAfterSessionDelete.sessionId).toBeNull();

    const [atAfterSessionDelete] = await connection.db
      .select()
      .from(oauthAccessToken)
      .where(eq(oauthAccessToken.id, accessRow.id));
    expect(atAfterSessionDelete).toBeDefined();
    expect(atAfterSessionDelete.sessionId).toBeNull();

    // Delete refresh token -> linked access token cascades
    await connection.db
      .delete(oauthRefreshToken)
      .where(eq(oauthRefreshToken.id, refreshRow.id));

    expect(
      await connection.db
        .select()
        .from(oauthAccessToken)
        .where(eq(oauthAccessToken.id, accessRow.id)),
    ).toHaveLength(0);
  });

  it("cleans up tokens, consents, and client_resource records when an oauth_client is deleted", async () => {
    const [testUser] = await connection.db
      .insert(user)
      .values({
        name: "Client Delete User",
        email: `${uniqueId("cdel")}@example.com`,
      })
      .returning();
    createdUserIds.push(testUser.id);

    const clientId = uniqueId("del-client");
    const resourceId = `https://example.com/${uniqueId("res")}`;

    await connection.db.insert(oauthClient).values({
      clientId,
      redirectUris: ["https://client.example.com/callback"],
    });
    createdClientIds.push(clientId);

    await connection.db.insert(oauthResource).values({
      identifier: resourceId,
      name: "Test Resource",
    });
    createdResourceIds.push(resourceId);

    await connection.db.insert(oauthClientResource).values({
      clientId,
      resourceId,
    });

    await connection.db.insert(oauthRefreshToken).values({
      token: uniqueId("rt"),
      clientId,
      userId: testUser.id,
      scopes: ["projects:read"],
    });

    await connection.db.insert(oauthAccessToken).values({
      token: uniqueId("at"),
      clientId,
      userId: testUser.id,
      scopes: ["projects:read"],
    });

    await connection.db.insert(oauthConsent).values({
      clientId,
      userId: testUser.id,
      scopes: ["projects:read"],
    });

    await connection.db
      .delete(oauthClient)
      .where(eq(oauthClient.clientId, clientId));

    expect(
      await connection.db
        .select()
        .from(oauthClientResource)
        .where(
          and(
            eq(oauthClientResource.clientId, clientId),
            eq(oauthClientResource.resourceId, resourceId),
          ),
        ),
    ).toHaveLength(0);
    expect(
      await connection.db
        .select()
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.clientId, clientId)),
    ).toHaveLength(0);
    expect(
      await connection.db
        .select()
        .from(oauthAccessToken)
        .where(eq(oauthAccessToken.clientId, clientId)),
    ).toHaveLength(0);
    expect(
      await connection.db
        .select()
        .from(oauthConsent)
        .where(eq(oauthConsent.clientId, clientId)),
    ).toHaveLength(0);
  });
});
