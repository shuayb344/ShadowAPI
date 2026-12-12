// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { api, type ApiKey } from "../../../lib/api";
import { EndpointApiKeysSection } from "../EndpointApiKeysSection";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      apiKeys: {
        ...actual.api.apiKeys,
        list: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function makeKey(overrides: Partial<ApiKey> & { id: string }): ApiKey {
  return {
    endpointId: ENDPOINT_ONE_ID,
    name: "CI Key",
    keyPrefix: "sh_live_8F1aBc9d...",
    expiresAt: null,
    revokedAt: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

async function renderSection(keys: ApiKey[]) {
  vi.mocked(api.apiKeys.list).mockResolvedValueOnce(keys);
  const view = render(
    <EndpointApiKeysSection
      projectId={PROJECT_ONE_ID}
      endpointId={ENDPOINT_ONE_ID}
    />,
  );
  await screen.findByRole("list", { name: "API keys" });
  return view;
}

describe("EndpointApiKeysSection", () => {
  beforeEach(() => {
    vi.mocked(api.apiKeys.list).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the section shell with a disabled Create Key button", () => {
    vi.mocked(api.apiKeys.list).mockReturnValueOnce(new Promise<ApiKey[]>(() => {}));

    render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(screen.getByRole("heading", { name: "API Keys" })).toBeDefined();
    expect(screen.getByText(/Keys protect this endpoint/)).toBeDefined();

    const createButton = screen.getByRole("button", { name: "Create Key" });
    expect(createButton.hasAttribute("disabled")).toBe(true);
  });

  it("shows the loading state while the request is pending", async () => {
    let resolveKeys!: (keys: ApiKey[]) => void;
    vi.mocked(api.apiKeys.list).mockImplementationOnce(
      () =>
        new Promise<ApiKey[]>((resolve) => {
          resolveKeys = resolve;
        }),
    );

    render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading API keys...");

    resolveKeys([]);
    await waitFor(() => {
      expect(screen.queryByRole("status")).toBeNull();
    });
    expect(screen.getByText("No API keys yet")).toBeDefined();
  });

  it("lists API keys from api.apiKeys.list for the endpoint", async () => {
    await renderSection([
      makeKey({ id: "key-1", name: "CI Key" }),
      makeKey({ id: "key-2", name: "Legacy Key", keyPrefix: "sh_live_1A2b3C4d..." }),
    ]);

    const list = screen.getByRole("list", { name: "API keys" });
    expect(list.textContent).toContain("CI Key");
    expect(list.textContent).toContain("sh_live_8F1aBc9d...");
    expect(list.textContent).toContain("Legacy Key");

    expect(api.apiKeys.list).toHaveBeenCalledTimes(1);
    expect(api.apiKeys.list).toHaveBeenCalledWith(
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { signal: expect.any(AbortSignal) },
    );
  });

  it("shows the empty state when the endpoint has no keys", async () => {
    vi.mocked(api.apiKeys.list).mockResolvedValueOnce([]);

    render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(await screen.findByText("No API keys yet")).toBeDefined();
    expect(screen.getByText(/This endpoint is public/)).toBeDefined();
    expect(screen.queryByRole("list", { name: "API keys" })).toBeNull();
  });

  it("shows the error state and retries the load", async () => {
    vi.mocked(api.apiKeys.list)
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce([makeKey({ id: "key-1", name: "Retried Key" })]);

    render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Failed to load API keys.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(
        screen.getByRole("list", { name: "API keys" }).textContent,
      ).toContain("Retried Key");
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
  });

  it("does not fetch or show loading when an ID is missing", () => {
    const { rerender } = render(
      <EndpointApiKeysSection projectId={null} endpointId={ENDPOINT_ONE_ID} />,
    );

    expect(screen.queryByRole("status")).toBeNull();

    rerender(
      <EndpointApiKeysSection projectId={PROJECT_ONE_ID} endpointId={null} />,
    );

    expect(screen.queryByRole("status")).toBeNull();

    rerender(<EndpointApiKeysSection projectId={null} endpointId={null} />);

    expect(screen.queryByRole("status")).toBeNull();
    expect(api.apiKeys.list).not.toHaveBeenCalled();
  });

  it("stops showing loading when the endpoint changes to a missing ID", async () => {
    let resolveFirst!: (keys: ApiKey[]) => void;
    vi.mocked(api.apiKeys.list).mockImplementationOnce(
      () =>
        new Promise<ApiKey[]>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const { rerender } = render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(screen.getByRole("status")).toBeDefined();

    rerender(
      <EndpointApiKeysSection projectId={PROJECT_ONE_ID} endpointId={null} />,
    );

    expect(screen.queryByRole("status")).toBeNull();
    expect(api.apiKeys.list).toHaveBeenCalledTimes(1);

    resolveFirst([makeKey({ id: "key-1", name: "Late Key" })]);
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByText("Late Key")).toBeNull();
  });

  it("loads the new endpoint's keys when the target changes", async () => {
    vi.mocked(api.apiKeys.list)
      .mockResolvedValueOnce([makeKey({ id: "key-1", name: "Checkout Key" })])
      .mockResolvedValueOnce([
        makeKey({
          id: "key-2",
          endpointId: ENDPOINT_TWO_ID,
          name: "Orders Key",
        }),
      ]);

    const { rerender } = render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "API keys" }).textContent).toContain(
        "Checkout Key",
      );
    });

    rerender(
      <EndpointApiKeysSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "API keys" }).textContent).toContain(
        "Orders Key",
      );
    });
    expect(screen.queryByText("Checkout Key")).toBeNull();
    expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
  });

  it("ignores a stale response from the previous target", async () => {
    let resolveFirst!: (keys: ApiKey[]) => void;
    vi.mocked(api.apiKeys.list)
      .mockImplementationOnce(
        () =>
          new Promise<ApiKey[]>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce([
        makeKey({
          id: "key-2",
          endpointId: ENDPOINT_TWO_ID,
          name: "Orders Key",
        }),
      ]);

    const { rerender } = render(
      <EndpointApiKeysSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(api.apiKeys.list).toHaveBeenCalledTimes(1);
    });

    rerender(
      <EndpointApiKeysSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("list", { name: "API keys" }).textContent).toContain(
        "Orders Key",
      );
    });

    resolveFirst([makeKey({ id: "key-1", name: "Stale Checkout Key" })]);
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByText("Stale Checkout Key")).toBeNull();
    expect(screen.getByRole("list", { name: "API keys" }).textContent).toContain(
      "Orders Key",
    );
  });

  it("aborts a pending request on unmount without a later state update", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      let resolveKeys!: (keys: ApiKey[]) => void;
      vi.mocked(api.apiKeys.list).mockImplementationOnce(
        () =>
          new Promise<ApiKey[]>((resolve) => {
            resolveKeys = resolve;
          }),
      );

      const { unmount } = render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await waitFor(() => {
        expect(api.apiKeys.list).toHaveBeenCalledTimes(1);
      });

      const signal = vi.mocked(api.apiKeys.list).mock.calls[0]?.[2]?.signal;
      expect(signal?.aborted).toBe(false);

      unmount();
      expect(signal?.aborted).toBe(true);

      resolveKeys([makeKey({ id: "key-1", name: "Late Key" })]);
      await Promise.resolve();
      await Promise.resolve();

      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
