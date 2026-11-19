import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as route from "./route";

const API_ORIGIN = "http://127.0.0.1:3001";
const FRONTEND_ORIGIN = "http://localhost:3000";

function stubFetch(response: Response) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => response,
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("/api/account route module", () => {
  const originalEnv = process.env.API_BASE_URL;

  beforeEach(() => {
    process.env.API_BASE_URL = API_ORIGIN;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env.API_BASE_URL = originalEnv;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("exports correct Next.js route segment configs", () => {
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });

  it("exports DELETE and OPTIONS handlers as functions", () => {
    expect(typeof route.DELETE).toBe("function");
    expect(typeof route.OPTIONS).toBe("function");
  });

  it("handles DELETE on /api/account through the exported route handler", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));

    const request = new Request(`${FRONTEND_ORIGIN}/api/account`, {
      method: "DELETE",
      headers: { cookie: "better-auth.session_token=test-session-token" },
    });
    const response = await route.DELETE(request);

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/account`);
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("cookie")).toBe(
      "better-auth.session_token=test-session-token",
    );
  });

  it("handles unauthenticated DELETE returning 401 through the exported route handler", async () => {
    const fetchMock = stubFetch(
      Response.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401 },
      ),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/account`, {
      method: "DELETE",
    });
    const response = await route.DELETE(request);

    expect(response.status).toBe(401);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/account`);
    expect(init?.method).toBe("DELETE");
    await expect(response.json()).resolves.toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });
  });

  it("handles OPTIONS through the exported route handler", async () => {
    const fetchMock = stubFetch(
      new Response(null, {
        status: 204,
        headers: { allow: "DELETE, OPTIONS" },
      }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/account`, {
      method: "OPTIONS",
    });
    const response = await route.OPTIONS(request);

    expect(response.status).toBe(204);
    expect(response.headers.get("allow")).toBe("DELETE, OPTIONS");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/account`);
    expect(init?.method).toBe("OPTIONS");
  });
});
