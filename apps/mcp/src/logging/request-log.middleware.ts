import type { RequestHandler } from "express";
import type { Logger } from "./logger.js";
import { getRequestId } from "./request-id.middleware.js";

function extractPathWithoutQuery(url: string): string {
  const queryIndex = url.indexOf("?");
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

/**
 * Logs one structured completion record per HTTP request without logging
 * headers, cookies, query strings, tokens, or request/response bodies.
 */
export function createRequestLogMiddleware(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const startNs = process.hrtime.bigint();
    let logged = false;

    const writeCompletionLog = (aborted: boolean) => {
      if (logged) {
        return;
      }
      logged = true;

      const durationMs = Math.max(
        0,
        Math.round(Number(process.hrtime.bigint() - startNs) / 1_000_000),
      );
      const path = extractPathWithoutQuery(req.originalUrl || req.url || "/");
      const statusCode = res.statusCode;
      const requestId = getRequestId(req);

      const level =
        statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "info";

      logger.log(level, aborted ? "request_aborted" : "request_completed", {
        ...(requestId ? { requestId } : {}),
        method: req.method,
        path,
        statusCode,
        durationMs,
      });
    };

    res.once("finish", () => writeCompletionLog(false));
    res.once("close", () => {
      if (!res.writableFinished) {
        writeCompletionLog(true);
      }
    });

    next();
  };
}
