import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createLogger } from "./logger.js";
import { redactText } from "./redaction.js";
import { getCurrentRequestId, runWithRequestId } from "./request-context.js";
import { createRequestIdMiddleware } from "./request-id.middleware.js";

describe("MCP logging redaction", () => {
  it("redacts Bearer tokens, Basic credentials, JWTs, OAuth codes, and sensitive keys", () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: "info",
      writeStdout: (line) => lines.push(line),
    });

    const fakeJwt = "eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl";
    logger.info("test_event", {
      requestId: "req-123",
      authorization: "Bearer super-secret-token",
      cookie: "session=abc",
      clientSecret: "top-secret-value",
      oauthCode: "code-123",
      detail: `Authorization=Bearer abc.def token=${fakeJwt} code=oauth_code_1`,
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.requestId).toBe("req-123");
    expect(parsed.authorization).toBe("[REDACTED]");
    expect(parsed.cookie).toBe("[REDACTED]");
    expect(parsed.clientSecret).toBe("[REDACTED]");
    expect(parsed.oauthCode).toBe("[REDACTED]");
    expect(String(parsed.detail)).not.toContain(fakeJwt);
    expect(String(parsed.detail)).not.toContain("oauth_code_1");
    expect(redactText("Basic dXNlcjpwYXNz")).toBe("Basic [REDACTED]");
  });

  it("never throws when log writer fails", () => {
    const logger = createLogger({
      level: "info",
      writeStdout: () => {
        throw new Error("disk full");
      },
    });

    expect(() => logger.info("safe_event", { ok: true })).not.toThrow();
  });
});

describe("X-Request-Id middleware and AsyncLocalStorage", () => {
  it("accepts valid inbound X-Request-Id, rejects invalid ones, and preserves existing context ID", async () => {
    const app = express();
    app.use(createRequestIdMiddleware());
    app.get("/test", (_req, res) => {
      res.json({ requestId: getCurrentRequestId() });
    });

    const validRes = await request(app)
      .get("/test")
      .set("X-Request-Id", "trace-abc_123.xyz");
    expect(validRes.headers["x-request-id"]).toBe("trace-abc_123.xyz");
    expect(validRes.body.requestId).toBe("trace-abc_123.xyz");

    const invalidRes = await request(app)
      .get("/test")
      .set("X-Request-Id", "bad/id with spaces");
    expect(invalidRes.headers["x-request-id"]).toMatch(
      /^[0-9a-f-]{36}$/i,
    );
    expect(invalidRes.body.requestId).toBe(invalidRes.headers["x-request-id"]);

    const preserved = await runWithRequestId("outer-ctx-id", async () => {
      return await request(app)
        .get("/test")
        .set("X-Request-Id", "inner-header-id");
    });
    expect(preserved.headers["x-request-id"]).toBe("outer-ctx-id");
    expect(preserved.body.requestId).toBe("outer-ctx-id");
  });
});
