"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import {
  DOCS_GROUPS,
  DOCS_SECTIONS,
} from "./docs-content";

export interface DocsNavGroup {
  id: string;
  title: string;
}

export interface DocsNavSection {
  id: string;
  groupId: string;
  title: string;
}

export interface DocsSidebarCrossLink {
  href: string;
  label: string;
}

export interface DocsSidebarProps {
  groups?: readonly DocsNavGroup[];
  sections?: readonly DocsNavSection[];
  initialActiveId?: string;
  crossLink?: DocsSidebarCrossLink | null;
}

const DEFAULT_CROSS_LINK: DocsSidebarCrossLink = {
  href: "/docs/mcp",
  label: "MCP Documentation →",
};

export function DocsSidebar({
  groups = DOCS_GROUPS,
  sections = DOCS_SECTIONS,
  initialActiveId,
  crossLink = DEFAULT_CROSS_LINK,
}: DocsSidebarProps) {
  const [activeId, setActiveId] = useState<string>(
    initialActiveId ?? sections[0]?.id ?? "",
  );
  const [mobileOpen, setMobileOpen] = useState(false);

  const panelId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const sectionOrder = useMemo(
    () =>
      new Map<string, number>(
        sections.map((section, index) => [section.id, index]),
      ),
    [sections],
  );

  const groupedSections = useMemo(
    () =>
      groups.map((group) => ({
        group,
        sections: sections.filter((s) => s.groupId === group.id),
      })),
    [groups, sections],
  );

  const activeSection = useMemo(
    () =>
      sections.find((section) => section.id === activeId) ?? sections[0],
    [sections, activeId],
  );

  // Track visible documentation headings using IntersectionObserver.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }

    const targets = sections
      .map((section) => document.getElementById(section.id))
      .filter((el): el is HTMLElement => el !== null);

    if (targets.length === 0) {
      return;
    }

    const intersectingIds = new Set<string>();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            intersectingIds.add(entry.target.id);
          } else {
            intersectingIds.delete(entry.target.id);
          }
        }

        if (intersectingIds.size === 0) {
          return;
        }

        let topId: string | null = null;
        let topOrder = Number.POSITIVE_INFINITY;
        for (const id of intersectingIds) {
          const order = sectionOrder.get(id) ?? Number.POSITIVE_INFINITY;
          if (order < topOrder) {
            topOrder = order;
            topId = id;
          }
        }

        if (topId) {
          setActiveId((prev) => (prev === topId ? prev : topId));
        }
      },
      {
        rootMargin: "-80px 0px -65% 0px",
        threshold: 0,
      },
    );

    for (const target of targets) {
      observer.observe(target);
    }

    return () => {
      observer.disconnect();
    };
  }, [sections, sectionOrder]);

  // Close mobile dropdown on outside pointer interaction.
  useEffect(() => {
    if (!mobileOpen) {
      return;
    }

    function handleOutsidePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (
        containerRef.current &&
        target &&
        !containerRef.current.contains(target)
      ) {
        setMobileOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsidePointerDown);
    document.addEventListener("touchstart", handleOutsidePointerDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsidePointerDown);
      document.removeEventListener("touchstart", handleOutsidePointerDown);
    };
  }, [mobileOpen]);

  const getMobileLinks = useCallback((): HTMLAnchorElement[] => {
    if (!panelRef.current) {
      return [];
    }
    return Array.from(
      panelRef.current.querySelectorAll<HTMLAnchorElement>("a[href]"),
    );
  }, []);

  const closeAndFocusTrigger = useCallback(() => {
    setMobileOpen(false);
    triggerRef.current?.focus();
  }, []);

  const handleSectionSelect = useCallback((sectionId: string) => {
    setActiveId((prev) => (prev === sectionId ? prev : sectionId));
    setMobileOpen(false);
  }, []);

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!mobileOpen) {
        setMobileOpen(true);
        requestAnimationFrame(() => {
          getMobileLinks()[0]?.focus();
        });
      } else {
        getMobileLinks()[0]?.focus();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!mobileOpen) {
        setMobileOpen(true);
        requestAnimationFrame(() => {
          const links = getMobileLinks();
          links[links.length - 1]?.focus();
        });
      } else {
        const links = getMobileLinks();
        links[links.length - 1]?.focus();
      }
    } else if (event.key === "Escape" && mobileOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    }
  }

  function handlePanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const links = getMobileLinks();
    const currentIndex = links.findIndex(
      (link) => link === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (links.length === 0) return;
      const nextIndex =
        currentIndex >= 0 ? (currentIndex + 1) % links.length : 0;
      links[nextIndex]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (links.length === 0) return;
      const prevIndex =
        currentIndex >= 0
          ? (currentIndex - 1 + links.length) % links.length
          : links.length - 1;
      links[prevIndex]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      links[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      links[links.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    }
  }

  return (
    <>
      {/* Mobile sticky section selector + dropdown panel (< lg) */}
      <div
        ref={containerRef}
        className="sticky top-16 z-20 -mx-4 border-b border-border bg-surface/95 px-4 py-2.5 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:hidden"
      >
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={mobileOpen}
          aria-controls={panelId}
          aria-label="Documentation sections"
          onClick={() => setMobileOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          className="flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-3 border border-border-strong bg-surface-elevated px-3.5 py-2 text-left text-sm transition-colors hover:bg-surface-hover"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">
              On this page
            </span>
            <span aria-hidden="true" className="text-border-strong">
              /
            </span>
            <span className="truncate font-medium text-foreground">
              {activeSection?.title ?? ""}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
              mobileOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {mobileOpen && (
          <div
            id={panelId}
            ref={panelRef}
            onKeyDown={handlePanelKeyDown}
            className="mt-2 max-h-[min(70vh,28rem)] overflow-y-auto border border-border bg-surface p-3 shadow-menu"
          >
            <nav aria-label="Mobile documentation sections" className="space-y-4">
              {groupedSections.map(({ group, sections }) => (
                <div key={group.id} className="space-y-1">
                  <p className="px-2 font-display text-xs font-semibold text-foreground">
                    {group.title}
                  </p>
                  <ul className="space-y-0.5">
                    {sections.map((section) => {
                      const isActive = section.id === activeId;
                      return (
                        <li key={section.id}>
                          <a
                            href={`#${section.id}`}
                            aria-current={isActive ? "location" : undefined}
                            onClick={() => handleSectionSelect(section.id)}
                            className={`block border-l-2 px-2.5 py-1.5 text-sm leading-snug break-words transition-colors ${
                              isActive
                                ? "border-primary bg-surface-elevated font-medium text-accent"
                                : "border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground"
                            }`}
                          >
                            {section.title}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        )}
      </div>

      {/* Desktop sticky left navigation rail (>= lg) */}
      <aside
        aria-label="Documentation navigation"
        className="hidden lg:block"
      >
        <nav
          aria-label="Documentation sections"
          className="sticky top-24 max-h-[calc(100vh-7rem)] space-y-6 overflow-y-auto pr-3"
        >
          {groupedSections.map(({ group, sections }) => (
            <div key={group.id} className="space-y-1.5">
              <p className="font-display text-xs font-semibold text-foreground">
                {group.title}
              </p>
              <ul className="border-l border-border">
                {sections.map((section) => {
                  const isActive = section.id === activeId;
                  return (
                    <li key={section.id}>
                      <a
                        href={`#${section.id}`}
                        aria-current={isActive ? "location" : undefined}
                        onClick={() => handleSectionSelect(section.id)}
                        className={`-ml-px block border-l-2 py-1.5 pl-3 text-sm leading-snug break-words transition-colors ${
                          isActive
                            ? "border-primary font-medium text-accent"
                            : "border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground"
                        }`}
                      >
                        {section.title}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="space-y-1.5 border-t border-border pt-4 text-xs">
            {crossLink && (
              <Link
                href={crossLink.href}
                prefetch={false}
                className="block py-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {crossLink.label}
              </Link>
            )}
            <Link
              href="/tester"
              prefetch={false}
              className="block py-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Open Request Tester →
            </Link>
          </div>
        </nav>
      </aside>
    </>
  );
}
