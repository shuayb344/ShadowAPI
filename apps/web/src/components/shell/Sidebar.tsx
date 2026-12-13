"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import type { Project } from "../../lib/api";
import { BrandMark } from "../BrandMark";
import { Button } from "../ui/Button";
import { ProjectSwitcher } from "./ProjectSwitcher";

/** Width of the sidebar when labels are visible, in pixels. */
export const SIDEBAR_WIDTH = 260;

/** Width of the sidebar when only icons are visible, in pixels. */
export const SIDEBAR_COLLAPSED_WIDTH = 72;

/** localStorage key for the collapsed preference. */
export const SIDEBAR_STORAGE_KEY = "shadowapi.sidebar.collapsed";

/**
 * Single source for the sidebar width classes. AppShell and Topbar import these
 * so the content and topbar offsets always match the rail width.
 */
export const SIDEBAR_WIDTH_CLASSES = {
  expanded: "w-[260px]",
  collapsed: "w-[72px]",
} as const;

export const SIDEBAR_CONTENT_OFFSET_CLASSES = {
  expanded: "lg:pl-[260px]",
  collapsed: "lg:pl-[72px]",
} as const;

export const SIDEBAR_TOPBAR_OFFSET_CLASSES = {
  expanded: "lg:left-[260px]",
  collapsed: "lg:left-[72px]",
} as const;

function OverviewIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
    >
      <rect x="3" y="3" width="6" height="6" />
      <rect x="11" y="3" width="6" height="6" />
      <rect x="3" y="11" width="6" height="6" />
      <rect x="11" y="11" width="6" height="6" />
    </svg>
  );
}

function EndpointsIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <rect x="3" y="3" width="6" height="6" />
      <rect x="11" y="11" width="6" height="6" />
      <path d="M9 6h3.5a2.5 2.5 0 0 1 2.5 2.5V11" strokeLinecap="square" />
    </svg>
  );
}

function RequestTesterIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="4" width="15" height="12" />
      <path d="m6.5 8 2.5 2.5L6.5 13" />
      <path d="M11.5 13h3" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <Settings
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0"
      strokeWidth={1.5}
    />
  );
}

function SidebarPanelIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
      <path d="M8 3.5v13" />
      <rect
        x="3.75"
        y="4.75"
        width="3.5"
        height="10.5"
        rx="1"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="none"
      />
    </svg>
  );
}

export interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onCreateProject?: () => void;
  onRenameProject?: (project: Project) => void;
  onDeleteProject?: (project: Project) => void;
}

export interface NavItem {
  label: string;
  href: string;
  icon: ReactNode;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/dashboard", icon: <OverviewIcon /> },
  { label: "Endpoints", href: "/endpoints", icon: <EndpointsIcon /> },
  {
    label: "Request Tester",
    href: "/tester",
    icon: <RequestTesterIcon />,
  },
  {
    label: "Settings",
    href: "/settings",
    icon: <SettingsIcon />,
  },
];

