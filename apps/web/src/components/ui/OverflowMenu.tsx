"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";

import { iconButtonClassName } from "./IconButton";
import {
  MENU_ITEM_ACCENT_CLASSES,
  MENU_ITEM_DEFAULT_CLASSES,
  MENU_ITEM_DESTRUCTIVE_CLASSES,
  MENU_SURFACE_CLASSES,
} from "./menuStyles";

export type OverflowMenuItemTone = "default" | "accent" | "destructive";

export interface OverflowMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  href?: string;
  onSelect?: () => void;
  tone?: OverflowMenuItemTone;
  disabled?: boolean;
  separatorBefore?: boolean;
}

export interface OverflowMenuProps {
  items: OverflowMenuItem[];
  triggerLabel?: string;
  menuLabel?: string;
  triggerClassName?: string;
  disabled?: boolean;
  align?: "end" | "start";
}

interface MenuPosition {
  top: number;
  left: number;
  ready: boolean;
}

const VIEWPORT_PADDING = 8;
const TRIGGER_GAP = 6;

const ITEM_TONE_CLASSES: Record<OverflowMenuItemTone, string> = {
  default: MENU_ITEM_DEFAULT_CLASSES,
  accent: MENU_ITEM_ACCENT_CLASSES,
  destructive: MENU_ITEM_DESTRUCTIVE_CLASSES,
};

function computeMenuPosition(
  triggerEl: HTMLElement,
  menuEl: HTMLElement,
  align: "end" | "start",
): { top: number; left: number } {
  const triggerRect = triggerEl.getBoundingClientRect();
  const menuRect = menuEl.getBoundingClientRect();
  const viewportWidth = window.innerWidth || 320;
  const viewportHeight = window.innerHeight || 640;

  let left =
    align === "end"
      ? triggerRect.right - menuRect.width
      : triggerRect.left;

  const maxLeft = Math.max(
    VIEWPORT_PADDING,
    viewportWidth - menuRect.width - VIEWPORT_PADDING,
  );
  left = Math.min(Math.max(VIEWPORT_PADDING, left), maxLeft);

  const spaceBelow =
    viewportHeight - triggerRect.bottom - TRIGGER_GAP - VIEWPORT_PADDING;
  const spaceAbove = triggerRect.top - TRIGGER_GAP - VIEWPORT_PADDING;

  let top = triggerRect.bottom + TRIGGER_GAP;
  if (menuRect.height > spaceBelow && spaceAbove >= menuRect.height) {
    top = triggerRect.top - TRIGGER_GAP - menuRect.height;
  } else if (menuRect.height > spaceBelow && spaceAbove > spaceBelow) {
    top = Math.max(VIEWPORT_PADDING, triggerRect.top - TRIGGER_GAP - menuRect.height);
  }

  const maxTop = Math.max(
    VIEWPORT_PADDING,
    viewportHeight - menuRect.height - VIEWPORT_PADDING,
  );
  top = Math.min(Math.max(VIEWPORT_PADDING, top), maxTop);

  return { top, left };
}

/**
 * Contextual three-dot overflow menu for dense mobile rows and cards.
 *
 * Uses ShadowAPI `menuStyles` and `IconButton` tokens, renders into a body
 * portal to avoid clipping inside scrollable containers, and clamps/flips to
 * viewport boundaries. Supports ArrowUp/ArrowDown/Home/End/Escape/Tab and
 * outside-click dismissal.
 */
