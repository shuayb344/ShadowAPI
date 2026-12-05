"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Project } from "../../lib/api";
import { ProjectSwitcher } from "./ProjectSwitcher";

export interface SidebarProps {
  onCreateProject?: () => void;
  onRenameProject?: (project: Project) => void;
  onDeleteProject?: (project: Project) => void;
}

export interface NavItem {
  label: string;
  href: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/dashboard" },
  { label: "Endpoints", href: "/endpoints" },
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

export function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <svg
        aria-hidden="true"
        className="h-6 w-6 shrink-0 text-primary"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="M12 2L21 7V17L12 22L3 17V7L12 2Z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M12 7L17 10V15L12 18L7 15V10L12 7Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      <span className="font-display text-xl font-semibold tracking-tight text-foreground">
        ShadowAPI
      </span>
    </div>
  );
}

export function Sidebar({
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: SidebarProps = {}) {
  const pathname = usePathname() ?? "";

  return (
    <aside
      aria-label="Primary sidebar"
      className="fixed inset-y-0 left-0 z-30 hidden w-[260px] flex-col border-r border-border bg-surface lg:flex"
    >
      <div className="flex h-16 shrink-0 items-center border-b border-border px-6">
        <BrandMark />
      </div>

      <div className="space-y-2 border-b border-border p-4">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Active Project
        </p>
        <ProjectSwitcher
          onCreateProject={onCreateProject}
          onRenameProject={onRenameProject}
          onDeleteProject={onDeleteProject}
        />
      </div>

      <nav
        aria-label="Main navigation"
        className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
      >
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(item.href, pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "flex items-center border-l-2 border-primary bg-surface-elevated px-3 py-2 text-sm font-semibold text-primary transition-colors"
                  : "flex items-center border-l-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
