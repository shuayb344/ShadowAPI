// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";

import { DOCS_GROUPS, DOCS_SECTIONS } from "../docs-content";
import { MCP_DOCS_GROUPS, MCP_DOCS_SECTIONS } from "../mcp-docs-content";
import { DocsSidebar } from "../DocsSidebar";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderWithSectionTargets() {
  return render(
    <div>
      <DocsSidebar />
      <div>
        {DOCS_SECTIONS.map((section) => (
          <section key={section.id} id={section.id}>
            <h2>{section.title}</h2>
          </section>
        ))}
      </div>
    </div>,
  );
}

describe("DocsSidebar", () => {
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    if (originalIntersectionObserver === undefined) {
      delete (globalThis as { IntersectionObserver?: unknown })
        .IntersectionObserver;
    } else {
      globalThis.IntersectionObserver = originalIntersectionObserver;
    }
  });

  it("renders all five groups and 14 anchor links on desktop with aria-current on the active link", () => {
    renderWithSectionTargets();

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });

    for (const group of DOCS_GROUPS) {
      expect(within(desktopNav).getByText(group.title)).toBeDefined();
    }

    for (const section of DOCS_SECTIONS) {
      const link = within(desktopNav).getByRole("link", {
        name: section.title,
      });
      expect(link.getAttribute("href")).toBe(`#${section.id}`);
    }

    const firstLink = within(desktopNav).getByRole("link", {
      name: DOCS_SECTIONS[0].title,
    });
    expect(firstLink.getAttribute("aria-current")).toBe("location");
  });

  it("toggles the mobile dropdown panel and updates aria-expanded", () => {
    renderWithSectionTargets();

    const trigger = screen.getByRole("button", {
      name: "Documentation sections",
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.queryByRole("navigation", {
        name: "Mobile documentation sections",
      }),
    ).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("navigation", {
        name: "Mobile documentation sections",
      }),
    ).toBeDefined();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.queryByRole("navigation", {
        name: "Mobile documentation sections",
      }),
    ).toBeNull();
  });

  it("supports ArrowDown, ArrowUp, Home, End, Escape with focus return, and link selection on mobile", () => {
    renderWithSectionTargets();

    const trigger = screen.getByRole("button", {
      name: "Documentation sections",
    });
    fireEvent.click(trigger);

    const mobileNav = screen.getByRole("navigation", {
      name: "Mobile documentation sections",
    });
    const links = within(mobileNav).getAllByRole("link");
    expect(links).toHaveLength(14);

    const panel = mobileNav.parentElement as HTMLElement;
    links[0].focus();
    expect(document.activeElement).toBe(links[0]);

    fireEvent.keyDown(panel, { key: "ArrowDown" });
    expect(document.activeElement).toBe(links[1]);

    fireEvent.keyDown(panel, { key: "ArrowUp" });
    expect(document.activeElement).toBe(links[0]);

    fireEvent.keyDown(panel, { key: "End" });
    expect(document.activeElement).toBe(links[links.length - 1]);

    fireEvent.keyDown(panel, { key: "Home" });
    expect(document.activeElement).toBe(links[0]);

    fireEvent.keyDown(panel, { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    // Reopen and select a section link -> updates active state and closes panel.
    fireEvent.click(trigger);
    const reopenedNav = screen.getByRole("navigation", {
      name: "Mobile documentation sections",
    });
    const targetSection = DOCS_SECTIONS[5];
    fireEvent.click(
      within(reopenedNav).getByRole("link", { name: targetSection.title }),
    );

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.textContent).toContain(targetSection.title);

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    expect(
      within(desktopNav)
        .getByRole("link", { name: targetSection.title })
        .getAttribute("aria-current"),
    ).toBe("location");
  });

  it("updates active section via IntersectionObserver and disconnects on unmount", () => {
    let capturedCallback: IntersectionObserverCallback | null = null;
    const observeMock = vi.fn();
    const disconnectMock = vi.fn();

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [];
      constructor(cb: IntersectionObserverCallback) {
        capturedCallback = cb;
      }
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = disconnectMock;
      takeRecords = vi.fn(() => []);
    }

    globalThis.IntersectionObserver = MockIntersectionObserver;

    const { unmount } = renderWithSectionTargets();

    expect(observeMock).toHaveBeenCalledTimes(14);
    expect(capturedCallback).not.toBeNull();

    const targetEl = document.getElementById("failure-simulation")!;
    act(() => {
      capturedCallback!(
        [
          {
            target: targetEl,
            isIntersecting: true,
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    });

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    expect(
      within(desktopNav)
        .getByRole("link", { name: "Failure Simulation" })
        .getAttribute("aria-current"),
    ).toBe("location");

    unmount();
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it("falls back gracefully when IntersectionObserver is unavailable", () => {
    delete (globalThis as { IntersectionObserver?: unknown })
      .IntersectionObserver;

    renderWithSectionTargets();

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    expect(
      within(desktopNav)
        .getByRole("link", { name: DOCS_SECTIONS[0].title })
        .getAttribute("aria-current"),
    ).toBe("location");
    expect(
      within(desktopNav).getByRole("link", { name: "MCP Documentation →" }),
    ).toBeDefined();
  });

  it("supports custom groups, sections, and optional crossLink props", () => {
    render(
      <div>
        <DocsSidebar
          groups={MCP_DOCS_GROUPS}
          sections={MCP_DOCS_SECTIONS}
          crossLink={{ href: "/docs", label: "Product Documentation →" }}
        />
        <div>
          {MCP_DOCS_SECTIONS.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
            </section>
          ))}
        </div>
      </div>,
    );

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    for (const group of MCP_DOCS_GROUPS) {
      expect(within(desktopNav).getByText(group.title)).toBeDefined();
    }
    for (const section of MCP_DOCS_SECTIONS) {
      const link = within(desktopNav).getByRole("link", {
        name: section.title,
      });
      expect(link.getAttribute("href")).toBe(`#${section.id}`);
    }

    const crossLink = within(desktopNav).getByRole("link", {
      name: "Product Documentation →",
    });
    expect(crossLink.getAttribute("href")).toBe("/docs");
    expect(
      within(desktopNav).queryByRole("link", { name: "MCP Documentation →" }),
    ).toBeNull();
  });

  it("omits the crossLink when crossLink={null} is passed", () => {
    render(
      <DocsSidebar
        groups={MCP_DOCS_GROUPS}
        sections={MCP_DOCS_SECTIONS}
        crossLink={null}
      />,
    );

    const desktopNav = screen.getByRole("navigation", {
      name: "Documentation sections",
    });
    expect(
      within(desktopNav).queryByRole("link", { name: /Documentation →/ }),
    ).toBeNull();
    expect(
      within(desktopNav).getByRole("link", { name: "Open Request Tester →" }),
    ).toBeDefined();
  });
});
