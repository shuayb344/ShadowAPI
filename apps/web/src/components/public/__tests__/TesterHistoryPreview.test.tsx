// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { TesterHistoryPreview } from "../TesterHistoryPreview";

describe("TesterHistoryPreview", () => {
  afterEach(() => {
    cleanup();
  });

  it("displays the ephemeral tester request/response alongside all 14 persisted metadata fields", () => {
    render(<TesterHistoryPreview />);

    // Ephemeral Tester pane shows query token, auth header, and privacy boundary
    expect(
      screen.getByText(/\/mock\/ep_4nR8vT2w\/invoices\?token=sk_live_991/i),
    ).toBeTruthy();
    expect(screen.getByText(/Not persisted in Request History/i)).toBeTruthy();
    expect(screen.getByText(/inv_8821/i)).toBeTruthy();

    // Request History pane shows all 14 metadata fields and 7-day retention
    expect(screen.getByText(/14-field metadata • 7-day retention/i)).toBeTruthy();
    const expectedFieldKeys = [
      "httpMethod",
      "path",
      "statusCode",
      "scenarioName",
      "durationMs",
      "delayMs",
      "matched",
      "failureType",
      "createdAt",
      "id",
      "projectId",
      "endpointId",
      "routeId",
      "scenarioId",
    ];
    for (const key of expectedFieldKeys) {
      expect(screen.getByText(key)).toBeTruthy();
    }

    // Complete UUID values remain accessible despite visual truncation
    expect(
      screen.getByTitle("8b4e2f10-4a12-4c9a-9f11-000000000101"),
    ).toBeTruthy();
    expect(
      screen.getAllByText("8b4e2f10-4a12-4c9a-9f11-000000000101").length,
    ).toBeGreaterThanOrEqual(1);

    // Query string token is stripped from persisted path
    expect(screen.getByText('"/invoices"')).toBeTruthy();
    expect(screen.getByText("null")).toBeTruthy();
  });

  it("switches to HEAD fallback and DELETE 204 presets accurately with bodyless responses", () => {
    render(<TesterHistoryPreview />);

    fireEvent.click(screen.getByRole("button", { name: "HEAD /invoices" }));
    expect(screen.getByText(/200 OK/i)).toBeTruthy();
    expect(screen.getByText(/\(empty body\)/i)).toBeTruthy();
    expect(screen.getByText('"HEAD"')).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "DELETE /sessions/current" }),
    );
    expect(screen.getByText(/204 No Content/i)).toBeTruthy();
    expect(screen.getByText(/\(empty body\)/i)).toBeTruthy();
    expect(screen.getByText('"DELETE"')).toBeTruthy();
    expect(screen.getByText("204")).toBeTruthy();
    expect(screen.getByText('"/sessions/current"')).toBeTruthy();
  });
});
