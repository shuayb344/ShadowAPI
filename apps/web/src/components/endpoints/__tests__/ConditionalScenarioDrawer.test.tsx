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
import { ConditionalScenarioDrawer } from "../ConditionalScenarioDrawer";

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
        create: vi.fn(),
        update: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROUTE_ONE_ID = "r-1";
const ROUTE_TWO_ID = "r-2";

const EXISTING_CONDITIONAL_SCENARIO: Scenario = {
  id: "sc-cond-1",
  routeId: ROUTE_ONE_ID,
  name: "rate-limited",
  isDefault: false,
  priority: 500,
  statusCode: 429,
  responseBody: '{"error":"Too many requests"}',
  responseHeaders: { "retry-after": "60" },
  delayMs: 150,
  failureType: "http_error",
  createdAt: "2026-12-01T10:05:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  conditions: [
    {
      id: "cond-1",
      scenarioId: "sc-cond-1",
      source: "query",
      property: "role",
      operator: "equals",
      value: "admin",
      createdAt: "2026-12-01T10:05:00.000Z",
    },
    {
      id: "cond-2",
      scenarioId: "sc-cond-1",
      source: "header",
      property: "x-debug",
      operator: "exists",
      value: null,
      createdAt: "2026-12-01T10:05:01.000Z",
    },
  ],
};

