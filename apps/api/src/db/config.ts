const DATABASE_URL_ENV = "DATABASE_URL";
const TEST_DATABASE_URL_ENV = "TEST_DATABASE_URL";
const ALLOW_REMOTE_TEST_DATABASE_ENV = "ALLOW_REMOTE_TEST_DATABASE";
const TEST_DATABASE_SUFFIX = "_test";
const SSLMODE_QUERY_PARAM = "sslmode";
const REQUIRED_SSLMODE = "verify-full";
const DIGITS_ONLY_REGEX = /^\d+$/;

export const DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS = 10_000;
export const DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS = 15_000;
export const DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS = 30_000;
export const DEFAULT_DATABASE_POOL_MAX = 10;
export const MIN_DATABASE_POOL_MAX = 1;
/**
 * Upper bound for the process-wide pool. A single Render instance owns one
 * pool, and Neon Free's smallest compute allows 105 application connections on
 * a direct endpoint (112 total minus 7 reserved). Capping at 50 leaves headroom
 * for migrations, administrative sessions, and future instances while
 * preventing a typo from exhausting the database.
 */
export const MAX_DATABASE_POOL_MAX = 50;

/**
 * Node.js timers store their delay in a signed 32-bit integer. A larger delay is
 * clamped to 1 ms with a `TimeoutOverflowWarning`, which would turn a generous
 * timeout into an immediate failure, so it is rejected instead.
 */
export const MAX_DATABASE_CONNECTION_TIMEOUT_MS = 2_147_483_647;

/**
 * `pg` derives libpq's seconds-based `connect_timeout` with
 * `Math.floor(connectionTimeoutMillis / 1000)`, so any positive value below one
 * second becomes `0`, which means "no timeout". Requiring at least one second
 * keeps the configured timeout and the derived one consistent.
 */
export const MIN_DATABASE_CONNECTION_TIMEOUT_MS = 1_000;

/**
 * `statement_timeout` and `idle_in_transaction_session_timeout` are PostgreSQL
 * integer GUCs measured in milliseconds, so the server accepts 1 through
 * 2147483647 and rejects anything larger.
 */
export const MIN_DATABASE_SERVER_TIMEOUT_MS = 1;
export const MAX_DATABASE_SERVER_TIMEOUT_MS = 2_147_483_647;

const DATABASE_CONNECTION_TIMEOUT_ERROR_MESSAGE = `DATABASE_CONNECTION_TIMEOUT_MS must be an integer between ${MIN_DATABASE_CONNECTION_TIMEOUT_MS} and ${MAX_DATABASE_CONNECTION_TIMEOUT_MS}`;
const DATABASE_STATEMENT_TIMEOUT_ERROR_MESSAGE = `DATABASE_STATEMENT_TIMEOUT_MS must be an integer between ${MIN_DATABASE_SERVER_TIMEOUT_MS} and ${MAX_DATABASE_SERVER_TIMEOUT_MS}`;
const DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_ERROR_MESSAGE = `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS must be an integer between ${MIN_DATABASE_SERVER_TIMEOUT_MS} and ${MAX_DATABASE_SERVER_TIMEOUT_MS}`;
const DATABASE_POOL_MAX_ERROR_MESSAGE = `DATABASE_POOL_MAX must be an integer between ${MIN_DATABASE_POOL_MAX} and ${MAX_DATABASE_POOL_MAX}`;

/**
 * Hosts treated as local. Local Docker PostgreSQL is exempt from the TLS
 * requirement so development keeps working without certificates. This is a
 * configuration guard, not a network security control: database privileges and
 * network policy remain the real boundary. These are the only supported local
 * forms; an IPv6 literal is rejected while parsing (see `readRequiredUrl`).
 */
const LOCAL_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1"]);

interface ParsedPostgresUrl {
  value: string;
  url: URL;
}

export interface DatabaseConfig {
  url: string;
  connectionTimeoutMs: number;
  statementTimeoutMs: number;
  idleInTransactionTimeoutMs: number;
  poolMax: number;
}

