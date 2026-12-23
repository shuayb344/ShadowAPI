// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  api,
  ApiError,
  type ApiKey,
  type CreatedApiKey,
} from "../../../lib/api";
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
        create: vi.fn(),
        revoke: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const FUTURE_DATE = "2099-01-01T00:00:00.000Z";
const PAST_DATE = "2020-01-01T00:00:00.000Z";
const CREATED_DATE = "2026-12-01T10:00:00.000Z";
const FAKE_SECRET = "sh_live_TEST_ONLY_0123456789abcdef";

function makeKey(overrides: Partial<ApiKey> & { id: string }): ApiKey {
  return {
    endpointId: ENDPOINT_ONE_ID,
    name: "CI Key",
    keyPrefix: "sh_live_8F1aBc9d...",
    expiresAt: null,
    revokedAt: null,
    createdAt: CREATED_DATE,
    ...overrides,
  };
}

function makeCreatedKey(overrides: Partial<CreatedApiKey> = {}): CreatedApiKey {
  return {
    ...makeKey({ id: "key-new", name: "New Key" }),
    key: FAKE_SECRET,
    ...overrides,
  };
}

function mockClipboard(writeText: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

async function renderLoaded(keys: ApiKey[]) {
  vi.mocked(api.apiKeys.list).mockResolvedValue(keys);
  const view = render(
    <EndpointApiKeysSection
      projectId={PROJECT_ONE_ID}
      endpointId={ENDPOINT_ONE_ID}
    />,
  );

  await waitFor(() => {
    expect(api.apiKeys.list).toHaveBeenCalled();
    expect(screen.queryByText("Loading API keys...")).toBeNull();
  });

  return view;
}

function openCreateDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Create Key" }));
  return screen.getByRole("dialog", { name: "Create API Key" });
}

