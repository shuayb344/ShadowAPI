// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ThemeProvider } from "../../theme/ThemeProvider";
import { AuthSplitShell } from "../AuthSplitShell";

describe("AuthSplitShell", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("renders BrandMark, ThemeToggle, page heading, subtitle, and decorative brand panel", () => {
    const { container } = render(
      <ThemeProvider>
        <AuthSplitShell
          title="Sign in"
          subtitle="Enter your credentials to access your account"
          brandHeadline="Deterministic APIs, on demand."
          brandDescription="Inspect payloads and simulate failures."
          specimenVariant="sign-in"
          footer={<p>Footer slot</p>}
        >
          <p>Form slot</p>
        </AuthSplitShell>
      </ThemeProvider>,
    );

    expect(screen.getByText("ShadowAPI")).toBeDefined();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeDefined();
    expect(
      screen.getByText("Enter your credentials to access your account"),
    ).toBeDefined();
    expect(screen.getByText("Form slot")).toBeDefined();
    expect(screen.getByText("Footer slot")).toBeDefined();
    expect(container.querySelector("aside")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    const dotPattern = screen.getByTestId("auth-dot-pattern");
    expect(dotPattern.style.backgroundImage).toContain("radial-gradient");
    expect(dotPattern.style.backgroundSize).toBe("14px 14px");
    expect(dotPattern.className).toContain("opacity-[0.14]");

    const themeButton = screen.getByRole("button", {
      name: /Switch to (dark|light) theme/i,
    });
    expect(themeButton.hasAttribute("disabled")).toBe(false);
    fireEvent.click(themeButton);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("renders branded AppInitScreen for statusMessage without rendering the form", () => {
    const { container } = render(
      <ThemeProvider>
        <AuthSplitShell
          title="Sign in"
          subtitle="Subtitle"
          brandHeadline="Headline"
          brandDescription="Description"
          specimenVariant="sign-up"
          statusMessage="Checking session..."
        >
          <p>Hidden form</p>
        </AuthSplitShell>
      </ThemeProvider>,
    );

    expect(screen.getByRole("status").textContent).toBe("Checking session...");
    expect(container.querySelectorAll(".shadowapi-init-trace").length).toBe(4);
    expect(container.querySelector(".shadowapi-init-core")).not.toBeNull();
    expect(container.querySelector(".shadowapi-init-beam")).not.toBeNull();
    expect(screen.queryByText("Hidden form")).toBeNull();
  });
});
