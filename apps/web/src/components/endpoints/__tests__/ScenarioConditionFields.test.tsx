// @vitest-environment happy-dom

import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ScenarioConditionFields } from "../ScenarioConditionFields";
import {
  MAX_CONDITIONS_COUNT,
  createConditionDraft,
  type ConditionDraft,
} from "../scenario-form";

function conditionDraft(
  overrides: Partial<ConditionDraft> = {},
): ConditionDraft {
  return {
    id: 1,
    source: "query",
    operator: "equals",
    property: "role",
    value: "admin",
    bodyValueType: "string",
    booleanValue: "true",
    ...overrides,
  };
}

interface RenderFieldsOverrides {
  conditions?: ConditionDraft[];
  disabled?: boolean;
  onAddCondition?: () => void;
  onRemoveCondition?: (conditionId: number) => void;
  onConditionChange?: (
    conditionId: number,
    patch: Partial<Omit<ConditionDraft, "id">>,
  ) => void;
}

function renderFields(overrides: RenderFieldsOverrides = {}) {
  const props = {
    conditions: [conditionDraft()],
    disabled: false,
    onAddCondition: vi.fn(),
    onRemoveCondition: vi.fn(),
    onConditionChange: vi.fn(),
    ...overrides,
  };

  render(<ScenarioConditionFields {...props} />);
  return props;
}

