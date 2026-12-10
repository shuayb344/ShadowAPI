import { afterEach, describe, expect, it } from "vitest";

import { createLogger, getDefaultLogger, setDefaultLogger } from "../logging/logger.js";
import { defaultMockDispatchHandler } from "./mock.router.js";
import type { MockResolvedRequest } from "./mock.types.js";

const originalLogger = getDefaultLogger();

interface Capture {
  records: Record<string, unknown>[];
}

function installCaptureLogger(): Capture {
  const capture: Capture = { records: [] };
  setDefaultLogger(
    createLogger({
      level: "debug",
      now: () => new Date("2026-05-06T07:08:09.010Z"),
      writeStdout: (line) => capture.records.push(JSON.parse(line) as Record<string, unknown>),
      writeStderr: (line) => capture.records.push(JSON.parse(line) as Record<string, unknown>),
    }),
  );

  return capture;
}

function createResolvedRequest(): MockResolvedRequest {
  return {
    id: "req-invariant-1",
    method: "GET",
    headers: {
      authorization: "Bearer must-not-be-logged",
      "x-api-key": "sh_live_mustnotbelogged",
    },
    body: { password: "must-not-be-logged" },
    mockContext: {
      endpoint: {
        id: "endpoint-internal-id",
        projectId: "project-internal-id",
        name: "Test endpoint",
        publicId: "ep_public_1",
        isEnabled: true,
      },
      route: {
        id: "route-internal-id",
        endpointId: "endpoint-internal-id",
        method: "GET",
        path: "/users",
        isEnabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      matchType: "exact",
      normalizedPath: "/users",
      defaultScenario: null,
      selectedScenario: null,
    },
  } as unknown as MockResolvedRequest;
}

function createFakeResponse() {
  const state = { statusCode: 200, body: undefined as unknown };

  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  };

  return { res, state };
}

afterEach(() => {
  setDefaultLogger(originalLogger);
});

describe("defaultMockDispatchHandler missing-scenario invariant", () => {
  it("logs a structured record with the request ID and safe route identifiers", async () => {
    const capture = installCaptureLogger();
    const { res, state } = createFakeResponse();

    await defaultMockDispatchHandler(
      createResolvedRequest(),
      res as never,
    );

    expect(state.statusCode).toBe(500);
    expect(state.body).toEqual({
      error: "Internal Server Error",
      message: "An unexpected error occurred",
    });

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "error",
      service: "shadowapi-api",
      event: "mock_dispatch_missing_scenario",
      requestId: "req-invariant-1",
      method: "GET",
      endpointPublicId: "ep_public_1",
      routeId: "route-internal-id",
      path: "/users",
    });

    const serialized = JSON.stringify(capture.records);
    expect(serialized).not.toContain("must-not-be-logged");
    expect(serialized).not.toContain("sh_live_mustnotbelogged");
    expect(serialized).not.toContain("password");
  });
});
