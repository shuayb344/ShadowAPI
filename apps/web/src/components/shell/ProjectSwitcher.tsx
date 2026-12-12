"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import type { Project } from "../../lib/api";
import { Button } from "../ui/Button";
import { useProjectContext } from "./ProjectProvider";

export interface ProjectSwitcherProps {
  /** Renders an icon-only trigger for the collapsed sidebar. */
  compact?: boolean;
  onCreateProject?: () => void;
  onRenameProject?: (project: Project) => void;
  onDeleteProject?: (project: Project) => void;
}

function FolderIcon() {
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
      <path d="M2.5 5.5a1 1 0 0 1 1-1h3.4l1.6 2h8a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-9Z" />
    </svg>
  );
}

function RetryIcon() {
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
      <path d="M15.5 6.5V3.5h-3" />
      <path d="M15.2 6.2A6 6 0 1 0 16 10" />
    </svg>
  );
}

function ChevronDownIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
        open ? "rotate-180" : ""
      }`}
      viewBox="0 0 20 20"
      fill="none"
    >
      <path
        d="M6 8l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-3.5 w-3.5 shrink-0 text-primary"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
    >
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
    >
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5.5 12.5l-3 .75.75-3 8.25-7.75Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.5 4.5h11" />
      <path d="M6 2.5h4" />
      <path d="M4.5 4.5v8.5a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1V4.5" />
    </svg>
  );
}

function ProjectGlyph({ name }: { name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface font-mono text-[11px] font-semibold uppercase text-muted-foreground"
    >
      {initial}
    </span>
  );
}

const EXPANDED_TRIGGER_CLASSES =
  "group flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border-strong bg-surface-elevated px-2 py-1.5 text-left transition-colors duration-150 hover:border-primary/60 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

const COMPACT_TRIGGER_CLASSES =
  "flex h-10 min-h-[40px] w-full cursor-pointer items-center justify-center rounded-lg border border-transparent bg-transparent transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Renders the sidebar/mobile project selector trigger and the accessible
 * popover for switching projects and launching New, Rename, and Delete modals.
 */
export function ProjectSwitcher({
  compact = false,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectSwitcherProps) {
  const {
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    isLoading,
    error,
    refreshProjects,
  } = useProjectContext();

  const [isOpen, setIsOpen] = useState(false);
  const [initialFocusTarget, setInitialFocusTarget] = useState<
    "active" | "first" | "last"
  >("active");

  const menuId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  function getMenuItems(): HTMLButtonElement[] {
    if (!menuRef.current) {
      return [];
    }
    return Array.from(
      menuRef.current.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitemradio"], button[role="menuitem"]',
      ),
    );
  }

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const items = getMenuItems();
    if (items.length > 0) {
      if (initialFocusTarget === "last") {
        items[items.length - 1]?.focus();
      } else if (initialFocusTarget === "first") {
        items[0]?.focus();
      } else {
        const activeItem = items.find(
          (item) => item.getAttribute("aria-checked") === "true",
        );
        (activeItem ?? items[0])?.focus();
      }
    }

    function handleOutsidePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (
        containerRef.current &&
        target &&
        !containerRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsidePointerDown);
    document.addEventListener("touchstart", handleOutsidePointerDown);

    return () => {
      document.removeEventListener("mousedown", handleOutsidePointerDown);
      document.removeEventListener("touchstart", handleOutsidePointerDown);
    };
  }, [isOpen, initialFocusTarget]);

  if (isLoading && projects.length === 0) {
    return (
      <div role="status" aria-label="Loading projects">
        <button
          type="button"
          disabled
          aria-label="Active project"
          className={
            compact
              ? `${COMPACT_TRIGGER_CLASSES} cursor-not-allowed opacity-50`
              : `${EXPANDED_TRIGGER_CLASSES} cursor-not-allowed opacity-50`
          }
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary"
          >
            <FolderIcon />
          </span>
          {compact ? null : (
            <>
              <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                Loading projects...
              </span>
              <ChevronDownIcon open={false} />
            </>
          )}
        </button>
      </div>
    );
  }

  if (error && projects.length === 0) {
    if (compact) {
      return (
        <div className="space-y-2">
          <p role="alert" className="sr-only">
            {error}
          </p>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Retry loading projects"
            onClick={() => void refreshProjects()}
            className="h-10 w-full min-h-[40px] px-0"
          >
            <RetryIcon />
          </Button>
        </div>
      );
    }

    return (
      <div className="space-y-2">
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void refreshProjects()}
          className="h-9 w-full lg:h-8"
        >
          Retry
        </Button>
      </div>
    );
  }

  function closeAndFocusTrigger() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setInitialFocusTarget("first");
      setIsOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setInitialFocusTarget("last");
      setIsOpen(true);
    } else if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = getMenuItems();
    const currentIndex = items.findIndex(
      (item) => item === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (items.length === 0) return;
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
      items[nextIndex]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (items.length === 0) return;
      const prevIndex =
        currentIndex >= 0
          ? (currentIndex - 1 + items.length) % items.length
          : items.length - 1;
      items[prevIndex]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  function handleSelectProject(projectId: string) {
    setActiveProjectId(projectId);
    closeAndFocusTrigger();
  }

  function handleCreateClick() {
    setIsOpen(false);
    onCreateProject?.();
  }

  function handleRenameClick(project: Project) {
    setIsOpen(false);
    onRenameProject?.(project);
  }

  function handleDeleteClick(project: Project) {
    setIsOpen(false);
    onDeleteProject?.(project);
  }

  const hasActions = Boolean(
    onCreateProject || (activeProject && (onRenameProject || onDeleteProject)),
  );
  const triggerLabel = activeProject
    ? `Active project: ${activeProject.name}`
    : "Active project: No projects available";

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => {
          setInitialFocusTarget("active");
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={
          compact ? COMPACT_TRIGGER_CLASSES : EXPANDED_TRIGGER_CLASSES
        }
      >
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/15 text-primary"
        >
          <FolderIcon />
        </span>
        {compact ? null : (
          <>
            <span
              className={`min-w-0 flex-1 truncate text-sm ${
                activeProject
                  ? "font-medium text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              {activeProject ? activeProject.name : "No projects available"}
            </span>
            <ChevronDownIcon open={isOpen} />
          </>
        )}
      </button>

      {isOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label="Project selector menu"
          onKeyDown={handleMenuKeyDown}
          className={`absolute z-50 overflow-hidden rounded-xl border border-border-strong bg-surface-elevated shadow-2xl ${
            compact
              ? "top-0 left-full ml-2 w-72"
              : "top-full right-0 left-0 mt-2"
          }`}
        >
          <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-1.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              PROJECTS
            </span>
            <span className="font-mono text-[10px] text-muted-foreground">
              {projects.length}
            </span>
          </div>

          <div className="shadowapi-scrollbar max-h-64 overflow-y-auto px-1.5 pb-1.5">
            {projects.length === 0 ? (
              <p className="rounded-lg px-2.5 py-3 text-xs text-muted-foreground">
                No projects available
              </p>
            ) : (
              projects.map((project) => {
                const isActive = project.id === activeProjectId;
                return (
                  <button
                    key={project.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    tabIndex={-1}
                    onClick={() => handleSelectProject(project.id)}
                    className={`flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary lg:min-h-0 ${
                      isActive
                        ? "bg-primary/15 font-semibold text-foreground"
                        : "font-medium text-muted-foreground hover:bg-surface hover:text-foreground focus-visible:bg-surface focus-visible:text-foreground"
                    }`}
                  >
                    <ProjectGlyph name={project.name} />
                    <span className="min-w-0 flex-1 truncate">
                      {project.name}
                    </span>
                    {isActive && <CheckIcon />}
                  </button>
                );
              })
            )}
          </div>

          {hasActions && (
            <>
              <div role="separator" className="border-t border-border" />
              <div className="space-y-0.5 p-1.5">
                {onCreateProject && (
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={handleCreateClick}
                    className="flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs font-medium text-primary transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary lg:min-h-0"
                  >
                    <PlusIcon />
                    <span className="truncate">New Project</span>
                  </button>
                )}

                {activeProject && onRenameProject && (
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => handleRenameClick(activeProject)}
                    className="flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary lg:min-h-0"
                  >
                    <PencilIcon />
                    <span className="truncate">Rename Project</span>
                  </button>
                )}

                {activeProject && onDeleteProject && (
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    onClick={() => handleDeleteClick(activeProject)}
                    className="flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs font-medium text-error transition-colors hover:bg-red-600/20 hover:text-red-200 active:bg-red-600/35 focus-visible:bg-red-600/20 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-red-500 lg:min-h-0"
                  >
                    <TrashIcon />
                    <span className="truncate">Delete Project</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
