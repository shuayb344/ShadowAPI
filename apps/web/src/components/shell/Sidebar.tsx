"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Project } from "../../lib/api";
import { BrandMark } from "../BrandMark";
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
  { label: "Request Tester", href: "/tester" },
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

export { BrandMark };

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
