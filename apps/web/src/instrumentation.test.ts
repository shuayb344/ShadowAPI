import { afterEach, describe, expect, it, vi } from "vitest";

import { register } from "./instrumentation";

const VALID_SECRET = "0123456789abcdef0123456789abcdef";
const HTTPS_API = "https://api.shadowapi.example";

describe("instrumentation register", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does nothing in the Edge runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("API_BASE_URL", "");

    await expect(register()).resolves.toBeUndefined();
  });

  it("skips validation during the production build phase", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    vi.stubEnv("API_BASE_URL", "");

    await expect(register()).resolves.toBeUndefined();
  });

  it("validates a valid Node.js runtime environment", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", HTTPS_API);
    vi.stubEnv("AUTH_PROXY_CLIENT_IP_SECRET", VALID_SECRET);

    await expect(register()).resolves.toBeUndefined();
  });

  it("propagates validation failures from the Node.js runtime", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("API_BASE_URL", "");

    await expect(register()).rejects.toThrow(/API_BASE_URL is not set/);
  });
});
