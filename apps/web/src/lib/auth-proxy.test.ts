import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_PROXY_MAX_REQUEST_BODY_BYTES,
  AUTH_PROXY_UPSTREAM_TIMEOUT_MS,
  createAuthProxyHandler,
} from "./auth-proxy";
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  VERIFIED_CLIENT_IP_HEADER,
  verifyClientIpSignature,
} from "./client-ip-signature";

const API_ORIGIN = "http://127.0.0.1:3001";
const HTTPS_API_ORIGIN = "https://api.shadowapi.example";
const FRONTEND_ORIGIN = "http://localhost:3000";
const TEST_SIGNING_SECRET = "vercel-auth-proxy-hmac-secret-32-bytes!!";
const FIXED_NOW_MS = 1_700_000_000_000;

function createLocalEnv(
  overrides: Record<string, string | undefined> = {},
) {
  const vars: Record<string, string | undefined> = {
    API_BASE_URL: API_ORIGIN,
    ...overrides,
  };
  return (name: string) => vars[name];
}

function context(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

function authRequest(
  path: string,
  init?: RequestInit & { search?: string },
): Request {
  const { search = "", ...requestInit } = init ?? {};
  return new Request(`${FRONTEND_ORIGIN}/api/auth/${path}${search}`, requestInit);
}

function streamRequest(
  path: string,
  body: ReadableStream<Uint8Array>,
): Request {
  // `duplex: "half"` is required by Node for streamed request bodies but is
  // not part of the DOM `RequestInit` type.
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    duplex: "half",
  };
  return authRequest(path, init);
}