export function isNavItemActive(href: string, pathname: string): boolean {
  if (href === "/dashboard") {
    return pathname === "/dashboard";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getSectionTitle(pathname: string): string {
  const matched = NAV_ITEMS.find((item) => isNavItemActive(item.href, pathname));
  return matched ? matched.label : "Overview";
}

interface ActiveTooltip {
  href: string;
  label: string;
  anchor: HTMLElement;
  top: number;
  left: number;
}

function tooltipPosition(anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  return { top: rect.top + rect.height / 2, left: rect.right + 8 };
}

function createActiveTooltip(
  item: NavItem,
  anchor: HTMLElement,
): ActiveTooltip {
  return {
    href: item.href,
    label: item.label,
    anchor,
    ...tooltipPosition(anchor),
  };
}

export { BrandMark };

export function Sidebar({
  collapsed = false,
  onToggleCollapsed,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: SidebarProps = {}) {
  const pathname = usePathname() ?? "";
  const sidebarId = useId();
  const [hoveredTooltip, setHoveredTooltip] =
    useState<ActiveTooltip | null>(null);
  const [focusedTooltip, setFocusedTooltip] =
    useState<ActiveTooltip | null>(null);
  const activeTooltip = hoveredTooltip ?? focusedTooltip;

  // Keep the portal tooltip aligned with its anchor while the page or the
  // navigation area scrolls, and after a resize.
  useEffect(() => {
    if (!collapsed || !activeTooltip) {
      return;
    }

    function updateTooltipPosition() {
      setHoveredTooltip((previous) =>
        previous
          ? { ...previous, ...tooltipPosition(previous.anchor) }
          : previous,
      );
      setFocusedTooltip((previous) =>
        previous
          ? { ...previous, ...tooltipPosition(previous.anchor) }
          : previous,
      );
    }

    window.addEventListener("resize", updateTooltipPosition);
    document.addEventListener("scroll", updateTooltipPosition, true);
    return () => {
      window.removeEventListener("resize", updateTooltipPosition);
      document.removeEventListener("scroll", updateTooltipPosition, true);
    };
  }, [collapsed, activeTooltip]);

  return (
    <aside
      id={sidebarId}
      aria-label="Primary sidebar"
      data-collapsed={collapsed ? "true" : "false"}
      className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-surface transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex ${
        collapsed
          ? SIDEBAR_WIDTH_CLASSES.collapsed
          : SIDEBAR_WIDTH_CLASSES.expanded
      }`}
    >
      <div
        className={`flex h-16 shrink-0 items-center border-b border-border ${
          collapsed ? "justify-center px-2" : "justify-between gap-3 px-4"
        }`}
      >
        {!collapsed && <BrandMark />}
        <Button
          variant="ghost"
          size="sm"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          aria-controls={sidebarId}
          onClick={onToggleCollapsed}
          className="h-9 min-h-[36px] min-w-[36px] shrink-0"
        >
          <SidebarPanelIcon />
        </Button>
      </div>

      <div
        className={
          collapsed
            ? "shrink-0 border-b border-border p-2"
            : "shrink-0 space-y-2 border-b border-border p-4"
        }
      >
        {!collapsed && (
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Active Project
          </p>
        )}
        <ProjectSwitcher
          compact={collapsed}
          onCreateProject={onCreateProject}
          onRenameProject={onRenameProject}
          onDeleteProject={onDeleteProject}
        />
      </div>

      <nav
        aria-label="Main navigation"
        data-testid="sidebar-navigation"
        className={`shadowapi-scrollbar min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto py-4 transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
          collapsed ? "px-2" : "px-3"
        }`}
      >
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(item.href, pathname);

          return (
            <div
              key={item.href}
              className="relative"
              onMouseEnter={(event) =>
                setHoveredTooltip(
                  createActiveTooltip(item, event.currentTarget),
                )
              }
              onMouseLeave={() => setHoveredTooltip(null)}
            >
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  // A mouse click also focuses the link. Clear both tooltips
                  // so the label disappears immediately after the click.
                  setHoveredTooltip(null);
                  setFocusedTooltip(null);
                }}
                onFocus={(event) =>
                  setFocusedTooltip(
                    createActiveTooltip(item, event.currentTarget),
                  )
                }
                onBlur={() => setFocusedTooltip(null)}
                className={`flex items-center gap-2 overflow-hidden border-l-2 py-2 text-sm transition-[padding,color,background-color,border-color] duration-200 ease-out motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                  collapsed ? "pl-[18px] pr-0" : "px-3"
                } ${
                  active
                    ? "border-primary bg-surface-elevated font-semibold text-primary"
                    : "border-transparent font-medium text-muted-foreground hover:bg-surface-elevated hover:text-foreground"
                }`}
              >
                {item.icon}
                <span
                  className={`min-w-0 transition-opacity duration-200 ease-out motion-reduce:transition-none ${
                    collapsed ? "sr-only opacity-0" : "truncate opacity-100"
                  }`}
                >
                  {item.label}
                </span>
              </Link>
            </div>
          );
        })}
      </nav>

      {collapsed && activeTooltip ? (
        <>
          {createPortal(
            <span
              role="tooltip"
              style={{ top: activeTooltip.top, left: activeTooltip.left }}
              className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-foreground shadow-lg"
            >
              {activeTooltip.label}
            </span>,
            document.body,
          )}
        </>
      ) : null}
    </aside>
  );
}
