# ShadowAPI Migration Runbook

This runbook covers database migrations for ShadowAPI. It applies to local development, CI, and
production deployment.

The migration tool is Drizzle Kit. The runner is `apps/api/src/db/migrate.ts`. PostgreSQL is the only
database. Nothing in this repository is deployed, so no production migration has been run.

## 1. Rules

- Migrations are manual or pre-deployment operations. The API never runs them at startup.
- Reviewed SQL only. Do not use `drizzle-kit push` or Better Auth's `auth migrate`.
- Never edit a migration file that has been applied to a shared database. Add a new forward migration
  instead.
- Do not run migrations against production from this repository without an approved change and a
  verified recovery point. This repository does not authorize a production migration.
- Keep `DATABASE_URL` validation unchanged. Non-local hosts must use `sslmode=verify-full`.

## 2. How the runner works

`npm run db:migrate --workspace=@shadowapi/api` runs the CLI entry
`apps/api/src/db/migrate-cli.ts`, which always calls the runner in `apps/api/src/db/migrate.ts`.

1. It validates `DATABASE_URL` with `getDatabaseUrl()` (same rules as the API) and reads
   `DATABASE_CONNECTION_TIMEOUT_MS`.
2. It opens one direct `pg` `Client`. It does not use the application pool.
3. It takes the PostgreSQL session-level advisory lock `760120260101` with `pg_try_advisory_lock`.
4. It runs Drizzle's migrator, which applies reviewed files from `apps/api/drizzle/`.
5. It releases the lock with `pg_advisory_unlock` and closes the connection, on success and on
   failure.

The runner sets `application_name` to `shadowapi-migrate`, so the session is visible in
`pg_stat_activity`. It does not set `statement_timeout` or `idle_in_transaction_session_timeout`;
those defaults would abort a long but valid migration. Only the connection attempt has a deadline.

Logs show the host, port, database name, and a SQLSTATE or socket code. They never show the user
name, password, full URL, SQL, or driver message.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Migrations applied, or already up to date |
| `1` | Configuration, connection, lock query, migration, or cleanup failure |
| `2` | Another process holds the migration lock; no migration ran |
| `130` | Stopped by `SIGINT` |
| `143` | Stopped by `SIGTERM` |

On `SIGINT` or `SIGTERM`, the runner terminates its own backend session with
`pg_terminate_backend`, then exits with the signal code. It does not rely on closing the client: a
disconnecting client does not stop a statement that is already running, and the server would keep
the statement, its transaction, and the advisory lock alive. Terminating the session rolls the
migration back and releases the lock at once. A five-second deadline prevents a stuck socket from
holding the process open.

## 3. Direct database connection requirement

Use one direct PostgreSQL connection for migrations. Do not use a transaction-mode connection
pooler, such as a PgBouncer or Neon pooler endpoint in transaction mode.

Session-level advisory locks belong to one server session. A transaction-mode pooler can move
statements between sessions, so the lock and the migration could end up on different sessions. The
lock would then give no protection. Use the direct database host and port for migrations.

## 4. Local workflow

### 4.1 Prepare the environment

1. Start local PostgreSQL: `docker compose up -d`.
2. Keep local values in the root `.env` (`DATABASE_URL`, `TEST_DATABASE_URL`).
3. `db:generate` and `db:migrate` load the root `.env` with
   `node --env-file-if-exists=../../.env`. A value that is already exported takes precedence over
   the file.

### 4.2 Create a migration

```bash
npm run db:generate --workspace=@shadowapi/api
```

This compares the Drizzle schema with the last snapshot and writes new SQL to `apps/api/drizzle/`.

1. Read the generated SQL before you apply it.
2. Check table locks, rewritten tables, new constraints, and data changes.
3. Do not edit SQL that another environment has already applied.

### 4.3 Apply the migration

```bash
npm run db:migrate --workspace=@shadowapi/api
```

Expected output on success:

```text
Applying migrations to 127.0.0.1:5432/shadowapi_dev from .../apps/api/drizzle.
Migration advisory lock acquired.
Migrations applied successfully.
```

### 4.4 Verify

```bash
docker compose exec postgres psql -U shadowapi -d shadowapi_dev -c "select id, hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 5;"
```

Then run the API tests. The suite expects the schema to exist in `shadowapi_test`.

### 4.5 Test database

Integration tests use `TEST_DATABASE_URL`, which must end in `_test` and must point to a local host
unless `ALLOW_REMOTE_TEST_DATABASE=true`. Apply the same migrations to the test database when its
schema is behind:

```bash
DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate --workspace=@shadowapi/api
```

## 5. CI workflow

The API job in `.github/workflows/ci.yml` starts a PostgreSQL 17 service container, sets
`DATABASE_URL` and `TEST_DATABASE_URL` in the job environment, and runs:

```bash
npm run db:migrate --workspace=@shadowapi/api
```

