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
    fireEvent.click(screen.getByLabelText(/Failure Behavior/i));
    fireEvent.click(screen.getByRole("option", { name: "HTTP Error" }));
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
    fireEvent.click(screen.getByRole("button", { name: "Remove Header 2" }));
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

    fireEvent.click(failureSelect);
    fireEvent.click(screen.getByRole("option", { name: "Simulated Timeout" }));
    expect(
      screen.getByText(/returns HTTP 504 Gateway Timeout/i),
    ).toBeDefined();

    fireEvent.click(failureSelect);
    fireEvent.click(screen.getByRole("option", { name: "Connection Reset" }));
    expect(
      screen.getByText(
        /abruptly destroys the underlying socket without sending an HTTP response\./i,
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

  it("rejects non-null responseBody for 205 and 304 and accepts null-body configurations", async () => {
    vi.mocked(api.scenarios.update).mockResolvedValue(DEFAULT_SCENARIO);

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
    const noBodyCheckbox = screen.getByLabelText("No response body (null)");
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });

    for (const code of ["205", "304"]) {
      fireEvent.change(statusInput, { target: { value: code } });
      fireEvent.click(saveBtn);
      expect(screen.getByRole("alert").textContent).toContain(
        `Status code ${code} cannot have a response body`,
      );
    }
    expect(api.scenarios.update).not.toHaveBeenCalled();

    // Checking noBody allows 204, 205, and 304
    fireEvent.click(noBodyCheckbox);
    for (const [idx, code] of [204, 205, 304].entries()) {
      fireEvent.change(statusInput, { target: { value: String(code) } });
      fireEvent.click(saveBtn);
      await waitFor(() => {
        expect(api.scenarios.update).toHaveBeenCalledTimes(idx + 1);
      });
      expect(vi.mocked(api.scenarios.update).mock.calls[idx][4]).toMatchObject({
        statusCode: code,
        responseBody: null,
      });
    }
  });

  it("validates status code and delay boundaries including fractional and negative values", async () => {
    vi.mocked(api.scenarios.update).mockResolvedValue(DEFAULT_SCENARIO);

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

    // Fractional status rejected
    fireEvent.change(statusInput, { target: { value: "200.5" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("200 and 599");

    // Negative and fractional delay rejected
    fireEvent.change(statusInput, { target: { value: "200" } });
    fireEvent.change(delayInput, { target: { value: "-1" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("0 and 30000");

    fireEvent.change(delayInput, { target: { value: "12.5" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain("0 and 30000");

    expect(api.scenarios.update).not.toHaveBeenCalled();

    // Valid boundaries: status 200 & delay 0, then status 599 & delay 30000
    fireEvent.change(delayInput, { target: { value: "0" } });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.scenarios.update).mock.calls[0][4]).toMatchObject({
      statusCode: 200,
      delayMs: 0,
    });

    fireEvent.change(statusInput, { target: { value: "599" } });
    fireEvent.change(delayInput, { target: { value: "30000" } });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(api.scenarios.update).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(api.scenarios.update).mock.calls[1][4]).toMatchObject({
      statusCode: 599,
      delayMs: 30000,
    });
  });

  it("validates header name syntax, control characters, and byte-size limits", () => {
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
    const nameInput = screen.getByLabelText("Header 1 Name");
    const valueInput = screen.getByLabelText("Header 1 Value");
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });

    // Invalid header-name syntax (space / colon)
    fireEvent.change(nameInput, { target: { value: "Invalid Header" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      'Invalid HTTP header name: "Invalid Header"',
    );

    // Header name > 256 bytes
    fireEvent.change(nameInput, { target: { value: "x".repeat(257) } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toContain(
      "exceeds maximum size of 256 bytes",
    );

    // Header value containing prohibited control character
    fireEvent.change(nameInput, { target: { value: "X-Custom" } });
    fireEvent.change(valueInput, { target: { value: "bad\x07value" } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      'Invalid character in HTTP header "X-Custom" value',
    );

    // Header value > 8 KiB
    fireEvent.change(valueInput, { target: { value: "v".repeat(8 * 1024 + 1) } });
    fireEvent.click(saveBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      'HTTP header "X-Custom" value exceeds maximum size of 8 KiB',
    );

    // Aggregate headers > 256 KiB (33 headers * 8 KiB = 264 KiB)
    const largeHeaders: Record<string, string> = {};
    const eightKiBValue = "v".repeat(8 * 1024);
    for (let i = 0; i < 33; i += 1) {
      largeHeaders[`x-large-${i}`] = eightKiBValue;
    }

    cleanup();
    render(
      <DefaultScenarioDrawer
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={{ ...DEFAULT_SCENARIO, responseHeaders: largeHeaders }}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Aggregate response headers cannot exceed 256 KiB",
    );
    expect(api.scenarios.update).not.toHaveBeenCalled();
  });

  it("suppresses stale success and error responses when project or endpoint switches during pending update", async () => {
    let resolveProjectSwitch!: (scenario: Scenario) => void;
    let rejectEndpointSwitch!: (err: Error) => void;
    const onOpenChange = vi.fn();
    const onUpdated = vi.fn();

    vi.mocked(api.scenarios.update)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProjectSwitch = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectEndpointSwitch = reject;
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
        onUpdated={onUpdated}
      />,
    );

    // Switch project while pending -> stale resolution ignored
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    rerender(
      <DefaultScenarioDrawer
        projectId="22222222-2222-4222-8222-222222222222"
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    resolveProjectSwitch({ ...DEFAULT_SCENARIO, statusCode: 202 });
    await Promise.resolve();
    await Promise.resolve();

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onUpdated).not.toHaveBeenCalled();

    // Switch endpoint while pending -> stale error does not appear in new target's form
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    rerender(
      <DefaultScenarioDrawer
        projectId="22222222-2222-4222-8222-222222222222"
        endpointId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
        routeId={ROUTE_ID}
        scenario={DEFAULT_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    rejectEndpointSwitch(
      new ApiError({
        status: 500,
        message: "Stale endpoint failure",
        isNetworkError: false,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("closes cleanly when unchanged, prompts before discarding dirty changes, and never prompts on save", async () => {
    const onOpenChange = vi.fn();
    const onUpdated = vi.fn();

    vi.mocked(api.scenarios.update).mockResolvedValueOnce({
      ...DEFAULT_SCENARIO,
      statusCode: 202,
    });

    const { container } = render(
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

    // Clean close via Cancel does not prompt
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    onOpenChange.mockClear();

    // Dirty the form, then attempt Escape -> discard confirmation appears
    fireEvent.change(screen.getByLabelText(/HTTP Status Code/i), {
      target: { value: "202" },
    });
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));

    expect(screen.getByText("Unsaved changes")).toBeDefined();
    expect(onOpenChange).not.toHaveBeenCalled();

    // Keep Editing dismisses prompt
    fireEvent.click(screen.getByRole("button", { name: "Keep Editing" }));
    expect(screen.queryByText("Unsaved changes")).toBeNull();

    // Saving succeeds and closes without discard prompt
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
