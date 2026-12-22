// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Tracker } from "../Tracker";

const SAMPLE_DATA = [
  {
    key: "r-1",
    status: "success" as const,
    label: "GET /orders · HTTP 200",
    detail: "18 ms · Checkout API",
  },
  {
    key: "r-2",
    status: "warning" as const,
    label: "POST /checkout · HTTP 429",
    detail: "22 ms · Checkout API",
  },
  {
    key: "r-3",
    status: "error" as const,
    label: "POST /pay · No response",
    detail: "1002 ms · Timeout",
  },
];

describe("Tracker", () => {
  afterEach(() => {
    cleanup();
  });

  it("updates the inline live readout on hover and keyboard focus without rendering a floating tooltip", () => {
    render(
      <Tracker
        aria-label="Sampled request activity"
        data={SAMPLE_DATA}
      />,
    );

    const list = screen.getByRole("list", { name: "Sampled request activity" });
    expect(list.querySelectorAll("[role='listitem']")).toHaveLength(3);
    expect(screen.queryByRole("tooltip")).toBeNull();

    const firstButton = screen.getByRole("button", {
      name: "GET /orders · HTTP 200 — 18 ms · Checkout API",
    });
    expect(firstButton.className).toContain("bg-success");

    fireEvent.focus(firstButton);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByText("GET /orders · HTTP 200")).toBeDefined();
    expect(screen.getByText("18 ms · Checkout API")).toBeDefined();

    fireEvent.blur(firstButton);
    expect(
      screen.getByText(
        "Hover or focus a segment to inspect an individual sampled request.",
      ),
    ).toBeDefined();

    const middleButton = screen.getByRole("button", {
      name: "POST /checkout · HTTP 429 — 22 ms · Checkout API",
    });
    fireEvent.mouseEnter(middleButton);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByText("POST /checkout · HTTP 429")).toBeDefined();
    expect(screen.getByText("22 ms · Checkout API")).toBeDefined();

    fireEvent.mouseLeave(middleButton);
    expect(
      screen.getByText(
        "Hover or focus a segment to inspect an individual sampled request.",
      ),
    ).toBeDefined();
  });

  it("toggles active segment and updates inline readout on click", () => {
    render(
      <Tracker
        aria-label="Sampled request activity"
        data={SAMPLE_DATA}
      />,
    );

    const lastButton = screen.getByRole("button", {
      name: "POST /pay · No response — 1002 ms · Timeout",
    });
    expect(lastButton.className).toContain("bg-error");

    fireEvent.click(lastButton);
    expect(lastButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("tooltip")).toBeNull();

    const liveRegion = document.querySelector("[aria-live='polite']");
    expect(liveRegion?.textContent).toContain("POST /pay · No response");
    expect(liveRegion?.textContent).toContain("1002 ms · Timeout");

    fireEvent.click(lastButton);
    expect(lastButton.getAttribute("aria-pressed")).toBe("false");
  });
});
