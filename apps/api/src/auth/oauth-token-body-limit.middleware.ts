import type { RequestHandler } from "express";

export const MAX_OAUTH_TOKEN_BODY_BYTES = 16 * 1024;

/**
 * Enforces a strict 16 KiB streaming request-body limit on `POST /api/auth/oauth2/token`
 * ahead of Better Auth's `toNodeHandler`.
 *
 * Handles both declared `Content-Length` and chunked requests without `Content-Length`,
 * bounding memory before buffering. When the stream completes within the limit,
 * `req.body` is populated with the exact UTF-8 string so `better-call`'s `getRequest()`
 * forwards the verbatim form payload to Better Auth without re-serializing.
 */
export function createOAuthTokenBodyLimitMiddleware(
  maxBytes: number = MAX_OAUTH_TOKEN_BODY_BYTES,
): RequestHandler {
  return (req, res, next) => {
    const rawContentLength = req.headers["content-length"];
    if (rawContentLength !== undefined) {
      const headerValue = Array.isArray(rawContentLength)
        ? rawContentLength[0]
        : rawContentLength;
      if (typeof headerValue !== "string" || !/^\d+$/.test(headerValue.trim())) {
        res.status(400).json({
          error: "Bad Request",
          message: "Invalid Content-Length header",
        });
        return;
      }
      if (Number(headerValue) > maxBytes) {
        res.status(413).json({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        });
        return;
      }
    }

    if (req.readableEnded || !req.readable) {
      next();
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
      req.off("aborted", onAborted);
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      totalBytes += buf.length;

      if (totalBytes > maxBytes) {
        settled = true;
        cleanup();
        req.resume();
        res.status(413).json({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        });
        return;
      }

      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      req.body = Buffer.concat(chunks, totalBytes).toString("utf8");
      next();
    };

    const onError = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      next(error);
    };

    const onAborted = () => {
      if (settled) return;
      settled = true;
      cleanup();
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  };
}
