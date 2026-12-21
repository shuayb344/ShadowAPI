// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { DocsCallout } from "../DocsCallout";

describe("DocsCallout", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders note, warning, and limitation variants with accessible landmarks", () => {
    render(
      <div>
        <DocsCallout variant="note">
          <p>Default monthly quota is 10,000 requests.</p>
        </DocsCallout>
        <DocsCallout variant="warning" title="Credential Rule">
          <p>Credentials cannot be enabled with wildcard origin.</p>
        </DocsCallout>
        <DocsCallout variant="limitation">
          <p>path_param matching is deferred at runtime.</p>
        </DocsCallout>
      </div>,
    );

    const noteAside = screen.getByRole("complementary", { name: "Note" });
    const warningAside = screen.getByRole("complementary", {
      name: "Credential Rule",
    });
    const limitationAside = screen.getByRole("complementary", {
      name: "Limitation",
    });

    expect(noteAside.getAttribute("data-callout-variant")).toBe("note");
    expect(noteAside.className).toContain("border-l-info");
    expect(warningAside.getAttribute("data-callout-variant")).toBe("warning");
    expect(warningAside.className).toContain("border-l-warning");
    expect(limitationAside.getAttribute("data-callout-variant")).toBe(
      "limitation",
    );
    expect(limitationAside.className).toContain("border-l-border-strong");

    expect(
      screen.getByText("Default monthly quota is 10,000 requests."),
    ).toBeDefined();
    expect(
      screen.getByText("Credentials cannot be enabled with wildcard origin."),
    ).toBeDefined();
    expect(
      screen.getByText("path_param matching is deferred at runtime."),
    ).toBeDefined();
  });
});
