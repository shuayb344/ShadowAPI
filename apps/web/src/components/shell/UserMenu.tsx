"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, Settings } from "lucide-react";

import { signOut } from "../../lib/auth-client";
import { getUserInitials } from "../../lib/user-initials";

export interface UserMenuProps {
  user: {
    name?: string | null;
    email: string;
  };
}

/**
 * Renders the circular topbar avatar and its accessible dropdown menu.
 * The menu shows the user name and email, a Settings link, and the Sign out
 * action, following the same menu keyboard pattern as `ProjectSwitcher`.
 */
export function UserMenu({ user }: UserMenuProps) {
  const router = useRouter();
  const isSigningOutRef = useRef(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const menuId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const displayName = user.name?.trim() || user.email;
  const initials = getUserInitials(user.name ?? null, user.email);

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

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    getMenuItems()[0]?.focus();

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
  }, [isOpen, getMenuItems]);

  function closeAndFocusTrigger() {
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      requestAnimationFrame(() => {
        const items = getMenuItems();
        items[items.length - 1]?.focus();
      });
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
      const nextIndex =
        currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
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

  async function handleSignOut() {
    if (isSigningOutRef.current) {
      return;
    }

    isSigningOutRef.current = true;
    setIsSigningOut(true);
    setSignOutError(null);

    try {
      const response = await signOut();
      if (response?.error) {
        setSignOutError(
          response.error.message || "Failed to sign out. Please try again.",
        );
        return;
      }

      router.push("/sign-in");
    } catch {
      setSignOutError(
        "Network error. Please check your connection and try again.",
      );
    } finally {
      isSigningOutRef.current = false;
      setIsSigningOut(false);
    }
  }

  const triggerLabel =
    displayName !== user.email
      ? `Account menu for ${displayName}, ${user.email}`
      : `Account menu for ${user.email}`;

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center">
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-primary/30 bg-surface-elevated font-display text-xs font-bold text-primary transition-colors duration-150 hover:border-primary/60 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <span aria-hidden="true">{initials}</span>
      </button>

      {isOpen && (
        <div
          id={menuId}
          ref={menuRef}
          role="menu"
          aria-label="Account menu"
          onKeyDown={handleMenuKeyDown}
          className="absolute top-full right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border-strong bg-surface-elevated shadow-2xl"
        >
          <div className="border-b border-border px-3.5 py-3">
            <p className="truncate text-sm font-semibold tracking-tight text-foreground">
              {displayName}
            </p>
            <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
              {user.email}
            </p>
          </div>

          <div className="space-y-0.5 p-1.5">
            <Link
              href="/settings"
              role="menuitem"
              tabIndex={-1}
              onClick={() => setIsOpen(false)}
              className="flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
            >
              <Settings
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                strokeWidth={1.5}
              />
              <span className="truncate">Settings</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              disabled={isSigningOut}
              aria-busy={isSigningOut || undefined}
              onClick={() => void handleSignOut()}
              className="flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                strokeWidth={1.5}
              />
              <span className="truncate">
                {isSigningOut ? "Signing out..." : "Sign out"}
              </span>
            </button>
          </div>

          {signOutError && (
            <p
              role="alert"
              className="border-t border-error/50 px-3.5 py-2.5 text-xs text-error"
            >
              {signOutError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
