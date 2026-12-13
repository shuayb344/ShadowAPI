"use client";

import { usePathname } from "next/navigation";

import { Button } from "../ui/Button";
import { ThemeToggle } from "../theme/ThemeToggle";
import { useProjectContext } from "./ProjectProvider";
import { getSectionTitle, SIDEBAR_TOPBAR_OFFSET_CLASSES } from "./Sidebar";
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

export function Topbar({
  user,
  sidebarCollapsed,
  mobileNavOpen,
  mobileNavId,
  onOpenMobileNav,
}: TopbarProps) {
  const pathname = usePathname() ?? "";
  const { activeProject } = useProjectContext();
  const sectionTitle = getSectionTitle(pathname);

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
          <Button
            variant="ghost"
            size="sm"
            className="lg:hidden"
            aria-label="Open navigation"
            aria-expanded={mobileNavOpen}
            aria-controls={mobileNavId}
            onClick={onOpenMobileNav}
          >
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </Button>

          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="hidden sm:inline">Projects</span>
            <span aria-hidden="true" className="hidden sm:inline">
              /
            </span>
            <span className="hidden max-w-[180px] truncate sm:inline">
              {activeProject?.name ?? "No Project"}
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              /
            </span>
            <span className="truncate font-medium text-foreground">
              {sectionTitle}
            </span>
          </div>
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
