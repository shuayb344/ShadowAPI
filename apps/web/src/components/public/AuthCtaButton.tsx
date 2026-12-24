"use client";

import type { MouseEventHandler } from "react";
import Link from "next/link";

import { useSession } from "../../lib/auth-client";

export interface AuthCtaButtonProps {
  className?: string;
  guestHref?: string;
  guestLabel?: string;
  authenticatedLabel?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}

const DEFAULT_PRIMARY_CLASSES =
  "inline-flex h-10 items-center justify-center gap-2 bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors duration-150 select-none hover:bg-primary-hover active:bg-primary-hover clip-angular-sm";

/**
 * Authentication-aware primary CTA that links signed-in users directly to
 * `/dashboard` while keeping public pages static-friendly.
 */
export function AuthCtaButton({
  className = DEFAULT_PRIMARY_CLASSES,
  guestHref = "/sign-up",
  guestLabel = "Get Started",
  authenticatedLabel = "Go to Dashboard",
  onClick,
}: AuthCtaButtonProps) {
  const { data: session, isPending } = useSession();
  const isAuthenticated = !isPending && Boolean(session?.user);

  return (
    <Link
      href={isAuthenticated ? "/dashboard" : guestHref}
      onClick={onClick}
      className={className}
    >
      {isAuthenticated ? authenticatedLabel : guestLabel}
    </Link>
  );
}
