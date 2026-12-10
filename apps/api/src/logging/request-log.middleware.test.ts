import { EventEmitter } from "node:events";

import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { createLogger } from "./logger.js";
import {
  DEFAULT_SKIPPED_PATHS,
  REQUEST_COMPLETED_EVENT,
  createRequestLogMiddleware,
  extractLogPath,
} from "./request-log.middleware.js";

const FIXED_TIME = new Date("2026-02-03T04:05:06.007Z");

interface Capture {
  records: Record<string, unknown>[];
  stdout: string[];
  stderr: string[];
}

function createCapture(): {
  capture: Capture;
  logger: ReturnType<typeof createLogger>;
} {
  const capture: Capture = { records: [], stdout: [], stderr: [] };
  const logger = createLogger({
    level: "debug",
    now: () => FIXED_TIME,
    writeStdout: (line) => {
      capture.stdout.push(line);
      capture.records.push(JSON.parse(line) as Record<string, unknown>);
    },
    writeStderr: (line) => {
      capture.stderr.push(line);
      capture.records.push(JSON.parse(line) as Record<string, unknown>);
    },
  });

  return { capture, logger };
}

interface FakeResponse extends EventEmitter {
  statusCode: number;
  writableFinished: boolean;
}

function completedRecordFor(
  originalUrl: string,
): Record<string, unknown> {
  const { capture, logger } = createCapture();
  const middleware = createRequestLogMiddleware({ logger, now: () => 0 });
  const res = createFakeResponse({ writableFinished: true });

  middleware(
    createFakeRequest({ id: "req-path", originalUrl }) as never,
    res as never,
    () => {},
  );
  res.emit("finish");

  return capture.records[0]!;
}

function createFakeResponse(options: {
  statusCode?: number;
  writableFinished?: boolean;
} = {}): FakeResponse {
  const response = new EventEmitter() as FakeResponse;
  response.statusCode = options.statusCode ?? 200;
  response.writableFinished = options.writableFinished ?? false;

  return response;
}

function createFakeRequest(options: {
  id?: string;
  method?: string;
  originalUrl?: string;
} = {}) {
  return {
    ...(options.id === undefined ? {} : { id: options.id }),
    method: options.method ?? "GET",
    originalUrl: options.originalUrl ?? "/api/projects",
    url: options.originalUrl ?? "/api/projects",
    headers: {
      authorization: "Bearer must-not-be-logged",
      "x-forwarded-for": "203.0.113.9",
    },
    body: { password: "must-not-be-logged" },
  };
}

describe("extractLogPath", () => {
  it("removes the query string and the fragment", () => {
    expect(extractLogPath("/api/projects?page=2&token=secret")).toBe(
      "/api/projects",
    );
    expect(extractLogPath("/mock/ep_1/users#fragment")).toBe("/mock/ep_1/users");
  });

  it("redacts credential shapes kept in the path", () => {
    const path = extractLogPath("/mock/ep_1/callback?token=abc");
    expect(path).toBe("/mock/ep_1/callback");

    const assigned = extractLogPath("/mock/ep_1/token=sh_live_abc123");
    expect(assigned).not.toContain("abc123");
  });

  it("strips control characters and normalizes an empty URL", () => {
    expect(extractLogPath("/a\u0000b\nc")).toBe("/abc");
    expect(extractLogPath(undefined)).toBe("/");
    expect(extractLogPath("")).toBe("/");
    expect(extractLogPath("relative")).toBe("/relative");
  });

  it("decodes the path before redaction so encoded credentials are hidden", () => {
    expect(extractLogPath("/mock/ep_1/users%3Ftoken%3Dsecretvalue")).toBe(
      "/mock/ep_1/users?token=[REDACTED]",
    );

    const bearer = extractLogPath(
      "/mock/ep_1/callback%3Fauth%3DBearer%20abc123token",
    );
    expect(bearer).not.toContain("abc123token");
    expect(bearer).toContain("[REDACTED]");

    const apiKey = extractLogPath("/mock/ep_1/keys%3Fkey%3Dsh_live_abc123");
    expect(apiKey).not.toContain("abc123");
    expect(apiKey).toContain("[REDACTED]");
  });

  it("keeps malformed escapes literal, decodes the rest, and never throws", () => {
    expect(() => extractLogPath("/mock/ep_1/%E0%A4%Ausers")).not.toThrow();
    expect(extractLogPath("/mock/ep_1/%zz")).toBe("/mock/ep_1/%zz");
    expect(extractLogPath("/mock/ep_1/%A")).toBe("/mock/ep_1/%A");
    expect(extractLogPath("/mock/ep_1/bad%zz?token=secret")).toBe(
      "/mock/ep_1/bad%zz",
    );
  });

  it("replaces invalid UTF-8 bytes instead of failing the whole path", () => {
    const path = extractLogPath(
      "/mock/ep_1/%E0%A4%Ausers%3Ftoken%3Dsecretvalue",
    );

    expect(path).toContain("\uFFFD");
    expect(path).toContain("%Ausers?token=[REDACTED]");
    expect(path).not.toContain("secretvalue");
  });

  it("decodes percent escapes once, so %25 becomes % and is not decoded again", () => {
    expect(extractLogPath("/mock/ep_1/100%25")).toBe("/mock/ep_1/100%");
    expect(extractLogPath("/mock/ep_1/%253Ftoken%253Dsecretvalue")).toBe(
      "/mock/ep_1/%3Ftoken%3Dsecretvalue",
    );
  });

  it("strips control characters that were percent-encoded", () => {
    expect(extractLogPath("/a%00b%0Ac%7Fd")).toBe("/abcd");
    expect(extractLogPath("/mock/ep_1/%zz%00%0A%7F")).toBe("/mock/ep_1/%zz");
  });

  it("keeps normal paths and the query-string exclusion unchanged", () => {
    expect(extractLogPath("/mock/ep_1/users/42")).toBe("/mock/ep_1/users/42");
    expect(
      extractLogPath("/mock/ep_1/users/42?include=posts&token=secret"),
    ).toBe("/mock/ep_1/users/42");
  });

  it("keeps the 512-character path limit", () => {
    expect(extractLogPath(`/${"a".repeat(600)}`)).toHaveLength(512);
  });
});

