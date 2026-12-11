import type { Request, RequestHandler, Response } from "express";

/**
 * Request content-type admission for public mock serving (Task 1K).
 *
 * The mock engine can only evaluate body conditions for JSON, so a non-empty
 * body with any other media type is rejected with HTTP 415 before the mock
 * router runs. Rejection therefore happens before quota admission and before
 * history listeners are registered.
 *
 * The guard never reads a supported JSON body: `express.json` keeps ownership
 * of the stream and its 1 MiB limit. Only an unsupported chunked body is
 * inspected, and only until the first byte proves it is non-empty, so no
 * unsupported body is buffered.
 */

/** RFC 9110 token characters, used for both the type and the subtype. */
const MEDIA_TYPE_PATTERN =
  /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+\/[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const JSON_MEDIA_TYPE = "application/json";
const JSON_SUFFIX = "+json";
const DIGITS_ONLY_PATTERN = /^\d+$/;

export const UNSUPPORTED_MEDIA_TYPE_MESSAGE =
  "Request body must use application/json or a +json media type";

/**
 * Returns the lower-cased media type without parameters, or `null` when the
 * header is absent or not a syntactically valid `type/subtype`.
 */
export function parseMediaType(header: string | undefined): string | null {
  if (typeof header !== "string") {
    return null;
  }

  const separator = header.indexOf(";");
  const mediaType = (separator === -1 ? header : header.slice(0, separator))
    .trim()
    .toLowerCase();

  return MEDIA_TYPE_PATTERN.test(mediaType) ? mediaType : null;
}

/**
 * Accepts `application/json` and the `application/*+json` convention. The
 * media type is validated first, so a malformed header can never match.
 */
export function isSupportedJsonMediaType(header: string | undefined): boolean {
  const mediaType = parseMediaType(header);

  if (mediaType === null) {
    return false;
  }

  if (mediaType === JSON_MEDIA_TYPE) {
    return true;
  }

  const slashIndex = mediaType.indexOf("/");
  const type = mediaType.slice(0, slashIndex);
  const subtype = mediaType.slice(slashIndex + 1);

  return (
    type === "application" &&
    subtype.length > JSON_SUFFIX.length &&
    subtype.endsWith(JSON_SUFFIX)
  );
}

function readDeclaredContentLength(req: Request): number | null {
  const raw = req.headers["content-length"];

  if (typeof raw !== "string") {
    return null;
  }

  const value = raw.trim();

  if (!DIGITS_ONLY_PATTERN.test(value)) {
    return null;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

function hasTransferEncoding(req: Request): boolean {
  const raw = req.headers["transfer-encoding"];

  return typeof raw === "string" && raw.trim().length > 0;
}

function rejectUnsupportedBody(req: Request, res: Response): void {
  res.status(415).json({
    error: "Unsupported Media Type",
    message: UNSUPPORTED_MEDIA_TYPE_MESSAGE,
  });

  // Discard the rest of the body without buffering it.
  req.resume();
}

/**
 * Distinguishes an empty chunked body from a non-empty one.
 *
 * The stream is inspected only for unsupported media types. `end` means the
 * chunked payload contained zero bytes and the request continues normally.
 * The first non-empty chunk rejects the request and drains the rest. `close`
 * is treated as an abort only when `req.complete` is false, so normal request
 * completion is never mistaken for a disconnected client.
 */
function inspectChunkedBody(
  req: Request,
  res: Response,
  next: (error?: unknown) => void,
): void {
  let settled = false;

  const cleanup = () => {
    req.off("data", onData);
    req.off("end", onEnd);
    req.off("error", onError);
    req.off("close", onClose);
  };

  const settle = (action: () => void) => {
    if (settled) {
      return;
    }

    settled = true;
    cleanup();
    action();
  };

  const onData = (chunk: Buffer) => {
    if (chunk.length === 0) {
      return;
    }

    settle(() => rejectUnsupportedBody(req, res));
  };

  const onEnd = () => {
    // A zero-byte chunked body ends normally and is accepted.
    settle(() => next());
  };

  const onError = (error: Error) => {
    settle(() => next(error));
  };

  const onClose = () => {
    if (settled) {
      return;
    }

    if (req.complete) {
      // The message completed; `end` may already have been handled.
      settle(() => next());
      return;
    }

    // Aborted upload: the socket is gone, so no response is possible and no
    // downstream work should run.
    settle(() => {});
  };

  req.on("data", onData);
  req.on("end", onEnd);
  req.on("error", onError);
  req.on("close", onClose);
}

/**
 * Creates the `/mock` content-type guard. Mount it after the rate limiter and
 * before the JSON parser.
 */
export function createMockContentTypeMiddleware(): RequestHandler {
  return (req, res, next) => {
    if (isSupportedJsonMediaType(req.headers["content-type"])) {
      next();
      return;
    }

    const contentLength = readDeclaredContentLength(req);

    if (contentLength === 0) {
      next();
      return;
    }

    if (contentLength !== null) {
      rejectUnsupportedBody(req, res);
      return;
    }

    if (!hasTransferEncoding(req)) {
      next();
      return;
    }

    inspectChunkedBody(req, res, next);
  };
}