export function OverflowMenu({
  items,
  triggerLabel = "More actions",
  menuLabel,
  triggerClassName,
  disabled = false,
  align = "end",
}: OverflowMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [initialFocusTarget, setInitialFocusTarget] = useState<"first" | "last">(
    "first",
  );
  const [position, setPosition] = useState<MenuPosition>({
    top: 0,
    left: 0,
    ready: false,
  });

  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const getMenuItems = useCallback((): HTMLElement[] => {
    if (!menuRef.current) {
      return [];
    }
    return Array.from(
      menuRef.current.querySelectorAll<HTMLElement>(
        '[role="menuitem"], a[role="menuitem"]',
      ),
    ).filter((item) => !(item instanceof HTMLButtonElement && item.disabled));
  }, []);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !menuRef.current) {
      return;
    }
    const coords = computeMenuPosition(
      triggerRef.current,
      menuRef.current,
      align,
    );
    setPosition({ ...coords, ready: true });
  }, [align]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setPosition((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    updatePosition();
  }, [isOpen, updatePosition, items.length]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const focusable = getMenuItems();
    if (focusable.length > 0) {
      if (initialFocusTarget === "last") {
        focusable[focusable.length - 1]?.focus();
      } else {
        focusable[0]?.focus();
      }
    }

    function handleOutsidePointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      const inTrigger = Boolean(triggerRef.current?.contains(target));
      const inMenu = Boolean(menuRef.current?.contains(target));
      if (!inTrigger && !inMenu) {
        setIsOpen(false);
      }
    }

    function handleViewportChange() {
      updatePosition();
    }

    document.addEventListener("mousedown", handleOutsidePointerDown);
    document.addEventListener("touchstart", handleOutsidePointerDown);
    window.addEventListener("resize", handleViewportChange);
    document.addEventListener("scroll", handleViewportChange, true);

    return () => {
      document.removeEventListener("mousedown", handleOutsidePointerDown);
      document.removeEventListener("touchstart", handleOutsidePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      document.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [isOpen, initialFocusTarget, getMenuItems, updatePosition]);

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
    const menuItems = getMenuItems();
    const currentIndex = menuItems.findIndex(
      (item) => item === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (menuItems.length === 0) return;
      const nextIndex =
        currentIndex >= 0 ? (currentIndex + 1) % menuItems.length : 0;
      menuItems[nextIndex]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (menuItems.length === 0) return;
      const prevIndex =
        currentIndex >= 0
          ? (currentIndex - 1 + menuItems.length) % menuItems.length
          : menuItems.length - 1;
      menuItems[prevIndex]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      menuItems[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      menuItems[menuItems.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  const menuContent = isOpen ? (
    <div
      id={menuId}
      ref={menuRef}
      role="menu"
      aria-label={menuLabel ?? triggerLabel}
      onKeyDown={handleMenuKeyDown}
      style={{
        position: "fixed",
        top: `${position.top}px`,
        left: `${position.left}px`,
        visibility: position.ready ? "visible" : "hidden",
      }}
      className={`z-50 min-w-[11.5rem] max-w-[calc(100vw-1rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto p-1.5 ${MENU_SURFACE_CLASSES}`}
    >
      <div className="space-y-0.5">
        {items.map((item) => {
          const itemClasses = `${ITEM_TONE_CLASSES[item.tone ?? "default"]} disabled:cursor-not-allowed disabled:opacity-50`;

          return (
            <Fragment key={item.id}>
              {item.separatorBefore && (
                <div role="separator" className="my-1 border-t border-border" />
              )}
              {item.href && !item.disabled ? (
                <Link
                  href={item.href}
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    setIsOpen(false);
                    item.onSelect?.();
                  }}
                  className={itemClasses}
                >
                  {item.icon && (
                    <span
                      aria-hidden="true"
                      className="inline-flex shrink-0 items-center"
                    >
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={item.disabled}
                  onClick={() => {
                    setIsOpen(false);
                    item.onSelect?.();
                  }}
                  className={itemClasses}
                >
                  {item.icon && (
                    <span
                      aria-hidden="true"
                      className="inline-flex shrink-0 items-center"
                    >
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </button>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => {
          setInitialFocusTarget("first");
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={iconButtonClassName(
          "neutral",
          `h-10 w-10 min-h-[40px] min-w-[40px] rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
            isOpen && !disabled
              ? "bg-surface-hover text-foreground"
              : "bg-transparent"
          } ${triggerClassName ?? ""}`,
        )}
      >
        <MoreVertical aria-hidden="true" className="h-4 w-4" />
      </button>

      {menuContent &&
        (typeof document !== "undefined" && document.body
          ? createPortal(menuContent, document.body)
          : menuContent)}
    </>
  );
}
