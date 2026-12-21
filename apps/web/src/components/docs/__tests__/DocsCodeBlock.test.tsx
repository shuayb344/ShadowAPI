// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DocsCodeBlock } from "../DocsCodeBlock";

describe("DocsCodeBlock", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders code content inside pre/code elements with optional label", () => {
    const snippet = 'curl -i https://<your-api-host>/mock/ep_123/users';
    const { container } = render(
      <DocsCodeBlock code={snippet} label="bash" />,
    );

    const pre = container.querySelector("pre");
    const code = container.querySelector("pre > code");
    expect(pre).not.toBeNull();
    expect(code?.textContent).toBe(snippet);
    expect(screen.getByText("bash")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Copy bash snippet" }),
    ).toBeDefined();
  });

  it("uses fallback label and accessible copy label when label is omitted", () => {
    render(<DocsCodeBlock code='{"ok":true}' />);

    expect(screen.getByText("example")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Copy code snippet" }),
    ).toBeDefined();
  });

  it("copies exact code content and displays Copied status on success", async () => {
    const writeTextMock = vi.fn().mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const snippet = '{\n  "statusCode": 201\n}';
    render(<DocsCodeBlock code={snippet} label="json" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy json snippet" }));

    expect(writeTextMock).toHaveBeenCalledWith(snippet);
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Copied");
    });
  });

  it("displays Copy failed status when clipboard write rejects", async () => {
    const writeTextMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Clipboard permission denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    render(<DocsCodeBlock code="test" label="text" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy text snippet" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Copy failed");
    });
  });

  it("handles unavailable navigator.clipboard safely", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    render(<DocsCodeBlock code="test" />);

    fireEvent.click(screen.getByRole("button", { name: "Copy code snippet" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toBe("Copy failed");
    });
  });
});
