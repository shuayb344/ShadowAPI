/**
 * Classification of PostgreSQL connection-availability failures.
 *
 * A database that is unreachable, restarting, out of connection slots, or whose
 * socket was lost is a temporary infrastructure condition rather than an
 * application bug, so the HTTP layer answers 503 instead of 500. Everything else
 * — constraint violations, invalid SQL, programming errors — stays a generic 500.
 *
 * The recognized shapes were measured against the installed pg 8.23.0 and
 * pg-pool 3.14.0. Every check is deliberately narrow: a matching identifier
 * alone is not enough, because application errors can reuse the same `code`.
 */

/** SQLSTATE class 08 — connection exception (`08000`, `08003`, `08006`, `08P01`, ...). */
const CONNECTION_EXCEPTION_PREFIX = "08";

/**
 * SQLSTATEs where the server is reachable but not accepting work:
 * `57P01` admin_shutdown, `57P02` crash_shutdown, `57P03` cannot_connect_now,
 * `53300` too_many_connections.
 */
const UNAVAILABLE_SQLSTATES = new Set(["57P01", "57P02", "57P03", "53300"]);

/** A PostgreSQL SQLSTATE is exactly five upper-case letters or digits. */
const SQLSTATE_PATTERN = /^[0-9A-Z]{5}$/;

/**
 * Node.js socket and DNS errors that `pg` forwards from `net.connect` and from
 * the pool's idle clients. They count as database failures only when Node also
 * attached `syscall` or `errno`, which a hand-written application error reusing
 * the same `code` string does not have.
 */
const CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNABORTED",
  "EPIPE",
  "EHOSTUNREACH",
  "EHOSTDOWN",
  "ENETUNREACH",
  "ENETDOWN",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EAI_FAIL",
]);

/**
 * Messages pg constructs without an error code.
 *
 * - `Connection terminated due to connection timeout` is what **pg-pool**
 *   rejects a waiting query with after `connectionTimeoutMillis` elapses; it
 *   wraps the client-level `timeout expired` error as its `cause`
 *   (`pg-pool/index.js`). This is the shape the API actually sees, because it
 *   only uses `Pool`.
 * - `timeout expired` is the raw `pg/lib/client.js` timer error, still accepted
 *   for a directly constructed `Client`.
 * - `Connection terminated` (during `pool.end()`) and
 *   `Connection terminated unexpectedly` (server crash, network loss, terminated
 *   backend) reject in-flight work when a connection ends.
 * - `timeout exceeded when trying to connect` is what **pg-pool** rejects a
 *   waiting query with when `pool.connect()` itself times out
 *   (`pg-pool/index.js`, `timeout exceeded when trying to connect`), with no
 *   `code`.
 */
const CONNECTION_LOST_MESSAGES = new Set([
  "Connection terminated due to connection timeout",
  "timeout exceeded when trying to connect",
  "timeout expired",
  "Connection terminated",
  "Connection terminated unexpectedly",
]);

/**
 * SQLSTATE `57014` is `query_canceled`. PostgreSQL reports it for
 * `statement_timeout`, for an explicit `pg_cancel_backend()`, and for a
 * cancelled statement. The API sets no `lock_timeout`, and only classifies it
 * as a timeout when the server also attached its `severity`, so an application
 * error reusing the code string is not misclassified.
 */
const STATEMENT_TIMEOUT_SQLSTATE = "57014";

/** Bounds the value quoted in logs so no arbitrary error text is echoed. */
const SAFE_CODE_PATTERN = /^[A-Za-z0-9_]{1,32}$/;

type ErrorRecord = Record<string, unknown>;

function asErrorRecord(error: unknown): ErrorRecord | null {
  return error instanceof Error ? (error as unknown as ErrorRecord) : null;
}

