import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createManagementProxyHandler,
  MANAGEMENT_PROXY_MAX_REQUEST_BODY_BYTES,
  MANAGEMENT_PROXY_UPSTREAM_TIMEOUT_MS,
} from "./management-proxy";

const API_ORIGIN = "http://127.0.0.1:3001";
const FRONTEND_ORIGIN = "http://localhost:3000";

function context(path?: string[]) {
  return { params: Promise.resolve({ path }) };
}

function managementRequest(
  path = "",
  init?: RequestInit & { search?: string },
): Request {
  const { search = "", ...requestInit } = init ?? {};
  const suffix = path ? `/${path}` : "";
  return new Request(
    `${FRONTEND_ORIGIN}/api/projects${suffix}${search}`,
    requestInit,
  );
}

function streamRequest(
  path: string,
  body: ReadableStream<Uint8Array>,
  headers?: HeadersInit,
): Request {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    duplex: "half",
    headers,
  };
  return managementRequest(path, init);
}

function stubFetch(response: Response) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => response,
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("management proxy forwarding", () => {
  const handler = createManagementProxyHandler(() => API_ORIGIN);

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("forwards GET requests to the root /api/projects endpoint when path is empty", async () => {
    const fetchMock = stubFetch(Response.json({ projects: [] }));

    const response = await handler(managementRequest(), context([]));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects`);
    expect(init).toMatchObject({
      method: "GET",
      redirect: "manual",
      cache: "no-store",
    });
    expect(response.status).toBe(200);
  });

  it("forwards GET requests when context params path is undefined", async () => {
    const fetchMock = stubFetch(Response.json({ projects: [] }));

    const response = await handler(managementRequest(), context(undefined));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects`);
    expect(response.status).toBe(200);
  });

  it("forwards nested project subpaths and preserves query parameters", async () => {
    const fetchMock = stubFetch(Response.json({ id: "proj_1" }));

    await handler(
      managementRequest("proj_1/endpoints", { search: "?limit=10&page=2" }),
      context(["proj_1", "endpoints"]),
    );

    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      `${API_ORIGIN}/api/projects/proj_1/endpoints?limit=10&page=2`,
    );
  });

  it("forwards POST, PATCH, and DELETE requests with their bodies", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const jsonBody = JSON.stringify({ name: "Project Alpha" });

    for (const method of ["POST", "PATCH", "DELETE"]) {
      fetchMock.mockClear();
      const response = await handler(
        managementRequest("proj_1", {
          method,
          body: jsonBody,
          headers: { "content-type": "application/json" },
        }),
        context(["proj_1"]),
      );

      expect(response.status).toBe(200);
      const [, init] = fetchMock.mock.calls[0]!;
      expect(init?.method).toBe(method);
      expect(new TextDecoder().decode(init?.body as ArrayBuffer)).toBe(jsonBody);
      expect(new Headers(init?.headers).get("content-type")).toBe(
        "application/json",
      );
    }
  });

  it("forwards OPTIONS requests and returns upstream allow headers", async () => {
    const upstream = new Response(null, {
      status: 200,
      headers: {
        allow: "GET, HEAD, POST, OPTIONS",
      },
    });
    const fetchMock = stubFetch(upstream);

    const response = await handler(
      managementRequest("proj_1", { method: "OPTIONS" }),
      context(["proj_1"]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.headers.get("allow")).toBe("GET, HEAD, POST, OPTIONS");
  });

  it("forwards HEAD requests without a body and returns bodyless response", async () => {
    const upstream = new Response("upstream-body-that-should-be-stripped", {
      status: 200,
      headers: {
        "content-type": "application/json",
        "content-length": "37",
      },
    });
    const fetchMock = stubFetch(upstream);

    const response = await handler(
      managementRequest("proj_1", { method: "HEAD" }),
      context(["proj_1"]),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe("HEAD");
    expect(init?.body).toBeUndefined();
    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
  });

  it("rejects unsupported HTTP methods with 405 Method Not Allowed", async () => {
    const fetchMock = stubFetch(Response.json({}));

    for (const method of ["PUT", "SEARCH", "PROPFIND"]) {
      fetchMock.mockClear();
      const response = await handler(
        managementRequest("proj_1", { method }),
        context(["proj_1"]),
      );

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe(
        "GET, POST, PATCH, DELETE, HEAD, OPTIONS",
      );
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("rejects request bodies on GET and HEAD requests", async () => {
    const fetchMock = stubFetch(Response.json({}));

    const responseGet = await handler(
      managementRequest("proj_1", {
        method: "GET",
        headers: { "content-length": "15" },
      }),
      context(["proj_1"]),
    );
    expect(responseGet.status).toBe(400);
    await expect(responseGet.json()).resolves.toEqual({
      error: "request body not allowed for GET",
    });

    const responseHead = await handler(
      managementRequest("proj_1", {
        method: "HEAD",
        headers: { "content-length": "10" },
      }),
      context(["proj_1"]),
    );
    expect(responseHead.status).toBe(400);
    await expect(responseHead.json()).resolves.toEqual({
      error: "request body not allowed for HEAD",
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards allowlisted request headers including cookies and origin", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(
      managementRequest("proj_1", {
        headers: {
          accept: "application/json",
          "accept-language": "en-US,en;q=0.9",
          cookie: "better-auth.session_token=test-session-token",
          origin: FRONTEND_ORIGIN,
          referer: `${FRONTEND_ORIGIN}/dashboard`,
          "user-agent": "Mozilla/5.0 TestBrowser",
        },
      }),
      context(["proj_1"]),
    );

    const [, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init?.headers);
    expect(forwarded.get("accept")).toBe("application/json");
    expect(forwarded.get("accept-language")).toBe("en-US,en;q=0.9");
    expect(forwarded.get("cookie")).toBe(
      "better-auth.session_token=test-session-token",
    );
    expect(forwarded.get("origin")).toBe(FRONTEND_ORIGIN);
    expect(forwarded.get("referer")).toBe(`${FRONTEND_ORIGIN}/dashboard`);
    expect(forwarded.get("user-agent")).toBe("Mozilla/5.0 TestBrowser");
  });

  it("drops non-allowlisted headers such as host and x-forwarded-*", async () => {
    const fetchMock = stubFetch(Response.json({}));

    await handler(
      managementRequest("proj_1", {
        headers: {
          authorization: "Bearer secret-token",
          host: "evil.example.com",
          "x-api-key": "secret-key",
          "x-forwarded-for": "198.51.100.1",
          "x-forwarded-host": "evil.example.com",
          "x-forwarded-proto": "https",
        },
      }),
      context(["proj_1"]),
    );

    const [, init] = fetchMock.mock.calls[0]!;
    const forwarded = new Headers(init?.headers);
    expect(forwarded.get("authorization")).toBeNull();
    expect(forwarded.get("host")).toBeNull();
    expect(forwarded.get("x-api-key")).toBeNull();
    expect(forwarded.get("x-forwarded-for")).toBeNull();
    expect(forwarded.get("x-forwarded-host")).toBeNull();
    expect(forwarded.get("x-forwarded-proto")).toBeNull();
  });

  it("filters response headers and preserves upstream caching headers", async () => {
    const upstream = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "private, max-age=60",
        "content-language": "en",
        expires: "Thu, 01 Dec 2026 16:00:00 GMT",
        pragma: "no-cache",
        vary: "Accept-Encoding",
        server: "InternalServer/1.0",
        "x-powered-by": "Express",
      },
    });
    stubFetch(upstream);

    const response = await handler(managementRequest(), context([]));

    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("private, max-age=60");
    expect(response.headers.get("content-language")).toBe("en");
    expect(response.headers.get("expires")).toBe(
      "Thu, 01 Dec 2026 16:00:00 GMT",
    );
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("server")).toBeNull();
    expect(response.headers.get("x-powered-by")).toBeNull();
  });

  it("preserves multiple Set-Cookie headers individually", async () => {
    const upstream = new Response(null, { status: 200 });
    upstream.headers.append(
      "set-cookie",
      "better-auth.session_token=token1; Path=/; HttpOnly; SameSite=Lax",
    );
    upstream.headers.append(
      "set-cookie",
      "better-auth.state=token2; Path=/; HttpOnly; SameSite=Lax",
    );
    stubFetch(upstream);

    const response = await handler(managementRequest(), context([]));

    expect(response.headers.getSetCookie()).toEqual([
      "better-auth.session_token=token1; Path=/; HttpOnly; SameSite=Lax",
      "better-auth.state=token2; Path=/; HttpOnly; SameSite=Lax",
    ]);
  });
});