describe("EndpointApiKeysSection", () => {
  beforeEach(() => {
    vi.mocked(api.apiKeys.list).mockReset();
    vi.mocked(api.apiKeys.create).mockReset();
    vi.mocked(api.apiKeys.revoke).mockReset();
    vi.mocked(api.apiKeys.delete).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
  });

  describe("listing", () => {
    it("renders the section shell with an enabled Create Key button", async () => {
      await renderLoaded([]);

      expect(screen.getByRole("heading", { name: "API Keys" })).toBeDefined();
      expect(screen.getByText(/Keys protect this endpoint/)).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Create Key" }).hasAttribute("disabled"),
      ).toBe(false);
    });

    it("does not fetch or show loading when an ID is missing", () => {
      const { rerender } = render(
        <EndpointApiKeysSection projectId={null} endpointId={ENDPOINT_ONE_ID} />,
      );

      expect(screen.queryByRole("status")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Create Key" }).hasAttribute("disabled"),
      ).toBe(true);

      rerender(
        <EndpointApiKeysSection projectId={PROJECT_ONE_ID} endpointId={null} />,
      );

      expect(screen.queryByRole("status")).toBeNull();

      rerender(<EndpointApiKeysSection projectId={null} endpointId={null} />);

      expect(screen.queryByRole("status")).toBeNull();
      expect(api.apiKeys.list).not.toHaveBeenCalled();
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

    it("lists names, prefixes, statuses, dates and actions for every status", async () => {
      await renderLoaded([
        makeKey({
          id: "key-active",
          name: "Active Key",
          expiresAt: FUTURE_DATE,
          createdAt: "2026-12-01T10:00:00.000Z",
        }),
        makeKey({
          id: "key-expired",
          name: "Expired Key",
          keyPrefix: "sh_live_Expired...",
          expiresAt: PAST_DATE,
          createdAt: "2025-01-02T10:00:00.000Z",
        }),
        makeKey({
          id: "key-revoked",
          name: "Revoked Key",
          keyPrefix: "sh_live_Revoked...",
          revokedAt: "2026-11-01T10:00:00.000Z",
          createdAt: "2026-10-03T10:00:00.000Z",
        }),
      ]);

      expect(screen.queryByRole("list", { name: "API keys" })).toBeNull();
      const table = screen.getByRole("table", { name: "API keys" });
      expect(table.textContent).toContain("Active Key");
      expect(table.textContent).toContain("sh_live_8F1aBc9d...");
      expect(table.textContent).toContain("Active");
      expect(table.textContent).toContain("Expired");
      expect(table.textContent).toContain("Revoked");

      expect(within(table).getByText("Expires 2099-01-01")).toBeDefined();
      expect(within(table).getByText("Expires 2020-01-01")).toBeDefined();
      expect(within(table).getByText("Created 2026-12-01")).toBeDefined();

      expect(
        within(table)
          .getByRole("button", { name: "Revoke Active Key" })
          .hasAttribute("disabled"),
      ).toBe(false);
      expect(
        within(table)
          .getByRole("button", { name: "Revoke Revoked Key" })
          .hasAttribute("disabled"),
      ).toBe(true);
      expect(
        within(table).getByRole("button", { name: "Delete Revoked Key" }),
      ).toBeDefined();

      // Revoke and Delete share one action rail with >=36px mobile targets and 32px lg+ targets.
      const revokeBtn = within(table).getByRole("button", {
        name: "Revoke Active Key",
      });
      const deleteBtn = within(table).getByRole("button", {
        name: "Delete Active Key",
      });
      const rail = deleteBtn.parentElement as HTMLElement;
      expect(rail).toBe(revokeBtn.parentElement);
      expect(rail.className).toContain("border-border-strong");
      expect(rail.className).toContain("bg-surface");
      expect(rail.children).toHaveLength(3);
      expect(revokeBtn.className).toContain("h-9");
      expect(revokeBtn.className).toContain("lg:h-8");
      expect(deleteBtn.className).toContain("h-9");
      expect(deleteBtn.className).toContain("lg:h-8");
      expect(deleteBtn.className).toContain("lg:w-8");

      // API key rows stay calm at rest without full-row hover backgrounds.
      const row = revokeBtn.closest("tr");
      expect(row?.className).not.toContain("hover:bg-surface-hover");

      // Revoke is prominent; Delete is quieter on desktop with destructive hover.
      expect(revokeBtn.className).toContain("text-warning");
      expect(revokeBtn.className).toContain("hover:bg-warning-bg");
      expect(deleteBtn.className).toContain("sm:text-muted-foreground");
      expect(deleteBtn.className).toContain("sm:hover:text-destructive");
      expect(deleteBtn.className).toContain("text-destructive");
      expect(deleteBtn.className).toContain("hover:bg-destructive-bg");
      expect(deleteBtn.textContent).toBe("Delete");
    });

    it("renders a single cohesive workbench with two-level mobile rows and single-row lg+ horizontal layout", async () => {
      const longPrefix = `sh_live_${"x".repeat(48)}...`;
      await renderLoaded([
        makeKey({
          id: "key-1",
          name: "VeryLongProductionIntegrationKeyNameForWrapCheck",
          keyPrefix: longPrefix,
        }),
      ]);

      expect(screen.queryByRole("list", { name: "API keys" })).toBeNull();
      const table = screen.getByRole("table", { name: "API keys" });
      expect(table.className).toContain("block");
      expect(table.className).toContain("w-full");

      const section = table.closest("section") as HTMLElement;
      expect(section.getAttribute("aria-labelledby")).toBe(
        "endpoint-api-keys-heading",
      );

      const headers = within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent);
      expect(headers).toEqual([
        "Key Name and Status",
        "Prefix and Dates",
        "Actions",
      ]);

      const rows = within(table).getAllByRole("row");
      expect(rows).toHaveLength(2);
      const cells = within(rows[1]).getAllByRole("cell");
      expect(cells).toHaveLength(3);
      expect(rows[1].className).toContain("grid-cols-[minmax(0,1fr)_auto]");
      expect(rows[1].className).toContain("lg:grid-cols-[minmax(0,1fr)_auto_auto]");
      expect(cells[0].className).toContain("col-start-1");
      expect(cells[0].className).toContain("row-start-1");
      expect(cells[1].className).toContain("col-span-2");
      expect(cells[1].className).toContain("row-start-2");
      expect(cells[1].className).toContain("lg:col-start-2");
      expect(cells[1].className).toContain("lg:row-start-1");
      expect(cells[2].className).toContain("col-start-2");
      expect(cells[2].className).toContain("row-start-1");
      expect(cells[2].className).toContain("lg:col-start-3");

      const prefixEl = within(table).getByText(longPrefix);
      expect(prefixEl.parentElement?.className).not.toContain("border-t");
      expect(prefixEl.className).toContain("break-all");
      expect(prefixEl.className).toContain("sm:truncate");
      expect(prefixEl.className).toContain("lg:max-w-[14rem]");
      expect(prefixEl.className).toContain("text-muted-foreground");
      expect(prefixEl.getAttribute("title")).toBe(longPrefix);

      const nameEl = within(table).getByText(
        "VeryLongProductionIntegrationKeyNameForWrapCheck",
      );
      expect(nameEl.className).toContain("font-medium");
      expect(nameEl.className).not.toContain("font-semibold");
      expect(nameEl.className).toContain("break-words");
      expect(nameEl.className).toContain("lg:truncate");
      expect(nameEl.className).toContain("text-foreground");
      expect(nameEl.getAttribute("title")).toBe(
        "VeryLongProductionIntegrationKeyNameForWrapCheck",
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

      const alert = await screen.findByRole("alert");
      expect(alert.className).toContain("border-error-border");
      expect(alert.className).toContain("bg-error-bg");
      expect(alert.textContent).toBe("Failed to load API keys.");

      fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => {
        expect(
          screen.getByRole("table", { name: "API keys" }).textContent,
        ).toContain("Retried Key");
      });
      expect(screen.queryByRole("alert")).toBeNull();
      expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
    });

    it("loads keys through the API client with an abort signal", async () => {
      await renderLoaded([makeKey({ id: "key-1" })]);

      expect(api.apiKeys.list).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        { signal: expect.any(AbortSignal) },
      );
    });
  });

  describe("creation", () => {
    it("validates that the key name is required", async () => {
      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      expect(within(dialog).getByText("API key name is required")).toBeDefined();
      expect(api.apiKeys.create).not.toHaveBeenCalled();
    });

    it("rejects a name longer than 100 characters", async () => {
      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "a".repeat(101) },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      expect(
        within(dialog).getByText("API key name cannot exceed 100 characters"),
      ).toBeDefined();
      expect(api.apiKeys.create).not.toHaveBeenCalled();
    });

    it("rejects an expiration date in the past", async () => {
      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "CI Key" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Expiration Date/), {
        target: { value: "2020-01-01T10:00" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      expect(
        within(dialog).getByText("Expiration date must be in the future"),
      ).toBeDefined();
      expect(api.apiKeys.create).not.toHaveBeenCalled();
    });

    it("creates a key without an expiration date and shows the secret once", async () => {
      const created = makeCreatedKey({ name: "New Key" });
      vi.mocked(api.apiKeys.list)
        .mockResolvedValueOnce([])
        .mockResolvedValue([created]);
      vi.mocked(api.apiKeys.create).mockResolvedValueOnce(created);

      render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await screen.findByText("No API keys yet");
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "  New Key  " },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      const secretDialog = await screen.findByRole("dialog", {
        name: "API Key Created",
      });

      expect(api.apiKeys.create).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        { name: "New Key", expiresAt: null },
      );
      expect(within(secretDialog).getByTestId("api-key-secret").textContent).toBe(
        FAKE_SECRET,
      );
      expect(
        within(secretDialog).getByText(/shown only once/i),
      ).toBeDefined();
      expect(
        within(secretDialog).getByText(/You cannot see it again/i),
      ).toBeDefined();

      await waitFor(() => {
        expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
      });
      expect(screen.queryByRole("dialog", { name: "Create API Key" })).toBeNull();
      expect(screen.getAllByText("New Key").length).toBeGreaterThan(0);
    });

    it("sends an ISO expiration timestamp when an expiry is set", async () => {
      const created = makeCreatedKey({
        name: "Expiring Key",
        expiresAt: new Date("2027-01-01T12:00").toISOString(),
      });
      vi.mocked(api.apiKeys.create).mockResolvedValueOnce(created);

      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "Expiring Key" },
      });
      fireEvent.change(within(dialog).getByLabelText(/Expiration Date/), {
        target: { value: "2027-01-01T12:00" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      await screen.findByRole("dialog", { name: "API Key Created" });

      expect(api.apiKeys.create).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        {
          name: "Expiring Key",
          expiresAt: new Date("2027-01-01T12:00").toISOString(),
        },
      );
    });

    it("shows the 409 key-limit error and stays open", async () => {
      vi.mocked(api.apiKeys.create).mockRejectedValueOnce(
        new ApiError({
          status: 409,
          message: "Limit reached: at most 50 API keys are allowed per endpoint",
          isNetworkError: false,
        }),
      );

      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "One More Key" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert").textContent).toContain(
          "Limit reached: at most 50 API keys are allowed per endpoint",
        );
      });
      expect(
        within(dialog).getByRole("alert").textContent,
      ).toContain("Delete unused API keys");
      expect(
        screen.getByRole("dialog", { name: "Create API Key" }),
      ).toBeDefined();
    });

    it("shows a generic creation error for an unknown failure", async () => {
      vi.mocked(api.apiKeys.create).mockRejectedValueOnce(new Error("boom"));

      await renderLoaded([]);
      const dialog = openCreateDialog();

      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "CI Key" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert").textContent).toBe(
          "Failed to create API key. Please try again.",
        );
      });
    });
  });

  describe("one-time secret disclosure", () => {
    async function createAndReveal() {
      const created = makeCreatedKey();
      vi.mocked(api.apiKeys.create).mockResolvedValueOnce(created);
      await renderLoaded([]);

      const dialog = openCreateDialog();
      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "New Key" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      return screen.findByRole("dialog", { name: "API Key Created" });
    }

    it("clears the raw secret when the dialog closes", async () => {
      const secretDialog = await createAndReveal();

      expect(screen.getAllByText(FAKE_SECRET).length).toBeGreaterThan(0);

      fireEvent.click(within(secretDialog).getByText("Close"));

      expect(screen.queryByTestId("api-key-secret")).toBeNull();
      expect(screen.queryByText(FAKE_SECRET)).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("copies the raw secret to the clipboard", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      mockClipboard(writeText);

      const secretDialog = await createAndReveal();
      fireEvent.click(
        within(secretDialog).getByRole("button", { name: "Copy API Key" }),
      );

      await waitFor(() => {
        expect(within(secretDialog).getByRole("status").textContent).toBe(
          "Copied",
        );
      });
      expect(writeText).toHaveBeenCalledWith(FAKE_SECRET);
    });

    it("shows a copy error when the clipboard write fails", async () => {
      mockClipboard(vi.fn().mockRejectedValue(new Error("denied")));

      const secretDialog = await createAndReveal();
      fireEvent.click(
        within(secretDialog).getByRole("button", { name: "Copy API Key" }),
      );

      await waitFor(() => {
        expect(within(secretDialog).getByRole("alert").textContent).toContain(
          "Copy failed",
        );
      });
    });
  });

  describe("revocation", () => {
    it("requires confirmation, revokes the key and refreshes the list", async () => {
      const activeKey = makeKey({ id: "key-active", name: "CI Key" });
      const revokedKey: ApiKey = {
        ...activeKey,
        revokedAt: "2026-12-12T10:00:00.000Z",
      };
      vi.mocked(api.apiKeys.list)
        .mockResolvedValueOnce([activeKey])
        .mockResolvedValue([revokedKey]);
      vi.mocked(api.apiKeys.revoke).mockResolvedValueOnce(revokedKey);

      render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await screen.findByRole("table", { name: "API keys" });
      fireEvent.click(
        within(screen.getByRole("table", { name: "API keys" })).getByRole(
          "button",
          { name: "Revoke CI Key" },
        ),
      );

      const dialog = screen.getByRole("dialog", { name: "Revoke API Key?" });
      expect(within(dialog).getByText(/Revocation is permanent/i)).toBeDefined();
      expect(api.apiKeys.revoke).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole("button", { name: "Revoke Key" }));

      await waitFor(() => {
        expect(api.apiKeys.revoke).toHaveBeenCalledWith(
          PROJECT_ONE_ID,
          ENDPOINT_ONE_ID,
          "key-active",
        );
      });
      await waitFor(() => {
        expect(
          within(screen.getByRole("table", { name: "API keys" }))
            .getByRole("button", { name: "Revoke CI Key" })
            .hasAttribute("disabled"),
        ).toBe(true);
      });
      expect(
        within(screen.getByRole("table", { name: "API keys" })).getByText(
          "Revoked",
        ),
      ).toBeDefined();
      expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
    });

    it("shows a revoke error and keeps the dialog open", async () => {
      vi.mocked(api.apiKeys.list).mockResolvedValue([
        makeKey({ id: "key-active", name: "CI Key" }),
      ]);
      vi.mocked(api.apiKeys.revoke).mockRejectedValueOnce(
        new ApiError({
          status: 404,
          message: "Resource not found",
          isNetworkError: false,
        }),
      );

      await renderLoaded([makeKey({ id: "key-active", name: "CI Key" })]);
      fireEvent.click(
        within(screen.getByRole("table", { name: "API keys" })).getByRole(
          "button",
          { name: "Revoke CI Key" },
        ),
      );

      const dialog = screen.getByRole("dialog", { name: "Revoke API Key?" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Revoke Key" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert").textContent).toBe(
          "Resource not found",
        );
      });
      expect(
        screen.getByRole("dialog", { name: "Revoke API Key?" }),
      ).toBeDefined();
      expect(api.apiKeys.list).toHaveBeenCalledTimes(1);
    });
  });

  describe("deletion", () => {
    it("explains the public consequence for the last record and deletes it", async () => {
      const activeKey = makeKey({ id: "key-active", name: "CI Key" });
      vi.mocked(api.apiKeys.list)
        .mockResolvedValueOnce([activeKey])
        .mockResolvedValue([]);
      vi.mocked(api.apiKeys.delete).mockResolvedValueOnce(undefined);

      render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await screen.findByRole("table", { name: "API keys" });
      fireEvent.click(
        within(screen.getByRole("table", { name: "API keys" })).getByRole(
          "button",
          { name: "Delete CI Key" },
        ),
      );

      const dialog = screen.getByRole("dialog", { name: "Delete API Key?" });
      expect(
        within(dialog).getAllByText(/permanent/i).length,
      ).toBeGreaterThanOrEqual(1);
      expect(
        within(dialog).getAllByText(/endpoint becomes public/i).length,
      ).toBeGreaterThanOrEqual(1);
      expect(
        within(dialog).getByText(
          /If this remains the last API key record when deletion completes/i,
        ),
      ).toBeDefined();
      expect(api.apiKeys.delete).not.toHaveBeenCalled();

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete Key" }));

      await waitFor(() => {
        expect(api.apiKeys.delete).toHaveBeenCalledWith(
          PROJECT_ONE_ID,
          ENDPOINT_ONE_ID,
          "key-active",
        );
      });
      await waitFor(() => {
        expect(screen.getByText("No API keys yet")).toBeDefined();
      });
      expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
    });

    it("does not claim the endpoint becomes public when other records remain", async () => {
      await renderLoaded([
        makeKey({ id: "key-1", name: "CI Key" }),
        makeKey({ id: "key-2", name: "Legacy Key" }),
      ]);

      fireEvent.click(
        within(screen.getByRole("table", { name: "API keys" })).getByRole(
          "button",
          { name: "Delete CI Key" },
        ),
      );

      const dialog = screen.getByRole("dialog", { name: "Delete API Key?" });
      expect(within(dialog).queryByText(/endpoint becomes public/i)).toBeNull();
      expect(
        within(dialog).getByText(/Other API key records still protect/i),
      ).toBeDefined();
    });

    it("shows a delete error and keeps the dialog open", async () => {
      vi.mocked(api.apiKeys.delete).mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Internal server error",
          isNetworkError: false,
        }),
      );

      await renderLoaded([makeKey({ id: "key-1", name: "CI Key" })]);
      fireEvent.click(
        within(screen.getByRole("table", { name: "API keys" })).getByRole(
          "button",
          { name: "Delete CI Key" },
        ),
      );

      const dialog = screen.getByRole("dialog", { name: "Delete API Key?" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete Key" }));

      await waitFor(() => {
        expect(within(dialog).getByRole("alert").textContent).toBe(
          "Internal server error",
        );
      });
      expect(
        screen.getByRole("dialog", { name: "Delete API Key?" }),
      ).toBeDefined();
      expect(api.apiKeys.list).toHaveBeenCalledTimes(1);
    });
  });

  describe("target changes and stale operations", () => {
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
        expect(
          screen.getByRole("table", { name: "API keys" }).textContent,
        ).toContain("Checkout Key");
      });

      rerender(
        <EndpointApiKeysSection
          projectId={PROJECT_TWO_ID}
          endpointId={ENDPOINT_TWO_ID}
        />,
      );

      await waitFor(() => {
        expect(
          screen.getByRole("table", { name: "API keys" }).textContent,
        ).toContain("Orders Key");
      });
      expect(screen.queryByText("Checkout Key")).toBeNull();
      expect(api.apiKeys.list).toHaveBeenCalledTimes(2);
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

    it("ignores a stale list response from the previous target", async () => {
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
        expect(
          screen.getByRole("table", { name: "API keys" }).textContent,
        ).toContain("Orders Key");
      });

      resolveFirst([makeKey({ id: "key-1", name: "Stale Checkout Key" })]);
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.queryByText("Stale Checkout Key")).toBeNull();
      expect(
        screen.getByRole("table", { name: "API keys" }).textContent,
      ).toContain("Orders Key");
    });

    it("closes the secret dialog and clears the raw key when the target changes", async () => {
      vi.mocked(api.apiKeys.create).mockResolvedValueOnce(makeCreatedKey());
      vi.mocked(api.apiKeys.list).mockResolvedValue([]);

      const { rerender } = render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await screen.findByText("No API keys yet");
      const dialog = openCreateDialog();
      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "New Key" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      await screen.findByRole("dialog", { name: "API Key Created" });
      expect(screen.getByText(FAKE_SECRET)).toBeDefined();

      rerender(
        <EndpointApiKeysSection
          projectId={PROJECT_TWO_ID}
          endpointId={ENDPOINT_TWO_ID}
        />,
      );

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByText(FAKE_SECRET)).toBeNull();
    });

    it("suppresses a stale create result after the endpoint changes", async () => {
      let resolveCreate!: (key: CreatedApiKey) => void;
      vi.mocked(api.apiKeys.create).mockImplementationOnce(
        () =>
          new Promise<CreatedApiKey>((resolve) => {
            resolveCreate = resolve;
          }),
      );
      vi.mocked(api.apiKeys.list).mockResolvedValue([]);

      const { rerender } = render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      await screen.findByText("No API keys yet");
      const dialog = openCreateDialog();
      fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
        target: { value: "New Key" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Create Key" }));

      await waitFor(() => {
        expect(api.apiKeys.create).toHaveBeenCalledTimes(1);
      });

      rerender(
        <EndpointApiKeysSection
          projectId={PROJECT_TWO_ID}
          endpointId={ENDPOINT_TWO_ID}
        />,
      );

      expect(screen.queryByRole("dialog")).toBeNull();

      resolveCreate(makeCreatedKey());
      await Promise.resolve();
      await Promise.resolve();

      expect(screen.queryByRole("dialog", { name: "API Key Created" })).toBeNull();
      expect(screen.queryByText(FAKE_SECRET)).toBeNull();
      expect(api.apiKeys.list).toHaveBeenLastCalledWith(
        PROJECT_TWO_ID,
        ENDPOINT_TWO_ID,
        { signal: expect.any(AbortSignal) },
      );
    });
  });

  describe("unmount", () => {
    it("aborts a pending list request without a later state update", async () => {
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

    it("ignores a pending create result after unmount", async () => {
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        let resolveCreate!: (key: CreatedApiKey) => void;
        vi.mocked(api.apiKeys.create).mockImplementationOnce(
          () =>
            new Promise<CreatedApiKey>((resolve) => {
              resolveCreate = resolve;
            }),
        );
        vi.mocked(api.apiKeys.list).mockResolvedValue([]);

        const { unmount } = render(
          <EndpointApiKeysSection
            projectId={PROJECT_ONE_ID}
            endpointId={ENDPOINT_ONE_ID}
          />,
        );

        await screen.findByText("No API keys yet");
        const dialog = openCreateDialog();
        fireEvent.change(within(dialog).getByLabelText(/Key Name/), {
          target: { value: "New Key" },
        });
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Create Key" }),
        );

        await waitFor(() => {
          expect(api.apiKeys.create).toHaveBeenCalledTimes(1);
        });

        unmount();

        resolveCreate(makeCreatedKey());
        await Promise.resolve();
        await Promise.resolve();

        expect(consoleErrorSpy).not.toHaveBeenCalled();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });

    it("exposes revoke and delete actions in the mobile overflow menu and disables revoke for revoked keys", async () => {
      const activeKey = makeKey({
        id: "key-active-mobile",
        name: "Active Mobile Key",
      });
      const revokedKey = makeKey({
        id: "key-revoked-mobile",
        name: "Revoked Mobile Key",
        revokedAt: "2026-12-10T10:00:00.000Z",
      });
      vi.mocked(api.apiKeys.list).mockResolvedValueOnce([activeKey, revokedKey]);

      render(
        <EndpointApiKeysSection
          projectId={PROJECT_ONE_ID}
          endpointId={ENDPOINT_ONE_ID}
        />,
      );

      const activeTrigger = await screen.findByRole("button", {
        name: "More actions for Active Mobile Key",
      });
      expect(activeTrigger.className).toContain("md:hidden");
      expect(activeTrigger.className).toContain("h-10");
      expect(activeTrigger.className).toContain("w-10");
      expect(activeTrigger.getAttribute("aria-haspopup")).toBe("menu");
      expect(activeTrigger.getAttribute("aria-expanded")).toBe("false");

      fireEvent.click(activeTrigger);
      expect(activeTrigger.getAttribute("aria-expanded")).toBe("true");
      const activeRevokeItem = screen.getByRole("menuitem", {
        name: "Revoke",
      }) as HTMLButtonElement;
      expect(activeRevokeItem.disabled).toBe(false);
      fireEvent.click(activeRevokeItem);
      expect(
        screen.getByRole("dialog", { name: "Revoke API Key?" }),
      ).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      const revokedTrigger = screen.getByRole("button", {
        name: "More actions for Revoked Mobile Key",
      });
      const desktopDeleteBtn = screen.getByRole("button", {
        name: "Delete Revoked Mobile Key",
      });
      const desktopWrapper = desktopDeleteBtn.parentElement?.parentElement;
      expect(desktopWrapper?.className).toBe("hidden md:inline-flex");

      fireEvent.click(revokedTrigger);
      const revokeItem = screen.getByRole("menuitem", {
        name: "Revoke",
      }) as HTMLButtonElement;
      expect(revokeItem.disabled).toBe(true);

      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
      expect(
        screen.getByRole("dialog", { name: "Delete API Key?" }),
      ).toBeDefined();
    });
  });
});
