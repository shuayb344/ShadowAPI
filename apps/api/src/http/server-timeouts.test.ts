import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import {
  applyHttpServerTimeouts,
  DEFAULT_HTTP_SERVER_TIMEOUTS,
} from "./server-timeouts.js";

function fakeServer() {
  return { headersTimeout: 60_000, requestTimeout: 0, keepAliveTimeout: 5_000 };
}

describe("applyHttpServerTimeouts", () => {
  it("applies the approved defaults to a server", () => {
    const server = fakeServer();

    const applied = applyHttpServerTimeouts(server);

    expect(applied).toEqual({
      headersTimeoutMs: 10_000,
      requestTimeoutMs: 30_000,
      keepAliveTimeoutMs: 5_000,
    });
    expect(server).toEqual({
      headersTimeout: 10_000,
      requestTimeout: 30_000,
      keepAliveTimeout: 5_000,
    });
  });

  it("applies validated overrides", () => {
    const server = fakeServer();

    expect(
      applyHttpServerTimeouts(server, {
        headersTimeoutMs: 2_000,
        requestTimeoutMs: 3_000,
        keepAliveTimeoutMs: 1_000,
      }),
    ).toEqual({
      headersTimeoutMs: 2_000,
      requestTimeoutMs: 3_000,
      keepAliveTimeoutMs: 1_000,
    });
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects invalid timeout %s", (value) => {
    expect(() =>
      applyHttpServerTimeouts(fakeServer(), { requestTimeoutMs: value }),
    ).toThrow("requestTimeoutMs must be a positive integer");
    expect(DEFAULT_HTTP_SERVER_TIMEOUTS.requestTimeoutMs).toBe(30_000);
  });

  it("rejects a header timeout longer than the request timeout", () => {
    expect(() =>
      applyHttpServerTimeouts(fakeServer(), {
        headersTimeoutMs: 30_000,
        requestTimeoutMs: 10_000,
      }),
    ).toThrow("headersTimeoutMs must not exceed requestTimeoutMs");
  });
});

describe("configured Node HTTP server", () => {
  let server: http.Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = undefined;
    }
  });

  it("reads the applied values from the real server object", async () => {
    server = http.createServer((_req, res) => res.end("ok"));
    applyHttpServerTimeouts(server, {
      headersTimeoutMs: 1_000,
      requestTimeoutMs: 2_000,
      keepAliveTimeoutMs: 500,
    });

    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));

    expect(server.headersTimeout).toBe(1_000);
    expect(server.requestTimeout).toBe(2_000);
    expect(server.keepAliveTimeout).toBe(500);
  });

  it("does not dispatch a stalled partial upload and keeps serving others", async () => {
    let handled = 0;
    server = http.createServer((_req, res) => {
      handled += 1;
      res.end("ok");
    });
    applyHttpServerTimeouts(server, {
      headersTimeoutMs: 250,
      requestTimeoutMs: 1_000,
      keepAliveTimeoutMs: 100,
    });

    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    const stalled = new net.Socket();
    await new Promise<void>((resolve, reject) => {
      stalled.once("error", reject);
      stalled.connect(port, "127.0.0.1", () => {
        // Send an incomplete request head and then stay silent.
        stalled.write("POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Le");
        resolve();
      });
    });

    // A second client is still served while the first upload is incomplete.
    const body = await new Promise<string>((resolve, reject) => {
      const probe = net.connect(port, "127.0.0.1", () => {
        probe.write("GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
      });
      let received = "";
      probe.on("data", (chunk) => {
        received += chunk.toString("latin1");
      });
      probe.on("error", reject);
      probe.on("close", () => resolve(received));
    });

    expect(body).toContain("200 OK");
    expect(handled).toBe(1);

    stalled.destroy();
  });
});