describe("management proxy path validation and traversal defense", () => {
  const handler = createManagementProxyHandler(() => API_ORIGIN);

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["dot segment", ["."]],
    ["double dot segment", [".."]],
    ["traversal attempt", ["..", "admin"]],
    ["embedded slash", ["a/../b"]],
    ["percent encoded slash", ["a%2Fb"]],
    ["percent encoded dot", ["%2e%2e"]],
    ["backslash", ["path\\traversal"]],
    ["null byte", ["path\0danger"]],
    ["empty string segment", [""]],
  ])("rejects path traversal or invalid segment: %s", async (_label, segments) => {
    const fetchMock = stubFetch(Response.json({}));

    const response = await handler(
      managementRequest("ignored"),
      context(segments),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "invalid management path",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("management proxy request body limits and streaming", () => {
  const handler = createManagementProxyHandler(() => API_ORIGIN);

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("rejects declared Content-Length exceeding 8 MiB immediately", async () => {
    const fetchMock = stubFetch(Response.json({}));
    const declaredTooLarge = String(
      MANAGEMENT_PROXY_MAX_REQUEST_BODY_BYTES + 1,
    );

    const response = await handler(
      managementRequest("", {
        method: "POST",
        headers: { "content-length": declaredTooLarge },
      }),
      context([]),
    );

    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "request body too large",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed Content-Length header with 400", async () => {
    const fetchMock = stubFetch(Response.json({}));

    for (const badLength of ["abc", "-1", "1.5", "1e5", ""]) {
      fetchMock.mockClear();
      const response = await handler(
        managementRequest("", {
          method: "POST",
          headers: { "content-length": badLength },
        }),
        context([]),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        error: "invalid content-length header",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("enforces body budget on chunked requests and cancels incoming reader", async () => {
    const lowLimitHandler = createManagementProxyHandler(() => API_ORIGIN, {
      maxRequestBodyBytes: 1024,
    });
    const fetchMock = stubFetch(Response.json({}));

    let readerCancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(512).fill(65));
      },
      cancel() {
        readerCancelled = true;
      },
    });

    const response = await lowLimitHandler(
      streamRequest("", stream),
      context([]),
    );

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: "request body too large",
    });
    expect(readerCancelled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 400 if the incoming request stream errors", async () => {
    const fetchMock = stubFetch(Response.json({}));

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("client connection aborted unexpectedly"));
      },
    });

    const response = await handler(streamRequest("", stream), context([]));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid request body",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("management proxy response streaming and bodyless statuses", () => {
  const handler = createManagementProxyHandler(() => API_ORIGIN);

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("streams upstream response body directly to the client without buffering", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("chunk1;"));
        controller.enqueue(encoder.encode("chunk2;"));
        controller.close();
      },
    });
    stubFetch(
      new Response(stream, {
        status: 200,
        headers: { "content-type": "text/plain" },
      }),
    );

    const response = await handler(managementRequest(), context([]));

    expect(response.status).toBe(200);
    expect(response.body).toBeInstanceOf(ReadableStream);
    const text = await response.text();
    expect(text).toBe("chunk1;chunk2;");
  });

  it.each([204, 205, 304])(
    "returns null body and cancels upstream stream for status %i",
    async (status) => {
      let streamCancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("data"));
        },
        cancel() {
          streamCancelled = true;
        },
      });

      const upstream = new Response(null, { status });
      // Attach body manually for testing stream cancellation
      Object.defineProperty(upstream, "body", { value: stream });
      stubFetch(upstream);

      const response = await handler(managementRequest(), context([]));

      expect(response.status).toBe(status);
      expect(response.body).toBeNull();
      expect(streamCancelled).toBe(true);
    },
  );
});

