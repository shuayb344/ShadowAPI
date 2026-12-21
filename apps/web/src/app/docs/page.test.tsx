// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import {
  DOCS_GROUPS,
  DOCS_SECTIONS,
} from "../../components/docs/docs-content";
import { useSession } from "../../lib/auth-client";
import DocsPage, { metadata } from "./page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

vi.mock("../../components/theme/PublicThemeSelector", () => ({
  PublicThemeSelector: () => (
    <div role="group" aria-label="Theme selection">
      <button type="button">Theme</button>
    </div>
  ),
}));

describe("Public Documentation Page (/docs)", () => {
  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue("/docs");
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
    } as ReturnType<typeof useSession>);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("exports appropriate page metadata", () => {
    expect(metadata.title).toBe("Documentation — ShadowAPI");
    expect(String(metadata.description)).toContain("mock endpoints");
  });

  it("renders PublicHeader with Documentation active, PublicFooter, and DocsSidebar", () => {
    render(<DocsPage />);

    const header = screen.getByRole("banner");
    const primaryNav = within(header).getByRole("navigation", {
      name: "Primary",
    });
    const docsNavLink = within(primaryNav).getByRole("link", {
      name: "Documentation",
    });
    expect(docsNavLink.getAttribute("aria-current")).toBe("page");

    expect(
      screen.getByRole("navigation", { name: "Documentation sections" }),
    ).toBeDefined();
    expect(screen.getByRole("contentinfo")).toBeDefined();
  });

  it("renders all five documentation groups and all 14 stable section IDs", () => {
    render(<DocsPage />);

    const sidebarNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    for (const group of DOCS_GROUPS) {
      expect(within(sidebarNav).getByText(group.title)).toBeDefined();
    }

    for (const section of DOCS_SECTIONS) {
      const sectionEl = document.getElementById(section.id);
      expect(sectionEl).not.toBeNull();
      expect(sectionEl?.tagName).toBe("SECTION");
    }
  });

  it("renders verified code examples, limits, product links, and key limitations", () => {
    render(<DocsPage />);

    const main = screen.getByRole("main");

    // Verified code examples
    expect(
      within(main).getByText(/curl -i https:\/\/<your-api-host>\/mock\/ep_/),
    ).toBeDefined();
    expect(within(main).getByText(/"name": "authorized-usd"/)).toBeDefined();
    expect(within(main).getByText(/"failureType": "timeout"/)).toBeDefined();

    // Default rate limits & quotas
    expect(
      within(main).getByText(/240 requests \/ minute \/ IP/),
    ).toBeDefined();
    expect(
      within(main).getByText(/600 requests \/ minute \/ user/),
    ).toBeDefined();
    expect(
      within(main).getByText(/10,000 requests \/ UTC month/),
    ).toBeDefined();

    // Key limitations & auth requirements
    expect(within(main).getByText("path_param is deferred")).toBeDefined();
    expect(within(main).getByText(/Best-effort request history:/)).toBeDefined();
    expect(within(main).getByText(/redirected to/i)).toBeDefined();

    // Internal links
    const testerLink = within(main).getByRole("link", {
      name: "Request Tester",
    });
    expect(testerLink.getAttribute("href")).toBe("/tester");

    const mcpLinks = within(main).getAllByRole("link", {
      name: /MCP/i,
    });
    expect(
      mcpLinks.some((link) => link.getAttribute("href") === "/docs/mcp"),
    ).toBe(true);
  });
});
