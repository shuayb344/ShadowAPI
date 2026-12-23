"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { MobileNavIcon } from "../MobileNavIcon";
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
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-control border border-border bg-surface-elevated p-0 text-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-primary active:scale-[0.98] active:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100 lg:hidden"
            aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileNavOpen}
            aria-controls={mobileNavId}
            onClick={onOpenMobileNav}
          >
            <MobileNavIcon open={mobileNavOpen} />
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
