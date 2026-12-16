import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAuthSwitchHref,
  getOAuthContinuationRedirectUrl,
  hasSignedOAuthQuery,
  resolvePostAuthRedirect,
} from "./oauth-continuation";

const SIGNED_OAUTH_SEARCH =
  "?client_id=https%3A%2F%2Fclient.example.com%2Fcimd.json&redirect_uri=http%3A%2F%2F127.0.0.1%3A4321%2Fcb&response_type=code&scope=projects%3Aread&exp=1900000000&ba_iat=1899999400000&ba_param=client_id&ba_param=redirect_uri&sig=synthetic-hmac-sig";

const FRONTEND_ORIGIN = "https://app.shadowapi.com";

describe("oauth-continuation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detects signed OAuth query parameters only when sig and ba_param are present", () => {
    expect(hasSignedOAuthQuery("")).toBe(false);
    expect(hasSignedOAuthQuery("?redirect_to=https://evil.example.com")).toBe(
      false,
    );
    expect(hasSignedOAuthQuery("?client_id=abc&sig=only-sig")).toBe(false);
    expect(hasSignedOAuthQuery(SIGNED_OAUTH_SEARCH)).toBe(true);
  });

  it("allows relative consent paths, configured HTTPS frontend origin, and HTTP loopback callbacks", () => {
    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: true,
          url: "/consent?client_id=abc&sig=123",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBe("/consent?client_id=abc&sig=123");

    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: true,
          url: "https://app.shadowapi.com/consent?client_id=abc&sig=123",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBe("https://app.shadowapi.com/consent?client_id=abc&sig=123");

    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: true,
          url: "http://127.0.0.1:4321/cb?code=abc&state=xyz",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBe("http://127.0.0.1:4321/cb?code=abc&state=xyz");

    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: true,
          url: "http://localhost:8080/cb?code=abc",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBe("http://localhost:8080/cb?code=abc");

    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: true,
          url: "http://[::1]:4321/cb?code=abc",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBe("http://[::1]:4321/cb?code=abc");
  });

  it("rejects arbitrary HTTPS/HTTP hosts, FTP, protocol-relative, backslash ambiguity, script/data, and whitespace/control chars", () => {
    const rejectedUrls = [
      "https://evil.example.com/phish",
      "https://app.shadowapi.com.evil.example/consent",
      "http://evil.example.com/cb?code=abc",
      "http://app.shadowapi.com/consent",
      "ftp://files.example.com/payload",
      "//evil.example.com/phish",
      "/\\evil.example.com/phish",
      "\\/evil.example.com/phish",
      "https://app.shadowapi.com\\@evil.example.com",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      " https://app.shadowapi.com/consent?sig=1",
      "https://app.shadowapi.com/consent?sig=1 ",
      "/\t/evil.example.com",
      "https://app.shadowapi.com/consent\n?sig=1",
      "https://app.shadowapi.com/consent\u0000?sig=1",
      "https://app.shadowapi.com/consent\u007f?sig=1",
      "not a valid url",
      "",
    ];

    for (const url of rejectedUrls) {
      expect(
        getOAuthContinuationRedirectUrl({ redirect: true, url }, FRONTEND_ORIGIN),
      ).toBeNull();
    }

    expect(
      getOAuthContinuationRedirectUrl(
        {
          redirect: false,
          url: "https://app.shadowapi.com/consent",
        },
        FRONTEND_ORIGIN,
      ),
    ).toBeNull();
  });

  it("uses window.location.origin when no explicit frontend origin is passed", () => {
    vi.stubGlobal("window", {
      location: { origin: "https://preview.shadowapi.com" },
    });

    expect(
      getOAuthContinuationRedirectUrl({
        redirect: true,
        url: "https://preview.shadowapi.com/consent?sig=1",
      }),
    ).toBe("https://preview.shadowapi.com/consent?sig=1");

    expect(
      getOAuthContinuationRedirectUrl({
        redirect: true,
        url: "https://other.shadowapi.com/consent?sig=1",
      }),
    ).toBeNull();
  });

  it("resolves post-auth redirect safely for OAuth, missing continuation, and normal flows", () => {
    expect(
      resolvePostAuthRedirect(
        { redirect: true, url: "https://app.shadowapi.com/consent?sig=1" },
        SIGNED_OAUTH_SEARCH,
        FRONTEND_ORIGIN,
      ),
    ).toEqual({
      kind: "oauth",
      url: "https://app.shadowapi.com/consent?sig=1",
    });

    expect(
      resolvePostAuthRedirect(
        { user: { id: "user_1" } },
        SIGNED_OAUTH_SEARCH,
        FRONTEND_ORIGIN,
      ),
    ).toEqual({ kind: "missing_continuation" });

    expect(
      resolvePostAuthRedirect(
        { user: { id: "user_1" } },
        "",
        FRONTEND_ORIGIN,
      ),
    ).toEqual({
      kind: "dashboard",
    });
  });

  it("preserves signed OAuth query when switching between sign-in and sign-up", () => {
    expect(buildAuthSwitchHref("/sign-up", "")).toBe("/sign-up");
    expect(buildAuthSwitchHref("/sign-up", "?foo=bar")).toBe("/sign-up");
    expect(buildAuthSwitchHref("/sign-up", SIGNED_OAUTH_SEARCH)).toBe(
      `/sign-up${SIGNED_OAUTH_SEARCH}`,
    );
  });
});
