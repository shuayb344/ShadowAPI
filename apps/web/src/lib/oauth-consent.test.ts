import { describe, expect, it } from "vitest";

import {
  APPROVED_OAUTH_SCOPES,
  OAUTH_SCOPE_DESCRIPTIONS,
  getConsentCallbackRedirectUrl,
  getOAuthScopeDisplay,
  sanitizeClientMetadataUrl,
} from "./oauth-consent";

describe("oauth-consent helpers", () => {
  describe("scope descriptions", () => {
    it("provides a label and description for every approved ShadowAPI scope", () => {
      expect(APPROVED_OAUTH_SCOPES).toHaveLength(9);

      for (const scope of APPROVED_OAUTH_SCOPES) {
        const entry = OAUTH_SCOPE_DESCRIPTIONS[scope];
        expect(entry.label.trim().length).toBeGreaterThan(0);
        expect(entry.description.trim().length).toBeGreaterThan(0);

        const display = getOAuthScopeDisplay(scope);
        expect(display).toEqual({
          scope,
          label: entry.label,
          description: entry.description,
          isApproved: true,
        });
      }
    });

    it("handles unknown scopes safely without misleading descriptions", () => {
      expect(getOAuthScopeDisplay("admin:all")).toEqual({
        scope: "admin:all",
        label: "admin:all",
        description: "Unknown or unrecognized permission scope.",
        isApproved: false,
      });

      expect(getOAuthScopeDisplay("openid")).toEqual({
        scope: "openid",
        label: "openid",
        description: "Unknown or unrecognized permission scope.",
        isApproved: false,
      });
    });
  });

  describe("sanitizeClientMetadataUrl", () => {
    it("allows valid HTTPS URLs and HTTP loopback URLs", () => {
      expect(sanitizeClientMetadataUrl("https://client.example.com")).toBe(
        "https://client.example.com/",
      );
      expect(
        sanitizeClientMetadataUrl("https://client.example.com/privacy?v=1"),
      ).toBe("https://client.example.com/privacy?v=1");
      expect(sanitizeClientMetadataUrl("http://localhost:3000/tos")).toBe(
        "http://localhost:3000/tos",
      );
      expect(sanitizeClientMetadataUrl("http://127.0.0.1:4321/logo.png")).toBe(
        "http://127.0.0.1:4321/logo.png",
      );
      expect(sanitizeClientMetadataUrl("http://[::1]:4321/policy")).toBe(
        "http://[::1]:4321/policy",
      );
    });

    it("rejects unsafe protocols, non-loopback HTTP, credentials, whitespace, control characters, and backslashes", () => {
      const invalidUrls = [
        "",
        null,
        undefined,
        123,
        "http://client.example.com/tos",
        "ftp://client.example.com/file",
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "vbscript:msgbox(1)",
        "//client.example.com/tos",
        "/relative/path",
        "https://user:pass@client.example.com/tos",
        " https://client.example.com/tos",
        "https://client.example.com/tos ",
        "https://client.example.com/\ttos",
        "https://client.example.com/\ntos",
        "https://client.example.com/\u0000tos",
        "https://client.example.com/\u007ftos",
        "https://client.example.com\\@evil.example.com",
      ];

      for (const value of invalidUrls) {
        expect(sanitizeClientMetadataUrl(value)).toBeNull();
      }
    });
  });

  describe("getConsentCallbackRedirectUrl", () => {
    it("allows valid external HTTPS consent callbacks and preserves code/state parameters", () => {
      const expectedRedirectUri = "https://mcp-client.example.com/oauth/cb";
      const returnedUrl =
        "https://mcp-client.example.com/oauth/cb?code=auth_code_123&state=csrf_xyz&iss=https%3A%2F%2Fapi.shadowapi.com";

      expect(
        getConsentCallbackRedirectUrl(
          { redirect: true, url: returnedUrl },
          expectedRedirectUri,
        ),
      ).toBe(returnedUrl);
    });

    it("allows valid HTTP loopback consent callbacks and preserves error/state parameters", () => {
      const expectedRedirectUri = "http://127.0.0.1:4321/callback";
      const returnedUrl =
        "http://127.0.0.1:4321/callback?error=access_denied&state=xyz";

      expect(
        getConsentCallbackRedirectUrl(
          { redirect: true, url: returnedUrl },
          expectedRedirectUri,
        ),
      ).toBe(returnedUrl);

      expect(
        getConsentCallbackRedirectUrl(
          {
            redirect: true,
            url: "http://[::1]:5555/cb?code=abc&state=123",
          },
          "http://[::1]:5555/cb",
        ),
      ).toBe("http://[::1]:5555/cb?code=abc&state=123");
    });

    it("rejects mismatched callback origins, paths, and protocols", () => {
      expect(
        getConsentCallbackRedirectUrl(
          {
            redirect: true,
            url: "https://attacker.example.com/oauth/cb?code=123",
          },
          "https://mcp-client.example.com/oauth/cb",
        ),
      ).toBeNull();

      expect(
        getConsentCallbackRedirectUrl(
          {
            redirect: true,
            url: "https://mcp-client.example.com/other-path?code=123",
          },
          "https://mcp-client.example.com/oauth/cb",
        ),
      ).toBeNull();

      expect(
        getConsentCallbackRedirectUrl(
          {
            redirect: true,
            url: "http://127.0.0.1:4321/cb?code=123",
          },
          "https://127.0.0.1:4321/cb",
        ),
      ).toBeNull();

      expect(
        getConsentCallbackRedirectUrl(
          {
            redirect: true,
            url: "http://external.example.com/cb?code=123",
          },
          "http://external.example.com/cb",
        ),
      ).toBeNull();
    });

    it("rejects credentials, malformed URLs, unsafe protocols, control characters, backslashes, and missing redirect flag", () => {
      const expected = "https://mcp-client.example.com/oauth/cb";
      const badPayloads = [
        { redirect: false, url: `${expected}?code=123` },
        { redirect: true, url: "" },
        { redirect: true, url: "not a url" },
        {
          redirect: true,
          url: "https://user:pass@mcp-client.example.com/oauth/cb?code=123",
        },
        { redirect: true, url: "javascript:alert(1)" },
        { redirect: true, url: "data:text/html,<script>alert(1)</script>" },
        { redirect: true, url: "vbscript:msgbox(1)" },
        { redirect: true, url: "ftp://mcp-client.example.com/oauth/cb" },
        { redirect: true, url: "//mcp-client.example.com/oauth/cb" },
        {
          redirect: true,
          url: "https://mcp-client.example.com/oauth/cb\n?code=123",
        },
        {
          redirect: true,
          url: "https://mcp-client.example.com/oauth/cb\u0000?code=123",
        },
        {
          redirect: true,
          url: "https://mcp-client.example.com/oauth/cb\u007f?code=123",
        },
        {
          redirect: true,
          url: "https://mcp-client.example.com\\oauth/cb?code=123",
        },
      ];

      for (const payload of badPayloads) {
        expect(getConsentCallbackRedirectUrl(payload, expected)).toBeNull();
      }
    });
  });
});
