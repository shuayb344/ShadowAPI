// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import {
  MCP_CLIENT_COMPATIBILITY,
  MCP_DOCS_GROUPS,
  MCP_DOCS_LIMITS,
  MCP_DOCS_SECTIONS,
  MCP_SCOPES,
  MCP_TOOLS,
  MCP_TROUBLESHOOTING_GUIDE,
} from "../../../components/docs/mcp-docs-content";
import { useSession } from "../../../lib/auth-client";
import McpDocsPage, { metadata } from "./page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
}));

vi.mock("../../../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

vi.mock("../../../components/theme/PublicThemeSelector", () => ({
  PublicThemeSelector: () => (
    <div role="group" aria-label="Theme selection">
      <button type="button">Theme</button>
    </div>
  ),
}));

describe("Public MCP Documentation Page (/docs/mcp)", () => {
  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue("/docs/mcp");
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
    expect(metadata.title).toBe("MCP Documentation — ShadowAPI");
    expect(String(metadata.description)).toContain("Streamable HTTP");
  });

  it("renders PublicHeader with MCP active, PublicFooter, and MCP DocsSidebar", () => {
    render(<McpDocsPage />);

    const header = screen.getByRole("banner");
    const primaryNav = within(header).getByRole("navigation", {
      name: "Primary",
    });
    const mcpNavLink = within(primaryNav).getByRole("link", { name: "MCP" });
    expect(mcpNavLink.getAttribute("aria-current")).toBe("page");

    const sidebarNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    const backLink = within(sidebarNav).getByRole("link", {
      name: "Product Documentation →",
    });
    expect(backLink.getAttribute("href")).toBe("/docs");

    expect(screen.getByRole("contentinfo")).toBeDefined();
  });

  it("renders all five MCP groups and all 10 stable section IDs", () => {
    render(<McpDocsPage />);

    const sidebarNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    for (const group of MCP_DOCS_GROUPS) {
      expect(within(sidebarNav).getByText(group.title)).toBeDefined();
    }

    for (const section of MCP_DOCS_SECTIONS) {
      const sectionEl = document.getElementById(section.id);
      expect(sectionEl).not.toBeNull();
      expect(sectionEl?.tagName).toBe("SECTION");
    }
  });

  it("represents all 9 scopes, all 14 tools, auth flow, safety rules, defaults, and limitations", () => {
    render(<McpDocsPage />);

    const main = screen.getByRole("main");

    // All 9 scopes
    const scopesSection = document.getElementById("scopes")!;
    for (const scopeDef of MCP_SCOPES) {
      expect(within(scopesSection).getByText(scopeDef.scope)).toBeDefined();
    }

    // All 14 tools
    const toolsSection = document.getElementById("tools-reference")!;
    for (const tool of MCP_TOOLS) {
      expect(within(toolsSection).getByText(tool.name)).toBeDefined();
    }

    // OAuth, PKCE, CIMD, RFC 8693, token lifetimes
    expect(within(main).getAllByText(/600 seconds/i).length).toBeGreaterThan(0);
    expect(within(main).getByText(/60-second/)).toBeDefined();
    expect(
      within(main).getAllByText(/Dynamic Client Registration \(DCR\) is disabled/)
        .length,
    ).toBeGreaterThan(0);

    // Pagination & rate limits
    expect(within(main).getByText(/default 25, max 100/)).toBeDefined();
    expect(within(main).getByText(/120 requests \/ minute \/ IP/)).toBeDefined();
    expect(within(main).getByText(/300 requests \/ minute \/ authenticated user/)).toBeDefined();

    // Mutation safety & scenario body stripping
    expect(within(main).getByText(/Strips responseBody from every returned summary item/i)).toBeDefined();
    expect(within(main).getAllByText(/confirm: true/).length).toBeGreaterThan(0);

    // Deferred features & hosted deployment
    expect(within(main).getByText(/No local stdio transport:/)).toBeDefined();
    expect(within(main).getByText(/No personal access tokens \(PATs\):/)).toBeDefined();
    expect(within(main).getAllByText(/deployed on Render/i).length).toBeGreaterThan(0);
    expect(
      within(main).getByText(/Missing required OAuth scope: scenarios:write/),
    ).toBeDefined();

    // Code examples & cross-link
    expect(
      within(main).getByText(
        /curl -i https:\/\/shadowapi-mcp\.onrender\.com\/\.well-known\/oauth-protected-resource/,
      ),
    ).toBeDefined();
    expect(
      within(main).getAllByText(MCP_DOCS_LIMITS.hostedMcpUrl).length,
    ).toBeGreaterThan(0);

    // Client support & configuration guides
    const compatibilitySection = document.getElementById("compatibility")!;
    expect(
      within(compatibilitySection).getByText(/Client Support & Setup Guides/),
    ).toBeDefined();
    for (const entry of MCP_CLIENT_COMPATIBILITY) {
      expect(
        within(compatibilitySection).getByText(
          `${entry.client} — ${entry.classification}:`,
        ),
      ).toBeDefined();
    }

    const discoverySection = document.getElementById("connection-discovery")!;
    expect(
      within(discoverySection).getByText(/Client Configuration Guides/),
    ).toBeDefined();
    expect(within(discoverySection).queryByText(/Unverified/)).toBeNull();

    // Troubleshooting distinguishing 401, 403, and 429
    const errorsSection = document.getElementById("errors-rate-limits")!;
    for (const entry of MCP_TROUBLESHOOTING_GUIDE) {
      expect(within(errorsSection).getByText(entry.issue)).toBeDefined();
    }

    const productDocsLinks = within(main).getAllByRole("link", {
      name: /Product Documentation/i,
    });
    expect(
      productDocsLinks.some((link) => link.getAttribute("href") === "/docs"),
    ).toBe(true);
  });
});
