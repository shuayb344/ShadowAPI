// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

import { Skeleton, SkeletonText } from "./Skeleton";

describe("Skeleton", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders decorative placeholder with aria-hidden and rounded variants", () => {
    const { container, rerender } = render(<Skeleton className="h-4 w-32" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.className).toContain("shadowapi-skeleton");
    expect(el.className).toContain("rounded-control");

    rerender(<Skeleton rounded="full" className="h-10 w-10" />);
    expect(el.className).toContain("rounded-full");

    rerender(<Skeleton rounded="none" className="h-10 w-10" />);
    expect(el.className).not.toContain("rounded-control");
    expect(el.className).not.toContain("rounded-full");
  });

  it("renders SkeletonText with requested line count and shorter final line", () => {
    const { container } = render(<SkeletonText lines={3} lastLineWidth="w-1/2" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.getAttribute("aria-hidden")).toBe("true");
    expect(wrapper.children).toHaveLength(3);
    expect((wrapper.children[2] as HTMLElement).className).toContain("w-1/2");
  });
});
