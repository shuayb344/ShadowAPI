// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import { useSession } from "../lib/auth-client";
import { GITHUB_REPO_URL } from "../components/public/PublicHeader";
import HomePage from "./page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
}));

vi.mock("../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

vi.mock("../components/theme/PublicThemeSelector", () => ({
  PublicThemeSelector: () => (
    <div role="group" aria-label="Theme selection">
      <button type="button">Theme</button>
    </div>
  ),
}));

function mockUnauthenticatedSession() {
  vi.mocked(useSession).mockReturnValue({
    data: null,
    isPending: false,
    error: null,
  } as ReturnType<typeof useSession>);
}

function mockAuthenticatedSession() {
  vi.mocked(useSession).mockReturnValue({
    data: {
      user: { id: "user-1", email: "dev@shadowapi.example", name: "Dev" },
      session: { id: "sess-1" },
    },
    isPending: false,
    error: null,
  } as ReturnType<typeof useSession>);
}

describe("Landing Page (/)", () => {
  let showModalSpy: ReturnType<typeof vi.spyOn>;
  let closeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue("/");
    mockUnauthenticatedSession();
    showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("renders hero, demo, workflow, capabilities, failure simulation, MCP, and final CTA sections without standalone open-source section", () => {
    render(<HomePage />);

    expect(
      screen.getByText(/Your API playground for the unpredictable\./i),
    ).toBeDefined();
    expect(
      screen.queryByText(/API Mocking • Failure Simulation • Remote MCP/i),
    ).toBeNull();
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /Build against APIs that don't exist yet/i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: /See what ShadowAPI can do\./i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: /From new project to live mock endpoint in five steps/i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: /Full control over every route, header, and scenario/i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: /Reproduce latency, errors, timeouts, and dropped sockets on demand/i,
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", {
        name: /Your AI tools\. Your APIs\. One connection\./i,
      }),
    ).toBeDefined();
    expect(
      screen.queryByRole("heading", {
        name: /Built for developers\. Open to contributions\./i,
      }),
    ).toBeNull();
    expect(
      screen.getByRole("heading", {
        name: /Spin up your first mock endpoint today/i,
      }),
    ).toBeDefined();

    // Interactive workflow rail responds to hover/focus/click
    const step2Btn = screen.getByRole("button", { name: /02 Create a mock endpoint/i });
    fireEvent.click(step2Btn);
    expect(screen.getByText(/Step 02 — Public Mock Base URL/i)).toBeDefined();

    // Honest MCP protocol-compatible client marquee
    expect(
      screen.getByText(/Examples of MCP-compatible clients/i),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Claude Desktop — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Cursor — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Visual Studio Code — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Windsurf — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Claude Code — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "ChatGPT — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "Gemini CLI — MCP connection instructions",
      }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", {
        name: "OpenAI Codex — MCP connection instructions",
      }),
    ).toBeDefined();
    // Duplicate track is hidden from assistive technologies
    const duplicateTrack = document.querySelector(".mcp-marquee-duplicate");
    expect(duplicateTrack?.getAttribute("aria-hidden")).toBe("true");
  }, 15000);

  it("renders public header and footer navigation with safe GitHub links", () => {
    render(<HomePage />);

    const header = screen.getByRole("banner");
    const primaryNav = within(header).getByRole("navigation", {
      name: "Primary",
    });

    expect(within(primaryNav).getByRole("link", { name: "Features" }).getAttribute("href")).toBe("/#capabilities");
    expect(within(primaryNav).getByRole("link", { name: "Documentation" }).getAttribute("href")).toBe("/docs");
    expect(within(primaryNav).getByRole("link", { name: "MCP" }).getAttribute("href")).toBe("/docs/mcp");

    const headerGitHub = within(primaryNav).getByRole("link", { name: "GitHub" });
    expect(headerGitHub.getAttribute("href")).toBe(GITHUB_REPO_URL);
    expect(headerGitHub.getAttribute("target")).toBe("_blank");
    expect(headerGitHub.getAttribute("rel")).toBe("noopener noreferrer");

    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "ShadowAPI Docs" }).getAttribute("href")).toBe("/docs");
    expect(within(footer).getByRole("link", { name: "MCP Docs" }).getAttribute("href")).toBe("/docs/mcp");
    expect(within(footer).getByRole("link", { name: "GitHub Repository" }).getAttribute("href")).toBe(GITHUB_REPO_URL);
    expect(within(footer).getByRole("link", { name: "Contribute" }).getAttribute("href")).toBe(`${GITHUB_REPO_URL}/pulls`);
    expect(within(footer).getByRole("link", { name: "Report an Issue" }).getAttribute("href")).toBe(`${GITHUB_REPO_URL}/issues`);
    expect(within(footer).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/sign-in");
    expect(within(footer).getByRole("link", { name: "Sign up" }).getAttribute("href")).toBe("/sign-up");
    expect(within(footer).getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/dashboard");

    expect(
      screen.getByRole("link", { name: /Read the Documentation/i }).getAttribute("href"),
    ).toBe("/docs");
    expect(screen.queryByRole("link", { name: /Explore Source/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Star on GitHub/i })).toBeNull();

    const externalLinks = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith(GITHUB_REPO_URL));
    expect(externalLinks.length).toBeGreaterThanOrEqual(6);
    for (const link of externalLinks) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  }, 15000);

  it("shows Get Started for guests and Go to Dashboard for authenticated users", () => {
    const { unmount } = render(<HomePage />);
    const guestCtas = screen.getAllByRole("link", { name: "Get Started" });
    expect(guestCtas.length).toBeGreaterThanOrEqual(2);
    for (const cta of guestCtas) {
      expect(cta.getAttribute("href")).toBe("/sign-up");
    }
    unmount();

    mockAuthenticatedSession();
    render(<HomePage />);
    const authCtas = screen.getAllByRole("link", { name: "Go to Dashboard" });
    expect(authCtas.length).toBeGreaterThanOrEqual(2);
    for (const cta of authCtas) {
      expect(cta.getAttribute("href")).toBe("/dashboard");
    }
  }, 15000);

  it("supports interactive tabs in HeroWorkbench, FailureSimulatorPreview, and McpWorkflowPreview", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("list", { name: "Mock request pipeline" }),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Replay flow" }));

    fireEvent.click(screen.getByRole("tab", { name: "503 Error" }));
    expect(screen.getByText("503 Service Unavailable", { selector: "span" })).toBeDefined();

    fireEvent.click(screen.getByRole("tab", { name: "Connection Resets" }));
    expect(screen.getByText("Socket destroyed (ECONNRESET)")).toBeDefined();
    expect(screen.getByText("0 ms ─✕ TCP socket destroyed")).toBeDefined();

    expect(screen.getByText("Delegated Architecture Flow")).toBeDefined();
    fireEvent.click(screen.getByRole("tab", { name: "Configure Scenarios" }));
    expect(screen.getByText("create_scenario")).toBeDefined();
    expect(screen.getByText("scope: scenarios:write")).toBeDefined();
  }, 15000);

  it("opens and closes the mobile navigation drawer", () => {
    render(<HomePage />);

    const openButton = screen.getByRole("button", {
      name: "Open navigation menu",
    });
    expect(openButton.getAttribute("aria-expanded")).toBe("false");
    expect(openButton.className).toContain("h-10");
    expect(openButton.className).toContain("w-10");
    expect(openButton.className).toContain("rounded-control");
    expect(openButton.className).toContain("border");
    expect(openButton.className).toContain("border-border");
    expect(openButton.className).not.toContain("border-border-strong");
    expect(openButton.className).toContain("bg-surface-elevated");
    const openSvg = openButton.querySelector("svg");
    expect(openSvg?.getAttribute("class")).toContain("h-6");
    expect(openSvg?.getAttribute("class")).toContain("w-6");
    expect(openSvg?.querySelectorAll("g").length).toBe(2);

    fireEvent.click(openButton);
    expect(showModalSpy).toHaveBeenCalledTimes(1);

    const mobileNav = document.querySelector(
      'nav[aria-label="Mobile navigation"]',
    ) as HTMLElement;
    expect(mobileNav).not.toBeNull();
    expect(within(mobileNav).getByRole("link", { name: "Documentation", hidden: true })).toBeDefined();
    expect(within(mobileNav).getByRole("link", { name: "MCP", hidden: true })).toBeDefined();
    expect(within(mobileNav).getByRole("link", { name: "GitHub", hidden: true })).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", { name: "Close navigation menu", hidden: true }),
    );
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(openButton.getAttribute("aria-expanded")).toBe("false");
  }, 15000);

  it("supports backdrop click, Escape key, link clicks, CTA click, scroll lock, and repeated open/close cycles even when scrolled", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    Object.defineProperty(window, "scrollY", {
      value: 160,
      writable: true,
      configurable: true,
    });

    try {
      const { unmount } = render(<HomePage />);
      fireEvent.scroll(window);

      const header = screen.getByRole("banner");
      expect(header.className).toContain("pointer-events-none");

      const openButton = screen.getByRole("button", {
        name: "Open navigation menu",
      });
      const dialog = document.querySelector("dialog") as HTMLDialogElement;
      expect(dialog).not.toBeNull();
      expect(dialog.className).toContain("pointer-events-auto");

      // 1. Open -> close via backdrop click
      fireEvent.click(openButton);
      expect(openButton.getAttribute("aria-expanded")).toBe("true");
      expect(document.body.style.overflow).toBe("hidden");

      fireEvent.mouseDown(dialog);
      fireEvent.click(dialog);
      expect(openButton.getAttribute("aria-expanded")).toBe("false");
      expect(document.body.style.overflow).toBe("");

      // 2. Reopen -> close via Escape (cancel event)
      fireEvent.click(openButton);
      expect(openButton.getAttribute("aria-expanded")).toBe("true");
      const cancelEvent = new Event("cancel", { cancelable: true });
      fireEvent(dialog, cancelEvent);
      expect(cancelEvent.defaultPrevented).toBe(true);
      expect(openButton.getAttribute("aria-expanded")).toBe("false");

      // 3. Reopen -> close via each mobile nav link and guest AuthCtaButton
      const mobileNav = document.querySelector(
        'nav[aria-label="Mobile navigation"]',
      ) as HTMLElement;

      for (const label of ["Features", "Documentation", "MCP", "GitHub"]) {
        fireEvent.click(openButton);
        expect(openButton.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(
          within(mobileNav).getByRole("link", { name: label, hidden: true }),
        );
        expect(openButton.getAttribute("aria-expanded")).toBe("false");
      }

      fireEvent.click(openButton);
      expect(openButton.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(
        within(dialog).getByRole("link", { name: "Get Started", hidden: true }),
      );
      expect(openButton.getAttribute("aria-expanded")).toBe("false");

      // 4. Reopen -> close via close button after repeated cycles
      fireEvent.click(openButton);
      expect(openButton.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: "Close navigation menu",
          hidden: true,
        }),
      );
      expect(openButton.getAttribute("aria-expanded")).toBe("false");
      unmount();

      // 5. Authenticated CTA ("Go to Dashboard") inside mobile drawer closes menu
      mockAuthenticatedSession();
      render(<HomePage />);
      const authOpenButton = screen.getByRole("button", {
        name: "Open navigation menu",
      });
      const authDialog = document.querySelector("dialog") as HTMLDialogElement;
      fireEvent.click(authOpenButton);
      expect(authOpenButton.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(
        within(authDialog).getByRole("link", {
          name: "Go to Dashboard",
          hidden: true,
        }),
      );
      expect(authOpenButton.getAttribute("aria-expanded")).toBe("false");
    } finally {
      window.matchMedia = originalMatchMedia;
      Object.defineProperty(window, "scrollY", {
        value: 0,
        writable: true,
        configurable: true,
      });
    }
  }, 15000);
});
