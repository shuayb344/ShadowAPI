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
  onFailureTypeChange?: (value: string) => void;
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

  it("reports the null body option, disables the body field, and explains bodyless statuses", () => {
    renderFields({ noBody: true });

    expect(
      (screen.getByLabelText("No response body (null)") as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText(/Status codes 204, 205, and 304 require/i),
    ).toBeDefined();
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

    fireEvent.click(screen.getByRole("button", { name: "Remove Header 2" }));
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

  it("uses standardized field order, empty-header copy, and non-destructive header removal across variants", () => {
    for (const variant of ["default", "conditional"] as const) {
      renderFields({
        variant,
        headerRows: [{ id: 1, name: "x", value: "1" }],
      });

      const status = screen.getByLabelText(/HTTP Status Code/i);
      const failure = screen.getByLabelText(/Failure Behavior/i);
      const body = screen.getByLabelText("Response Body");
      const headersHeading = screen.getByRole("heading", {
        name: "Response Headers",
      });

      expect(
        status.compareDocumentPosition(failure) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        failure.compareDocumentPosition(body) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        body.compareDocumentPosition(headersHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      expect(
        screen.getByRole("button", { name: "Remove Header 1" }).className,
      ).toContain("bg-transparent");

      cleanup();
    }

    renderFields({ variant: "conditional" });
    expect(
      screen.getByText("No response headers configured (sends null)."),
    ).toBeDefined();
  });

  it("explains timeout/connection_reset overrides and de-emphasizes overridden fields while preserving values", () => {
    renderFields({
      variant: "default",
      failureTypeInput: "timeout",
      statusCodeInput: "201",
      delayMsInput: "250",
      noBody: false,
      responseBodyInput: '{"kept":true}',
      headerRows: [{ id: 1, name: "x-test", value: "1" }],
    });

    const failureTrigger = screen.getByRole("combobox", {
      name: /Failure Behavior/i,
    });
    fireEvent.click(failureTrigger);
    expect(
      screen.getByRole("option", { name: "None (normal response)" }),
    ).toBeDefined();
    fireEvent.click(failureTrigger);
    expect(
      screen.getByText(/Ignored while simulated failure is active/i),
    ).toBeDefined();
    expect(
      screen.getByText(/returns HTTP 504 Gateway Timeout/i),
    ).toBeDefined();
    expect(
      (screen.getByLabelText(/HTTP Status Code/i) as HTMLInputElement).value,
    ).toBe("201");
    expect(
      (screen.getByLabelText("Response Body") as HTMLTextAreaElement).value,
    ).toBe('{"kept":true}');

    cleanup();

    renderFields({
      variant: "conditional",
      failureTypeInput: "connection_reset",
    });

    expect(
      screen.getByText(
        /abruptly destroys the underlying socket without sending an HTTP response\./i,
      ),
    ).toBeDefined();
    expect(screen.getByRole("status").className).toContain(
      "border-warning-border",
    );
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
      screen.getByRole("button", { name: "Remove Header 1" }),
    ]) {
      expect((element as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