describe("ScenarioConditionFields", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the initial condition with strict AND helper text", () => {
    renderFields();

    expect(
      (screen.getByLabelText("Condition 1 Source") as HTMLSelectElement).value,
    ).toBe("query");
    expect(
      (screen.getByLabelText("Condition 1 Operator") as HTMLSelectElement)
        .value,
    ).toBe("equals");
    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement).value,
    ).toBe("role");
    expect(
      (screen.getByLabelText("Condition 1 Value") as HTMLInputElement).value,
    ).toBe("admin");
    expect(screen.queryByLabelText("Condition 1 Value Type")).toBeNull();
    expect(screen.getByText(/strict AND semantics/i)).toBeDefined();
    expect(screen.getByText("1 of 20 conditions")).toBeDefined();
  });

  it("calls onAddCondition when Add Condition is clicked", () => {
    const props = renderFields();

    fireEvent.click(screen.getByRole("button", { name: "Add Condition" }));

    expect(props.onAddCondition).toHaveBeenCalledTimes(1);
  });

  it("disables Add Condition at the maximum count", () => {
    renderFields({
      conditions: Array.from({ length: MAX_CONDITIONS_COUNT }, (_, index) =>
        conditionDraft({ id: index + 1, property: `p-${index + 1}` }),
      ),
    });

    expect(
      (screen.getByRole("button", { name: "Add Condition" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("removes a condition by stable id", () => {
    const props = renderFields({
      conditions: [
        conditionDraft({ id: 7, property: "first" }),
        conditionDraft({ id: 9, property: "second" }),
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove Condition 1" }));

    expect(props.onRemoveCondition).toHaveBeenCalledWith(7);
  });

  it("never allows removal of the final condition", () => {
    renderFields();

    expect(
      (
        screen.getByRole("button", {
          name: "Remove Condition 1",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("updates each condition independently", () => {
    function Harness() {
      const [conditions, setConditions] = useState<ConditionDraft[]>([
        conditionDraft({ id: 1, property: "first", value: "one" }),
        conditionDraft({ id: 2, property: "second", value: "two" }),
      ]);

      return (
        <ScenarioConditionFields
          conditions={conditions}
          disabled={false}
          onAddCondition={() => undefined}
          onRemoveCondition={(id) =>
            setConditions((prev) =>
              prev.length > 1 ? prev.filter((item) => item.id !== id) : prev,
            )
          }
          onConditionChange={(id, patch) =>
            setConditions((prev) =>
              prev.map((item) =>
                item.id === id ? { ...item, ...patch } : item,
              ),
            )
          }
        />
      );
    }

    render(<Harness />);

    fireEvent.change(screen.getByLabelText(/Condition 2 Property/i), {
      target: { value: "second-updated" },
    });
    fireEvent.change(screen.getByLabelText("Condition 2 Source"), {
      target: { value: "header" },
    });

    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement).value,
    ).toBe("first");
    expect(
      (screen.getByLabelText("Condition 1 Source") as HTMLSelectElement).value,
    ).toBe("query");
    expect(
      (screen.getByLabelText(/Condition 2 Property/i) as HTMLInputElement).value,
    ).toBe("second-updated");
    expect(
      (screen.getByLabelText("Condition 2 Source") as HTMLSelectElement).value,
    ).toBe("header");
  });

  it("supports every source and operator without path_param", () => {
    renderFields({
      conditions: [
        conditionDraft({ id: 1, source: "query", operator: "equals" }),
        conditionDraft({ id: 2, source: "header", operator: "not_equals" }),
        conditionDraft({ id: 3, source: "body", operator: "exists" }),
        conditionDraft({ id: 4, source: "body", operator: "not_exists" }),
      ],
    });

    expect(
      (screen.getByLabelText("Condition 1 Source") as HTMLSelectElement).value,
    ).toBe("query");
    expect(
      (screen.getByLabelText("Condition 2 Source") as HTMLSelectElement).value,
    ).toBe("header");
    expect(
      (screen.getByLabelText("Condition 3 Source") as HTMLSelectElement).value,
    ).toBe("body");
    expect(
      (screen.getByLabelText("Condition 2 Operator") as HTMLSelectElement).value,
    ).toBe("not_equals");
    expect(
      (screen.getByLabelText("Condition 3 Operator") as HTMLSelectElement).value,
    ).toBe("exists");
    expect(
      (screen.getByLabelText("Condition 4 Operator") as HTMLSelectElement).value,
    ).toBe("not_exists");

    expect(
      screen.getByLabelText("Condition 1 Source").querySelector(
        'option[value="path_param"]',
      ),
    ).toBeNull();
  });

  it("hides the value controls for exists and not_exists", () => {
    renderFields({
      conditions: [
        conditionDraft({ id: 1, operator: "exists" }),
        conditionDraft({ id: 2, operator: "not_exists" }),
      ],
    });

    expect(screen.queryByLabelText("Condition 1 Value")).toBeNull();
    expect(screen.queryByLabelText("Condition 2 Value")).toBeNull();
  });

  it("renders body value controls for string, number, boolean, and null", () => {
    renderFields({
      conditions: [
        conditionDraft({
          id: 1,
          source: "body",
          bodyValueType: "string",
          value: "vip",
        }),
        conditionDraft({
          id: 2,
          source: "body",
          bodyValueType: "number",
          value: "42",
        }),
        conditionDraft({
          id: 3,
          source: "body",
          bodyValueType: "boolean",
          booleanValue: "false",
        }),
        conditionDraft({ id: 4, source: "body", bodyValueType: "null" }),
      ],
    });

    const stringValue = screen.getByLabelText(
      "Condition 1 Value",
    ) as HTMLInputElement;
    expect(stringValue.tagName).toBe("INPUT");
    expect(stringValue.type).toBe("text");
    expect(stringValue.value).toBe("vip");

    const numberValue = screen.getByLabelText(
      "Condition 2 Value",
    ) as HTMLInputElement;
    expect(numberValue.tagName).toBe("INPUT");
    expect(numberValue.type).toBe("number");
    expect(numberValue.value).toBe("42");

    const booleanValue = screen.getByLabelText(
      "Condition 3 Value",
    ) as HTMLButtonElement;
    expect(booleanValue.getAttribute("role")).toBe("combobox");
    expect(booleanValue.value).toBe("false");
    fireEvent.click(booleanValue);
    expect(
      screen.getByRole("option", { name: "true" }),
    ).toBeDefined();
    fireEvent.click(booleanValue);

    expect(screen.queryByLabelText("Condition 4 Value")).toBeNull();
    const nullNotice = screen.getByText(
      (_, element) =>
        element?.tagName === "P" && element.textContent === "JSON null",
    );
    expect(nullNotice).toBeDefined();
    expect(nullNotice.className).toContain("bg-surface-inset");
    expect(screen.getAllByText("AND").length).toBe(3);
  });

  it("reports source, operator, and body value type changes", () => {
    const props = renderFields();

    fireEvent.click(screen.getByLabelText("Condition 1 Source"));
    fireEvent.click(screen.getByRole("option", { name: "Request body (body)" }));
    fireEvent.click(screen.getByLabelText("Condition 1 Operator"));
    fireEvent.click(screen.getByRole("option", { name: "Not equals (not_equals)" }));

    expect(props.onConditionChange).toHaveBeenCalledWith(1, { source: "body" });
    expect(props.onConditionChange).toHaveBeenCalledWith(1, {
      operator: "not_equals",
    });

    cleanup();

    const bodyProps = renderFields({
      conditions: [conditionDraft({ source: "body" })],
    });
    fireEvent.click(screen.getByLabelText("Condition 1 Value Type"));
    fireEvent.click(screen.getByRole("option", { name: "Boolean" }));
    expect(bodyProps.onConditionChange).toHaveBeenCalledWith(1, {
      bodyValueType: "boolean",
    });
  });

  it("disables every control when disabled", () => {
    renderFields({ disabled: true });

    expect(
      (screen.getByLabelText("Condition 1 Source") as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Condition 1 Operator") as HTMLSelectElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText(/Condition 1 Property/i) as HTMLInputElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Condition 1 Value") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Remove Condition 1",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Add Condition" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("provides accessible labels and groups for each condition", () => {
    renderFields({
      conditions: [
        conditionDraft({ id: 1 }),
        conditionDraft({ id: 2, property: "second" }),
      ],
    });

    expect(screen.getByRole("group", { name: "Condition 1" })).toBeDefined();
    expect(screen.getByRole("group", { name: "Condition 2" })).toBeDefined();
    expect(screen.getByLabelText("Condition 1 Source")).toBeDefined();
    expect(screen.getByLabelText("Condition 2 Operator")).toBeDefined();
    expect(screen.getByLabelText(/Condition 2 Property/i)).toBeDefined();
    expect(screen.getByLabelText("Condition 2 Value")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Remove Condition 2" }),
    ).toBeDefined();
  });
});

describe("createConditionDraft", () => {
  it("assigns stable increasing ids and default values", () => {
    const nextIdRef = { current: 0 };

    expect(createConditionDraft(nextIdRef)).toEqual({
      id: 1,
      source: "query",
      operator: "equals",
      property: "",
      value: "",
      bodyValueType: "string",
      booleanValue: "true",
    });
    expect(createConditionDraft(nextIdRef).id).toBe(2);
    expect(nextIdRef.current).toBe(2);
  });
});