describe("malformed and encoded path credentials", () => {
  it.each([
    [
      "/mock/ep_1/users%zz/%3Ftoken%3Dsecretvalue",
      "/mock/ep_1/users%zz/?token=[REDACTED]",
      "secretvalue",
    ],
    [
      "/mock/ep_1/bad%zz/cb%3Fauth%3DBearer%20abc123token",
      "/mock/ep_1/bad%zz/cb?auth=Bearer [REDACTED]",
      "abc123token",
    ],
    [
      "/mock/ep_1/bad%zz/keys%3Fkey%3Dsh_live_abc123",
      "/mock/ep_1/bad%zz/keys?key=[REDACTED]",
      "sh_live_abc123",
    ],
    [
      "/mock/ep_1/users%zz%3Ftoken%3Dsecretvalue",
      "/mock/ep_1/users%zz?token=[REDACTED]",
      "secretvalue",
    ],
  ])(
    "decodes the valid part of %s and hides the credential",
    (originalUrl, expectedPath, secret) => {
      const record = completedRecordFor(originalUrl);

      expect(record.path).toBe(expectedPath);
      expect(JSON.stringify(record)).not.toContain(secret);
    },
  );

  it("hides a credential that follows invalid UTF-8 in the log record", () => {
    const record = completedRecordFor(
      "/mock/ep_1/%E0%A4%Ausers%3Ftoken%3Dsecretvalue",
    );

    expect(record.path).toContain("%Ausers?token=[REDACTED]");
    expect(JSON.stringify(record)).not.toContain("secretvalue");
  });
});

