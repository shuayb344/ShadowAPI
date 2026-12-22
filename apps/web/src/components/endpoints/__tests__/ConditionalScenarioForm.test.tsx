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
import { ConditionalScenarioForm } from "../ConditionalScenarioForm";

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
const ROUTE_ONE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ROUTE_TWO_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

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

describe("ConditionalScenarioForm", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("validates required scenario name, name length boundaries, and priority integer rules", () => {
    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    const nameInput = screen.getByLabelText(/Scenario Name/i);
    const priorityInput = screen.getByLabelText(/Priority \(1–1000\)/i);
    const propertyInput = screen.getByLabelText(/Condition 1 Property/i);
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

    // Priority 0, 1001, non-integer, negative, non-numeric
    fireEvent.change(nameInput, { target: { value: "a" } });
    for (const invalidPriority of ["0", "1001", "12.5", "-5", "abc"]) {
      fireEvent.change(priorityInput, { target: { value: invalidPriority } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert").textContent).toBe(
        "Priority must be an integer between 1 and 1000",
      );
    }

    expect(api.scenarios.create).not.toHaveBeenCalled();
  });

  it("accepts 1-char and 100-char scenario names and enforces condition property boundaries", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    const nameInput = screen.getByLabelText(/Scenario Name/i);
    const propertyInput = screen.getByLabelText(/Condition 1 Property/i);
    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });

    fireEvent.change(nameInput, { target: { value: "a" } });

    // Empty, whitespace-only, and >255-char condition property rejected
    for (const invalidProperty of ["", "   ", "p".repeat(256)]) {
      fireEvent.change(propertyInput, { target: { value: invalidProperty } });
      fireEvent.click(submitBtn);
      expect(screen.getByRole("alert").textContent).toBe(
        invalidProperty.trim()
          ? "Condition property must be 255 characters or fewer"
          : "Condition property is required",
      );
    }
    expect(api.scenarios.create).not.toHaveBeenCalled();

    // 1-char name and 255-char property accepted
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

  it("creates a conditional scenario with trimmed query/header string values and invokes onCreated", async () => {
    const onCreated = vi.fn();
    const createdScenario: Scenario = {
      ...EXISTING_CONDITIONAL_SCENARIO,
      id: "sc-created-1",
      name: "Admin query",
      priority: 1,
    };
    vi.mocked(api.scenarios.create).mockResolvedValueOnce(createdScenario);

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        onCreated={onCreated}
      />,
    );

    const sourceSelect = screen.getByLabelText("Condition 1 Source");
    expect(sourceSelect.querySelector('option[value="path_param"]')).toBeNull();

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "  Admin query  " },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "  role  " },
    });
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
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
    expect(onCreated).toHaveBeenCalledWith(createdScenario);
  });

  it("supports body string, number, boolean, null values and omits value for exists/not_exists", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Body check" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "1000" },
    });
    fireEvent.click(screen.getByLabelText("Condition 1 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request body (body)" }));
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "count" },
    });

    // Body number (invalid then valid)
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "Number" }));
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    expect(screen.getByRole("alert").textContent).toBe(
      "Condition value must be a valid finite number",
    );

    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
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
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "Boolean" }));
    fireEvent.click(screen.getByLabelText("Condition 1 Value"));
    fireEvent.click(screen.getByRole("option", { name: "false" }));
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
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "Null" }));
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
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "String" }));
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
      target: { value: "vip" },
    });
    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Not equals (not_equals)" }));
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
    fireEvent.click(screen.getByLabelText("Condition 1 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request header (header)" }));
    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Exists (exists)" }));
    expect(screen.queryByLabelText("Condition 1 Value")).toBeNull();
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
    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Does not exist (not_exists)" }));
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

  it("validates body numeric condition edge cases and sends header equals/not_equals payloads", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Numeric & header test" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "amount" },
    });
    fireEvent.click(screen.getByLabelText("Condition 1 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request body (body)" }));
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "Number" }));

    const valueInput = screen.getByLabelText("Condition 1 Value");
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
    fireEvent.click(screen.getByLabelText("Condition 1 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request header (header)" }));
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "x-env" },
    });
    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Equals (equals)" }));
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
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

    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Not equals (not_equals)" }));
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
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

  it("submits multiple conditions in order", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Two conditions" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "  role  " },
    });
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
      target: { value: "admin" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Condition" }));

    fireEvent.click(screen.getByLabelText("Condition 2 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request header (header)" }));
    fireEvent.click(screen.getByLabelText("Condition 2 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Exists (exists)" }));
    fireEvent.change(screen.getByLabelText(/Condition 2 Property/i), {
      target: { value: "x-debug" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));

    await waitFor(() => {
      expect(api.scenarios.create).toHaveBeenCalledTimes(1);
    });

    expect(
      vi.mocked(api.scenarios.create).mock.calls[0][3].conditions,
    ).toEqual([
      { source: "query", property: "role", operator: "equals", value: "admin" },
      { source: "header", property: "x-debug", operator: "exists" },
    ]);
  });

  it("rejects non-null responseBody for 204, 205, and 304 and accepts valid configurations", async () => {
    vi.mocked(api.scenarios.create).mockResolvedValue(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "Status check" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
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

  it("populates edit mode, includes conditions in PATCH payload, and preserves error/duplicate locks", async () => {
    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: (scenario: Scenario) => void;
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
      <ConditionalScenarioForm
        mode="edit"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        scenario={EXISTING_CONDITIONAL_SCENARIO}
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
      (screen.getByLabelText("Condition 1 Source") as HTMLSelectElement).value,
    ).toBe("query");
    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement).value,
    ).toBe("role");
    expect(
      (screen.getByLabelText("Condition 1 Value") as HTMLInputElement).value,
    ).toBe("admin");
    expect(
      (screen.getByLabelText("Condition 2 Source") as HTMLSelectElement).value,
    ).toBe("header");
    expect(
      (screen.getByLabelText("Condition 2 Operator") as HTMLSelectElement)
        .value,
    ).toBe("exists");

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "rate-limited-v2" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "650" },
    });
    fireEvent.change(screen.getByLabelText("Condition 1 Value"), {
      target: { value: "superadmin" },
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
      conditions: [
        {
          source: "query",
          property: "role",
          operator: "equals",
          value: "superadmin",
        },
        {
          source: "header",
          property: "x-debug",
          operator: "exists",
        },
      ],
    });

    const updatedScenario: Scenario = {
      ...EXISTING_CONDITIONAL_SCENARIO,
      name: "rate-limited-v2",
      priority: 650,
    };
    resolveSecond(updatedScenario);

    await waitFor(() => {
      expect(onUpdated).toHaveBeenCalledWith(updatedScenario);
    });
  });

  it("handles HTTP 409 duplicate scenario name with rename-and-retry and disables Cancel while pending", async () => {
    let rejectConflict!: (err: Error) => void;
    let resolveRetry!: (scenario: Scenario) => void;
    const onCancel = vi.fn();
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
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        onCancel={onCancel}
        onCreated={onCreated}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "duplicate-name" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "role" },
    });

    const submitBtn = screen.getByRole("button", { name: "Create Scenario" });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    expect(api.scenarios.create).toHaveBeenCalledTimes(1);

    // Cancel is disabled while submission is pending
    const cancelBtn = screen.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);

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

    // Entered values remain intact and Cancel is re-enabled
    expect(cancelBtn.disabled).toBe(false);
    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("duplicate-name");
    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement).value,
    ).toBe("role");

    // Rename and retry succeeds
    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "unique-name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    expect(api.scenarios.create).toHaveBeenCalledTimes(2);

    const createdScenario = {
      ...EXISTING_CONDITIONAL_SCENARIO,
      name: "unique-name",
    };
    resolveRetry(createdScenario);
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(createdScenario);
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("calls onCancel when Cancel is clicked and resets create state when active or target changes", () => {
    const onCancel = vi.fn();

    const { rerender } = render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        active={true}
        onCancel={onCancel}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "draft-name" },
    });
    fireEvent.change(screen.getByLabelText(/Priority \(1–1000\)/i), {
      target: { value: "750" },
    });
    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "tier" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Toggle active false -> true resets form state
    rerender(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        active={false}
        onCancel={onCancel}
      />,
    );
    rerender(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        active={true}
        onCancel={onCancel}
      />,
    );

    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("");
    expect(
      (screen.getByLabelText(/Priority \(1–1000\)/i) as HTMLInputElement).value,
    ).toBe("100");
    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement).value,
    ).toBe("");

    // Target change also resets form state
    fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
      target: { value: "route-one-draft" },
    });
    rerender(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_TWO_ID}
        active={true}
        onCancel={onCancel}
      />,
    );
    expect(
      (screen.getByLabelText(/Scenario Name/i) as HTMLInputElement).value,
    ).toBe("");
  });

  it("suppresses stale callbacks on project, endpoint, route switch and unmount", async () => {
    let resolveRouteSwitch!: (scenario: Scenario) => void;
    let resolveEndpointSwitch!: (scenario: Scenario) => void;
    let resolveProjectSwitch!: (scenario: Scenario) => void;
    let resolveUnmount!: (scenario: Scenario) => void;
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
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        onCreated={onCreated}
        onUpdated={onUpdated}
      />,
    );

    const submitCreate = () => {
      fireEvent.change(screen.getByLabelText(/Scenario Name/i), {
        target: { value: "Test" },
      });
      fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
        target: { value: "k" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));
    };

    // Route switch during pending create
    submitCreate();
    rerender(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_TWO_ID}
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
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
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
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
        onCreated={onCreated}
      />,
    );
    resolveProjectSwitch(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onCreated).not.toHaveBeenCalled();

    // Unmount during pending edit
    rerender(
      <ConditionalScenarioForm
        mode="edit"
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
        routeId={ROUTE_TWO_ID}
        scenario={EXISTING_CONDITIONAL_SCENARIO}
        onUpdated={onUpdated}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    unmount();
    resolveUnmount(EXISTING_CONDITIONAL_SCENARIO);
    await Promise.resolve();
    await Promise.resolve();
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("associates validation errors via aria-invalid and aria-describedby, moves focus, and tracks dirty state", async () => {
    const onDirtyChange = vi.fn();
    const onCreated = vi.fn();

    vi.mocked(api.scenarios.create).mockResolvedValueOnce(
      EXISTING_CONDITIONAL_SCENARIO,
    );

    render(
      <ConditionalScenarioForm
        mode="create"
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
        routeId={ROUTE_ONE_ID}
        onDirtyChange={onDirtyChange}
        onCreated={onCreated}
      />,
    );

    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    const nameInput = screen.getByLabelText(/Scenario Name/i) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));

    const alert = screen.getByRole("alert");
    expect(nameInput.getAttribute("aria-invalid")).toBe("true");
    expect(nameInput.getAttribute("aria-describedby")).toContain(alert.id);
    expect(document.activeElement).toBe(nameInput);

    fireEvent.change(nameInput, { target: { value: "valid-name" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    fireEvent.change(screen.getByLabelText(/Condition 1 Property/i), {
      target: { value: "role" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Scenario" }));

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1);
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});
