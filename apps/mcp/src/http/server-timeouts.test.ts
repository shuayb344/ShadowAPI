import { describe, expect, it } from "vitest";
import {
  applyHttpServerTimeouts,
  DEFAULT_HEADERS_TIMEOUT_MS,
  DEFAULT_KEEP_ALIVE_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
} from "./server-timeouts.js";

describe("applyHttpServerTimeouts", () => {
  it("applies default production timeouts (10s headers, 30s request, 5s keepAlive)", () => {
    const target = {
      headersTimeout: 60_000,
      requestTimeout: 300_000,
      keepAliveTimeout: 5_000,
    };

    const applied = applyHttpServerTimeouts(target);

    expect(applied).toEqual({
      headersTimeoutMs: DEFAULT_HEADERS_TIMEOUT_MS,
      requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      keepAliveTimeoutMs: DEFAULT_KEEP_ALIVE_TIMEOUT_MS,
    });
    expect(target.headersTimeout).toBe(10_000);
    expect(target.requestTimeout).toBe(30_000);
    expect(target.keepAliveTimeout).toBe(5_000);
  });

  it("rejects non-positive values or headersTimeoutMs > requestTimeoutMs", () => {
    const target = { headersTimeout: 0, requestTimeout: 0, keepAliveTimeout: 0 };

    expect(() =>
      applyHttpServerTimeouts(target, { headersTimeoutMs: 0 }),
    ).toThrow(/headersTimeoutMs/);
    expect(() =>
      applyHttpServerTimeouts(target, {
        headersTimeoutMs: 20_000,
        requestTimeoutMs: 10_000,
      }),
    ).toThrow(/headersTimeoutMs must not exceed requestTimeoutMs/);
  });
});
