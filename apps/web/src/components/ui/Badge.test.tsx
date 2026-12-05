// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { Badge } from "./Badge";

describe("Badge", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a non-interactive span with default variant and children", () => {
    render(<Badge>200 OK</Badge>);

    const badge = screen.getByText("200 OK");
    expect(badge.tagName).toBe("SPAN");
    expect(badge.className).toContain("bg-surface-elevated");
    expect(badge.className).toContain("text-foreground");
  });

  it("applies semantic variant tokens and custom className", () => {
    const { rerender } = render(
      <Badge variant="success" className="uppercase">
        Active
      </Badge>,
    );
    let badge = screen.getByText("Active");
    expect(badge.className).toContain("text-success");
    expect(badge.className).toContain("uppercase");

    rerender(<Badge variant="warning">Timeout</Badge>);
    badge = screen.getByText("Timeout");
    expect(badge.className).toContain("text-warning");

    rerender(<Badge variant="error">Revoked</Badge>);
    badge = screen.getByText("Revoked");
    expect(badge.className).toContain("text-error");

    rerender(<Badge variant="info">POST</Badge>);
    badge = screen.getByText("POST");
    expect(badge.className).toContain("text-info");

    rerender(<Badge variant="outline">Priority 200</Badge>);
    badge = screen.getByText("Priority 200");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("text-muted-foreground");
  });
});
