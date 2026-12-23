// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { AppInitScreen } from "../AppInitScreen";

describe("AppInitScreen", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders ShadowAPI identity, animated signal SVG, and accessible status message", () => {
    const { container } = render(<AppInitScreen />);
    expect(screen.getByText("ShadowAPI")).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("Loading session...");
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll(".shadowapi-init-trace").length).toBe(4);
    expect(container.querySelector(".shadowapi-init-core")).not.toBeNull();
    expect(container.querySelector(".shadowapi-init-beam")).not.toBeNull();
  });

  it("supports custom initialization messages", () => {
    render(<AppInitScreen message="Redirecting to sign in..." />);
    expect(screen.getByRole("status").textContent).toBe(
      "Redirecting to sign in...",
    );
  });

  it("supports embedded non-fullscreen layout when fullScreen is false", () => {
    const { container } = render(
      <AppInitScreen message="Checking session..." fullScreen={false} />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("flex-1");
    expect(root.className).not.toContain("min-h-screen");
  });
});
