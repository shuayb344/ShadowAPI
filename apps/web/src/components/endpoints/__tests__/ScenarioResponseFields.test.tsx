// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ScenarioResponseFields } from "../ScenarioResponseFields";
import {
  MAX_RESPONSE_HEADERS_COUNT,
  type FailureOptionValue,
  type HeaderRow,
} from "../scenario-form";

interface RenderFieldsOverrides {
  variant?: "default" | "conditional";
  disabled?: boolean;
  statusCodeInput?: string;
  delayMsInput?: string;
  failureTypeInput?: FailureOptionValue;
  noBody?: boolean;
  responseBodyInput?: string;
  headerRows?: HeaderRow[];
  onStatusCodeChange?: (value: string) => void;
  onDelayMsChange?: (value: string) => void;
  onFailureTypeChange?: (value: FailureOptionValue) => void;
  onNoBodyChange?: (checked: boolean) => void;
  onResponseBodyChange?: (value: string) => void;
  onAddHeaderRow?: () => void;
  onUpdateHeaderRow?: (
    rowId: number,
    field: "name" | "value",
    value: string,
  ) => void;
  onRemoveHeaderRow?: (rowId: number) => void;
}

function renderFields(overrides: RenderFieldsOverrides = {}) {
  const props = {
    statusCodeInput: "200",
    delayMsInput: "0",
    failureTypeInput: "" as FailureOptionValue,
    noBody: true,
    responseBodyInput: "",
    headerRows: [] as HeaderRow[],
    disabled: false,
    onStatusCodeChange: vi.fn(),
    onDelayMsChange: vi.fn(),
    onFailureTypeChange: vi.fn(),
    onNoBodyChange: vi.fn(),
    onResponseBodyChange: vi.fn(),
    onAddHeaderRow: vi.fn(),
    onUpdateHeaderRow: vi.fn(),
    onRemoveHeaderRow: vi.fn(),
    ...overrides,
  };

  render(<ScenarioResponseFields {...props} />);
  return props;
}

