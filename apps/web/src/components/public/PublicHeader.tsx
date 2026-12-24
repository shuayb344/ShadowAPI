"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { useSession } from "../../lib/auth-client";
import { BrandMark } from "../BrandMark";
import { MobileNavIcon } from "../MobileNavIcon";
import { PublicThemeSelector } from "../theme/PublicThemeSelector";
import { Button } from "../ui/Button";
import { useDialogController } from "../ui/useDialogController";
import { AuthCtaButton } from "./AuthCtaButton";

export const GITHUB_REPO_URL = "https://github.com/shuayb344/ShadowAPI";

export function GitHubIcon({ className = "h-4 w-4 shrink-0" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

interface PublicNavLink {
  label: string;
  href: string;
  external?: boolean;
}

const PUBLIC_NAV_LINKS: readonly PublicNavLink[] = [
  { label: "Features", href: "/#capabilities" },
  { label: "Documentation", href: "/docs" },
  { label: "MCP", href: "/docs/mcp" },
  { label: "GitHub", href: GITHUB_REPO_URL, external: true },
];

function isLinkActive(href: string, pathname: string): boolean {
  if (href === "/docs") {
    return pathname === "/docs" || (pathname.startsWith("/docs/") && !pathname.startsWith("/docs/mcp"));
  }
  if (href === "/docs/mcp") {
    return pathname === "/docs/mcp" || pathname.startsWith("/docs/mcp/");
  }
  return false;
}

export function PublicHeader() {
  const pathname = usePathname() ?? "/";
  const { data: session, isPending } = useSession();
  const isAuthenticated = !isPending && Boolean(session?.user);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeHash, setActiveHash] = useState<string>("");

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (
      pathname !== "/" ||
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined"
    ) {
      setActiveHash("");
      return;
    }

    const capabilitiesEl = document.getElementById("capabilities");
    if (!capabilitiesEl) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const isCapabilitiesVisible = entries.some((e) => e.isIntersecting);
        setActiveHash(isCapabilitiesVisible ? "/#capabilities" : "");
      },
      { threshold: 0.2 },
    );
    observer.observe(capabilitiesEl);
    return () => observer.disconnect();
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const mediaQuery = window.matchMedia("(min-width: 1024px)");
    if (mediaQuery.matches) {
      setMobileMenuOpen(false);
      return;
    }

    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setMobileMenuOpen(false);
      }
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || typeof document === "undefined") {
      return;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [mobileMenuOpen]);

  const {
    dialogRef,
    titleId,
    handleCancel,
    handleMouseDown,
    handleClick,
  } = useDialogController({
    open: mobileMenuOpen,
    onOpenChange: setMobileMenuOpen,
    closeOnEscape: true,
    closeOnBackdropClick: true,
    hasDescription: false,
  });

  return (
    <header
      className={`sticky top-0 z-30 h-16 transition-[background-color,border-color] duration-300 ease-out motion-reduce:transition-none ${
        scrolled
          ? "pointer-events-none border-b border-transparent bg-transparent"
          : "border-b border-border/80 bg-[#FAF7F3]/80 backdrop-blur-sm dark:bg-surface/78"
      }`}
    >
      <div
        data-scrolled={scrolled ? "true" : "false"}
        className={`pointer-events-auto mx-auto flex h-16 w-full items-center justify-between gap-4 transition-[max-width,transform,background-color,border-color,box-shadow,border-radius,padding] duration-300 ease-out motion-reduce:transition-none ${
          scrolled
            ? "max-w-7xl border-b border-border/80 bg-[#FAF7F3]/62 px-4 shadow-menu backdrop-blur-md sm:px-6 lg:max-w-5xl lg:translate-y-2 lg:rounded-[var(--radius-control)] lg:border lg:px-5 dark:bg-surface/58"
            : "max-w-7xl px-4 sm:px-6 lg:px-8"
        }`}
      >
        {/* Left: Brand */}
        <Link
          href="/"
          aria-label="ShadowAPI home"
          className="inline-flex shrink-0 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <BrandMark />
        </Link>

        {/* Center: Primary Navigation */}
        <nav
          aria-label="Primary"
          className="hidden items-center gap-6 lg:flex"
        >
          {PUBLIC_NAV_LINKS.map((item) =>
            item.external ? (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group relative inline-flex items-center gap-1.5 py-1 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
              >
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-primary transition-transform duration-200 group-hover:scale-x-100 motion-reduce:transition-none"
                />
              </a>
            ) : (
              <Link
                key={item.label}
                href={item.href}
                aria-current={
                  isLinkActive(item.href, pathname) || activeHash === item.href
                    ? "page"
                    : undefined
                }
                className={`group relative inline-flex items-center py-1 text-sm font-medium transition-colors duration-150 ${
                  isLinkActive(item.href, pathname) || activeHash === item.href
                    ? "text-accent"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-0.5 h-px origin-left bg-primary transition-transform duration-200 motion-reduce:transition-none ${
                    isLinkActive(item.href, pathname) || activeHash === item.href
                      ? "scale-x-100"
                      : "scale-x-0 group-hover:scale-x-100"
                  }`}
                />
              </Link>
            ),
          )}
        </nav>

        {/* Right: Theme Selector & Primary Action */}
        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          <PublicThemeSelector />
          <span aria-hidden="true" className="h-4 w-px bg-border" />
          {!isAuthenticated && (
            <Link
              href="/sign-in"
              className="inline-flex h-9 items-center px-2.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground"
            >
              Sign in
            </Link>
          )}
          <AuthCtaButton className="inline-flex h-9 items-center justify-center bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 select-none hover:bg-primary-hover active:bg-primary-hover clip-angular-sm" />
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <PublicThemeSelector />
          <button
            type="button"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-control border border-border bg-surface-elevated p-0 text-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-primary active:scale-[0.98] active:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100"
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(true)}
          >
            <MobileNavIcon open={mobileMenuOpen} />
          </button>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={handleCancel}
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        className="pointer-events-auto my-0 mr-0 ml-auto h-dvh max-h-dvh w-[300px] max-w-[85vw] border-l border-border-strong bg-surface p-0 text-foreground shadow-overlay backdrop:bg-overlay lg:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-border px-4">
            <div id={titleId}>
              <BrandMark />
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close navigation menu"
              onClick={() => setMobileMenuOpen(false)}
              className="h-9 min-h-[36px] min-w-[36px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <nav aria-label="Mobile navigation" className="flex-1 space-y-1 overflow-y-auto p-4">
            {PUBLIC_NAV_LINKS.map((item) =>
              item.external ? (
                <a
                  key={item.label}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2.5 px-3 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
                >
                  <GitHubIcon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </a>
              ) : (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-[44px] items-center px-3 text-sm font-medium transition-colors ${
                    isLinkActive(item.href, pathname)
                      ? "bg-surface-elevated text-accent"
                      : "text-foreground hover:bg-surface-hover"
                  }`}
                >
                  {item.label}
                </Link>
              ),
            )}
          </nav>

          <div className="space-y-2.5 border-t border-border p-4">
            {!isAuthenticated && (
              <Link
                href="/sign-in"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-full items-center justify-center border border-border-strong bg-surface-elevated text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                Sign in
              </Link>
            )}
            <AuthCtaButton
              onClick={() => setMobileMenuOpen(false)}
              className="flex h-10 w-full items-center justify-center bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover clip-angular-sm"
            />
          </div>
        </div>
      </dialog>
    </header>
  );
}
