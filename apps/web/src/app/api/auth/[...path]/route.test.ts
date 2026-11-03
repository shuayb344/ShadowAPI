import { afterEach, describe, expect, it, vi } from "vitest";

import * as route from "./route";

const API_ORIGIN = "http://127.0.0.1:3001";

function context(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

function stubFetch(response: Response) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => response,
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("GET /api/auth/[...path] route module", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("only exports the methods Better Auth needs", () => {
    expect(typeof route.GET).toBe("function");
    expect(typeof route.POST).toBe("function");
    expect(typeof route.OPTIONS).toBe("function");

    const exportedNames = Object.keys(route);
    expect(exportedNames).not.toContain("PUT");
    expect(exportedNames).not.toContain("PATCH");
    expect(exportedNames).not.toContain("DELETE");
    expect(exportedNames).not.toContain("HEAD");
  });

  it("keeps the route dynamic and server-only", () => {
    expect(route.dynamic).toBe("force-dynamic");
    expect(route.runtime).toBe("nodejs");
  });

  it("forwards through the real API_BASE_URL environment variable", async () => {
    vi.stubEnv("API_BASE_URL", API_ORIGIN);
    const fetchMock = stubFetch(Response.json({ session: null }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await route.GET(
      new Request("http://localhost:3000/api/auth/get-session", {
        headers: { origin: "http://localhost:3000", cookie: "session=abc" },
      }),
      context(["get-session"]),
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/auth/get-session`);
    expect(new Headers(init!.headers).get("cookie")).toBe("session=abc");
  });

  it("returns 500 instead of reaching out when API_BASE_URL is absent", async () => {
    vi.stubEnv("API_BASE_URL", "");
    const fetchMock = stubFetch(Response.json({}));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await route.POST(
      new Request("http://localhost:3000/api/auth/sign-out", {
        method: "POST",
      }),
      context(["sign-out"]),
    );

    expect(response.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
