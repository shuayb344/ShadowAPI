import type { Request, RequestHandler } from "express";

import { getDefaultLogger, type Logger } from "./logger.js";
import { redactText } from "./redaction.js";
import { getRequestId } from "./request-id.middleware.js";

/**
 * Request completion logging.
 *
 * One `request_completed` record is written per request with the request ID,
 * the HTTP method, the path without its query string, the status code, and the
 * duration in milliseconds. Headers, bodies, query values, and IP addresses are
 * never recorded.
 *
 * The record is written from the first of the response `finish` and `close`
 * events, so an aborted connection is still recorded exactly once.
 */

/** Event name written for every completed request. */
export const REQUEST_COMPLETED_EVENT = "request_completed";

/** Paths that are not logged, to keep health-check traffic out of the logs. */
export const DEFAULT_SKIPPED_PATHS: readonly string[] = ["/health"];

const MAX_PATH_LENGTH = 512;
const MAX_METHOD_LENGTH = 16;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_PATTERN = /[\u0000-\u001f\u007f-\u009f]/g;

/** One valid percent escape: `%` plus exactly two hexadecimal digits. */
const PERCENT_ESCAPE_PATTERN = /%([0-9A-Fa-f]{2})/g;

export interface RequestLogOptions {
  /** Logger to write to. Defaults to the process-wide logger. */
  logger?: Logger;
  /** Injectable clock in epoch milliseconds. Defaults to `Date.now`. */
  now?: () => number;
  /** Paths that are not logged. Defaults to `["/health"]`. */
  skippedPaths?: readonly string[];
}

/**
 * Decodes a path for logging only, without ever throwing and without letting one
 * bad escape hide valid ones.
 *
 * Literal text is encoded to UTF-8 bytes and every valid `%HH` escape becomes
 * one byte, in place. The bytes are then decoded as non-fatal UTF-8, so:
 *
 * - a valid escape anywhere in the path is decoded even when another part is
 *   malformed (`/bad%zz/%3Ftoken%3Dx` still exposes `token=x` to redaction);
 * - a malformed escape such as `%zz` or `%A` stays literal instead of failing
 *   the whole path;
 * - a valid escape that is invalid UTF-8 (`%E0%A4`) becomes U+FFFD instead of
 *   throwing.
 *
 * The scan is a single pass, so `%25` becomes `%` and is never decoded again.
 * Only the log copy is decoded; the request URL is never touched.
 */
function decodePathSafely(path: string): string {
  if (!path.includes("%")) {
    return path;
  }

  const parts: Buffer[] = [];
  let cursor = 0;

  for (const match of path.matchAll(PERCENT_ESCAPE_PATTERN)) {
    const start = match.index ?? 0;
    parts.push(Buffer.from(path.slice(cursor, start), "utf8"));
    parts.push(Buffer.from([Number.parseInt(match[1]!, 16)]));
    cursor = start + 3;
  }

  parts.push(Buffer.from(path.slice(cursor), "utf8"));

  return new TextDecoder("utf-8").decode(Buffer.concat(parts));
}

/**
 * Returns the loggable path of a request: the URL without its query string or
 * fragment, percent-decoded for logging, with control characters removed and
 * credential shapes redacted. Only the copy written to the log is decoded; the
 * request URL used for routing is never touched.
 */
export function extractLogPath(rawUrl: string | undefined): string {
  const raw = typeof rawUrl === "string" && rawUrl.length > 0 ? rawUrl : "/";
  const queryIndex = raw.search(/[?#]/);
  const pathOnly = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
  // Decode before redaction so an encoded separator or credential becomes
  // visible to the text patterns (`%3Ftoken%3D...` turns into `?token=...`).
  const decoded = decodePathSafely(pathOnly);
  const withoutControlCharacters = decoded.replace(CONTROL_CHARACTERS_PATTERN, "");
  const redacted = redactText(withoutControlCharacters);
  const withLeadingSlash = redacted.startsWith("/") ? redacted : `/${redacted}`;

  return withLeadingSlash.length > MAX_PATH_LENGTH
    ? withLeadingSlash.slice(0, MAX_PATH_LENGTH)
    : withLeadingSlash;
}

/**
 * Creates the completion-logging middleware. Mount it immediately after the
 * request-ID middleware.
 */
export function createRequestLogMiddleware(
  options: RequestLogOptions = {},
): RequestHandler {
  const now = options.now ?? Date.now;
  const skippedPaths = new Set(
    (options.skippedPaths ?? DEFAULT_SKIPPED_PATHS).map((path) =>
      path.toLowerCase(),
    ),
  );

  return (req: Request, res, next) => {
    const path = extractLogPath(req.originalUrl ?? req.url);

    if (skippedPaths.has(path.toLowerCase())) {
      next();
      return;
    }

    const startedAtMs = now();
    let logged = false;

    const recordCompletion = (): void => {
      if (logged) {
        return;
      }

      logged = true;
      res.removeListener("finish", recordCompletion);
      res.removeListener("close", recordCompletion);

      const logger = options.logger ?? getDefaultLogger();
      const durationMs = Math.max(0, Math.round(now() - startedAtMs));

      logger.info(REQUEST_COMPLETED_EVENT, {
        requestId: getRequestId(req),
        method: (req.method ?? "").toUpperCase().slice(0, MAX_METHOD_LENGTH),
        path,
        statusCode: res.statusCode,
        durationMs,
        ...(res.writableFinished ? {} : { aborted: true }),
      });
    };

    res.once("finish", recordCompletion);
    res.once("close", recordCompletion);
    next();
  };
}