describe("ScenarioResponseFields", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the controlled values", () => {
    renderFields({
      statusCodeInput: "429",
      delayMsInput: "150",
      failureTypeInput: "http_error",
      noBody: false,
      responseBodyInput: '{"error":"Too many requests"}',
    });

    expect(
      (screen.getByLabelText(/HTTP Status Code/i) as HTMLInputElement).value,
    ).toBe("429");
    expect(
      (screen.getByLabelText(/Artificial Delay/i) as HTMLInputElement).value,
    ).toBe("150");
    expect(
      (screen.getByLabelText(/Failure Behavior/i) as HTMLSelectElement).value,
    ).toBe("http_error");
    expect(
      (screen.getByLabelText("No response body (null)") as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).value,
    ).toBe('{"error":"Too many requests"}');
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).disabled,
    ).toBe(false);
  });

  it("reports the null body option and disables the body field", () => {
    renderFields({ noBody: true });

    expect(
      (screen.getByLabelText("No response body (null)") as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).disabled,
    ).toBe(true);
  });

  it("calls the status, delay, and body change callbacks", () => {
    const props = renderFields({ noBody: false });

    fireEvent.change(screen.getByLabelText(/HTTP Status Code/i), {
      target: { value: "503" },
    });
    fireEvent.change(screen.getByLabelText(/Artificial Delay/i), {
      target: { value: "250" },
    });
    fireEvent.change(screen.getByLabelText("Response Body"), {
      target: { value: "body" },
    });

    expect(props.onStatusCodeChange).toHaveBeenCalledWith("503");
    expect(props.onDelayMsChange).toHaveBeenCalledWith("250");
    expect(props.onResponseBodyChange).toHaveBeenCalledWith("body");
  });

  it("calls the failure type and no-body callbacks", () => {
    const props = renderFields({ noBody: true });

    fireEvent.change(screen.getByLabelText(/Failure Behavior/i), {
      target: { value: "connection_reset" },
    });
    expect(props.onFailureTypeChange).toHaveBeenCalledWith("connection_reset");

    fireEvent.click(screen.getByLabelText("No response body (null)"));
    expect(props.onNoBodyChange).toHaveBeenCalledWith(false);
  });

  it("renders header rows and calls the update and remove callbacks", () => {
    const props = renderFields({
      headerRows: [
        { id: 5, name: "x-one", value: "1" },
        { id: 9, name: "x-two", value: "2" },
      ],
    });

    expect(
      (screen.getByLabelText("Header 1 Name") as HTMLInputElement).value,
    ).toBe("x-one");
    expect(
      (screen.getByLabelText("Header 2 Value") as HTMLInputElement).value,
    ).toBe("2");

    fireEvent.change(screen.getByLabelText("Header 1 Name"), {
      target: { value: "x-one-updated" },
    });
    expect(props.onUpdateHeaderRow).toHaveBeenCalledWith(
      5,
      "name",
      "x-one-updated",
    );

    fireEvent.change(screen.getByLabelText("Header 2 Value"), {
      target: { value: "22" },
    });
    expect(props.onUpdateHeaderRow).toHaveBeenCalledWith(9, "value", "22");

    fireEvent.click(screen.getByRole("button", { name: "Remove header 2" }));
    expect(props.onRemoveHeaderRow).toHaveBeenCalledWith(9);
  });

  it("calls the add-header callback and blocks adding at the limit", () => {
    const props = renderFields();

    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    expect(props.onAddHeaderRow).toHaveBeenCalledTimes(1);

    cleanup();

    renderFields({
      headerRows: Array.from(
        { length: MAX_RESPONSE_HEADERS_COUNT },
        (_, index) => ({ id: index + 1, name: `x-${index}`, value: "v" }),
      ),
    });

    expect(
      (screen.getByRole("button", { name: "Add Header" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("renders each variant's empty-header copy", () => {
    renderFields();
    expect(
      screen.getByText("No response headers configured (sends null)."),
    ).toBeDefined();

    cleanup();

    renderFields({ variant: "conditional" });
    expect(
      screen.getByText("No custom response headers configured."),
    ).toBeDefined();
  });

  it("keeps each variant's failure labels and notices", () => {
    renderFields({ failureTypeInput: "timeout" });

    expect(screen.getByRole("option", { name: "None" })).toBeDefined();
    expect(
      screen.getByText(
        /waits for its fixed simulated timeout and returns HTTP 504\. Configured delay, status, headers, and body are ignored\./i,
      ),
    ).toBeDefined();

    cleanup();

    renderFields({ variant: "conditional", failureTypeInput: "connection_reset" });

    expect(
      screen.getByRole("option", { name: "None (normal response)" }),
    ).toBeDefined();
    expect(
      screen.getByText(
        /abruptly destroys the underlying socket without sending an HTTP response\./i,
      ),
    ).toBeDefined();
  });

  it("keeps variant-specific header control accessibility", () => {
    renderFields({ headerRows: [{ id: 1, name: "x", value: "1" }] });

    expect(
      (screen.getByLabelText("Header 1 Name") as HTMLInputElement).placeholder,
    ).toBe("content-type");
    expect(
      screen.getByRole("button", { name: "Remove header 1" }).className,
    ).toContain("bg-transparent");

    cleanup();

    renderFields({
      variant: "conditional",
      headerRows: [{ id: 1, name: "x", value: "1" }],
    });

    expect(
      (screen.getByLabelText("Header 1 Name") as HTMLInputElement).placeholder,
    ).toBe("Content-Type");
    expect(
      screen.getByRole("button", { name: "Remove Header 1" }).className,
    ).toContain("bg-destructive-bg");
  });

  it("keeps each variant's field order", () => {
    renderFields();

    const defaultStatus = screen.getByLabelText(/HTTP Status Code/i);
    const defaultFailure = screen.getByLabelText(/Failure Behavior/i);
    expect(
      defaultFailure.compareDocumentPosition(defaultStatus) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    cleanup();

    renderFields({ variant: "conditional" });

    const conditionalStatus = screen.getByLabelText(/HTTP Status Code/i);
    const conditionalFailure = screen.getByLabelText(/Failure Behavior/i);
    expect(
      conditionalStatus.compareDocumentPosition(conditionalFailure) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("disables every control when disabled is true", () => {
    renderFields({
      disabled: true,
      noBody: false,
      headerRows: [{ id: 1, name: "x", value: "1" }],
    });

    for (const element of [
      screen.getByLabelText(/HTTP Status Code/i),
      screen.getByLabelText(/Artificial Delay/i),
      screen.getByLabelText(/Failure Behavior/i),
      screen.getByLabelText("No response body (null)"),
      screen.getByLabelText("Response Body"),
      screen.getByRole("button", { name: "Add Header" }),
      screen.getByRole("button", { name: "Remove header 1" }),
    ]) {
      expect((element as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("uses compact vertical spacing for the default variant while preserving conditional spacing", () => {
    renderFields();

    const defaultFailureSection =
      screen.getByLabelText(/Failure Behavior/i).closest("div")?.parentElement
        ?.parentElement;
    const defaultBodySection = screen.getByLabelText("Response Body").parentElement;
    const defaultHeadersSection = screen.getByRole("heading", {
      name: "Response Headers",
    }).parentElement?.parentElement?.parentElement;

    expect(defaultFailureSection?.className).toContain("space-y-2");
    expect(defaultBodySection?.className).toContain("space-y-2");
    expect(defaultBodySection?.className).toContain("p-4");
    expect(defaultHeadersSection?.className).toContain("space-y-2");
    expect(defaultHeadersSection?.className).toContain("p-4");

    cleanup();

    renderFields({ variant: "conditional" });

    const conditionalFailureSection =
      screen.getByLabelText(/Failure Behavior/i).closest("div")?.parentElement
        ?.parentElement;
    const conditionalBodySection =
      screen.getByLabelText("Response Body").parentElement;
    const conditionalHeadersSection = screen.getByRole("heading", {
      name: "Response Headers",
    }).parentElement?.parentElement?.parentElement;

    expect(conditionalFailureSection?.className).toContain("space-y-2");
    expect(conditionalBodySection?.className).toContain("space-y-2");
    expect(conditionalHeadersSection?.className).toContain("space-y-3");
    expect(conditionalHeadersSection?.className).toContain("border-t");
  });
});