function stringField(record: ErrorRecord, key: string): string | undefined {
  const value = record[key];

  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function isConnectionCode(code: string | undefined): boolean {
  return code !== undefined && CONNECTION_ERROR_CODES.has(code);
}

/**
 * Node attaches `syscall`/`errno` to real socket and DNS failures, while an
 * application error that merely reuses a connection code string does not.
 */
function hasNodeNetworkShape(record: ErrorRecord): boolean {
  return typeof record.syscall === "string" || typeof record.errno === "number";
}

/**
 * Node 22's `autoSelectFamily` dials every resolved address (for example both
 * `::1` and `127.0.0.1` for `localhost`) and, when all of them fail, rejects with
 * an `AggregateError` whose top-level `code` is a connection code while
 * `errno`/`syscall` live on the nested errors.
 *
 * The decision is made from the nested errors, not the top-level code, so an
 * unrelated aggregate that happens to carry a connection-looking code is not
 * classified. Every nested failure must itself be a socket/DNS failure.
 */
function isAggregateConnectionFailure(record: ErrorRecord): boolean {
  const nested = record.errors;

  if (!Array.isArray(nested) || nested.length === 0) {
    return false;
  }

  const topLevelCode = stringField(record, "code");

  if (topLevelCode !== undefined && !isConnectionCode(topLevelCode)) {
    return false;
  }

  return nested.every((nestedError) => {
    const nestedRecord = asErrorRecord(nestedError);

    return (
      nestedRecord !== null &&
      isConnectionCode(stringField(nestedRecord, "code")) &&
      hasNodeNetworkShape(nestedRecord)
    );
  });
}

/**
 * pg's `DatabaseError` always carries the server-reported `severity`; an
 * application error that reuses a SQLSTATE-looking `code` does not.
 */
function hasPostgresServerShape(record: ErrorRecord): boolean {
  return typeof record.severity === "string";
}

/**
 * Returns true only for genuine connection-availability failures: the pool could
 * not reach the server, lost an established connection, or the server reported
 * that it is shutting down or out of connection slots.
 */
export function isDatabaseUnavailableError(error: unknown): boolean {
  const record = asErrorRecord(error);

  if (record === null) {
    return false;
  }

  if (isAggregateConnectionFailure(record)) {
    return true;
  }

  const code = stringField(record, "code");

  if (isConnectionCode(code)) {
    return hasNodeNetworkShape(record);
  }

  if (code !== undefined && SQLSTATE_PATTERN.test(code)) {
    return (
      hasPostgresServerShape(record) &&
      (code.startsWith(CONNECTION_EXCEPTION_PREFIX) ||
        UNAVAILABLE_SQLSTATES.has(code))
    );
  }

  if (code !== undefined) {
    // A coded error is judged by its code, never by a coincidental message.
    return false;
  }

  return CONNECTION_LOST_MESSAGES.has(stringField(record, "message") ?? "");
}

/**
 * Returns true when the server cancelled the statement because it exceeded
 * `statement_timeout` (SQLSTATE `57014` with a PostgreSQL server shape).
 *
 * pg wraps the cancellation in a `DrizzleQueryError` whose `cause` is the
 * `DatabaseError`, so the cause is checked first.
 */
export function isStatementTimeoutError(error: unknown): boolean {
  const record = asErrorRecord(error);

  if (record === null) {
    return false;
  }

  const causeRecord = asErrorRecord(record.cause);
  const candidates = causeRecord === null ? [record] : [causeRecord, record];

  return candidates.some(
    (candidate) =>
      stringField(candidate, "code") === STATEMENT_TIMEOUT_SQLSTATE &&
      hasPostgresServerShape(candidate),
  );
}

/**
 * Builds a log-safe description of a database error: its SQLSTATE or socket code
 * when available, and never the driver message. Driver messages embed the host,
 * port, and occasionally the failing statement, so they must not reach logs.
 */
export function describeDatabaseError(error: unknown): string {
  const record = asErrorRecord(error);
  const code = record === null ? undefined : stringField(record, "code");

  if (code === undefined) {
    return "no error code";
  }

  return SAFE_CODE_PATTERN.test(code) ? `code ${code}` : "unrecognized code";
}
