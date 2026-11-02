const DATABASE_URL_ENV = "DATABASE_URL";
const TEST_DATABASE_URL_ENV = "TEST_DATABASE_URL";
const ALLOW_REMOTE_TEST_DATABASE_ENV = "ALLOW_REMOTE_TEST_DATABASE";
const TEST_DATABASE_SUFFIX = "_test";

/**
 * Hosts treated as local for test-database use. This is a guard against common
 * configuration mistakes, not a network security control: it does not establish
 * that the target database is disposable or isolated. Database privileges and
 * network policy remain the real boundary.
 */
const LOCAL_TEST_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

interface ParsedPostgresUrl {
  value: string;
  url: URL;
}

function readRequiredUrl(name: string, env: NodeJS.ProcessEnv): ParsedPostgresUrl {
  const value = env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is not set`);
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL URL`);
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`${name} must use the postgres or postgresql protocol`);
  }

  return { value, url: parsed };
}

function normalizeHostname(hostname: string): string {
  const withoutBrackets = hostname.replace(/^\[(.*)\]$/, "$1");
  return withoutBrackets.trim().toLowerCase();
}

function databaseNameFrom(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\//, ""));
}

function readBoolean(name: string, value: string): boolean {
  const normalized = value.trim().toLowerCase();

  if (normalized === "true") {
    return true;
  }

  if (normalized === "false") {
    return false;
  }

  throw new Error(`${name} must be either "true" or "false"`);
}

/**
 * Remote test databases are opt-in. Only the documented `true`/`false` values are
 * accepted; anything else (including `1`, `yes`, or an empty value) is rejected
 * rather than interpreted as permission.
 */
export function isRemoteTestDatabaseAllowed(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const rawValue = env[ALLOW_REMOTE_TEST_DATABASE_ENV];

  if (rawValue === undefined) {
    return false;
  }

  return readBoolean(ALLOW_REMOTE_TEST_DATABASE_ENV, rawValue);
}

export function getDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return readRequiredUrl(DATABASE_URL_ENV, env).value;
}

/**
 * Reads and validates the test database URL.
 *
 * `TEST_DATABASE_URL` is required and is never derived from `DATABASE_URL`, so a
 * missing test configuration fails instead of silently targeting the development
 * database. The database name must end in `_test`, and the host must be a
 * recognized local host unless `ALLOW_REMOTE_TEST_DATABASE=true` is set.
 */
export function getTestDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const { value, url } = readRequiredUrl(TEST_DATABASE_URL_ENV, env);
  const databaseName = databaseNameFrom(url);

  if (!databaseName.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `${TEST_DATABASE_URL_ENV} must point to a database whose name ends with "${TEST_DATABASE_SUFFIX}"`,
    );
  }

  const hostname = normalizeHostname(url.hostname);

  if (!hostname) {
    throw new Error(`${TEST_DATABASE_URL_ENV} must include a host`);
  }

  // Validated whenever it is set, so a typo surfaces even with a local host.
  const remoteTestDatabaseAllowed = isRemoteTestDatabaseAllowed(env);

  if (!LOCAL_TEST_DATABASE_HOSTS.has(hostname) && !remoteTestDatabaseAllowed) {
    throw new Error(
      `${TEST_DATABASE_URL_ENV} host "${hostname}" is not a recognized local host; set ${ALLOW_REMOTE_TEST_DATABASE_ENV}=true to allow a disposable remote test database`,
    );
  }

  return value;
}
