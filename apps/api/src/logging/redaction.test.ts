import { describe, expect, it } from "vitest";

import {
  REDACTED_VALUE,
  TRUNCATED_MARKER,
  isSensitiveKey,
  redactObject,
  redactText,
  sanitizeValue,
  toSafeErrorMessage,
  toSafeErrorName,
  toSafeErrorStack,
} from "./redaction.js";

describe("isSensitiveKey", () => {
  it.each([
    "authorization",
    "Authorization",
    "cookie",
    "set-cookie",
    "Set-Cookie",
    "password",
    "passwd",
    "token",
    "access_token",
    "refreshToken",
    "secret",
    "apiKey",
    "x-api-key",
    "X-Api-Key",
    "databaseUrl",
    "DATABASE_URL",
    "connectionString",
    "privateKey",
    "signature",
    "X-Client-Ip-Signature",
    "session",
    "sessionId",
    "otp",
    "otpCode",
  ])("treats %j as sensitive", (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each([
    "requestId",
    "method",
    "path",
    "statusCode",
    "durationMs",
    "event",
    "service",
    "level",
    "time",
    "",
  ])("treats %j as loggable", (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });
});

describe("redactText", () => {
  it("removes PostgreSQL connection URLs and credentials", () => {
    const redacted = redactText(
      "cannot connect to postgresql://shadowapi:hunter2@db.example.com:5432/shadowapi_prod?sslmode=require",
    );

    expect(redacted).not.toContain("hunter2");
    expect(redacted).not.toContain("db.example.com");
    expect(redacted).not.toContain("5432");
    expect(redacted).toContain(`postgresql://${REDACTED_VALUE}`);
  });

  it("removes credentials from other URL authorities but keeps the host", () => {
    const redacted = redactText("redis://default:s3cret@cache.internal:6379/0");

    expect(redacted).toBe(`redis://${REDACTED_VALUE}@cache.internal:6379/0`);
    expect(redacted).not.toContain("default:s3cret");
  });

  it("removes bearer tokens in any case", () => {
    expect(redactText("Authorization: Bearer abc123.def456")).toBe(
      `Authorization: Bearer ${REDACTED_VALUE}`,
    );
    expect(redactText("authorization: bearer xyz")).toContain(REDACTED_VALUE);
  });

  it("removes ShadowAPI and provider-style API keys", () => {
    const message =
      "api keys sh_live_9f8e7d6c5b4a sk_test_123abc and sk_live_zzz";

    expect(redactText(message)).toBe(
      `api keys ${REDACTED_VALUE} ${REDACTED_VALUE} and ${REDACTED_VALUE}`,
    );
  });

  it("removes JSON Web Tokens", () => {
    const token =
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123";
    const redacted = redactText(`cookie value ${token}`);

    expect(redacted).not.toContain(token);
    expect(redacted).toContain(REDACTED_VALUE);
  });

  it("removes values assigned to credential-looking names", () => {
    const redacted = redactText(
      "failed at /reset?password=hunter2&token=abc123&api_key=key-1",
    );

    expect(redacted).not.toContain("hunter2");
    expect(redacted).not.toContain("abc123");
    expect(redacted).not.toContain("key-1");
  });

  it("keeps ordinary text and is idempotent", () => {
    const message = "database unavailable while handling a request";
    expect(redactText(message)).toBe(message);

    const once = redactText("postgresql://user:pass@host/db");
    expect(redactText(once)).toBe(once);
  });

  it("returns an empty string for a non-string input", () => {
    expect(redactText(undefined as unknown as string)).toBe("");
  });
});

describe("redactObject / sanitizeValue", () => {
  it("redacts top-level, nested, and array values without mutating the input", () => {
    const input = {
      authorization: "Bearer secret-token",
      cookie: "session=abc",
      profile: {
        name: "Ada",
        password: "hunter2",
        keys: [{ apiKey: "sh_live_abc" }, { name: "secondary" }],
      },
    };
    const snapshot = structuredClone(input);

    const redacted = redactObject(input) as Record<string, unknown>;

    expect(redacted.authorization).toBe(REDACTED_VALUE);
    expect(redacted.cookie).toBe(REDACTED_VALUE);
    expect(redacted.profile).toEqual({
      name: "Ada",
      password: REDACTED_VALUE,
      keys: [{ apiKey: REDACTED_VALUE }, { name: "secondary" }],
    });
    expect(input).toEqual(snapshot);
  });

  it("hides signature, session, and otp keys at any depth", () => {
    const redacted = redactObject({
      signature: "hmac-value",
      nested: {
        session: "session-token",
        otp: "123456",
      },
    }) as Record<string, unknown>;

    expect(redacted).toEqual({
      signature: REDACTED_VALUE,
      nested: {
        session: REDACTED_VALUE,
        otp: REDACTED_VALUE,
      },
    });
  });

  it("does not share references with the input", () => {
    const input = { nested: { value: "original" } };
    const redacted = redactObject(input) as { nested: { value: string } };

    redacted.nested.value = "changed";

    expect(input.nested.value).toBe("original");
  });

  it("redacts credential shapes inside string values", () => {
    const redacted = redactObject({
      detail: "token=abc accepted by postgresql://u:p@h/db",
    }) as { detail: string };

    expect(redacted.detail).not.toContain("abc");
    expect(redacted.detail).not.toContain("u:p@h");
  });

  it("drops functions, symbols, and class instances", () => {
    class Instance {
      value = "secret";
    }

    const redacted = redactObject({
      keep: "yes",
      fn: () => "no",
      symbol: Symbol("no"),
      instance: new Instance(),
      date: new Date(),
    }) as Record<string, unknown>;

    expect(redacted).toEqual({ keep: "yes" });
  });

  it("skips prototype-polluting keys", () => {
    const input = JSON.parse('{"__proto__":{"polluted":true},"safe":"yes"}');
    const redacted = redactObject(input) as Record<string, unknown>;

    expect(redacted).toEqual({ safe: "yes" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("bounds depth and array length", () => {
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let index = 0; index < 10; index += 1) {
      const next: Record<string, unknown> = {};
      cursor.next = next;
      cursor = next;
    }
    cursor.leaf = "value";

    const redacted = redactObject({ deep, list: Array.from({ length: 60 }, (_, index) => index) }) as {
      deep: Record<string, unknown>;
      list: number[];
    };

    expect(redacted.list).toHaveLength(50);

    let node: unknown = redacted.deep;
    let depth = 0;
    while (typeof node === "object" && node !== null && "next" in node) {
      node = (node as Record<string, unknown>).next;
      depth += 1;
    }
    expect(depth).toBeLessThanOrEqual(5);
    expect(JSON.stringify(redacted.deep)).toContain(TRUNCATED_MARKER);
  });

  it("truncates very long strings", () => {
    const sanitized = sanitizeValue("a".repeat(9_000)) as string;

    expect(sanitized.length).toBeLessThan(9_000);
    expect(sanitized.endsWith(TRUNCATED_MARKER)).toBe(true);
  });

  it("keeps null and rejects non-finite numbers", () => {
    expect(sanitizeValue(null)).toBeNull();
    expect(sanitizeValue(Number.POSITIVE_INFINITY)).toBe("Infinity");
    expect(sanitizeValue(Number.NaN)).toBe("NaN");
  });
});

describe("error helpers", () => {
  it("returns a safe name and a redacted message", () => {
    const error = new TypeError("failed with postgresql://u:p@127.0.0.1/db");

    expect(toSafeErrorName(error)).toBe("TypeError");
    expect(toSafeErrorMessage(error)).not.toContain("u:p@127.0.0.1");
    expect(toSafeErrorName("plain string")).toBe("string");
    expect(toSafeErrorMessage("plain string")).toBe("plain string");
    expect(toSafeErrorMessage(42)).toBe("unknown error");
  });

  it("returns a redacted stack only when one exists", () => {
    const error = new Error("boom with Bearer abc123");
    const stack = toSafeErrorStack(error);

    expect(stack).toBeTypeOf("string");
    expect(stack).not.toContain("abc123");

    const withoutStack = new Error("no stack");
    withoutStack.stack = undefined;
    expect(toSafeErrorStack(withoutStack)).toBeUndefined();
    expect(toSafeErrorStack("not an error")).toBeUndefined();
  });
});
