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
