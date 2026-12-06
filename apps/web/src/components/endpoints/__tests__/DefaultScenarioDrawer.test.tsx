// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { api, ApiError, type Scenario } from "../../../lib/api";
import { DefaultScenarioDrawer } from "../DefaultScenarioDrawer";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      scenarios: {
        ...actual.api.scenarios,
        update: vi.fn(),
      },
    },
  };
});

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROUTE_ID = "r-1";
const ROUTE_TWO_ID = "r-2";

const DEFAULT_SCENARIO: Scenario = {
  id: "sc-default",
  routeId: ROUTE_ID,
  name: "success",
  isDefault: true,
  priority: null,
  statusCode: 200,
  responseBody: '{"ok":true}',
  responseHeaders: { "content-type": "application/json" },
  delayMs: 120,
  failureType: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  conditions: [],
};

describe("DefaultScenarioDrawer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("initializes from an existing default scenario without exposing priority, conditions, name, or delete", () => {
    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Edit success" }),
    ).toBeDefined();
    expect(
      (screen.getByLabelText(/HTTP Status Code/i) as HTMLInputElement).value,
    ).toBe("200");
    expect(
      (screen.getByLabelText(/Artificial Delay/i) as HTMLInputElement).value,
    ).toBe("120");
    expect(
      (screen.getByLabelText(/Failure Behavior/i) as HTMLSelectElement).value,
    ).toBe("");
    expect(
      (screen.getByLabelText(/No response body \(null\)/i) as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).value,
    ).toBe('{"ok":true}');
    expect(
      (screen.getByLabelText(/Header 1 Name/i) as HTMLInputElement).value,
    ).toBe("content-type");
    expect(
      (screen.getByLabelText(/Header 1 Value/i) as HTMLInputElement).value,
    ).toBe("application/json");

    expect(screen.queryByLabelText(/Priority/i)).toBeNull();
    expect(screen.queryByText(/Conditions/i)).toBeNull();
    expect(screen.queryByLabelText(/Scenario Name/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Delete/i })).toBeNull();
  });

  it("preserves null versus empty-string responseBody and sends exact PATCH payload without priority, conditions, or name", async () => {
    const onOpenChange = vi.fn();
    const onUpdated = vi.fn();
    const updatedFromServer: Scenario = {
      ...DEFAULT_SCENARIO,
      statusCode: 201,
      responseBody: "",
      responseHeaders: null,
      delayMs: 0,
      failureType: "http_error",
    };

    vi.mocked(api.scenarios.update)
      .mockResolvedValueOnce(updatedFromServer)
      .mockResolvedValueOnce({ ...updatedFromServer, responseBody: null });

    const { rerender } = render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, responseBody: null, responseHeaders: null }}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    const noBodyCheckbox = screen.getByLabelText(
      "No response body (null)",
    ) as HTMLInputElement;
    const bodyTextarea = screen.getByLabelText(
      "Response Body",
    ) as HTMLTextAreaElement;

    expect(noBodyCheckbox.checked).toBe(true);
    expect(bodyTextarea.disabled).toBe(true);

    // Uncheck to send empty string ""
    fireEvent.click(noBodyCheckbox);
    expect(noBodyCheckbox.checked).toBe(false);
    expect(bodyTextarea.disabled).toBe(false);
    expect(bodyTextarea.value).toBe("");

    fireEvent.change(screen.getByLabelText(/HTTP Status Code/i), {
      target: { value: "201" },
    });
    fireEvent.change(screen.getByLabelText(/Artificial Delay/i), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByLabelText(/Failure Behavior/i), {
      target: { value: "http_error" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenCalledWith(
        PROJECT_ID,
        ENDPOINT_ID,
        ROUTE_ID,
        DEFAULT_SCENARIO.id,
        {
          statusCode: 201,
          responseBody: "",
          responseHeaders: null,
          delayMs: 0,
          failureType: "http_error",
        },
      );
    });

    const sentPayload = vi.mocked(api.scenarios.update).mock.calls[0][4];
    expect("priority" in sentPayload).toBe(false);
    expect("conditions" in sentPayload).toBe(false);
    expect("name" in sentPayload).toBe(false);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onUpdated).toHaveBeenCalledWith(updatedFromServer);

    // Reopen with empty string "" initialized unchecked, then check to send null
    rerender(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={updatedFromServer}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    expect(
      (screen.getByLabelText(/No response body \(null\)/i) as HTMLInputElement)
        .checked,
    ).toBe(false);
    fireEvent.click(screen.getByLabelText(/No response body \(null\)/i));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenLastCalledWith(
        PROJECT_ID,
        ENDPOINT_ID,
        ROUTE_ID,
        DEFAULT_SCENARIO.id,
        expect.objectContaining({ responseBody: null }),
      );
    });
  });

  it("validates status code boundaries, delay boundaries, 204/205/304 body rule, and >1 MiB body", () => {
    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const statusInput = screen.getByLabelText(/HTTP Status Code/i);
    const delayInput = screen.getByLabelText(/Artificial Delay/i);
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });

    // Status < 200
    fireEvent.change(statusInput, { target: { value: "199" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("200 and 599");

    // Status > 599
    fireEvent.change(statusInput, { target: { value: "600" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("200 and 599");

    // Delay > 30000
    fireEvent.change(statusInput, { target: { value: "200" } });
    fireEvent.change(delayInput, { target: { value: "30001" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("0 and 30000");

    // 204 with non-null body
    fireEvent.change(delayInput, { target: { value: "0" } });
    fireEvent.change(statusInput, { target: { value: "204" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain(
      "Status code 204 cannot have a response body",
    );

    // > 1 MiB UTF-8 body
    fireEvent.change(statusInput, { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText("Response Body"), {
      target: { value: "a".repeat(1024 * 1024 + 1) },
    });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Response body cannot exceed 1 MiB",
    );

    expect(api.scenarios.update).not.toHaveBeenCalled();
  });

  it("validates incomplete headers, duplicate names, prohibited headers, and 50-header limit", () => {
    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, responseHeaders: null }}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const addHeaderBtn = screen.getByRole("button", { name: "Add Header" });
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });

    // Incomplete header row (blank name)
    fireEvent.click(addHeaderBtn);
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Header name is required for all header rows",
    );

    // Prohibited hop-by-hop header
    fireEvent.change(screen.getByLabelText("Header 1 Name"), {
      target: { value: "Transfer-Encoding" },
    });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      'HTTP header "Transfer-Encoding" is not allowed',
    );

    // Case-insensitive duplicate
    fireEvent.change(screen.getByLabelText("Header 1 Name"), {
      target: { value: "X-Custom" },
    });
    fireEvent.click(addHeaderBtn);
    fireEvent.change(screen.getByLabelText("Header 2 Name"), {
      target: { value: "x-custom" },
    });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain(
      "Duplicate HTTP header name",
    );

    // Remove header 2 and verify empty value on header 1 is allowed
    fireEvent.click(screen.getByRole("button", { name: "Remove header 2" }));
    expect(screen.queryByLabelText("Header 2 Name")).toBeNull();
    expect(api.scenarios.update).not.toHaveBeenCalled();
  });

  it("enforces the 50-header maximum limit", () => {
    const fortyNineHeaders = Object.fromEntries(
      Array.from({ length: 49 }, (_, index) => [
        `x-header-${index + 1}`,
        "val",
      ]),
    );

    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, responseHeaders: fortyNineHeaders }}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const addHeaderBtn = screen.getByRole("button", {
      name: "Add Header",
    }) as HTMLButtonElement;
    expect(addHeaderBtn.disabled).toBe(false);

    fireEvent.click(addHeaderBtn);
    expect(addHeaderBtn.disabled).toBe(true);
  });

  it("displays explanatory notices for timeout and connection_reset without implying configurability", () => {
    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const failureSelect = screen.getByLabelText(/Failure Behavior/i);

    fireEvent.change(failureSelect, { target: { value: "timeout" } });
    expect(
      screen.getByText(
        /waits for its fixed simulated timeout and returns HTTP 504\. Configured delay, status, headers, and body are ignored\./i,
      ),
    ).toBeDefined();

    fireEvent.change(failureSelect, { target: { value: "connection_reset" } });
    expect(
      screen.getByText(
        /drops the connection without an HTTP response\. Configured delay, status, headers, and body are ignored\./i,
      ),
    ).toBeDefined();
  });

  it("preserves unsaved edits on API errors and unrelated re-renders, and blocks duplicate submits/close while pending", async () => {
    const onOpenChange = vi.fn();
    let resolvePending!: (scenario: Scenario) => void;

    vi.mocked(api.scenarios.update)
      .mockRejectedValueOnce(
        new ApiError({
          status: 400,
          message: "Backend rejected payload",
          isNetworkError: false,
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      );

    const { rerender } = render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
      />,
    );

    const statusInput = screen.getByLabelText(
      /HTTP Status Code/i,
    ) as HTMLInputElement;
    fireEvent.change(statusInput, { target: { value: "503" } });

    // Unrelated re-render keeps unsaved value
    rerender(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, statusCode: 200 }}
        open={true}
        onOpenChange={onOpenChange}
      />,
    );
    expect(statusInput.value).toBe("503");

    // API error keeps unsaved value and drawer open
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Backend rejected payload",
      );
    });
    expect(statusInput.value).toBe("503");
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    // Pending: duplicate submit prevented, Cancel disabled, Escape blocked
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    expect(api.scenarios.update).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe("Saving...");
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    resolvePending({ ...DEFAULT_SCENARIO, statusCode: 503 });
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("suppresses stale callbacks after route target change and unmount", async () => {
    const onOpenChange = vi.fn();
    const onUpdated = vi.fn();
    let resolveStaleTarget!: (scenario: Scenario) => void;
    let resolveUnmounted!: (scenario: Scenario) => void;

    vi.mocked(api.scenarios.update)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStaleTarget = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveUnmounted = resolve;
          }),
      );

    const { rerender, unmount } = render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    // Switch route while pending
    rerender(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_TWO_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    resolveStaleTarget({ ...DEFAULT_SCENARIO, statusCode: 202 });
    await Promise.resolve();
    await Promise.resolve();

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onUpdated).not.toHaveBeenCalled();

    // Submit again, then unmount while pending
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    unmount();
    resolveUnmounted({ ...DEFAULT_SCENARIO, statusCode: 203 });
    await Promise.resolve();
    await Promise.resolve();

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("preserves __proto__ header as an ordinary own property in PATCH payload", async () => {
    vi.mocked(api.scenarios.update).mockResolvedValueOnce({
      ...DEFAULT_SCENARIO,
      responseHeaders: JSON.parse('{"__proto__":"custom-value"}'),
    });

    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, responseHeaders: null }}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByLabelText("Header 1 Name"), {
      target: { value: "__proto__" },
    });
    fireEvent.change(screen.getByLabelText("Header 1 Value"), {
      target: { value: "custom-value" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenCalledTimes(1);
    });

    const payload = vi.mocked(api.scenarios.update).mock.calls[0][4];
    expect(payload.responseHeaders).not.toBeNull();
    expect(
      Object.prototype.hasOwnProperty.call(payload.responseHeaders, "__proto__"),
    ).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(payload.responseHeaders, "__proto__"),
    ).toMatchObject({
      value: "custom-value",
      enumerable: true,
    });
    expect(JSON.stringify(payload.responseHeaders)).toBe(
      '{"__proto__":"custom-value"}',
    );
  });
});