describe("createRequestLogMiddleware", () => {
  it("records request ID, method, path, status code, and duration", () => {
    const { capture, logger } = createCapture();
    const times = [1_000, 1_012];
    let index = 0;

    const middleware = createRequestLogMiddleware({
      logger,
      now: () => times[Math.min(index++, times.length - 1)]!,
    });

    const req = createFakeRequest({
      id: "req-42",
      method: "post",
      originalUrl: "/api/projects?tenant=secret",
    });
    const res = createFakeResponse({ statusCode: 201, writableFinished: true });

    middleware(req as never, res as never, () => {});
    res.emit("finish");

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toEqual({
      time: "2026-02-03T04:05:06.007Z",
      level: "info",
      service: "shadowapi-api",
      event: REQUEST_COMPLETED_EVENT,
      requestId: "req-42",
      method: "POST",
      path: "/api/projects",
      statusCode: 201,
      durationMs: 12,
    });
  });

  it("records only the completion fields, never headers, bodies, query values, or IPs", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({ logger, now: () => 0 });

    const req = createFakeRequest({
      id: "req-1",
      originalUrl: "/mock/ep_1/users?apiKey=sh_live_secret&ip=203.0.113.9",
    });
    const res = createFakeResponse({ writableFinished: true });

    middleware(req as never, res as never, () => {});
    res.emit("finish");

    const record = capture.records[0]!;

    // The record carries exactly the completion fields, so no part of the
    // request object (headers, body, IP) can be copied by accident.
    expect(Object.keys(record).sort()).toEqual([
      "durationMs",
      "event",
      "level",
      "method",
      "path",
      "requestId",
      "service",
      "statusCode",
      "time",
    ]);

    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain("must-not-be-logged");
    expect(serialized).not.toContain("sh_live_secret");
    expect(serialized).not.toContain("203.0.113.9");
  });

  it("writes exactly one record when both finish and close fire", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({ logger, now: () => 5 });

    const res = createFakeResponse({ writableFinished: true });

    middleware(
      createFakeRequest({ id: "req-1" }) as never,
      res as never,
      () => {},
    );
    res.emit("finish");
    res.emit("close");

    expect(capture.records).toHaveLength(1);
  });

  it("records a connection that closes before it finishes once, marked aborted", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({ logger, now: () => 7 });

    // A connection that closes early keeps whatever status Express last set.
    // Node never invents a 499, so the record must report the real value.
    const res = createFakeResponse({ statusCode: 200, writableFinished: false });

    middleware(
      createFakeRequest({ id: "req-abort", originalUrl: "/mock/ep_1/slow" }) as never,
      res as never,
      () => {},
    );
    res.emit("close");

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      event: REQUEST_COMPLETED_EVENT,
      requestId: "req-abort",
      path: "/mock/ep_1/slow",
      method: "GET",
      statusCode: 200,
      aborted: true,
    });
  });

  it("never records a negative duration", () => {
    const { capture, logger } = createCapture();
    const times = [100, 50];
    let index = 0;
    const middleware = createRequestLogMiddleware({
      logger,
      now: () => times[Math.min(index++, times.length - 1)]!,
    });
    const res = createFakeResponse({ writableFinished: true });

    middleware(createFakeRequest() as never, res as never, () => {});
    res.emit("finish");

    expect(capture.records[0]?.durationMs).toBe(0);
  });

  it("skips /health, including with a query string", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({ logger, now: () => 0 });

    for (const url of ["/health", "/health?full=1"]) {
      const res = createFakeResponse({ writableFinished: true });
      middleware(
        createFakeRequest({ originalUrl: url }) as never,
        res as never,
        () => {},
      );
      res.emit("finish");
    }

    expect(DEFAULT_SKIPPED_PATHS).toContain("/health");
    expect(capture.records).toHaveLength(0);
  });

  it("honors a custom skip list", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({
      logger,
      now: () => 0,
      skippedPaths: ["/ready"],
    });

    for (const url of ["/ready", "/health"]) {
      const res = createFakeResponse({ writableFinished: true });
      middleware(
        createFakeRequest({ originalUrl: url }) as never,
        res as never,
        () => {},
      );
      res.emit("finish");
    }

    expect(capture.records.map((record) => record.path)).toEqual(["/health"]);
  });

  it("omits requestId when the request has none", () => {
    const { capture, logger } = createCapture();
    const middleware = createRequestLogMiddleware({ logger, now: () => 0 });
    const res = createFakeResponse({ writableFinished: true });

    middleware(createFakeRequest() as never, res as never, () => {});
    res.emit("finish");

    expect(capture.records[0]).not.toHaveProperty("requestId");
  });

  it("logs real Express responses once each, including error responses", async () => {
    const { capture, logger } = createCapture();
    const app = express();
    app.use((req, _res, next) => {
      req.id = "express-id";
      next();
    });
    app.use(createRequestLogMiddleware({ logger, now: () => 0 }));
    app.get("/ok", (_req, res) => {
      res.status(204).end();
    });
    app.get("/fail", () => {
      throw new Error("boom");
    });
    app.use(
      (
        _error: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        res.status(500).json({ error: "Internal Server Error" });
      },
    );

    await request(app).get("/ok");
    await request(app).get("/fail");
    await request(app).get("/health");

    expect(capture.records.map((record) => record.statusCode)).toEqual([
      204, 500,
    ]);
    expect(capture.records.map((record) => record.requestId)).toEqual([
      "express-id",
      "express-id",
    ]);
    expect(capture.records.map((record) => record.path)).toEqual([
      "/ok",
      "/fail",
    ]);
  });
});
