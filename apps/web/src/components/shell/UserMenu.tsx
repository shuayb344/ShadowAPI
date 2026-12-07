"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { signOut } from "../../lib/auth-client";
import { Button } from "../ui/Button";

export interface UserMenuProps {
  user: {
    name?: string | null;
    email: string;
  };
}

export function UserMenu({ user }: UserMenuProps) {
  const router = useRouter();
  const isSigningOutRef = useRef(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const displayName = user.name?.trim() || user.email;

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

  return (
    <div className="relative flex shrink-0 items-center">
      <div className="flex items-center gap-3 sm:gap-3.5">
        <div className="hidden text-right sm:block">
          <p className="max-w-[180px] truncate text-sm leading-tight font-semibold tracking-tight text-foreground sm:max-w-[220px]">
            {displayName}
          </p>
          {user.name?.trim() && (
            <p className="mt-0.5 hidden max-w-[200px] truncate font-mono text-xs leading-tight text-muted-foreground md:block lg:max-w-[260px]">
              {user.email}
            </p>
          )}
        </div>
        <span
          aria-hidden="true"
          className="hidden h-6 w-px shrink-0 bg-border sm:block"
        />
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          onClick={handleSignOut}
          loading={isSigningOut}
          loadingText="Signing out..."
        >
          Sign out
        </Button>
      </div>
      {signOutError && (
        <p
          role="alert"
          className="clip-angular-sm absolute top-full right-0 z-30 mt-2 w-64 border border-error/50 bg-surface-elevated px-3 py-2 text-xs text-error shadow-lg"
        >
          {signOutError}
        </p>
      )}
    </div>
  );
}
