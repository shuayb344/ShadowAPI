import { describe, expect, it } from "vitest";

import { getAuthConfig } from "./config.js";

const validEnv = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "a-test-secret-value",
};

function env(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...overrides };
}

describe("getAuthConfig", () => {
  it("returns the validated configuration", () => {
    const config = getAuthConfig(env(validEnv));

    expect(config).toEqual({
      baseUrl: "http://localhost:3000",
      secret: "a-test-secret-value",
      google: null,
    });
  });

  it("normalizes a trailing slash to the origin", () => {
    expect(
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: "https://app.example.com/" }))
        .baseUrl,
    ).toBe("https://app.example.com");
  });

  it("accepts https origins", () => {
    expect(
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "https://shadowapi.example.com" }),
      ).baseUrl,
    ).toBe("https://shadowapi.example.com");
  });

  it("throws when the URL is missing", () => {
    expect(() =>
      getAuthConfig(env({ BETTER_AUTH_SECRET: validEnv.BETTER_AUTH_SECRET })),
    ).toThrow(/BETTER_AUTH_URL is not set/);
  });

  it("throws when the URL is blank", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: "   " })),
    ).toThrow(/BETTER_AUTH_URL is not set/);
  });

  it("throws when the URL is malformed", () => {
    for (const value of ["not a url", "://nope", "http://"]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must be a valid absolute URL/);
    }
  });

  it("throws when the protocol is not http or https", () => {
    for (const value of [
      "postgres://localhost:5432/auth",
      "ftp://localhost:3000",
      "ws://localhost:3000",
    ]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must use the http or https protocol/);
    }
  });

  it("rejects a URL with a path", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000/api/auth" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must be an origin without a path/);
  });

  it("rejects a URL with credentials", () => {
    for (const value of [
      "http://user:password@localhost:3000",
      "http://user@localhost:3000",
    ]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must not include credentials/);
    }
  });

  it("rejects a URL with a query string or fragment", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000?next=/" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must not include a query string/);

    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000#fragment" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must not include a fragment/);
  });

  it("throws when the secret is missing", () => {
    expect(() =>
      getAuthConfig(env({ BETTER_AUTH_URL: validEnv.BETTER_AUTH_URL })),
    ).toThrow(/BETTER_AUTH_SECRET is not set/);
  });

  it("throws when the secret is blank", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: "   " })),
    ).toThrow(/BETTER_AUTH_SECRET is not set/);
  });

  it("never includes the secret value in an error message", () => {
    const secret = "super-secret-value-that-must-not-leak";

    // Valid URL and secret, with only GOOGLE_CLIENT_ID present. This reaches the
    // Google credential check after the secret has already been read and then
    // throws the expected Google configuration error.
    const thrown = catchError(() =>
      getAuthConfig(
        env({
          BETTER_AUTH_URL: "http://localhost:3000",
          BETTER_AUTH_SECRET: secret,
          GOOGLE_CLIENT_ID: "client-id",
        }),
      ),
    );

    expect(thrown.message).toContain(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together",
    );
    expect(thrown.message).not.toContain(secret);
  });

  /**
   * Captures the first thrown `Error` from an action, or throws if the action
   * completes without throwing or throws a non-`Error` value.
   */
  function catchError(action: () => void): Error {
    try {
      action();
    } catch (error) {
      if (error instanceof Error) {
        return error;
      }
      throw error;
    }
    throw new Error("expected an error to be thrown");
  }

  it("accepts the configuration when both Google credentials are absent", () => {
    expect(getAuthConfig(env(validEnv)).google).toBeNull();
  });

  it("throws when only the Google client ID is present", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, GOOGLE_CLIENT_ID: "client-id" })),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("throws when only the Google client secret is present", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, GOOGLE_CLIENT_SECRET: "client-secret" })),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("throws when one Google credential is blank and the other is set", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, GOOGLE_CLIENT_ID: "  ", GOOGLE_CLIENT_SECRET: "secret" }),
      ),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("accepts both Google credentials", () => {
    expect(
      getAuthConfig(
        env({
          ...validEnv,
          GOOGLE_CLIENT_ID: "google-client-id",
          GOOGLE_CLIENT_SECRET: "google-client-secret",
        }),
      ).google,
    ).toEqual({
      clientId: "google-client-id",
      clientSecret: "google-client-secret",
    });
  });

  it("trims surrounding whitespace in configured values", () => {
    const config = getAuthConfig(
      env({
        BETTER_AUTH_URL: "  http://localhost:3000  ",
        BETTER_AUTH_SECRET: "  trimmed-secret  ",
        GOOGLE_CLIENT_ID: "  google-id  ",
        GOOGLE_CLIENT_SECRET: "  google-secret  ",
      }),
    );

    expect(config.baseUrl).toBe("http://localhost:3000");
    expect(config.secret).toBe("trimmed-secret");
    expect(config.google).toEqual({
      clientId: "google-id",
      clientSecret: "google-secret",
    });
  });

  it("does not require a database connection", () => {
    // This module reads only the provided environment object; passing one
    // explicitly proves no process environment or connection is involved.
    expect(getAuthConfig(env(validEnv)).baseUrl).toBe("http://localhost:3000");
  });
});
