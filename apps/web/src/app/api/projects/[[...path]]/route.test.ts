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

describe("/api/projects/[[...path]] route module", () => {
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

  it("exports all six expected HTTP method handlers as functions", () => {
    expect(typeof route.GET).toBe("function");
    expect(typeof route.POST).toBe("function");
    expect(typeof route.PATCH).toBe("function");
    expect(typeof route.DELETE).toBe("function");
    expect(typeof route.HEAD).toBe("function");
    expect(typeof route.OPTIONS).toBe("function");
  });

  it("handles GET on root /api/projects through the exported route handler", async () => {
    const fetchMock = stubFetch(
      Response.json({ projects: [{ id: "proj_1", name: "Default" }] }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects`, {
      method: "GET",
    });
    const response = await route.GET(request, {
      params: Promise.resolve({ path: undefined }),
    });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects`);
    expect(init?.method).toBe("GET");
    await expect(response.json()).resolves.toEqual({
      projects: [{ id: "proj_1", name: "Default" }],
    });
  });

  it("handles POST on /api/projects through the exported route handler", async () => {
    const fetchMock = stubFetch(
      Response.json({ id: "proj_new", name: "New Project" }, { status: 201 }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects`, {
      method: "POST",
      body: JSON.stringify({ name: "New Project" }),
      headers: { "content-type": "application/json" },
    });
    const response = await route.POST(request, {
      params: Promise.resolve({ path: [] }),
    });

    expect(response.status).toBe(201);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects`);
    expect(init?.method).toBe("POST");
  });

  it("handles PATCH on /api/projects/:id through the exported route handler", async () => {
    const fetchMock = stubFetch(
      Response.json({ id: "proj_1", name: "Renamed" }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects/proj_1`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Renamed" }),
      headers: { "content-type": "application/json" },
    });
    const response = await route.PATCH(request, {
      params: Promise.resolve({ path: ["proj_1"] }),
    });

    expect(response.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects/proj_1`);
    expect(init?.method).toBe("PATCH");
  });

  it("handles DELETE on /api/projects/:id through the exported route handler", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects/proj_1`, {
      method: "DELETE",
    });
    const response = await route.DELETE(request, {
      params: Promise.resolve({ path: ["proj_1"] }),
    });

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects/proj_1`);
    expect(init?.method).toBe("DELETE");
  });

  it("handles HEAD through the exported route handler", async () => {
    const fetchMock = stubFetch(
      new Response("should-be-omitted", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects/proj_1`, {
      method: "HEAD",
    });
    const response = await route.HEAD(request, {
      params: Promise.resolve({ path: ["proj_1"] }),
    });

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects/proj_1`);
    expect(init?.method).toBe("HEAD");
  });

  it("handles OPTIONS through the exported route handler", async () => {
    const fetchMock = stubFetch(
      new Response(null, {
        status: 200,
        headers: { allow: "GET, HEAD, POST, OPTIONS" },
      }),
    );

    const request = new Request(`${FRONTEND_ORIGIN}/api/projects`, {
      method: "OPTIONS",
    });
    const response = await route.OPTIONS(request, {
      params: Promise.resolve({ path: [] }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("allow")).toBe("GET, HEAD, POST, OPTIONS");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API_ORIGIN}/api/projects`);
    expect(init?.method).toBe("OPTIONS");
  });
});
