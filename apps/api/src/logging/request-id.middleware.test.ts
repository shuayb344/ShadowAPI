import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import {
  REQUEST_ID_HEADER,
  REQUEST_ID_PATTERN,
  createRequestIdMiddleware,
  getRequestId,
  isValidRequestId,
} from "./request-id.middleware.js";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createEchoApp(middleware = createRequestIdMiddleware()) {
  const app = express();
  app.use(middleware);
  app.get("/echo", (req, res) => {
    res.status(200).json({ id: req.id ?? null });
  });
  app.get("/fail", () => {
    throw new Error("boom");
  });
  app.use((_error: unknown, _req: express.Request, res: express.Response) => {
    res.status(500).json({ error: "Internal Server Error" });
  });

  return app;
}

describe("isValidRequestId", () => {
  it.each([
    "abc",
    "ABC-123_xyz.456",
    "0123456789abcdef0123456789abcdef",
    "a".repeat(128),
  ])("accepts %j", (value) => {
    expect(isValidRequestId(value)).toBe(true);
    expect(REQUEST_ID_PATTERN.test(value)).toBe(true);
  });

  it.each([
    "",
    " ",
    "   ",
    "has space",
    "a".repeat(129),
    "semi;colon",
    "slash/inside",
    "brace{}",
    "newline\nvalue",
    "tab\tvalue",
    "del\u007fvalue",
    "unicode-é",
  ])("rejects %j", (value) => {
    expect(isValidRequestId(value)).toBe(false);
  });

  it("rejects non-string header values", () => {
    expect(isValidRequestId(undefined)).toBe(false);
    expect(isValidRequestId(["a", "b"])).toBe(false);
    expect(isValidRequestId(42)).toBe(false);
  });
});

describe("createRequestIdMiddleware", () => {
  it("reuses a valid incoming identifier", async () => {
    const app = createEchoApp();
    const response = await request(app)
      .get("/echo")
      .set(REQUEST_ID_HEADER, "caller-supplied-id_1.2");

    expect(response.status).toBe(200);
    expect(response.headers["x-request-id"]).toBe("caller-supplied-id_1.2");
    expect(response.body).toEqual({ id: "caller-supplied-id_1.2" });
  });

  it("generates a UUID when the header is missing", async () => {
    const app = createEchoApp();
    const response = await request(app).get("/echo");

    const header = response.headers["x-request-id"];
    expect(header).toMatch(UUID_V4_PATTERN);
    expect(response.body).toEqual({ id: header });
  });

  it.each([
    ["invalid characters", "bad id!"],
    ["a blank value", "   "],
    ["an empty value", ""],
    ["an oversized value", "a".repeat(129)],
    ["a comma-joined duplicate", "first, second"],
  ])("replaces %s with a fresh UUID", async (_label, incoming) => {
    const app = createEchoApp();
    const response = await request(app)
      .get("/echo")
      .set(REQUEST_ID_HEADER, incoming);

    const header = response.headers["x-request-id"];
    expect(header).toMatch(UUID_V4_PATTERN);
    expect(header).not.toBe(incoming);
    expect(response.body).toEqual({ id: header });
  });

  it.each([
    ["control characters", "id\u0000value"],
    ["a tab", "id\tvalue"],
    ["a newline", "id\nvalue"],
  ])("replaces an incoming id that contains %s", (_label, incoming) => {
    const generate = vi.fn(() => "generated-after-control-characters");
    const middleware = createRequestIdMiddleware({ generate });
    const req = { headers: { "x-request-id": incoming } } as unknown as express.Request;
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (name: string, value: string) => {
        headers[name.toLowerCase()] = value;
      },
    } as unknown as express.Response;

    middleware(req, res, vi.fn());

    expect(generate).toHaveBeenCalledTimes(1);
    expect(req.id).toBe("generated-after-control-characters");
    expect(headers["x-request-id"]).toBe("generated-after-control-characters");
  });

  it("handles repeated incoming headers safely", () => {
    const generate = vi.fn(() => "generated-after-duplicates");
    const middleware = createRequestIdMiddleware({ generate });
    const req = {
      headers: { "x-request-id": ["first-id", "second-id"] },
    } as unknown as express.Request;
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (name: string, value: string) => {
        headers[name.toLowerCase()] = value;
      },
    } as unknown as express.Response;
    const next = vi.fn();

    middleware(req, res, next);

    expect(generate).toHaveBeenCalledTimes(1);
    expect(req.id).toBe("generated-after-duplicates");
    expect(headers["x-request-id"]).toBe("generated-after-duplicates");
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("generates a unique identifier per request", async () => {
    const app = createEchoApp();
    const first = await request(app).get("/echo");
    const second = await request(app).get("/echo");

    expect(first.headers["x-request-id"]).not.toBe(
      second.headers["x-request-id"],
    );
  });

  it("sets the response header on error responses too", async () => {
    const app = createEchoApp();
    const response = await request(app)
      .get("/fail")
      .set(REQUEST_ID_HEADER, "error-request-id");

    expect(response.status).toBe(500);
    expect(response.headers["x-request-id"]).toBe("error-request-id");
  });

  it("uses an injectable generator", async () => {
    const generate = vi.fn(() => "generated-fixed-id");
    const app = createEchoApp(createRequestIdMiddleware({ generate }));

    const response = await request(app).get("/echo");

    expect(generate).toHaveBeenCalledTimes(1);
    expect(response.headers["x-request-id"]).toBe("generated-fixed-id");
    expect(response.body).toEqual({ id: "generated-fixed-id" });
  });

  it("exposes the identifier through getRequestId", () => {
    expect(getRequestId({ id: "abc" } as express.Request)).toBe("abc");
    expect(getRequestId({} as express.Request)).toBeUndefined();
    expect(
      getRequestId({ id: 42 } as unknown as express.Request),
    ).toBeUndefined();
  });
});
