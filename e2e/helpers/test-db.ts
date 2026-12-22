import { Client } from "pg";

import { getTestDatabaseUrl } from "../../apps/api/src/db/config.ts";

/**
 * Deletes a single test user by exact email from the validated test database.
 * PostgreSQL ON DELETE CASCADE removes associated auth.session, auth.account,
 * and user-owned public.* records without touching unrelated rows.
 */
export async function deleteTestUserByEmail(email: string): Promise<void> {
  if (!email) {
    return;
  }

  const testDatabaseUrl = getTestDatabaseUrl(process.env);
  const client = new Client({ connectionString: testDatabaseUrl });
  await client.connect();

  try {
    await client.query('DELETE FROM auth."user" WHERE email = $1', [email]);
  } finally {
    await client.end();
  }
}

export interface CascadeCleanupSnapshot {
  users: number;
  projects: number;
  endpoints: number;
}

/**
 * Verifies in the validated test database that an account and its owned
 * project/endpoint records have been removed by account deletion cascade.
 */
export async function getCascadeCleanupSnapshot(params: {
  email: string;
  projectId: string | null;
  endpointId: string | null;
}): Promise<CascadeCleanupSnapshot> {
  const testDatabaseUrl = getTestDatabaseUrl(process.env);
  const client = new Client({ connectionString: testDatabaseUrl });
  await client.connect();

  try {
    const userRes = await client.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM auth."user" WHERE email = $1',
      [params.email],
    );
    const projectRes = params.projectId
      ? await client.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM public.projects WHERE id = $1",
          [params.projectId],
        )
      : { rows: [{ count: "0" }] };
    const endpointRes = params.endpointId
      ? await client.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM public.endpoints WHERE id = $1",
          [params.endpointId],
        )
      : { rows: [{ count: "0" }] };

    return {
      users: Number(userRes.rows[0]?.count ?? 0),
      projects: Number(projectRes.rows[0]?.count ?? 0),
      endpoints: Number(endpointRes.rows[0]?.count ?? 0),
    };
  } finally {
    await client.end();
  }
}