before the API test suite. CI passes the values explicitly. No `.env` file exists there, so
`--env-file-if-exists` has no effect. Do not add a `.env` file to CI.

CI may apply migrations because the database is disposable and recreated for the job. The lock
still applies, so two concurrent jobs that share one database cannot migrate at the same time.

## 6. Production deployment workflow

No production deployment is authorized or verified. When one is approved, use this sequence.

1. Complete the pre-migration checklist in section 7.
2. Confirm a verified recovery point exists (section 8).
3. Run the migration from a trusted host with a direct database connection, as a separate step
   before the new application version starts:

   ```bash
   DATABASE_URL="postgresql://...sslmode=verify-full" \
     npm run db:migrate --workspace=@shadowapi/api
   ```

4. Check the exit code. `0` means the migration applied. `2` means another process holds the lock:
   find it in `pg_stat_activity` and do not start a second migration. `1` means failure: stop the
   deployment.
5. Deploy the application version that matches the migration.
6. Check `/ready` once. A process can pass `/health` with a bad database URL; `/ready` checks the
   database.

Set production variables explicitly in the platform environment. Never copy a local `.env` to a
server. Do not set `TEST_DATABASE_URL`, `ALLOW_REMOTE_TEST_DATABASE`, or `PG*` variables on the API.

## 7. Pre-migration checklist

- [ ] The SQL was reviewed and is not a modification of an applied migration.
- [ ] The target host and database are correct (log line or `select current_database()`).
- [ ] The connection is direct, not a transaction-mode pooler.
- [ ] A backup or Neon restore point exists and was checked (section 8).
- [ ] The migration is safe for the current data volume (section 11).
- [ ] Long locks and rewrites are understood, or the change is split (section 12).
- [ ] No other migration process is running; the advisory lock is free.
- [ ] The rollback or forward-fix path is written down (section 13).
- [ ] The application version to deploy after the migration is known.
- [ ] Maintenance communication is done, if the migration can block traffic.

## 8. Backup and restore-point requirements

- Take a backup or confirm a restore point before any destructive or data-modifying production
  migration. Destructive means table or column drops, type changes, truncation, or bulk updates.
- Prefer a provider snapshot or point-in-time restore that was created after the last known good
  state and before the migration.
- Record the restore point identifier and the time it was taken.
- Test the restore path on a non-production copy at least once before you rely on it.
- Verify the actual Neon backup and restore capabilities for the current plan before deployment.

This repository does not promise a fixed recovery retention period. Neon plans and restore windows
change. Check the current plan documentation and the project settings, then record the result in the
release notes. Do not repeat an old retention number as a guarantee.

## 9. Migration lock behavior

- The lock is a session-level PostgreSQL advisory lock with key `760120260101`.
- It is acquired with `pg_try_advisory_lock`, so the runner fails immediately instead of waiting.
  Contention gives exit code `2` and no migration runs.
- The lock is held on the same direct connection for the whole migration run. The connection stays
  open until the process exits.
- The lock is released explicitly after success and after failure. If the process crashes, the
  session ends and PostgreSQL releases the lock.
- The lock is per database. Two different databases do not block each other.
- The lock does not replace care: it prevents two migrations on the same database from overlapping,
  not two different changes from conflicting logically.

To inspect a stuck run:

```sql
select pid, usename, application_name, state, query_start, left(query, 80) as query
from pg_stat_activity
where application_name = 'shadowapi-migrate';
```

Only terminate a migration session after you confirm the transaction state. Terminating it rolls
back the open transaction and releases the lock.

## 10. Lock timeout and statement timeout

- The advisory lock uses `pg_try_advisory_lock`, so it never waits and `lock_timeout` does not apply
  to it.
- Table locks taken by the migration wait by default. On a busy table this can queue new readers and
  writers behind the migration. Consider setting a short `lock_timeout` for the migration session
  when you run a change that needs `ACCESS EXCLUSIVE`, so it fails fast instead of blocking traffic.
  The runner does not set one, because a safe value depends on the change.
- The runner does not set `statement_timeout`. A server or role default may still apply. Check it
  with `show statement_timeout;` before a long migration.
- If a migration is cancelled by a timeout, Drizzle does not record it as applied. Fix the cause and
  run it again; do not edit the file to hide the problem.

## 11. Large-table and long-running migration risks

- Adding a column with a non-null default can rewrite a large table on older PostgreSQL versions.
  PostgreSQL 11 and later store most constant defaults without a rewrite, but volatile defaults
  still rewrite.
- Changing a column type can rewrite the table and hold `ACCESS EXCLUSIVE` for a long time.
- Adding a foreign key or a check constraint validates existing rows and can scan the table.
- Adding a `NOT NULL` constraint on a large table scans it.
- A bulk `UPDATE` or `DELETE` in a migration holds row locks, grows the transaction, and can block
  traffic for the whole run.