/**
 * `pg-connection-string` copies every query parameter onto the client config and
 * only then falls back to the URL authority and to the pool options, so URL
 * parameters silently override both. Each rejected key is one that would change
 * a value this module validates:
 *
 * - `host` and `port` override the authority, so a URL that looks local could
 *   connect to a remote host and skip the TLS policy and the test-database host
 *   allowlist.
 * - `statement_timeout` and `idle_in_transaction_session_timeout` override the
 *   pool options and are sent to the server as startup parameters. Measured
 *   against the installed pg 8.23.0 and PostgreSQL: a URL carrying
 *   `statement_timeout=0` made the server report `0`, silently disabling the
 *   timeout this module validates.
 *
 * Parameters that cannot override a setting we control are deliberately allowed:
 * `connectionTimeoutMillis` is read from the pool options only (the parsed value
 * reaches libpq's `connect_timeout`, which the JavaScript client does not use);
 * `options` is forwarded, but explicit startup parameters win over it (measured:
 * the server still reported 15s/30s); `max`, `idleTimeoutMillis` and
 * `application_name` are pool-option or session-label settings that cannot weaken
 * TLS or a timeout.
 *
 * Keys are compared case-insensitively and after decoding, because `pg` reads the
 * decoded parameter name.
 */
const OVERRIDING_QUERY_PARAMS = new Map<string, string>([
  ["host", "specify the host in the URL authority"],
  ["port", "specify the port in the URL authority"],
  [
    "statement_timeout",
    "configure it with DATABASE_STATEMENT_TIMEOUT_MS",
  ],
  [
    "idle_in_transaction_session_timeout",
    "configure it with DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS",
  ],
]);

function assertNoOverridingQueryParams(name: string, url: URL): void {
  for (const rawKey of url.searchParams.keys()) {
    const key = rawKey.trim().toLowerCase();
    const guidance = OVERRIDING_QUERY_PARAMS.get(key);

    if (guidance !== undefined) {
      throw new Error(
        `${name} must not use the "${key}" query parameter; ${guidance}`,
      );
    }
  }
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

  assertNoOverridingQueryParams(name, parsed);

  // An empty authority is not a Unix socket for `pg`: `ConnectionParameters`
  // falls back to `PGHOST` and then to `localhost`, so the URL alone cannot show
  // where the connection goes. Requiring an explicit host keeps the TLS locality
  // decision tied to what the operator wrote and stops `PGHOST` from turning a
  // URL that looks local into a remote, unencrypted connection.
  if (!normalizeHostname(parsed.hostname)) {
    throw new Error(`${name} must include a host`);
  }

  // `pg` passes the authority host to `net.connect` verbatim
  // (`pg/lib/connection.js`), so an IPv6 literal keeps its brackets and is
  // resolved as the string "[::1]", which fails with ENOTFOUND. Reject it at
  // startup instead of accepting a URL that can never connect; `localhost` and
  // `127.0.0.1` are the supported local forms.
  if (parsed.hostname.startsWith("[")) {
    throw new Error(
      `${name} must not use an IPv6 literal host; use a hostname or IPv4 address`,
    );
  }

  return { value, url: parsed };
}

function normalizeHostname(hostname: string): string {
  const withoutBrackets = hostname.replace(/^\[(.*)\]$/, "$1");
  return withoutBrackets.trim().toLowerCase();
}

function isLocalDatabaseHost(url: URL): boolean {
  // Every validated URL has an explicit authority host, so locality is decided by
  // that host alone and never by `PGHOST` or the connection defaults.
  return LOCAL_DATABASE_HOSTS.has(normalizeHostname(url.hostname));
}

/**
 * Enforces the approved TLS policy: non-local database URLs must explicitly
 * request `sslmode=verify-full`. Local Docker hosts are exempt so development
 * keeps working without TLS. Error messages name only the environment variable,
 * never the URL or its credentials.
 */
function assertSecureDatabaseUrl(name: string, url: URL): void {
  if (isLocalDatabaseHost(url)) {
    return;
  }

  const sslmodes = url.searchParams.getAll(SSLMODE_QUERY_PARAM);

  if (sslmodes.length !== 1 || sslmodes[0].toLowerCase() !== REQUIRED_SSLMODE) {
    throw new Error(
      `${name} must use sslmode=verify-full for non-local database connections`,
    );
  }

  const libpqCompat = url.searchParams.get("uselibpqcompat");

  if (libpqCompat !== null && libpqCompat.toLowerCase() === "true") {
    throw new Error(
      `${name} must not enable uselibpqcompat for non-local database connections`,
    );
  }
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

function readBoundedIntEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
  errorMessage: string,
): number {
  const raw = env[name];

  if (raw === undefined) {
    return defaultValue;
  }

  const trimmed = raw.trim();

  if (!DIGITS_ONLY_REGEX.test(trimmed)) {
    throw new Error(errorMessage);
  }

  const parsed = Number(trimmed);

  if (!Number.isSafeInteger(parsed) || parsed < minValue || parsed > maxValue) {
    throw new Error(errorMessage);
  }

  return parsed;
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

/**
 * Reads and validates the primary database URL.
 *
 * Non-local hosts must use `sslmode=verify-full`; local Docker hosts are exempt.
 */
export function getDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const { value, url } = readRequiredUrl(DATABASE_URL_ENV, env);
  assertSecureDatabaseUrl(DATABASE_URL_ENV, url);
  return value;
}