function stubFetch(response: Response) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => response,
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("auth proxy forwarding", () => {
  const handler = createAuthProxyHandler(createLocalEnv());

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("forwards GET requests to the configured API origin", async () => {
    const fetchMock = stubFetch(Response.json({ session: null }));

    const response = await handler(
      authRequest("get-session"),
      context(["get-session"]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/auth/get-session`);
    expect(init).toMatchObject({ method: "GET", redirect: "manual", cache: "no-store" });
    expect(response.status).toBe(200);
  });

  it("forwards a POST body byte-for-byte", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }, { status: 201 }));
    const body = "email=user%40example.com&password=p%26ss";

    await handler(
      authRequest("sign-in/email", {
        method: "POST",
        body,
        headers: { "content-type": "application/x-www-form-urlencoded" },
      }),
      context(["sign-in", "email"]),
    );

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init).toMatchObject({ method: "POST" });
    expect(new TextDecoder().decode(init!.body as ArrayBuffer)).toBe(body);
    expect(new Headers(init!.headers).get("content-type")).toBe(
      "application/x-www-form-urlencoded",
    );
  });

  it("preserves the original query string", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(
      authRequest("callback/google", { search: "?code=abc&state=x%20y" }),
      context(["callback", "google"]),
    );

    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      `${API_ORIGIN}/api/auth/callback/google?code=abc&state=x%20y`,
    );
  });

  it("forwards origin and cookie headers", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(
      authRequest("get-session", {
        headers: {
          origin: FRONTEND_ORIGIN,
          cookie: "better-auth.session_token=abc123",
        },
      }),
      context(["get-session"]),
    );

    const [, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init!.headers);
    expect(forwarded.get("origin")).toBe(FRONTEND_ORIGIN);
    expect(forwarded.get("cookie")).toBe("better-auth.session_token=abc123");
  });

  it("uses an allowlist and drops unpinned headers", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(
      authRequest("get-session", {
        headers: {
          origin: FRONTEND_ORIGIN,
          "x-api-key": "leak-me",
          "x-forwarded-host": "evil.example",
          "x-forwarded-for": "203.0.113.9",
          authorization: "Bearer leak-me",
          host: "evil.example",
        },
      }),
      context(["get-session"]),
    );

    const [url, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init!.headers);
    expect(forwarded.get("origin")).toBe(FRONTEND_ORIGIN);
    expect(forwarded.get("x-api-key")).toBeNull();
    expect(forwarded.get("x-forwarded-host")).toBeNull();
    expect(forwarded.get("x-forwarded-for")).toBeNull();
    expect(forwarded.get("authorization")).toBeNull();
    // The upstream URL always comes from configuration, never from headers.
    expect(String(url)).toBe(`${API_ORIGIN}/api/auth/get-session`);
  });

  it("preserves the upstream status and body", async () => {
    stubFetch(
      new Response(JSON.stringify({ error: "invalid credentials" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    const response = await handler(
      authRequest("sign-in/email", { method: "POST", body: "{}" }),
      context(["sign-in", "email"]),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe("application/json");
    await expect(response.json()).resolves.toEqual({
      error: "invalid credentials",
    });
  });

  it("keeps multiple Set-Cookie headers separate", async () => {
    const upstream = new Response(null, { status: 200 });
    upstream.headers.append(
      "set-cookie",
      "better-auth.session_token=abc; Path=/; HttpOnly; SameSite=Lax",
    );
    upstream.headers.append(
      "set-cookie",
      "better-auth.state=def; Path=/; HttpOnly; SameSite=Lax; Expires=Wed, 21 Oct 2026 07:28:00 GMT",
    );
    stubFetch(upstream);

    const response = await handler(
      authRequest("sign-in/email", { method: "POST" }),
      context(["sign-in", "email"]),
    );

    expect(response.headers.getSetCookie()).toEqual([
      "better-auth.session_token=abc; Path=/; HttpOnly; SameSite=Lax",
      "better-auth.state=def; Path=/; HttpOnly; SameSite=Lax; Expires=Wed, 21 Oct 2026 07:28:00 GMT",
    ]);
  });

  it("returns a generic 502 when the upstream is unreachable", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError(
        `fetch failed: connect ECONNREFUSED ${API_ORIGIN}/api/auth/get-session`,
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await handler(
      authRequest("get-session", {
        headers: { cookie: "better-auth.session_token=secret" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(body).not.toContain("ECONNREFUSED");
    expect(body).not.toContain(API_ORIGIN);
    expect(body).not.toContain("secret");
    expect(console.error).toHaveBeenCalledWith(
      "auth proxy: upstream request failed",
    );
  });

  it("aborts the upstream request when the timeout elapses", async () => {
    let forwardedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init!.signal!;
          forwardedSignal = signal;
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const timedHandler = createAuthProxyHandler(createLocalEnv(), {
      upstreamTimeoutMs: 50,
    });

    const response = await timedHandler(
      authRequest("get-session"),
      context(["get-session"]),
    );

    expect(forwardedSignal?.aborted).toBe(true);
    expect((forwardedSignal?.reason as DOMException).name).toBe("TimeoutError");
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "authentication service unavailable",
    });
  });

  it("uses the 10-second upstream timeout by default", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(authRequest("get-session"), context(["get-session"]));

    const [, init] = fetchMock.mock.calls[0]!;
    expect(AUTH_PROXY_UPSTREAM_TIMEOUT_MS).toBe(10_000);
    expect(init!.signal).toBeInstanceOf(AbortSignal);
    expect(init!.signal!.aborted).toBe(false);
  });

  it("does not forward unsupported methods", async () => {
    const fetchMock = stubFetch(Response.json({}));

    const response = await handler(
      authRequest("get-session", { method: "PUT" }),
      context(["get-session"]),
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, POST, OPTIONS");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects path segments that would change the upstream path", async () => {
    const fetchMock = stubFetch(Response.json({}));

    for (const path of [[".."], ["."], ["a/../b"], ["a%2Fb"]]) {
      const response = await handler(
        authRequest("get-session"),
        context(path),
      );
      expect(response.status).toBe(400);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("defaults to no-store and preserves an upstream cache policy", async () => {
    stubFetch(Response.json({}));
    const uncached = await handler(
      authRequest("get-session"),
      context(["get-session"]),
    );
    expect(uncached.headers.get("cache-control")).toBe("no-store");

    stubFetch(
      new Response("{}", {
        status: 200,
        headers: { "cache-control": "private, max-age=0" },
      }),
    );
    const cached = await handler(
      authRequest("get-session"),
      context(["get-session"]),
    );
    expect(cached.headers.get("cache-control")).toBe("private, max-age=0");
  });
});

describe("auth proxy request body limits", () => {
  const handler = createAuthProxyHandler(createLocalEnv());

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects a declared Content-Length above 64 KiB before reading the body", async () => {
    expect(AUTH_PROXY_MAX_REQUEST_BODY_BYTES).toBe(65_536);
    const fetchMock = stubFetch(Response.json({}));
    const body = "x".repeat(AUTH_PROXY_MAX_REQUEST_BODY_BYTES + 1);
    const request = authRequest("sign-up/email", {
      method: "POST",
      body,
      headers: { "content-length": String(body.length) },
    });
    expect(request.headers.get("content-length")).toBe("65537");

    const response = await handler(request, context(["sign-up", "email"]));

    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "request body too large",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an oversized body when Content-Length is absent", async () => {
    const fetchMock = stubFetch(Response.json({}));
    const request = authRequest("sign-up/email", {
      method: "POST",
      body: "x".repeat(AUTH_PROXY_MAX_REQUEST_BODY_BYTES + 1),
    });
    expect(request.headers.get("content-length")).toBeNull();

    const response = await handler(request, context(["sign-up", "email"]));

    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "request body too large",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards a body of exactly 64 KiB", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const body = "x".repeat(AUTH_PROXY_MAX_REQUEST_BODY_BYTES);

    const response = await handler(
      authRequest("sign-up/email", { method: "POST", body }),
      context(["sign-up", "email"]),
    );

    expect(response.status).toBe(200);
    const [, init] = fetchMock.mock.calls[0]!;
    expect((init!.body as ArrayBuffer).byteLength).toBe(65_536);
  });

  it("stops reading an oversized chunked body and cancels the stream", async () => {
    const fetchMock = stubFetch(Response.json({}));
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Never-ending stream: the handler must stop reading on its own, and
        // the test would never finish if it tried to drain the whole body.
        controller.enqueue(new Uint8Array(4_096).fill(120));
      },
      cancel() {
        cancelled = true;
      },
    });

    const response = await handler(
      streamRequest("sign-up/email", stream),
      context(["sign-up", "email"]),
    );

    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cancelled).toBe(true);
  });

  it("returns a generic 400 when the incoming stream fails", async () => {
    const fetchMock = stubFetch(Response.json({}));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error(`client disconnected at ${API_ORIGIN}`));
      },
    });

    const response = await handler(
      streamRequest("sign-in/email", stream),
      context(["sign-in", "email"]),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: "invalid request body" });
    expect(text).not.toContain("client disconnected");
    expect(text).not.toContain(API_ORIGIN);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("auth proxy upstream body failures", () => {
  const encoder = new TextEncoder();
  const handler = createAuthProxyHandler(createLocalEnv());

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns 502 when the upstream body fails after headers arrive", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"partial":'));
        controller.error(new Error(`socket hang up at ${API_ORIGIN}`));
      },
    });
    stubFetch(
      new Response(stream, {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const response = await handler(
      authRequest("get-session"),
      context(["get-session"]),
    );

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      error: "authentication service unavailable",
    });
    expect(text).not.toContain("socket hang up");
    expect(text).not.toContain(API_ORIGIN);
    expect(console.error).toHaveBeenCalledWith(
      "auth proxy: upstream request failed",
    );
  });

  it("returns 502 when the upstream body times out after headers arrive", async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) => {
        const signal = init!.signal!;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('{"partial":'));
            signal.addEventListener(
              "abort",
              () => {
                try {
                  controller.error(signal.reason);
                } catch {
                  // The proxy already released the stream.
                }
              },
              { once: true },
            );
          },
        });
        return Promise.resolve(
          new Response(stream, { status: 200 }),
        );
      },
    );
    vi.stubGlobal("fetch", fetchMock);
    const timedHandler = createAuthProxyHandler(createLocalEnv(), {
      upstreamTimeoutMs: 50,
    });

    const response = await timedHandler(
      authRequest("get-session"),
      context(["get-session"]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "authentication service unavailable",
    });
  });
});

describe("auth proxy configuration", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["missing", undefined],
    ["blank", "   "],
    ["not a URL", "not-a-url"],
    ["wrong protocol", "ftp://127.0.0.1:3001"],
    ["with a path", "http://127.0.0.1:3001/api"],
    ["with credentials", "http://user:pass@127.0.0.1:3001"],
  ])("refuses a %s API base URL", async (_label, value) => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createAuthProxyHandler(
      createLocalEnv({ API_BASE_URL: value }),
    );

    const response = await handler(
      authRequest("get-session"),
      context(["get-session"]),
    );

    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toBe(
      JSON.stringify({ error: "authentication proxy is not configured" }),
    );
    if (value) {
      expect(body).not.toContain(value);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function createVercelEnv(overrides: Record<string, string | undefined> = {}) {
  const vars: Record<string, string | undefined> = {
    VERCEL: "1",
    API_BASE_URL: HTTPS_API_ORIGIN,
    AUTH_PROXY_CLIENT_IP_SECRET: TEST_SIGNING_SECRET,
    ...overrides,
  };
  return (name: string) => vars[name];
}

function createSelfHostedProductionEnv(
  overrides: Record<string, string | undefined> = {},
) {
  const vars: Record<string, string | undefined> = {
    NODE_ENV: "production",
    API_BASE_URL: HTTPS_API_ORIGIN,
    AUTH_PROXY_CLIENT_IP_SECRET: TEST_SIGNING_SECRET,
    ...overrides,
  };
  return (name: string) => vars[name];
}

describe("auth proxy Vercel client-IP signing & rate-limit headers", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("signs canonical client IP, method, and pathname when running on Vercel", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const handler = createAuthProxyHandler(createVercelEnv(), {
      now: () => FIXED_NOW_MS,
    });

    const response = await handler(
      authRequest("sign-in/email", {
        method: "POST",
        search: "?callbackURL=%2Fdashboard",
        body: JSON.stringify({ email: "user@example.com", password: "secret-password" }),
        headers: {
          "content-type": "application/json",
          cookie: "better-auth.csrf=xyz",
          origin: FRONTEND_ORIGIN,
          "x-vercel-forwarded-for": "::ffff:203.0.113.42",
        },
      }),
      context(["sign-in", "email"]),
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      `${HTTPS_API_ORIGIN}/api/auth/sign-in/email?callbackURL=%2Fdashboard`,
    );

    const forwarded = new Headers(init!.headers);
    expect(forwarded.get("cookie")).toBe("better-auth.csrf=xyz");
    expect(forwarded.get("origin")).toBe(FRONTEND_ORIGIN);
    expect(forwarded.get(CLIENT_IP_HEADER)).toBe("203.0.113.42");
    expect(forwarded.get(CLIENT_IP_TIMESTAMP_HEADER)).toBe("1700000000");

    const verification = verifyClientIpSignature({
      ipHeader: forwarded.get(CLIENT_IP_HEADER) ?? undefined,
      timestampHeader: forwarded.get(CLIENT_IP_TIMESTAMP_HEADER) ?? undefined,
      signatureHeader: forwarded.get(CLIENT_IP_SIGNATURE_HEADER) ?? undefined,
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: TEST_SIGNING_SECRET,
      nowMs: FIXED_NOW_MS,
    });
    expect(verification).toEqual({
      valid: true,
      canonicalIp: "203.0.113.42",
      timestampSeconds: 1_700_000_000,
      matchedSecret: "current",
    });
  });

  it("respects Vercel client-IP header priority: x-vercel-forwarded-for > x-real-ip > x-forwarded-for", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const handler = createAuthProxyHandler(createVercelEnv(), {
      now: () => FIXED_NOW_MS,
    });

    // 1. All three present -> x-vercel-forwarded-for wins.
    await handler(
      authRequest("get-session", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-real-ip": "198.51.100.20",
          "x-forwarded-for": "192.0.2.30",
        },
      }),
      context(["get-session"]),
    );
    expect(
      new Headers(fetchMock.mock.calls[0]![1]!.headers).get(CLIENT_IP_HEADER),
    ).toBe("203.0.113.10");

    // 2. x-real-ip wins when x-vercel-forwarded-for is absent.
    await handler(
      authRequest("get-session", {
        headers: {
          "x-real-ip": "198.51.100.20",
          "x-forwarded-for": "192.0.2.30",
        },
      }),
      context(["get-session"]),
    );
    expect(
      new Headers(fetchMock.mock.calls[1]![1]!.headers).get(CLIENT_IP_HEADER),
    ).toBe("198.51.100.20");

    // 3. Single-value x-forwarded-for used when the higher-priority headers are absent.
    await handler(
      authRequest("get-session", {
        headers: {
          "x-forwarded-for": "2001:DB8::1",
        },
      }),
      context(["get-session"]),
    );
    expect(
      new Headers(fetchMock.mock.calls[2]![1]!.headers).get(CLIENT_IP_HEADER),
    ).toBe("2001:db8::1");
  });

  it.each([
    ["missing all IP headers", {}],
    ["invalid IP", { "x-vercel-forwarded-for": "not-an-ip" }],
    ["leading-zero IPv4", { "x-real-ip": "01.2.3.4" }],
    ["blank highest-priority header", { "x-vercel-forwarded-for": "   ", "x-real-ip": "203.0.113.10" }],
    ["comma-separated x-forwarded-for", { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }],
    [
      "comma-separated x-vercel-forwarded-for even when x-real-ip is single",
      { "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1", "x-real-ip": "203.0.113.10" },
    ],
  ])("fails closed in Vercel when client IP header is %s", async (_label, headers) => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createAuthProxyHandler(createVercelEnv(), {
      now: () => FIXED_NOW_MS,
    });

    const response = await handler(
      authRequest("sign-in/email", { method: "POST", body: "{}", headers }),
      context(["sign-in", "email"]),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();

    const logCalls = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logCalls).not.toContain("203.0.113.10");
    expect(logCalls).not.toContain(TEST_SIGNING_SECRET);
  });

  it.each([
    ["missing", undefined],
    ["blank", ""],
    ["whitespace-padded", ` ${TEST_SIGNING_SECRET}`],
    ["too short", "short-secret"],
  ])("fails closed in Vercel when signing secret is %s", async (_label, secret) => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createAuthProxyHandler(
      createVercelEnv({ AUTH_PROXY_CLIENT_IP_SECRET: secret }),
      { now: () => FIXED_NOW_MS },
    );

    const response = await handler(
      authRequest("get-session", {
        headers: { "x-vercel-forwarded-for": "203.0.113.10" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();

    const text = await response.text();
    const logCalls = vi.mocked(console.error).mock.calls.flat().join(" ");
    if (secret && secret.trim().length > 0) {
      expect(text).not.toContain(secret);
      expect(logCalls).not.toContain(secret);
    }
    expect(logCalls).not.toContain("203.0.113.10");
  });

  it("fails closed in Vercel when API_BASE_URL is not HTTPS", async () => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createAuthProxyHandler(
      createVercelEnv({ API_BASE_URL: "http://api.shadowapi.example" }),
      { now: () => FIXED_NOW_MS },
    );

    const response = await handler(
      authRequest("get-session", {
        headers: { "x-vercel-forwarded-for": "203.0.113.10" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
    const text = await response.text();
    expect(text).toBe(
      JSON.stringify({ error: "authentication proxy is not configured" }),
    );
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain(
      "api.shadowapi.example",
    );
  });

  it("strips spoofed forwarding, Vercel, ShadowAPI, and host headers while binding method and pathname", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const handler = createAuthProxyHandler(createVercelEnv(), {
      now: () => FIXED_NOW_MS,
    });

    await handler(
      authRequest("sign-in/email", {
        method: "OPTIONS",
        headers: {
          host: "spoofed.example",
          "x-forwarded-for": "198.51.100.77",
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "http",
          "x-real-ip": "198.51.100.88",
          "x-vercel-forwarded-for": "203.0.113.55",
          "x-vercel-ip-country": "US",
          "x-shadowapi-client-ip": "192.0.2.99",
          "x-shadowapi-client-ip-ts": "999",
          "x-shadowapi-client-ip-sig": "v1=" + "a".repeat(64),
          "x-shadowapi-verified-ip": "192.0.2.99",
        },
      }),
      context(["sign-in", "email"]),
    );

    const [, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init!.headers);

    expect(forwarded.get("host")).toBeNull();
    expect(forwarded.get("x-forwarded-for")).toBeNull();
    expect(forwarded.get("x-forwarded-host")).toBeNull();
    expect(forwarded.get("x-forwarded-proto")).toBeNull();
    expect(forwarded.get("x-real-ip")).toBeNull();
    expect(forwarded.get("x-vercel-forwarded-for")).toBeNull();
    expect(forwarded.get("x-vercel-ip-country")).toBeNull();
    expect(forwarded.get(VERIFIED_CLIENT_IP_HEADER)).toBeNull();

    expect(forwarded.get(CLIENT_IP_HEADER)).toBe("203.0.113.55");
    expect(forwarded.get(CLIENT_IP_TIMESTAMP_HEADER)).toBe("1700000000");

    // Valid for OPTIONS + /api/auth/sign-in/email, fails for wrong method/path.
    expect(
      verifyClientIpSignature({
        ipHeader: forwarded.get(CLIENT_IP_HEADER) ?? undefined,
        timestampHeader: forwarded.get(CLIENT_IP_TIMESTAMP_HEADER) ?? undefined,
        signatureHeader: forwarded.get(CLIENT_IP_SIGNATURE_HEADER) ?? undefined,
        method: "OPTIONS",
        pathname: "/api/auth/sign-in/email",
        secret: TEST_SIGNING_SECRET,
        nowMs: FIXED_NOW_MS,
      }).valid,
    ).toBe(true);

    expect(
      verifyClientIpSignature({
        ipHeader: forwarded.get(CLIENT_IP_HEADER) ?? undefined,
        timestampHeader: forwarded.get(CLIENT_IP_TIMESTAMP_HEADER) ?? undefined,
        signatureHeader: forwarded.get(CLIENT_IP_SIGNATURE_HEADER) ?? undefined,
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: TEST_SIGNING_SECRET,
        nowMs: FIXED_NOW_MS,
      }).valid,
    ).toBe(false);

    expect(
      verifyClientIpSignature({
        ipHeader: forwarded.get(CLIENT_IP_HEADER) ?? undefined,
        timestampHeader: forwarded.get(CLIENT_IP_TIMESTAMP_HEADER) ?? undefined,
        signatureHeader: forwarded.get(CLIENT_IP_SIGNATURE_HEADER) ?? undefined,
        method: "OPTIONS",
        pathname: "/api/auth/get-session",
        secret: TEST_SIGNING_SECRET,
        nowMs: FIXED_NOW_MS,
      }).valid,
    ).toBe(false);
  });

  it("forwards Retry-After and RateLimit-* headers alongside Set-Cookie on 429 responses", async () => {
    const upstream = new Response(
      JSON.stringify({ error: "Too Many Requests" }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": "42",
          "ratelimit-limit": "15",
          "ratelimit-remaining": "0",
          "ratelimit-reset": "42",
        },
      },
    );
    upstream.headers.append(
      "set-cookie",
      "better-auth.session_token=abc; Path=/; HttpOnly",
    );
    stubFetch(upstream);

    const handler = createAuthProxyHandler(createVercelEnv(), {
      now: () => FIXED_NOW_MS,
    });

    const response = await handler(
      authRequest("sign-in/email", {
        method: "POST",
        body: "{}",
        headers: { "x-vercel-forwarded-for": "203.0.113.10" },
      }),
      context(["sign-in", "email"]),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("ratelimit-limit")).toBe("15");
    expect(response.headers.get("ratelimit-remaining")).toBe("0");
    expect(response.headers.get("ratelimit-reset")).toBe("42");
    expect(response.headers.getSetCookie()).toEqual([
      "better-auth.session_token=abc; Path=/; HttpOnly",
    ]);
  });

  it("keeps non-Vercel local development unsigned and strips spoofed proxy/ShadowAPI headers", async () => {
    const fetchMock = stubFetch(Response.json({ session: null }));
    const handler = createAuthProxyHandler((name) =>
      name === "API_BASE_URL" ? API_ORIGIN : undefined,
    );

    const response = await handler(
      authRequest("get-session", {
        headers: {
          "x-vercel-forwarded-for": "203.0.113.10",
          "x-real-ip": "203.0.113.10",
          "x-shadowapi-client-ip": "203.0.113.10",
          "x-shadowapi-client-ip-ts": "1700000000",
          "x-shadowapi-client-ip-sig": "v1=" + "0".repeat(64),
          "x-shadowapi-verified-ip": "203.0.113.10",
        },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/auth/get-session`);
    const forwarded = new Headers(init!.headers);
    expect(forwarded.get("x-vercel-forwarded-for")).toBeNull();
    expect(forwarded.get("x-real-ip")).toBeNull();
    expect(forwarded.get(CLIENT_IP_HEADER)).toBeNull();
    expect(forwarded.get(CLIENT_IP_TIMESTAMP_HEADER)).toBeNull();
    expect(forwarded.get(CLIENT_IP_SIGNATURE_HEADER)).toBeNull();
    expect(forwarded.get(VERIFIED_CLIENT_IP_HEADER)).toBeNull();
  });
});

describe("auth proxy self-hosted production signing", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("signs proxied authentication requests when NODE_ENV is production without VERCEL", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const handler = createAuthProxyHandler(createSelfHostedProductionEnv(), {
      now: () => FIXED_NOW_MS,
    });

    const response = await handler(
      authRequest("get-session", {
        headers: { "x-real-ip": "203.0.113.42" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init!.headers);
    expect(forwarded.get(CLIENT_IP_HEADER)).toBe("203.0.113.42");
    expect(forwarded.get(CLIENT_IP_TIMESTAMP_HEADER)).toBe("1700000000");

    expect(
      verifyClientIpSignature({
        ipHeader: forwarded.get(CLIENT_IP_HEADER) ?? undefined,
        timestampHeader: forwarded.get(CLIENT_IP_TIMESTAMP_HEADER) ?? undefined,
        signatureHeader: forwarded.get(CLIENT_IP_SIGNATURE_HEADER) ?? undefined,
        method: "GET",
        pathname: "/api/auth/get-session",
        secret: TEST_SIGNING_SECRET,
        nowMs: FIXED_NOW_MS,
      }),
    ).toMatchObject({ valid: true, canonicalIp: "203.0.113.42" });
  });

  it("fails closed without a proxy secret in self-hosted production", async () => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createAuthProxyHandler(
      createSelfHostedProductionEnv({ AUTH_PROXY_CLIENT_IP_SECRET: undefined }),
      { now: () => FIXED_NOW_MS },
    );

    const response = await handler(
      authRequest("get-session", {
        headers: { "x-real-ip": "203.0.113.42" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await response.text()).toBe(
      JSON.stringify({ error: "authentication proxy is not configured" }),
    );
  });
});
