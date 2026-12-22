"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ThemeToggle } from "../theme/ThemeToggle";
import { useProjectContext } from "./ProjectProvider";
import {
  getSectionTitle,
  isNavItemActive,
  NAV_ITEMS,
  SIDEBAR_TOPBAR_OFFSET_CLASSES,
} from "./Sidebar";
import { UserMenu } from "./UserMenu";

export interface TopbarProps {
  user: {
    name?: string | null;
    email: string;
  };
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  mobileNavId: string;
  onOpenMobileNav: () => void;
}

function getNestedBreadcrumbLabel(pathname: string): string | null {
  if (pathname.startsWith("/endpoints/") && pathname.includes("/scenarios/")) {
    return "Scenario";
  }
  if (pathname.startsWith("/endpoints/") && pathname.includes("/routes/")) {
    return "Route Details";
  }
  if (pathname.startsWith("/endpoints/")) {
    return "Endpoint Details";
  }
  return null;
}

export function Topbar({
  user,
  sidebarCollapsed,
  mobileNavOpen,
  mobileNavId,
  onOpenMobileNav,
}: TopbarProps) {
  const pathname = usePathname() ?? "";
  const { activeProject } = useProjectContext();
  const matchedNavItem = NAV_ITEMS.find((item) =>
    isNavItemActive(item.href, pathname),
  );
  const sectionTitle = getSectionTitle(pathname);
  const nestedLabel = getNestedBreadcrumbLabel(pathname);

  return (
    <header
      className={`fixed top-0 right-0 left-0 z-20 h-16 border-b border-border bg-surface transition-[left] duration-200 ease-out motion-reduce:transition-none ${
        sidebarCollapsed
          ? SIDEBAR_TOPBAR_OFFSET_CLASSES.collapsed
          : SIDEBAR_TOPBAR_OFFSET_CLASSES.expanded
      }`}
    >
      <div className="mx-auto flex h-full w-full max-w-[1680px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 2xl:px-10">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center bg-transparent p-0 text-foreground transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none lg:hidden"
            aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileNavOpen}
            aria-controls={mobileNavId}
            onClick={onOpenMobileNav}
          >
            <svg
              aria-hidden="true"
              focusable="false"
              viewBox="0 0 24 24"
              fill="none"
              className="h-6 w-6"
            >
              {/* Closed state: branching-path / connected-node routing mark */}
              <g
                className={`transition-all duration-200 ease-out motion-reduce:transition-none ${
                  mobileNavOpen
                    ? "scale-75 opacity-0"
                    : "scale-100 opacity-100"
                }`}
                style={{ transformOrigin: "12px 12px" }}
              >
                <path
                  d="M7 10.5L12 6H17.25"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M7.25 12H17.25"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  strokeLinecap="round"
                />
                <path
                  d="M7 13.5L12 18H17.25"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx="5"
                  cy="12"
                  r="2.25"
                  className="fill-primary"
                />
                <circle
                  cx="19"
                  cy="6"
                  r="1.75"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <circle
                  cx="19"
                  cy="12"
                  r="1.75"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
                <circle
                  cx="19"
                  cy="18"
                  r="1.75"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
              </g>

              {/* Open state: geometric close crosshair with central accent node */}
              <g
                className={`transition-all duration-200 ease-out motion-reduce:transition-none ${
                  mobileNavOpen
                    ? "scale-100 rotate-0 opacity-100"
                    : "scale-75 -rotate-45 opacity-0"
                }`}
                style={{ transformOrigin: "12px 12px" }}
              >
                <path
                  d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="1.5"
                  className="fill-primary"
                />
              </g>
            </svg>
          </button>

          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
          >
            <Link
              href="/dashboard"
              className="hidden transition-colors hover:text-foreground sm:inline"
            >
              Projects
            </Link>
            <span aria-hidden="true" className="hidden sm:inline">
              /
            </span>
            <span className="hidden max-w-[180px] truncate sm:inline">
              {activeProject?.name ?? "No Project"}
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              /
            </span>
            {nestedLabel && matchedNavItem ? (
              <>
                <Link
                  href={matchedNavItem.href}
                  className="hidden transition-colors hover:text-foreground sm:inline"
                >
                  {sectionTitle}
                </Link>
                <span aria-hidden="true" className="hidden sm:inline">
                  /
                </span>
                <span className="truncate font-medium text-foreground">
                  {nestedLabel}
                </span>
              </>
            ) : (
              <span className="truncate font-medium text-foreground">
                {sectionTitle}
              </span>
            )}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          <ThemeToggle />
          <span aria-hidden="true" className="hidden h-6 w-px shrink-0 bg-border sm:block" />
          <UserMenu user={user} />
        </div>
      </div>
    </header>
  );
}