describe("management proxy timeouts, cancellation, and network failures", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns 504 when upstream request times out before headers arrive", async () => {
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

    const timedHandler = createManagementProxyHandler(() => API_ORIGIN, {
      upstreamTimeoutMs: 25,
    });

    const response = await timedHandler(managementRequest(), context([]));

    expect(forwardedSignal?.aborted).toBe(true);
    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toEqual({
      error: "management service timed out",
    });
    expect(console.error).toHaveBeenCalledWith(
      "management proxy: upstream request timed out",
    );
  });

  it("aborts the response stream if the upstream timeout elapses while streaming body chunks", async () => {
    const encoder = new TextEncoder();
    let streamAborted = false;

    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode("initial chunk;"));
          signal?.addEventListener(
            "abort",
            () => {
              streamAborted = true;
              try {
                controller.error(signal.reason);
              } catch {
                // Stream might already be errored or closed.
              }
            },
            { once: true },
          );
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const timedHandler = createManagementProxyHandler(() => API_ORIGIN, {
      upstreamTimeoutMs: 30,
    });

    const response = await timedHandler(managementRequest(), context([]));

    // Headers arrived and status 200 was committed before timeout
    expect(response.status).toBe(200);
    expect(response.body).toBeInstanceOf(ReadableStream);

    // Consuming the body stream rejects once the timeout signal fires and errors the stream
    await expect(response.text()).rejects.toThrow();
    expect(streamAborted).toBe(true);
  });

  it("uses the 30-second upstream timeout by default", async () => {
    expect(MANAGEMENT_PROXY_UPSTREAM_TIMEOUT_MS).toBe(30_000);
    const fetchMock = stubFetch(Response.json({ ok: true }));
    const defaultHandler = createManagementProxyHandler(() => API_ORIGIN);

    await defaultHandler(managementRequest(), context([]));

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.signal?.aborted).toBe(false);
  });

  it("returns 502 when upstream is unreachable before response headers arrive", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError(`fetch failed: connect ECONNREFUSED ${API_ORIGIN}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const defaultHandler = createManagementProxyHandler(() => API_ORIGIN);
    const response = await defaultHandler(managementRequest(), context([]));

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      error: "management service unavailable",
    });
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).not.toContain(API_ORIGIN);
    expect(console.error).toHaveBeenCalledWith(
      "management proxy: upstream request failed",
    );
  });

  it("handles client cancellation gracefully with 499 without error logging", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init!.signal!;
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const defaultHandler = createManagementProxyHandler(() => API_ORIGIN);
    const requestPromise = defaultHandler(
      new Request(`${FRONTEND_ORIGIN}/api/projects`, {
        signal: controller.signal,
      }),
      context([]),
    );

    // Abort from client side while request is in flight
    controller.abort(new DOMException("client cancelled", "AbortError"));
    const response = await requestPromise;

    expect(response.status).toBe(499);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("handles already-aborted client requests immediately with 499", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = stubFetch(Response.json({}));
    const defaultHandler = createManagementProxyHandler(() => API_ORIGIN);

    const response = await defaultHandler(
      new Request(`${FRONTEND_ORIGIN}/api/projects`, {
        signal: controller.signal,
      }),
      context([]),
    );

    expect(response.status).toBe(499);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("management proxy configuration", () => {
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
    ["not a URL", "not-a-valid-url"],
    ["wrong protocol", "ftp://127.0.0.1:3001"],
    ["with a path", "http://127.0.0.1:3001/api/projects"],
    ["with credentials", "http://admin:pass@127.0.0.1:3001"],
    ["with query string", "http://127.0.0.1:3001?foo=bar"],
    ["with fragment", "http://127.0.0.1:3001#anchor"],
  ])("refuses %s API base URL and returns 500 without leaking config", async (_label, value) => {
    const fetchMock = stubFetch(Response.json({}));
    const handler = createManagementProxyHandler(() => value);

    const response = await handler(managementRequest(), context([]));

    expect(response.status).toBe(500);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({
      error: "management proxy is not configured",
    });
    if (value) {
      expect(body).not.toContain(value);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      "management proxy: API_BASE_URL is missing or invalid",
    );
  });
});

describe("management proxy with custom basePath (e.g. /api/account)", () => {
  const env = (name: string) =>
    name === "API_BASE_URL" ? "http://127.0.0.1:3001" : undefined;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("routes to custom basePath when path is empty (e.g. DELETE /api/account)", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    const handler = createManagementProxyHandler(env, {
      basePath: "/api/account",
    });

    const request = new Request("http://localhost:3000/api/account", {
      method: "DELETE",
      headers: { cookie: "better-auth.session_token=test-token" },
    });
    const response = await handler(request);

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:3001/api/account");
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("cookie")).toBe(
      "better-auth.session_token=test-token",
    );
  });

  it("preserves query parameters on custom basePath", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    const handler = createManagementProxyHandler(env, {
      basePath: "/api/account",
    });

    const request = new Request(
      "http://localhost:3000/api/account?dryRun=true&reason=cleanup",
      { method: "DELETE" },
    );
    const response = await handler(request);

    expect(response.status).toBe(204);
    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      "http://127.0.0.1:3001/api/account?dryRun=true&reason=cleanup",
    );
  });

  it("forwards upstream 401 Unauthorized for unauthenticated requests", async () => {
    const fetchMock = stubFetch(
      Response.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401 },
      ),
    );
    const handler = createManagementProxyHandler(env, {
      basePath: "/api/account",
    });

    const request = new Request("http://localhost:3000/api/account", {
      method: "DELETE",
    });
    const response = await handler(request);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });
  });

  it("forwards upstream Set-Cookie headers on account deletion", async () => {
    const headers = new Headers();
    headers.append(
      "set-cookie",
      "better-auth.session_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    );
    const fetchMock = stubFetch(new Response(null, { status: 204, headers }));
    const handler = createManagementProxyHandler(env, {
      basePath: "/api/account",
    });

    const request = new Request("http://localhost:3000/api/account", {
      method: "DELETE",
      headers: { cookie: "better-auth.session_token=active" },
    });
    const response = await handler(request);

    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toContain(
      "better-auth.session_token=",
    );
  });
});
