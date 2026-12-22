// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { Alert } from "./Alert";

describe("Alert", () => {
  afterEach(() => {
    cleanup();
  });

  it("defaults to the info variant with role='status' and semantic info tokens", () => {
    render(<Alert description="Mock endpoint is ready." />);

    const alert = screen.getByRole("status");
    expect(alert.className).toContain("border-info-border");
    expect(alert.className).toContain("bg-info-bg");
    expect(alert.className).toContain("text-info");
    expect(alert.textContent).toContain("Mock endpoint is ready.");
  });

  it("renders all four variants with their semantic token triples and live-region roles", () => {
    const { rerender } = render(
      <Alert variant="success" description="Saved configuration." />,
    );
    let el = screen.getByRole("status");
    expect(el.className).toContain("border-success-border");
    expect(el.className).toContain("bg-success-bg");
    expect(el.className).toContain("text-success");

    rerender(<Alert variant="info" description="Heads up." />);
    el = screen.getByRole("status");
    expect(el.className).toContain("border-info-border");
    expect(el.className).toContain("bg-info-bg");
    expect(el.className).toContain("text-info");

    rerender(<Alert variant="warning" description="Simulated 504 timeout." />);
    el = screen.getByRole("status");
    expect(el.className).toContain("border-warning-border");
    expect(el.className).toContain("bg-warning-bg");
    expect(el.className).toContain("text-warning");

    rerender(<Alert variant="error" description="Failed to save route." />);
    el = screen.getByRole("alert");
    expect(el.className).toContain("border-error-border");
    expect(el.className).toContain("bg-error-bg");
    expect(el.className).toContain("text-error");
  });

  it("renders optional title alongside description or custom children", () => {
    const { rerender } = render(
      <Alert
        variant="warning"
        title="Timeout behavior"
        description="Configured delay and body are ignored."
      />,
    );

    expect(screen.getByText("Timeout behavior")).toBeDefined();
    expect(
      screen.getByText("Configured delay and body are ignored."),
    ).toBeDefined();

    rerender(
      <Alert variant="error" title="Validation failed">
        <p>
          Fix <code>statusCode</code> and retry.
        </p>
      </Alert>,
    );

    expect(screen.getByText("Validation failed")).toBeDefined();
    expect(screen.getByText("statusCode").tagName).toBe("CODE");
  });

  it("appends custom className and allows overriding role", () => {
    render(
      <Alert
        variant="info"
        role="region"
        aria-label="Notice"
        className="mt-4"
        description="Static notice."
      />,
    );

    const el = screen.getByRole("region", { name: "Notice" });
    expect(el.className).toContain("mt-4");
  });

  it("hides decorative icons from assistive technology and supports hideIcon", () => {
    const { container, rerender } = render(
      <Alert variant="success" description="Done." />,
    );

    const icon = container.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("focusable")).toBe("false");

    rerender(<Alert variant="success" hideIcon description="Done." />);
    expect(container.querySelector("svg")).toBeNull();
  });

  it("forwards native HTML and ARIA attributes", () => {
    render(
      <Alert
        id="endpoint-status-alert"
        data-testid="endpoint-alert"
        aria-live="polite"
        description="Endpoint updated."
      />,
    );

    const alert = screen.getByTestId("endpoint-alert");
    expect(alert.id).toBe("endpoint-status-alert");
    expect(alert.getAttribute("aria-live")).toBe("polite");
  });

  it("renders title-only alerts without an empty description container", () => {
    const { container } = render(
      <Alert variant="success" title="Configuration saved" />,
    );

    const title = screen.getByText("Configuration saved");
    expect(title.tagName).toBe("P");
    const contentWrapper = container.querySelector(".min-w-0");
    expect(contentWrapper?.children.length).toBe(1);
  });

  it("falls back to description when children is null", () => {
    render(
      <Alert variant="info" description="Fallback description.">
        {null}
      </Alert>,
    );

    expect(screen.getByText("Fallback description.")).toBeDefined();
  });

  it("allows overriding the default alert role on the error variant", () => {
    render(
      <Alert
        variant="error"
        role="status"
        description="Previously recorded error."
      />,
    );

    expect(screen.getByRole("status")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
