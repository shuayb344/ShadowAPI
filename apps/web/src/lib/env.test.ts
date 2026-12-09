import { describe, expect, it } from "vitest";

import { WebEnvError, validateWebEnv, type WebEnvSource } from "./env";

const VALID_SECRET = "0123456789abcdef0123456789abcdef";
const HTTP_API = "http://127.0.0.1:3001";
const HTTPS_API = "https://api.shadowapi.example";

function env(overrides: WebEnvSource = {}): WebEnvSource {
  return {
    NODE_ENV: "development",
    API_BASE_URL: HTTP_API,
    ...overrides,
  };
}

describe("validateWebEnv", () => {
  it("accepts a local HTTP API URL without a proxy secret", () => {
    expect(validateWebEnv(env())).toEqual({
      apiBaseUrl: HTTP_API,
      isProduction: false,
      signingSecret: undefined,
    });
  });

  it("rejects a missing API_BASE_URL", () => {
    expect(() => validateWebEnv(env({ API_BASE_URL: undefined }))).toThrow(
      /API_BASE_URL is not set/,
    );
  });

  it("rejects a blank API_BASE_URL", () => {
    expect(() => validateWebEnv(env({ API_BASE_URL: "   " }))).toThrow(
      /API_BASE_URL is not set/,
    );
  });

  it("rejects an invalid URL", () => {
    expect(() => validateWebEnv(env({ API_BASE_URL: "not-a-url" }))).toThrow(
      /API_BASE_URL must be a valid URL/,
    );
  });

  it("rejects a non-HTTP protocol", () => {
    expect(() =>
      validateWebEnv(env({ API_BASE_URL: "ftp://127.0.0.1:3001" })),
    ).toThrow(/API_BASE_URL must use the http or https protocol/);
  });

  it("rejects credentials in the URL", () => {
    expect(() =>
      validateWebEnv(env({ API_BASE_URL: "http://user:pass@127.0.0.1:3001" })),
    ).toThrow(/API_BASE_URL must not contain credentials/);
  });

  it("rejects a URL with a path", () => {
    expect(() =>
      validateWebEnv(env({ API_BASE_URL: "http://127.0.0.1:3001/api" })),
    ).toThrow(/API_BASE_URL must be an origin without a path/);
  });

  it("rejects a URL with a query string or fragment", () => {
    expect(() =>
      validateWebEnv(env({ API_BASE_URL: "http://127.0.0.1:3001?x=1" })),
    ).toThrow(/API_BASE_URL must be an origin without a path/);

    expect(() =>
      validateWebEnv(env({ API_BASE_URL: "http://127.0.0.1:3001#hash" })),
    ).toThrow(/API_BASE_URL must be an origin without a path/);
  });

  it("rejects an HTTP API URL in production", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTP_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET,
        }),
      ),
    ).toThrow(/API_BASE_URL must use https in production/);
  });

  it("accepts an HTTPS API URL in production with a valid secret", () => {
    expect(
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET,
        }),
      ),
    ).toEqual({
      apiBaseUrl: HTTPS_API,
      isProduction: true,
      signingSecret: VALID_SECRET,
    });
  });

  it("requires a proxy secret in production", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
        }),
      ),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET is not set in production/);
  });

  it("rejects a proxy secret shorter than 32 UTF-8 bytes", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET.slice(0, 31),
        }),
      ),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET must be at least 32 UTF-8 bytes/);
  });

  it("measures the proxy secret in UTF-8 bytes at the 31/32-byte boundary", () => {
    const secret31 = "a" + "é".repeat(15);
    const secret32 = "aa" + "é".repeat(15);

    expect(new TextEncoder().encode(secret31).byteLength).toBe(31);
    expect(new TextEncoder().encode(secret32).byteLength).toBe(32);

    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: secret31,
        }),
      ),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET must be at least 32 UTF-8 bytes/);

    expect(
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: secret32,
        }),
      ).signingSecret,
    ).toBe(secret32);
  });

  it("rejects a whitespace-padded proxy secret instead of trimming it", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: ` ${VALID_SECRET}`,
        }),
      ),
    ).toThrow(
      /AUTH_PROXY_CLIENT_IP_SECRET must not have leading or trailing whitespace/,
    );

    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: `${VALID_SECRET} `,
        }),
      ),
    ).toThrow(
      /AUTH_PROXY_CLIENT_IP_SECRET must not have leading or trailing whitespace/,
    );
  });

  it("accepts a valid Vercel production configuration", () => {
    expect(
      validateWebEnv(
        env({
          NODE_ENV: "production",
          VERCEL: "1",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET,
        }),
      ),
    ).toEqual({
      apiBaseUrl: HTTPS_API,
      isProduction: true,
      signingSecret: VALID_SECRET,
    });
  });

  it("activates production validation from VERCEL=1", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: undefined,
          VERCEL: "1",
          API_BASE_URL: HTTP_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET,
        }),
      ),
    ).toThrow(/API_BASE_URL must use https in production/);
  });

  it("rejects VERCEL=1 with a non-production NODE_ENV", () => {
    expect(() =>
      validateWebEnv(
        env({
          NODE_ENV: "development",
          VERCEL: "1",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: VALID_SECRET,
        }),
      ),
    ).toThrow(/NODE_ENV must be production when VERCEL=1/);
  });

  it("rejects an unknown NODE_ENV", () => {
    expect(() => validateWebEnv(env({ NODE_ENV: "staging" }))).toThrow(
      /NODE_ENV must be set to development, test, or production/,
    );
  });

  it.each([" production ", "production ", " production", "\tproduction"])(
    "rejects a whitespace-padded NODE_ENV %j",
    (value) => {
      expect(() => validateWebEnv(env({ NODE_ENV: value }))).toThrow(
        /NODE_ENV must be set to development, test, or production/,
      );
    },
  );

  it("does not expose the URL or secret in error messages", () => {
    const secret = "z".repeat(31);

    try {
      validateWebEnv(
        env({
          NODE_ENV: "production",
          API_BASE_URL: HTTPS_API,
          AUTH_PROXY_CLIENT_IP_SECRET: secret,
        }),
      );
      throw new Error("expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(WebEnvError);
      expect((error as Error).message).not.toContain(secret);
      expect((error as Error).message).not.toContain(HTTPS_API);
    }
  });
});
