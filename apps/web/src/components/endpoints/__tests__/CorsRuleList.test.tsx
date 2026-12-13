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

import { api, ApiError, type CorsRule } from "../../../lib/api";
import { CorsRuleList } from "../CorsRuleList";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      cors: {
        ...actual.api.cors,
        list: vi.fn(),
        create: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CREATED_AT = "2026-12-01T10:00:00.000Z";

function makeRule(overrides: Partial<CorsRule> & { id: string }): CorsRule {
  return {
    endpointId: ENDPOINT_ID,
    origin: "https://example.com",
    allowCredentials: false,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

describe("CorsRuleList", () => {
  beforeEach(() => {
    vi.mocked(api.cors.list).mockReset();
    vi.mocked(api.cors.create).mockReset();
    vi.mocked(api.cors.delete).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders a four-column table with aligned headers and truncated long origins", async () => {
    const origin = `https://${"a".repeat(80)}.example.com`;
    vi.mocked(api.cors.list).mockResolvedValue([
      makeRule({ id: "cors-1", origin, allowCredentials: true }),
      makeRule({ id: "cors-2", origin: "http://localhost:3000" }),
    ]);

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);

    const table = await screen.findByRole("table", { name: "CORS rules" });
    expect(table.parentElement?.className).toContain("overflow-x-auto");
    expect(table.className).toContain("w-full");
    expect(table.className).toContain("table-fixed");
    const cols = table.querySelectorAll("colgroup col");
    expect(Array.from(cols).map((col) => col.className)).toEqual([
      "w-[40%]",
      "w-[25%]",
      "w-[25%]",
      "w-[10%]",
    ]);

    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toEqual(["Origin", "Credentials", "Created", "Actions"]);

    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1].textContent).toContain(origin);
    expect(rows[1].textContent).toContain("Credentials");
    expect(rows[1].textContent).toContain("2026-12-01");
    expect(within(rows[1]).getByRole("button", { name: `Delete CORS rule for ${origin}` })).toBeDefined();
    const originText = screen.getByText(origin);
    expect(originText.className).toContain("truncate");
    expect(originText.getAttribute("title")).toBe(origin);
  });

  it("refreshes immediately after a successful creation without a browser reload", async () => {
    const created = makeRule({ id: "cors-new", origin: "https://new.example.com" });
    vi.mocked(api.cors.list)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([created]);
    vi.mocked(api.cors.create).mockResolvedValueOnce(created);

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);

    await screen.findByText("No CORS rules yet");
    fireEvent.click(screen.getByRole("button", { name: "Add CORS Rule" }));
    const dialog = await screen.findByRole("dialog", { name: "Add CORS Rule" });
    fireEvent.change(within(dialog).getByLabelText(/Allowed origin/), {
      target: { value: "https://new.example.com" },
    });
    fireEvent.click(within(dialog).getByLabelText("Allow credentials"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add CORS Rule" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Add CORS Rule" })).toBeNull();
    });
    expect(await screen.findByText("https://new.example.com")).toBeDefined();
    expect(api.cors.create).toHaveBeenCalledWith(PROJECT_ID, ENDPOINT_ID, {
      origin: "https://new.example.com",
      allowCredentials: true,
    });
    expect(api.cors.list).toHaveBeenCalledTimes(2);
  });

  it("does not refresh after a failed creation", async () => {
    vi.mocked(api.cors.list).mockResolvedValue([]);
    vi.mocked(api.cors.create).mockRejectedValueOnce(new Error("boom"));

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);
    await screen.findByText("No CORS rules yet");
    fireEvent.click(screen.getByRole("button", { name: "Add CORS Rule" }));
    const dialog = await screen.findByRole("dialog", { name: "Add CORS Rule" });
    fireEvent.change(within(dialog).getByLabelText(/Allowed origin/), {
      target: { value: "https://new.example.com" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add CORS Rule" }));

    await within(dialog).findByRole("alert");
    expect(api.cors.list).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Add CORS Rule" })).toBeDefined();
  });

  it("opens a confirmation dialog and cancels without calling the delete API", async () => {
    const rule = makeRule({ id: "cors-1" });
    vi.mocked(api.cors.list).mockResolvedValue([rule]);

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);
    await screen.findByText("https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Delete CORS rule for https://example.com" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete CORS Rule?" });
    expect(within(dialog).getAllByText(/will no longer be allowed/i).length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Delete CORS Rule?" })).toBeNull();
    });
    expect(api.cors.delete).not.toHaveBeenCalled();
    expect(api.cors.list).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("https://example.com").length).toBeGreaterThan(0);
  });

  it("deletes a rule after confirmation and refreshes immediately", async () => {
    const rule = makeRule({ id: "cors-1" });
    vi.mocked(api.cors.list)
      .mockResolvedValueOnce([rule])
      .mockResolvedValueOnce([]);
    vi.mocked(api.cors.delete).mockResolvedValueOnce(undefined);

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);
    await screen.findByText("https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Delete CORS rule for https://example.com" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete CORS Rule?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Rule" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Delete CORS Rule?" })).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText("No CORS rules yet")).toBeDefined();
    });
    expect(api.cors.delete).toHaveBeenCalledWith(PROJECT_ID, ENDPOINT_ID, "cors-1");
    expect(api.cors.list).toHaveBeenCalledTimes(2);
  });

  it("shows deletion errors, keeps the rule, and does not refresh", async () => {
    const rule = makeRule({ id: "cors-1" });
    vi.mocked(api.cors.list).mockResolvedValue([rule]);
    vi.mocked(api.cors.delete).mockRejectedValueOnce(
      new ApiError({ status: 500, message: "Deletion failed", isNetworkError: false }),
    );

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);
    await screen.findByText("https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Delete CORS rule for https://example.com" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete CORS Rule?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Rule" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe("Deletion failed");
    });
    expect(screen.getByRole("dialog", { name: "Delete CORS Rule?" })).toBeDefined();
    expect(screen.getAllByText("https://example.com").length).toBeGreaterThan(0);
    expect(api.cors.list).toHaveBeenCalledTimes(1);
  });

  it("prevents duplicate deletion requests from repeated clicks", async () => {
    const rule = makeRule({ id: "cors-1" });
    let resolveDelete!: () => void;
    vi.mocked(api.cors.list).mockResolvedValue([rule]);
    vi.mocked(api.cors.delete).mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveDelete = resolve; }),
    );

    render(<CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} />);
    await screen.findByText("https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Delete CORS rule for https://example.com" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete CORS Rule?" });
    const deleteButton = within(dialog).getByRole("button", { name: "Delete Rule" });
    fireEvent.click(deleteButton);
    fireEvent.click(deleteButton);
    fireEvent.click(deleteButton);

    await waitFor(() => {
      expect(api.cors.delete).toHaveBeenCalledTimes(1);
    });
    expect(within(dialog).getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);

    resolveDelete();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Delete CORS Rule?" })).toBeNull();
    });
    expect(api.cors.delete).toHaveBeenCalledTimes(1);
  });

  it("requests another load when the refresh token changes", async () => {
    const first = makeRule({ id: "cors-1", origin: "https://one.example.com" });
    const second = makeRule({ id: "cors-2", origin: "https://two.example.com" });
    vi.mocked(api.cors.list)
      .mockResolvedValueOnce([first])
      .mockResolvedValueOnce([first, second]);

    const { rerender } = render(
      <CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} refreshToken={0} />,
    );
    await screen.findByText("https://one.example.com");

    rerender(
      <CorsRuleList projectId={PROJECT_ID} endpointId={ENDPOINT_ID} refreshToken={1} />,
    );

    expect(await screen.findByText("https://two.example.com")).toBeDefined();
    expect(api.cors.list).toHaveBeenCalledTimes(2);
  });
});
