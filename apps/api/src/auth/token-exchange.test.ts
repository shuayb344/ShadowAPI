import { APIError } from "better-auth/api";
import { describe, expect, it } from "vitest";

import {
  assertMcpSubjectTokenHeader,
  computeEffectiveExchangeScopes,
  parseAndValidateExchangeRequest,
  parseScopeList,
  RFC8693_ACCESS_TOKEN_TYPE,
  RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
} from "./token-exchange.js";

const API_RESOURCE_URL = "https://api.shadowapi.com";

function encodeHeader(header: Record<string, unknown>): string {
  return `${Buffer.from(JSON.stringify(header), "utf8").toString("base64url")}.e30.sig`;
}

function expectOAuthError(fn: () => unknown, expectedError: string) {
  try {
    fn();
    expect.unreachable(`Expected APIError(${expectedError}) to be thrown`);
  } catch (err) {
    expect(err).toBeInstanceOf(APIError);
    expect((err as { body?: { error?: string } }).body?.error).toBe(
      expectedError,
    );
  }
}

describe("token-exchange unit helpers", () => {
  const validBody = {
    grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
    subject_token: encodeHeader({ typ: "at+jwt", alg: "EdDSA" }),
    subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
    resource: API_RESOURCE_URL,
    scope: "projects:read endpoints:read",
  };

  it("parses a valid RFC 8693 request", () => {
    const parsed = parseAndValidateExchangeRequest(validBody, API_RESOURCE_URL);
    expect(parsed.resource).toBe(API_RESOURCE_URL);
    expect(parsed.requestedScopes).toEqual(["projects:read", "endpoints:read"]);
  });

  it("rejects missing, empty, array, and unsupported parameters", () => {
    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, grant_type: "client_credentials" },
          API_RESOURCE_URL,
        ),
      "unsupported_grant_type",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, subject_token: "" },
          API_RESOURCE_URL,
        ),
      "invalid_request",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, subject_token_type: "urn:ietf:params:oauth:token-type:jwt" },
          API_RESOURCE_URL,
        ),
      "unsupported_token_type",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, actor_token: "abc" },
          API_RESOURCE_URL,
        ),
      "invalid_request",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, requested_token_type: "urn:ietf:params:oauth:token-type:refresh_token" },
          API_RESOURCE_URL,
        ),
      "unsupported_token_type",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, resource: [API_RESOURCE_URL] },
          API_RESOURCE_URL,
        ),
      "invalid_request",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, audience: "https://mcp.shadowapi.com" },
          API_RESOURCE_URL,
        ),
      "invalid_target",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, scope: undefined },
          API_RESOURCE_URL,
        ),
      "invalid_scope",
    );

    expectOAuthError(
      () =>
        parseAndValidateExchangeRequest(
          { ...validBody, unknown_param: "evil" },
          API_RESOURCE_URL,
        ),
      "invalid_request",
    );
  });

  it("rejects openid, offline_access, unknown, and malformed scopes", () => {
    for (const badScope of ["", "  ", "openid", "offline_access", "admin:all", "projects:read  endpoints:read"]) {
      expectOAuthError(
        () => parseScopeList(badScope, "invalid_scope"),
        "invalid_scope",
      );
    }
  });

  it("enforces at+jwt and EdDSA on subject_token header", () => {
    expect(() =>
      assertMcpSubjectTokenHeader(encodeHeader({ typ: "at+jwt", alg: "EdDSA" })),
    ).not.toThrow();

    expectOAuthError(
      () =>
        assertMcpSubjectTokenHeader(encodeHeader({ typ: "JWT", alg: "EdDSA" })),
      "invalid_grant",
    );

    expectOAuthError(
      () =>
        assertMcpSubjectTokenHeader(encodeHeader({ typ: "at+jwt", alg: "RS256" })),
      "invalid_grant",
    );

    expectOAuthError(
      () => assertMcpSubjectTokenHeader("not-a-jwt"),
      "invalid_grant",
    );
  });

  it("computes strict scope intersection and rejects escalation", () => {
    expect(
      computeEffectiveExchangeScopes({
        requestedScopes: ["projects:read"],
        subjectTokenScopes: ["projects:read", "projects:write"],
        consentScopes: ["projects:read", "projects:write"],
        serviceClientScopes: ["projects:read", "projects:write"],
      }),
    ).toEqual(["projects:read"]);

    expectOAuthError(
      () =>
        computeEffectiveExchangeScopes({
          requestedScopes: ["projects:write"],
          subjectTokenScopes: ["projects:read"],
          consentScopes: ["projects:read", "projects:write"],
          serviceClientScopes: ["projects:read", "projects:write"],
        }),
      "invalid_scope",
    );

    expectOAuthError(
      () =>
        computeEffectiveExchangeScopes({
          requestedScopes: ["projects:read"],
          subjectTokenScopes: ["projects:read"],
          consentScopes: ["projects:write"],
          serviceClientScopes: ["projects:read"],
        }),
      "invalid_scope",
    );
  });
});
