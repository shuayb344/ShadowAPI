// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { ProgressCircle } from "../ProgressCircle";

describe("ProgressCircle", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders zero and full progress with accessible attributes", () => {
    const { rerender } = render(
      <ProgressCircle value={0} aria-label="Monthly quota">
        <span>0%</span>
      </ProgressCircle>,
    );

    const zero = screen.getByRole("progressbar", { name: "Monthly quota" });
    expect(zero.getAttribute("aria-valuemin")).toBe("0");
    expect(zero.getAttribute("aria-valuemax")).toBe("100");
    expect(zero.getAttribute("aria-valuenow")).toBe("0");
    expect(zero.textContent).toBe("0%");

    rerender(
      <ProgressCircle value={140} variant="error" aria-label="Monthly quota">
        <span>100%</span>
      </ProgressCircle>,
    );

    const full = screen.getByRole("progressbar", { name: "Monthly quota" });
    expect(full.getAttribute("aria-valuenow")).toBe("100");
    expect(full.getAttribute("data-variant")).toBe("error");
  });

  it("applies semantic threshold stroke classes and reduced-motion transition", () => {
    const { rerender } = render(
      <ProgressCircle
        value={78}
        variant="warning"
        aria-label="Warning quota"
      />,
    );

    const warningBar = screen.getByRole("progressbar", {
      name: "Warning quota",
    });
    const circles = warningBar.querySelectorAll("circle");
    expect(circles).toHaveLength(2);
    expect(circles[1].getAttribute("class")).toContain("stroke-warning");
    expect(circles[1].getAttribute("class")).toContain(
      "motion-reduce:transition-none",
    );

    rerender(
      <ProgressCircle
        value={92}
        variant="error"
        aria-label="Warning quota"
      />,
    );
    expect(
      screen
        .getByRole("progressbar", { name: "Warning quota" })
        .querySelectorAll("circle")[1]
        .getAttribute("class"),
    ).toContain("stroke-error");
  });
});
