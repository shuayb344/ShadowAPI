import { afterEach, describe, expect, it, vi } from "vitest";

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  vi.doUnmock("./server.js");
  vi.resetModules();
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

async function importDevelopmentEntry(): Promise<void> {
  await import("./dev.js");
  // Let the mocked server import settle so the test leaves no pending work.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("development entry", () => {
  it("sets development when NODE_ENV is absent", async () => {
    vi.doMock("./server.js", () => ({}));
    delete process.env.NODE_ENV;

    await importDevelopmentEntry();

    expect(process.env.NODE_ENV).toBe("development");
  });

  it("does not override an explicit NODE_ENV", async () => {
    vi.doMock("./server.js", () => ({}));
    process.env.NODE_ENV = "production";

    await importDevelopmentEntry();

    expect(process.env.NODE_ENV).toBe("production");
  });

  it("does not hide an explicitly blank NODE_ENV", async () => {
    vi.doMock("./server.js", () => ({}));
    process.env.NODE_ENV = "";

    await importDevelopmentEntry();

    expect(process.env.NODE_ENV).toBe("");
  });
});
