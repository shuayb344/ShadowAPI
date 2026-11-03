import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTH_PROXY_MAX_REQUEST_BODY_BYTES,
  AUTH_PROXY_UPSTREAM_TIMEOUT_MS,
  createAuthProxyHandler,
} from "./auth-proxy";

const API_ORIGIN = "http://127.0.0.1:3001";
const FRONTEND_ORIGIN = "http://localhost:3000";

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
  const handler = createAuthProxyHandler(() => API_ORIGIN);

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
    const timedHandler = createAuthProxyHandler(() => API_ORIGIN, {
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
  const handler = createAuthProxyHandler(() => API_ORIGIN);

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
  const handler = createAuthProxyHandler(() => API_ORIGIN);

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
    const timedHandler = createAuthProxyHandler(() => API_ORIGIN, {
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
    const handler = createAuthProxyHandler(() => value);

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