describe("ConditionalScenarioDrawer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("validates required name, name length boundaries, and priority boundaries/integer rules", () => {
    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText(/Scenario Name/i);
    const priorityInput = screen.getByLabelText(/Priority \(1–1000\)/i);
    const propertyInput = screen.getByLabelText(/Condition Property/i);
    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });

    fireEvent.change(propertyInput, { target: { value: "role" } });

    // Empty / whitespace name
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Scenario name is required",
    );

    // > 100 chars name
    fireEvent.change(nameInput, { target: { value: "a".repeat(101) } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Scenario name must be 100 characters or fewer",
    );

    // Priority 0
    fireEvent.change(nameInput, { target: { value: "a" } });
    fireEvent.change(priorityInput, { target: { value: "0" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Priority must be an integer between 1 and 1000",
    );

    // Priority 1001
    fireEvent.change(priorityInput, { target: { value: "1001" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Priority must be an integer between 1 and 1000",
    );

    // Non-integer priority
    fireEvent.change(priorityInput, { target: { value: "12.5" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Priority must be an integer between 1 and 1000",
    );

    expect(api.scenarios.create).not.toHaveBeenCalled();
  });

  it("creates a conditional scenario with query/header string values and excludes path_param", async () => {
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();
    const createdScenario: Scenario = {
      ...EXISTING_CONDITIONAL_SCENARIO,
      id: "sc-created-1",
      name: "Admin query",
      priority: 1,
      conditions: [
        {
          id: "c-1",
          scenarioId: "sc-created-1",
          source: "query",
          property: "role",
          operator: "equals",
          value: "admin",
          createdAt: "2026-12-01T10:05:00.000Z",
        },
      ],
    };
    vi.mocked(api.scenarios.create).mockResolvedValueOnce(createdScenario);

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />,
    );

    const sourceSelect = screen.getByLabelText("Condition Source");
    expect(sourceSelect.querySelector('option[value="path_param"]')).toBeNull();
    expect(
      screen.getByText(/strict AND semantics/i),
    ).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "  Admin query  " },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "  role  " },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "admin" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));

    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(1);
    });

    const payload = vi.mocked(api.scenarios.create).mock.calls[0][3];
    expect(payload).toEqual({
      name: "Admin query",
      priority: 1,
      statusCode: 200,
      responseBody: null,
      responseHeaders: null,
      delayMs: 0,
      failureType: null,
      conditions: [
        {
          source: "query",
          property: "role",
          operator: "equals",
          value: "admin",
        },
      ],
    });
    expect("id" in payload).toBe(false);
    expect("routeId" in payload).toBe(false);
    expect("isDefault" in payload).toBe(false);

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCreated).toHaveBeenCalledWith(createdScenario);
  });

  it("supports body string, number, boolean, null values and omits value for exists/not_exists", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Body check" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "1000" },
    });
    fireEvent.change(screen.getByLabelText("Condition Source"), {
      target: { value: "body" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "count" },
    });

    // Body number (invalid then valid)
    fireEvent.change(screen.getByLabelText("Condition Value Type"), {
      target: { value: "number" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Condition value must be a valid finite number",
    );

    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "42" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[0][3].conditions[0]).toEqual({
      source: "body",
      property: "count",
      operator: "equals",
      value: 42,
    });

    // Body boolean
    fireEvent.change(screen.getByLabelText("Condition Value Type"), {
      target: { value: "boolean" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "false" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[1][3].conditions[0]).toEqual({
      source: "body",
      property: "count",
      operator: "equals",
      value: false,
    });

    // Body null
    fireEvent.change(screen.getByLabelText("Condition Value Type"), {
      target: { value: "null" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(3);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[2][3].conditions[0]).toEqual({
      source: "body",
      property: "count",
      operator: "equals",
      value: null,
    });

    // Body string
    fireEvent.change(screen.getByLabelText("Condition Value Type"), {
      target: { value: "string" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "vip" },
    });
    fireEvent.change(screen.getByLabelText("Condition Operator"), {
      target: { value: "not_equals" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(4);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[3][3].conditions[0]).toEqual({
      source: "body",
      property: "count",
      operator: "not_equals",
      value: "vip",
    });

    // exists omits value and hides value controls
    fireEvent.change(screen.getByLabelText("Condition Source"), {
      target: { value: "header" },
    });
    fireEvent.change(screen.getByLabelText("Condition Operator"), {
      target: { value: "exists" },
    });
    expect(screen.queryByLabelText("Condition Value")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(5);
    });
    const existsCondition =
      vi.mocked(api.scenarios.create).mock.calls[4][3].conditions[0];
    expect(existsCondition).toEqual({
      source: "header",
      property: "count",
      operator: "exists",
    });
    expect("value" in existsCondition).toBe(false);

    // not_exists omits value
    fireEvent.change(screen.getByLabelText("Condition Operator"), {
      target: { value: "not_exists" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(6);
    });
    const notExistsCondition =
      vi.mocked(api.scenarios.create).mock.calls[5][3].conditions[0];
    expect(notExistsCondition).toEqual({
      source: "header",
      property: "count",
      operator: "not_exists",
    });
    expect("value" in notExistsCondition).toBe(false);
  });

  it("preserves entered values on API failure and prevents duplicate create submissions", async () => {
    let rejectCreate!: (err: Error) => void;
    const onOpenChange = vi.fn();

    vi.mocked(api.scenarios.create).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectCreate = reject;
        }),
    );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={onOpenChange}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "My Scenario" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "tier" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "pro" },
    });

    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(api.scenarios.create).toHaveBeenCalledTimes(1);

    rejectCreate(
      new ApiError({
        status: 400,
        message: "Scenario limit reached",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Scenario limit reached",
      );
    });

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("My Scenario");
    expect(
      (screen.getByLabelText(/Condition Property/i) as HTMLInputElement).value,
    ).toBe("tier");
    expect(
      (screen.getByLabelText("Condition Value") as HTMLInputElement).value,
    ).toBe("pro");
  });

  it("populates edit mode, omits conditions from PATCH payload, and preserves error/duplicate locks", async () => {
    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (scenario: Scenario) => void;
    const onOpenChange = vi.fn();
    const onUpdated = vi.fn();

    vi.mocked(api.scenarios.update)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );

    render(
      <ConditionalScenarioDrawer
        mode="edit"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        scenario={EXISTING_CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );

    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("rate-limited");
    expect(
      (screen.getByLabelText(/Priority \(1–1000\)/i) as HTMLInputElement).value,
    ).toBe("500");
    expect(
      (screen.getByLabelText(/HTTP Status Code/i) as HTMLInputElement).value,
    ).toBe("429");
    expect(
      screen.getByText(/Existing conditions \(2\)/i),
    ).toBeDefined();
    expect(screen.queryByLabelText("Condition Source")).toBeNull();

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "rate-limited-v2" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "650" },
    });

    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    expect(api.scenarios.update).toHaveBeenCalledTimes(1);

    rejectFirst(
      new ApiError({
        status: 500,
        message: "Update failed",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Update failed");
    });

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("rate-limited-v2");

    // Retry succeeds
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(api.scenarios.update).toHaveBeenCalledTimes(2);

    const patchPayload = vi.mocked(api.scenarios.update).mock.calls[1][4];
    expect(patchPayload).toEqual({
      name: "rate-limited-v2",
      priority: 650,
      statusCode: 429,
      responseBody: '{"error":"Too many requests"}',
      responseHeaders: { "retry-after": "60" },
      delayMs: 150,
      failureType: "http_error",
    });
    expect("conditions" in patchPayload).toBe(false);

    const updatedScenario: Scenario = {
      ...EXISTING_CONDITIONAL_SCENARIO,
      name: "rate-limited-v2",
      priority: 650,
    };
    resolveSecond(updatedScenario);

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onUpdated).toHaveBeenCalledWith(updatedScenario);
  });

  it("suppresses stale callbacks on project, endpoint, route switch and unmount", async () => {
    let resolveRouteSwitch!: (scenario: Scenario) => void;
    let resolveEndpointSwitch!: (scenario: Scenario) => void;
    let resolveProjectSwitch!: (scenario: Scenario) => void;
    let resolveUnmount!: (scenario: Scenario) => void;
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();
    const onUpdated = vi.fn();

    vi.mocked(api.scenarios.create)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRouteSwitch = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveEndpointSwitch = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProjectSwitch = resolve;
          }),
      );

    vi.mocked(api.scenarios.update).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUnmount = resolve;
        }),
    );

    const { rerender, unmount } = render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
        onUpdated={onUpdated}
      />,
    );

    const submitCreate = () => {
      fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
        target: { value: "Test" },
      });
      fireEvent.change(screen.getByLabelText(/Condition Property/i), {
        target: { value: "k" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    };

    // Route switch during pending create
    submitCreate();
    rerender(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_TWO_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />,
    );
    resolveRouteSwitch(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onCreated).not.toHaveBeenCalled();

    // Endpoint switch during pending create
    submitCreate();
    rerender(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />,
    );
    resolveEndpointSwitch(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onCreated).not.toHaveBeenCalled();

    // Project switch during pending create
    submitCreate();
    rerender(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />,
    );
    resolveProjectSwitch(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onCreated).not.toHaveBeenCalled();

    // Unmount during pending edit
    rerender(
      <ConditionalScenarioDrawer
        mode="edit"
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
        scenario={EXISTING_CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onUpdated={onUpdated}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    unmount();
    resolveUnmount(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("explains that timeout uses a fixed duration, returns HTTP 504, and ignores configured delay and response settings", () => {
    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Failure Behavior"), {
      target: { value: "timeout" },
    });

    const notice = screen.getByText(/fixed simulated timeout duration/i);
    expect(notice.textContent).toContain("5 seconds by default");
    expect(notice.textContent).toContain("HTTP 504 Gateway Timeout");
    expect(notice.textContent).toMatch(
      /Configured delay, status code, response headers, and response body are ignored/i,
    );
  });

  it("explains that connection_reset destroys the socket without an HTTP response and ignores configured delay and response settings", () => {
    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Failure Behavior"), {
      target: { value: "connection_reset" },
    });

    const notice = screen.getByText(/abruptly destroys the underlying socket/i);
    expect(notice.textContent).toMatch(/without\s+sending an HTTP response/i);
    expect(notice.textContent).toMatch(
      /Configured delay, status code, response\s+headers, and response body are ignored/i,
    );
  });

  it("accepts 1-char and 100-char scenario names and enforces condition property and priority rules", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText(/Scenario Name/i);
    const priorityInput = screen.getByLabelText(/Priority \(1–1000\)/i);
    const propertyInput = screen.getByLabelText(/Condition Property/i);
    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });

    // Negative and non-numeric priority rejected
    fireEvent.change(nameInput, { target: { value: "a" } });
    fireEvent.change(propertyInput, { target: { value: "role" } });
    fireEvent.change(priorityInput, { target: { value: "-5" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Priority must be an integer between 1 and 1000",
    );

    fireEvent.change(priorityInput, { target: { value: "abc" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Priority must be an integer between 1 and 1000",
    );

    // Empty and whitespace-only condition property rejected
    fireEvent.change(priorityInput, { target: { value: "100" } });
    fireEvent.change(propertyInput, { target: { value: "" } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Condition property is required",
    );

    fireEvent.change(propertyInput, { target: { value: "   " } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Condition property is required",
    );

    // 256-char condition property rejected
    fireEvent.change(propertyInput, { target: { value: "p".repeat(256) } });
    fireEvent.click(submitBtn);
    expect(screen.getByRole("alert").textContent).toBe(
      "Condition property must be 255 characters or fewer",
    );
    expect(api.scenarios.create).not.toHaveBeenCalled();

    // 1-char name and 255-char condition property accepted
    const prop255 = "p".repeat(255);
    fireEvent.change(propertyInput, { target: { value: prop255 } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[0][3]).toMatchObject({
      name: "a",
      conditions: [{ property: prop255 }],
    });

    // 100-char name accepted
    const name100 = "n".repeat(100);
    fireEvent.change(nameInput, { target: { value: name100 } });
    fireEvent.change(propertyInput, { target: { value: "role" } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[1][3].name).toBe(name100);
  });

  it("validates body numeric condition edge cases and sends header equals/not_equals payloads", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Numeric & header test" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "amount" },
    });
    fireEvent.change(screen.getByLabelText("Condition Source"), {
      target: { value: "body" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value Type"), {
      target: { value: "number" },
    });

    const valueInput = screen.getByLabelText("Condition Value");
    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });

    // Reject NaN, Infinity, and non-numeric input
    for (const invalid of ["NaN", "Infinity", "abc"]) {
      fireEvent.change(valueInput, { target: { value: invalid } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert").textContent).toBe(
        "Condition value must be a valid finite number",
      );
    }
    expect(api.scenarios.create).not.toHaveBeenCalled();

    // Accept zero, negative, and decimal numbers
    for (const [index, [raw, expected]] of [
      ["0", 0],
      ["-12", -12],
      ["3.14", 3.14],
    ].entries()) {
      fireEvent.change(valueInput, { target: { value: raw } });
      fireEvent.click(submitBtn);
      await waitFor(() => {
        expect(api.scenarios.create).toHaveBeenCalledTimes(index + 1);
      });
      expect(
        vi.mocked(api.scenarios.create).mock.calls[index][3].conditions[0],
      ).toEqual({
        source: "body",
        property: "amount",
        operator: "equals",
        value: expected,
      });
    }

    // Header equals and not_equals with string values
    fireEvent.change(screen.getByLabelText("Condition Source"), {
      target: { value: "header" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "x-env" },
    });
    fireEvent.change(screen.getByLabelText("Condition Operator"), {
      target: { value: "equals" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "staging" },
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(4);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[3][3].conditions[0]).toEqual({
      source: "header",
      property: "x-env",
      operator: "equals",
      value: "staging",
    });

    fireEvent.change(screen.getByLabelText("Condition Operator"), {
      target: { value: "not_equals" },
    });
    fireEvent.change(screen.getByLabelText("Condition Value"), {
      target: { value: "production" },
    });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(5);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[4][3].conditions[0]).toEqual({
      source: "header",
      property: "x-env",
      operator: "not_equals",
      value: "production",
    });
  });

  it("rejects non-null responseBody for 204, 205, and 304 and accepts valid configurations", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Status check" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "role" },
    });

    const noBodyCheckbox = screen.getByLabelText("No response body (null)");
    const statusInput = screen.getByLabelText(/HTTP Status Code/i);
    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });

    // Uncheck noBody so responseBody is non-null ("")
    fireEvent.click(noBodyCheckbox);

    for (const code of ["204", "205", "304"]) {
      fireEvent.change(statusInput, { target: { value: code } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert").textContent).toContain(
        `Status code ${code} cannot have a response body`,
      );
    }
    expect(api.scenarios.create).not.toHaveBeenCalled();

    // Checking noBody allows 204
    fireEvent.change(statusInput, { target: { value: "204" } });
    fireEvent.click(noBodyCheckbox);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.scenarios.create).mock.calls[0][3]).toMatchObject({
      statusCode: 204,
      responseBody: null,
    });
  });

  it("handles HTTP 409 duplicate scenario name with retry and blocks Cancel/close while pending", async () => {
    let rejectConflict!: (err: Error) => void;
    let resolveRetry!: (scenario: Scenario) => void;
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();

    vi.mocked(api.scenarios.create)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectConflict = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );

    render(
      <ConditionalScenarioDrawer
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        open={true}
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "duplicate-name" },
    });
    fireEvent.change(screen.getByLabelText(/Condition Property/i), {
      target: { value: "role" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));

    // Cancel disabled and Close button hidden while submitting
    const cancelBtn = screen.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    rejectConflict(
      new ApiError({
        status: 409,
        message: "A scenario with this name already exists on this route",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "A scenario with this name already exists on this route",
      );
    });

    // Entered values remain intact and drawer stays open
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("duplicate-name");
    expect(
      (screen.getByLabelText(/Condition Property/i) as HTMLInputElement).value,
    ).toBe("role");

    // Rename and retry succeeds
    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "unique-name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    expect(api.scenarios.create).toHaveBeenCalledTimes(2);

    resolveRetry({ ...EXISTING_CONDITIONAL_SCENARIO, name: "unique-name" });
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
});
