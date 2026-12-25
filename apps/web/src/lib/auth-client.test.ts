// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  authClient,
  getSession,
  signIn,
  signOut,
  signUp,
  useSession,
} from "./auth-client";

describe("authClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState({}, "", "/");
  });

  it("initializes the client module successfully", () => {
    expect(authClient).toBeDefined();
    expect(typeof authClient).toBe("function");
  });

  it("exposes the expected authentication methods on authClient", () => {
    expect(typeof authClient.signIn).toBe("function");
    expect(typeof authClient.signIn.email).toBe("function");
    expect(typeof authClient.signUp).toBe("function");
    expect(typeof authClient.signUp.email).toBe("function");
    expect(typeof authClient.signOut).toBe("function");
    expect(typeof authClient.getSession).toBe("function");
    expect(typeof authClient.useSession).toBe("function");
  });

  it("exposes destructured helper methods matching authClient capabilities", () => {
    expect(typeof signIn).toBe("function");
    expect(typeof signIn.email).toBe("function");
    expect(typeof signUp).toBe("function");
    expect(typeof signUp.email).toBe("function");
    expect(typeof signOut).toBe("function");
    expect(typeof getSession).toBe("function");
    expect(typeof useSession).toBe("function");
  });

  it("preserves signed oauth_query from window.location.search on signIn.email via oauthProviderClient", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          redirect: true,
          url: "https://app.shadowapi.com/consent?client_id=test&sig=abc",
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(
      {},
      "",
      "/sign-in?client_id=test&redirect_uri=http%3A%2F%2F127.0.0.1%3A4321%2Fcb&exp=1900000000&ba_param=client_id&ba_param=redirect_uri&sig=synthetic-sig&untrusted=ignored",
    );

    const result = await signIn.email(
      {
        email: "jane@example.com",
        password: "Password123!",
      },
      {
        customFetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedBody = JSON.parse(String(init.body)) as {
      email?: string;
      oauth_query?: string;
    };
    expect(parsedBody.email).toBe("jane@example.com");
    expect(parsedBody.oauth_query).toContain("client_id=test");
    expect(parsedBody.oauth_query).toContain("sig=synthetic-sig");
    expect(parsedBody.oauth_query).not.toContain("untrusted=ignored");
    expect(result.data).toEqual({
      redirect: true,
      url: "https://app.shadowapi.com/consent?client_id=test&sig=abc",
    });
  });

  it("preserves signed oauth_query from window.location.search on signIn.social via oauthProviderClient", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          redirect: true,
          url: "https://accounts.google.com/o/oauth2/v2/auth",
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState(
      {},
      "",
      "/sign-in?client_id=test&redirect_uri=http%3A%2F%2F127.0.0.1%3A4321%2Fcb&exp=1900000000&ba_param=client_id&ba_param=redirect_uri&sig=synthetic-sig&untrusted=ignored",
    );

    const result = await signIn.social(
      {
        provider: "google",
        callbackURL: "https://app.shadowapi.com/consent?client_id=test&sig=synthetic-sig",
        errorCallbackURL: "https://app.shadowapi.com/sign-in?client_id=test&sig=synthetic-sig",
      },
      {
        customFetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const parsedBody = JSON.parse(String(init.body)) as {
      provider?: string;
      callbackURL?: string;
      oauth_query?: string;
    };
    expect(parsedBody.provider).toBe("google");
    expect(parsedBody.oauth_query).toContain("client_id=test");
    expect(parsedBody.oauth_query).toContain("sig=synthetic-sig");
    expect(parsedBody.oauth_query).not.toContain("untrusted=ignored");
    expect(result.data).toEqual({
      redirect: true,
      url: "https://accounts.google.com/o/oauth2/v2/auth",
    });
  });
});
