import { afterEach, describe, expect, it, vi } from "vitest";

import { INVALID_LOG_LEVEL_MESSAGE } from "./logging/logger.js";
import {
  DEFAULT_MOCK_RATE_LIMIT_MAX,
  DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS,
  DEFAULT_TRUST_PROXY_HOPS,
  applyDevelopmentDefault,
  getAuthProxyClientIpConfig,
  getLogLevel,
  getMockRateLimitConfig,
  getNodeEnv,
  getPort,
  getTokenExchangeRateLimitConfig,
  getTrustProxyHops,
  resolveTrustProxySetting,
} from "./server-config.js";

describe("getLogLevel", () => {
  it("defaults to info when LOG_LEVEL is absent", () => {
    expect(getLogLevel({})).toBe("info");
  });

  it.each(["debug", "info", "warn", "error"])(
    "accepts the supported level %j",
    (value) => {
      expect(getLogLevel({ LOG_LEVEL: value })).toBe(value);
    },
  );

  it.each(["", " ", "verbose", "INFO", " info", "info ", "trace", "silent"])(
    "rejects the invalid level %j without echoing it",
    (value) => {
      expect(() => getLogLevel({ LOG_LEVEL: value })).toThrow(
        INVALID_LOG_LEVEL_MESSAGE,
      );

      let message = "";
      try {
        getLogLevel({ LOG_LEVEL: value });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toBe(INVALID_LOG_LEVEL_MESSAGE);
      if (value.trim().length > 0 && value.trim() !== "info") {
        expect(message).not.toContain(value.trim());
      }
    },
  );
});

describe("getNodeEnv", () => {
  it("rejects a missing NODE_ENV", () => {
    expect(() => getNodeEnv({})).toThrow(/NODE_ENV must be set/);
  });

  it("rejects a blank NODE_ENV", () => {
    expect(() => getNodeEnv({ NODE_ENV: "   " })).toThrow(/NODE_ENV must be set/);
  });

  it("rejects an unknown NODE_ENV", () => {
    expect(() => getNodeEnv({ NODE_ENV: "staging" })).toThrow(
      /NODE_ENV must be set to development, test, or production/,
    );
  });

  it.each(["development", "test", "production"])(
    "accepts the supported NODE_ENV value %j",
    (value) => {
      expect(getNodeEnv({ NODE_ENV: value })).toBe(value);
    },
  );

  it.each([" production ", "production ", " production", "\tproduction"])(
    "rejects a whitespace-padded NODE_ENV %j",
    (value) => {
      expect(() => getNodeEnv({ NODE_ENV: value })).toThrow(
        /NODE_ENV must be set to development, test, or production/,
      );
    },
  );
});

describe("applyDevelopmentDefault", () => {
  it("sets development only when NODE_ENV is absent", () => {
    const env: NodeJS.ProcessEnv = {};
    applyDevelopmentDefault(env);
    expect(env.NODE_ENV).toBe("development");
  });

  it("does not override an explicit value", () => {
    const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
    applyDevelopmentDefault(env);
    expect(env.NODE_ENV).toBe("production");
  });

  it("does not hide an explicitly blank value", () => {
    const env: NodeJS.ProcessEnv = { NODE_ENV: "" };
    applyDevelopmentDefault(env);
    expect(env.NODE_ENV).toBe("");
  });
});

describe("getPort", () => {
  it("returns 3001 when PORT is undefined", () => {
    expect(getPort({})).toBe(3001);
  });

  it.each([
    ["1", 1],
    ["3001", 3001],
    ["65535", 65535],
    [" 8080 ", 8080],
  ])("parses valid PORT %j as %d", (rawPort, expected) => {
    expect(getPort({ PORT: rawPort })).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "abc",
    "3001px",
    "0",
    "-1",
    "3001.5",
    "65536",
    "999999",
    "0x100",
    "1e3",
  ])("rejects invalid PORT %j", (rawPort) => {
    expect(() => getPort({ PORT: rawPort })).toThrow(
      "PORT must be an integer between 1 and 65535",
    );
  });
});

describe("getTrustProxyHops", () => {
  it("returns 0 by default when TRUST_PROXY_HOPS is undefined", () => {
    expect(getTrustProxyHops({})).toBe(DEFAULT_TRUST_PROXY_HOPS);
    expect(getTrustProxyHops({})).toBe(0);
  });

  it.each([
    ["0", 0],
    ["1", 1],
    [" 2 ", 2],
    ["10", 10],
  ])("parses valid TRUST_PROXY_HOPS %j as %d", (rawHops, expected) => {
    expect(getTrustProxyHops({ TRUST_PROXY_HOPS: rawHops })).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "true",
    "false",
    "loopback",
    "-1",
    "11",
    "1.5",
    "0x1",
    "1e1",
    "1hop",
  ])("rejects invalid TRUST_PROXY_HOPS %j", (rawHops) => {
    expect(() => getTrustProxyHops({ TRUST_PROXY_HOPS: rawHops })).toThrow(
      "TRUST_PROXY_HOPS must be an integer between 0 and 10",
    );
  });
});

describe("resolveTrustProxySetting", () => {
  it("maps 0 hops to false and positive hops 1..10 to the integer hop count", () => {
    expect(resolveTrustProxySetting(0)).toBe(false);
    expect(resolveTrustProxySetting(1)).toBe(1);
    expect(resolveTrustProxySetting(10)).toBe(10);
  });

  it.each([-1, 11, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects out-of-range or non-integer hop count %j",
    (hops) => {
      expect(() => resolveTrustProxySetting(hops)).toThrow(
        "TRUST_PROXY_HOPS must be an integer between 0 and 10",
      );
    },
  );
});

describe("getMockRateLimitConfig", () => {
  it("returns default windowMs and maxRequests when env vars are undefined", () => {
    expect(getMockRateLimitConfig({})).toEqual({
      windowMs: DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS,
      maxRequests: DEFAULT_MOCK_RATE_LIMIT_MAX,
    });
    expect(getMockRateLimitConfig({})).toEqual({
      windowMs: 60_000,
      maxRequests: 240,
    });
  });

  it.each([
    ["1000", "1", { windowMs: 1_000, maxRequests: 1 }],
    [" 60000 ", " 240 ", { windowMs: 60_000, maxRequests: 240 }],
    ["3600000", "100000", { windowMs: 3_600_000, maxRequests: 100_000 }],
  ])(
    "parses valid boundary and trimmed rate-limit config (%j, %j)",
    (windowMs, maxRequests, expected) => {
      expect(
        getMockRateLimitConfig({
          MOCK_RATE_LIMIT_WINDOW_MS: windowMs,
          MOCK_RATE_LIMIT_MAX: maxRequests,
        }),
      ).toEqual(expected);
    },
  );

  it.each(["", "   ", "0", "999", "3600001", "-1000", "1000.5", "abc", "1e4"])(
    "rejects invalid MOCK_RATE_LIMIT_WINDOW_MS %j",
    (rawWindow) => {
      expect(() =>
        getMockRateLimitConfig({ MOCK_RATE_LIMIT_WINDOW_MS: rawWindow }),
      ).toThrow(
        "MOCK_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000",
      );
    },
  );

  it.each(["", "   ", "0", "100001", "-1", "10.5", "abc", "1e2"])(
    "rejects invalid MOCK_RATE_LIMIT_MAX %j",
    (rawMax) => {
      expect(() =>
        getMockRateLimitConfig({ MOCK_RATE_LIMIT_MAX: rawMax }),
      ).toThrow("MOCK_RATE_LIMIT_MAX must be an integer between 1 and 100000");
    },
  );
});

describe("getTokenExchangeRateLimitConfig", () => {
  it("returns the approved token endpoint, client, and user defaults", () => {
    expect(getTokenExchangeRateLimitConfig({})).toEqual({
      tokenEndpoint: { windowMs: 60_000, maxRequests: 1_200 },
      client: { windowMs: 60_000, maxRequests: 1_200 },
      user: { windowMs: 60_000, maxRequests: 600 },
    });
  });

  it("accepts independent boundary overrides for each limiter", () => {
    expect(
      getTokenExchangeRateLimitConfig({
        AUTH_TOKEN_RATE_LIMIT_WINDOW_MS: "1000",
        AUTH_TOKEN_RATE_LIMIT_MAX: "1",
        TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS: "3600000",
        TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX: "100000",
        TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS: " 60000 ",
        TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX: " 250 ",
      }),
    ).toEqual({
      tokenEndpoint: { windowMs: 1_000, maxRequests: 1 },
      client: { windowMs: 3_600_000, maxRequests: 100_000 },
      user: { windowMs: 60_000, maxRequests: 250 },
    });
  });

  it.each([
    ["AUTH_TOKEN_RATE_LIMIT_WINDOW_MS", "0", "AUTH_TOKEN_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000"],
    ["AUTH_TOKEN_RATE_LIMIT_MAX", "100001", "AUTH_TOKEN_RATE_LIMIT_MAX must be an integer between 1 and 100000"],
    ["TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS", "abc", "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000"],
    ["TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX", "0", "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX must be an integer between 1 and 100000"],
    ["TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS", "", "TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000"],
    ["TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX", "12.5", "TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX must be an integer between 1 and 100000"],
  ])("rejects invalid %s=%j", (name, value, expectedMessage) => {
    expect(() => getTokenExchangeRateLimitConfig({ [name]: value })).toThrow(
      expectedMessage,
    );
  });
});

const VALID_PROXY_SECRET = "production-client-ip-secret-32-bytes!!";
const VALID_PREVIOUS_SECRET = "previous-rotated-client-ip-secret-32!!";

describe("getAuthProxyClientIpConfig", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.restoreAllMocks();
  });

  it("allows missing secrets in development and test environments", () => {
    for (const mode of ["development", "test"]) {
      expect(
        getAuthProxyClientIpConfig({ NODE_ENV: mode }),
      ).toEqual({
        requireSignedProxyIp: false,
        secret: undefined,
        previousSecret: undefined,
      });
    }
  });

  it("rejects explicitly configured invalid secrets in non-production", () => {
    expect(() =>
      getAuthProxyClientIpConfig({
        NODE_ENV: "development",
        AUTH_PROXY_CLIENT_IP_SECRET: "short",
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET/);

    expect(() =>
      getAuthProxyClientIpConfig({
        NODE_ENV: "development",
        AUTH_PROXY_CLIENT_IP_SECRET: ` ${VALID_PROXY_SECRET}`,
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET/);
  });

  it("requires a valid AUTH_PROXY_CLIENT_IP_SECRET in production and validates optional previous secret", () => {
    for (const badSecret of [
      undefined,
      "",
      "   ",
      ` ${VALID_PROXY_SECRET}`,
      `${VALID_PROXY_SECRET} `,
      "too-short-31-bytes-secret-value",
    ]) {
      expect(() =>
        getAuthProxyClientIpConfig({
          NODE_ENV: "production",
          AUTH_PROXY_CLIENT_IP_SECRET: badSecret,
        }),
      ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET/);
    }

    expect(
      getAuthProxyClientIpConfig({
        NODE_ENV: "production",
        AUTH_PROXY_CLIENT_IP_SECRET: VALID_PROXY_SECRET,
      }),
    ).toEqual({
      requireSignedProxyIp: true,
      secret: VALID_PROXY_SECRET,
      previousSecret: undefined,
    });

    expect(
      getAuthProxyClientIpConfig({
        NODE_ENV: "production",
        AUTH_PROXY_CLIENT_IP_SECRET: VALID_PROXY_SECRET,
        AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET: VALID_PREVIOUS_SECRET,
      }),
    ).toEqual({
      requireSignedProxyIp: true,
      secret: VALID_PROXY_SECRET,
      previousSecret: VALID_PREVIOUS_SECRET,
    });

    expect(() =>
      getAuthProxyClientIpConfig({
        NODE_ENV: "production",
        AUTH_PROXY_CLIENT_IP_SECRET: VALID_PROXY_SECRET,
        AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET: "short",
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET/);

    expect(() =>
      getAuthProxyClientIpConfig({
        NODE_ENV: "development",
        AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET: VALID_PREVIOUS_SECRET,
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET requires/);
  });

  it("fails production server startup before creating the database pool when NODE_ENV is missing", async () => {
    vi.resetModules();
    const createDatabaseConnection = vi.fn();
    vi.doMock("./db/client.js", () => ({
      createDatabaseConnection,
    }));

    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    vi.stubEnv("PORT", "3001");
    vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db");

    try {
      await expect(import("./server.js")).rejects.toThrow(/NODE_ENV/);
      expect(createDatabaseConnection).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("./db/client.js");
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it("fails startup before creating the database pool for a blank NODE_ENV", async () => {
    vi.resetModules();
    const createDatabaseConnection = vi.fn();
    vi.doMock("./db/client.js", () => ({
      createDatabaseConnection,
    }));

    vi.stubEnv("NODE_ENV", "   ");
    vi.stubEnv("PORT", "3001");
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db");

    try {
      await expect(import("./server.js")).rejects.toThrow(/NODE_ENV/);
      expect(createDatabaseConnection).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("./db/client.js");
    }
  });

  it("fails startup before creating the database pool when BETTER_AUTH_SECRET is too short", async () => {
    vi.resetModules();
    const createDatabaseConnection = vi.fn();
    vi.doMock("./db/client.js", () => ({
      createDatabaseConnection,
    }));

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PORT", "3001");
    vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(31));
    vi.stubEnv("AUTH_PROXY_CLIENT_IP_SECRET", VALID_PROXY_SECRET);
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db");

    try {
      await expect(import("./server.js")).rejects.toThrow(
        /BETTER_AUTH_SECRET must be at least 32 UTF-8 bytes/,
      );
      expect(createDatabaseConnection).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("./db/client.js");
    }
  });

  it("fails startup before creating the database pool when BETTER_AUTH_URL is invalid in production", async () => {
    vi.resetModules();
    const createDatabaseConnection = vi.fn();
    vi.doMock("./db/client.js", () => ({
      createDatabaseConnection,
    }));

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PORT", "3001");
    vi.stubEnv("BETTER_AUTH_URL", "http://app.example.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
    vi.stubEnv("AUTH_PROXY_CLIENT_IP_SECRET", VALID_PROXY_SECRET);
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db");

    try {
      await expect(import("./server.js")).rejects.toThrow(
        /BETTER_AUTH_URL must use https in production/,
      );
      expect(createDatabaseConnection).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("./db/client.js");
    }
  });

  it("fails production server startup before creating the database pool when AUTH_PROXY_CLIENT_IP_SECRET is missing", async () => {
    vi.resetModules();
    const createDatabaseConnection = vi.fn();
    vi.doMock("./db/client.js", () => ({
      createDatabaseConnection,
    }));

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PORT", "3001");
    vi.stubEnv("BETTER_AUTH_URL", "https://app.example.com");
    vi.stubEnv("BETTER_AUTH_SECRET", "a".repeat(32));
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@127.0.0.1:5432/db");
    vi.stubEnv("AUTH_PROXY_CLIENT_IP_SECRET", "");

    try {
      await expect(import("./server.js")).rejects.toThrow(
        /AUTH_PROXY_CLIENT_IP_SECRET/,
      );
      expect(createDatabaseConnection).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("./db/client.js");
    }
  });
});