/**
 * Reads and validates the test database URL.
 *
 * `TEST_DATABASE_URL` is required and is never derived from `DATABASE_URL`, so a
 * missing test configuration fails instead of silently targeting the development
 * database. The database name must end in `_test`, and the host must be a
 * recognized local host unless `ALLOW_REMOTE_TEST_DATABASE=true` is set. A
 * permitted remote test database must also use `sslmode=verify-full`.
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

  // `readRequiredUrl` has already rejected a URL without an authority host.
  const hostname = normalizeHostname(url.hostname);

  // Validated whenever it is set, so a typo surfaces even with a local host.
  const remoteTestDatabaseAllowed = isRemoteTestDatabaseAllowed(env);

  if (!LOCAL_DATABASE_HOSTS.has(hostname) && !remoteTestDatabaseAllowed) {
    throw new Error(
      `${TEST_DATABASE_URL_ENV} host "${hostname}" is not a recognized local host; set ${ALLOW_REMOTE_TEST_DATABASE_ENV}=true to allow a disposable remote test database`,
    );
  }

  assertSecureDatabaseUrl(TEST_DATABASE_URL_ENV, url);

  return value;
}

/**
 * Reads and validates the maximum time to wait for a new pooled connection.
 *
 * Bounded to 1000-2147483647 ms: Node.js clamps larger timer delays to 1 ms, and
 * `pg` derives its seconds-based `connect_timeout` with a floor, so a sub-second
 * value would silently become `0` (no timeout).
 */
export function getDatabaseConnectionTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readBoundedIntEnv(
    env,
    "DATABASE_CONNECTION_TIMEOUT_MS",
    DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
    MIN_DATABASE_CONNECTION_TIMEOUT_MS,
    MAX_DATABASE_CONNECTION_TIMEOUT_MS,
    DATABASE_CONNECTION_TIMEOUT_ERROR_MESSAGE,
  );
}

/**
 * Reads and validates the server-side statement timeout.
 *
 * Bounded to 1-2147483647 ms, the range of a PostgreSQL integer GUC.
 */
export function getDatabaseStatementTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readBoundedIntEnv(
    env,
    "DATABASE_STATEMENT_TIMEOUT_MS",
    DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
    MIN_DATABASE_SERVER_TIMEOUT_MS,
    MAX_DATABASE_SERVER_TIMEOUT_MS,
    DATABASE_STATEMENT_TIMEOUT_ERROR_MESSAGE,
  );
}

/**
 * Reads and validates the idle-in-transaction timeout used to abort leaked
 * transactions before they can hold a pooled connection indefinitely.
 *
 * Bounded to 1-2147483647 ms, the range of a PostgreSQL integer GUC.
 */
export function getDatabaseIdleInTransactionTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readBoundedIntEnv(
    env,
    "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS",
    DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    MIN_DATABASE_SERVER_TIMEOUT_MS,
    MAX_DATABASE_SERVER_TIMEOUT_MS,
    DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_ERROR_MESSAGE,
  );
}

/**
 * Reads and validates the process-wide connection pool size.
 */
export function getDatabasePoolMax(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readBoundedIntEnv(
    env,
    "DATABASE_POOL_MAX",
    DEFAULT_DATABASE_POOL_MAX,
    MIN_DATABASE_POOL_MAX,
    MAX_DATABASE_POOL_MAX,
    DATABASE_POOL_MAX_ERROR_MESSAGE,
  );
}

/**
 * Reads and validates all approved database connection settings. The pool
 * implementation consumes this object in a later stage.
 */
export function getDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseConfig {
  return {
    url: getDatabaseUrl(env),
    connectionTimeoutMs: getDatabaseConnectionTimeoutMs(env),
    statementTimeoutMs: getDatabaseStatementTimeoutMs(env),
    idleInTransactionTimeoutMs: getDatabaseIdleInTransactionTimeoutMs(env),
    poolMax: getDatabasePoolMax(env),
  };
}
