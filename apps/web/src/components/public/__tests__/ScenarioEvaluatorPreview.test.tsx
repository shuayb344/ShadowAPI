// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ScenarioEvaluatorPreview } from "../ScenarioEvaluatorPreview";

describe("ScenarioEvaluatorPreview", () => {
  afterEach(() => {
    cleanup();
  });

  it("selects Priority 20 by default when currency is USD and idempotency header is present", () => {
    render(<ScenarioEvaluatorPreview />);

    expect(
      screen.getByText(/Evaluated response \(authorized-usd\)/i),
    ).toBeTruthy();
    expect(screen.getByText(/"invoiceId": "inv_8821"/i)).toBeTruthy();
  });

  it("shows Priority 20 overriding Priority 10 when both conditional scenarios match", () => {
    render(<ScenarioEvaluatorPreview />);

    fireEvent.click(screen.getByRole("button", { name: '"dry_run"' }));

    expect(
      screen.getByText(/Evaluated response \(authorized-usd\)/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/Matched \(overridden by Priority 20\)/i),
    ).toBeTruthy();
  });

  it("falls back to Priority 10 when Priority 20 misses and dry_run is active", () => {
    render(<ScenarioEvaluatorPreview />);

    fireEvent.click(screen.getByRole("button", { name: '"EUR"' }));
    fireEvent.click(screen.getByRole("button", { name: '"dry_run"' }));

    expect(
      screen.getByText(/Evaluated response \(dry-run-preview\)/i),
    ).toBeTruthy();
    expect(screen.getByText(/"dryRun": true/i)).toBeTruthy();
  });

  it("falls back to the default scenario when no conditional scenario matches", () => {
    render(<ScenarioEvaluatorPreview />);

    fireEvent.click(screen.getByRole("button", { name: "absent" }));

    expect(
      screen.getByText(/Evaluated response \(default-validation-error\)/i),
    ).toBeTruthy();
    expect(screen.getByText(/Selected \(fallback\)/i)).toBeTruthy();
  });
});
