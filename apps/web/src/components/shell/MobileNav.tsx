"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Project } from "../../lib/api";
import { Button } from "../ui/Button";
import { useDialogController } from "../ui/useDialogController";
import { BrandMark } from "../BrandMark";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { isNavItemActive, NAV_ITEMS } from "./Sidebar";

export interface MobileNavProps {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateProject?: () => void;
  onRenameProject?: (project: Project) => void;
  onDeleteProject?: (project: Project) => void;
}

export function MobileNav({
  id,
  open,
  onOpenChange,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: MobileNavProps) {
  const pathname = usePathname() ?? "";

  useEffect(() => {
    if (!open || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    if (mediaQuery.matches) {
      onOpenChange(false);
      return;
    }

    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        onOpenChange(false);
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, [open, onOpenChange]);

  const {
    dialogRef,
    titleId,
    handleCancel,
    handleMouseDown,
    handleClick,
  } = useDialogController({
    open,
    onOpenChange,
    closeOnEscape: true,
    closeOnBackdropClick: true,
    hasDescription: false,
  });

  return (
    <dialog
      id={id}
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      className="my-0 mr-auto ml-0 h-dvh max-h-dvh w-[280px] max-w-[85vw] border-r border-border-strong bg-surface p-0 text-foreground shadow-2xl backdrop:bg-background/80 lg:hidden"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-4">
          <div id={titleId}>
            <BrandMark />
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Close navigation"
            onClick={() => onOpenChange(false)}
            className="h-9 min-h-[36px] min-w-[36px]"
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </Button>
        </div>

        <div className="space-y-2 border-b border-border p-4">
          <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Active Project
          </p>
          <ProjectSwitcher
            onCreateProject={
              onCreateProject
                ? () => {
                    onOpenChange(false);
                    onCreateProject();
                  }
                : undefined
            }
            onRenameProject={
              onRenameProject
                ? (project) => {
                    onOpenChange(false);
                    onRenameProject(project);
                  }
                : undefined
            }
            onDeleteProject={
              onDeleteProject
                ? (project) => {
                    onOpenChange(false);
                    onDeleteProject(project);
                  }
                : undefined
            }
          />
        </div>

        <nav
          aria-label="Mobile navigation"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        >
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(item.href, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => onOpenChange(false)}
                className={
                  active
                    ? "flex items-center gap-2 border-l-2 border-primary bg-surface-elevated px-3 py-2 text-sm font-semibold text-primary transition-colors"
                    : "flex items-center gap-2 border-l-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground"
                }
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </dialog>
  );
}