- Long transactions delay vacuum and can cause table bloat.

Before a large change, measure the table size, test on a copy with production-like data, and split
the change into steps.

## 12. Schema change guidelines

### 12.1 Expand and contract

For a breaking change, use three deploys instead of one.

1. **Expand:** add the new column or table, nullable or with a safe default. Keep the old shape. The
   running application keeps working.
2. **Migrate and switch:** backfill the new shape in separate, batched steps. Deploy code that
   writes both shapes, then code that reads only the new shape.
3. **Contract:** after the old shape is unused, drop the old column or table in a later migration.

Never drop or rename a column in the same migration that adds its replacement. The running
application version must be compatible with the schema at every step.

### 12.2 Backfills

Do not put a large data backfill in one schema migration transaction. A long transaction holds
locks, grows the write-ahead log, and delays vacuum.

- Backfill in separate, controlled batches with a bounded row count per batch.
- Commit each batch.
- Make the backfill restartable and safe to run twice.
- Run it as a scripted operation with monitoring, not as part of `db:migrate`.
- Add the `NOT NULL` or check constraint only after the backfill completes.

### 12.3 `CREATE INDEX CONCURRENTLY`

`CREATE INDEX CONCURRENTLY` cannot run inside a transaction block. Drizzle's migrator runs all
pending migrations inside one transaction, so a concurrent index build in a normal migration file
fails with `CREATE INDEX CONCURRENTLY cannot run inside a transaction block`.

Current behavior and limits:

- Drizzle Kit 0.31 has no per-migration "no transaction" option in this configuration.
- Keep the index out of the normal migration file.
- Run the concurrent index statement separately, as its own reviewed operation, outside a
  transaction, during a controlled window.
- Record it in the runbook or release notes, because the Drizzle journal does not track it. A later
  `db:generate` may see the index as missing unless the schema snapshot matches.
- If the concurrent build fails, it can leave an `INVALID` index. Drop it and run it again.

## 13. Failure investigation and recovery

### 13.1 Investigate first

1. Read the exit code: `1` is a failure, `2` is lock contention.
2. Read the log line. It contains the SQLSTATE or socket code, not the SQL.
3. Check the journal:

   ```sql
   select id, hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 5;
   ```

4. Check for an open transaction or lock:

   ```sql
   select pid, state, wait_event_type, wait_event, left(query, 100)
   from pg_stat_activity
   where application_name = 'shadowapi-migrate';
   ```

5. Confirm the schema state with `\d+ <table>` or a read-only query. Drizzle runs all pending
   migrations inside one transaction, so a failure rolls back every migration in that run and no
   journal row is written for them. Statements that run outside that transaction, such as a manual
   concurrent index build, are not rolled back.

### 13.2 Recovery principles

- **Forward fix is the default.** Write a new migration that corrects the schema. It is reviewable,
  repeatable, and keeps the journal consistent.
- **Restore from backup or Neon recovery when data loss requires it.** A restore loses writes made
  after the restore point. Treat it as a last resort, not a normal rollback.
- **A destructive or data-modifying production migration requires a verified recovery point.**
  Without one, do not run it.
- **Verify actual Neon backup and restore capabilities before production deployment.** Confirm the
  branch, restore window, and procedure for the current plan.
- **Never promise a fixed recovery retention period without verifying the current plan.** Retention
  can change with the plan or provider policy.

### 13.3 If a migration is recorded as applied but the schema is wrong

Do not edit the applied file. Add a new forward migration that repairs the schema. If the journal is
wrong and no data change is involved, a DBA can remove the specific journal row after review; treat
that as a controlled exception, not a routine step.

### 13.4 If the migration process was killed

The session ends, PostgreSQL releases the advisory lock, and an open transaction rolls back. Check
the journal and the schema, then run `db:migrate` again. If the journal recorded the migration but
the process died before the application deploy, deploy the matching application version or write a
forward fix.

## 14. Commands reference

```bash
# Generate SQL from the schema (local .env is loaded)
npm run db:generate --workspace=@shadowapi/api

# Apply reviewed migrations under the advisory lock (local .env is loaded)
npm run db:migrate --workspace=@shadowapi/api

# Apply migrations to the local test database
DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate --workspace=@shadowapi/api

# CI and production pass DATABASE_URL explicitly; no .env file is used
DATABASE_URL="postgresql://...sslmode=verify-full" npm run db:migrate --workspace=@shadowapi/api

# Inspect the migration journal
docker compose exec postgres psql -U shadowapi -d shadowapi_dev \
  -c "select id, hash, created_at from drizzle.__drizzle_migrations order by created_at desc limit 5;"
```

Related documents: `DECISIONS.md` (ADR-003 and ADR-016), `README.md` (environment contract),
`PROJECT_STATUS.md` (implementation status).
