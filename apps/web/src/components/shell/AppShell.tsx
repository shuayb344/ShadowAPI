"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useSession } from "../../lib/auth-client";
import { MobileNav } from "./MobileNav";
import { ProjectProvider } from "./ProjectProvider";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data: session, isPending, error } = useSession();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavId = useId();

  useEffect(() => {
    if (!isPending && !session?.user && !error) {
      router.replace("/sign-in");
    }
  }, [isPending, session, error, router]);

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div role="status" className="text-sm font-medium text-muted-foreground">
          Loading session...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div
          role="alert"
          className="w-full max-w-md border border-error/40 bg-error/10 p-6 text-center text-sm text-error clip-angular"
        >
          Failed to verify session. Please try refreshing or signing in again.
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
        <div role="status" className="text-sm font-medium text-muted-foreground">
          Redirecting to sign in...
        </div>
      </div>
    );
  }

  return (
    <ProjectProvider>
      <div className="min-h-screen bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-background"
        >
          Skip to main content
        </a>

        <Sidebar />
        <MobileNav
          id={mobileNavId}
          open={mobileNavOpen}
          onOpenChange={setMobileNavOpen}
        />
        <Topbar
          user={session.user}
          mobileNavOpen={mobileNavOpen}
          mobileNavId={mobileNavId}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <div className="lg:pl-[260px]">
          <main id="main-content" className="min-h-screen pt-16">
            <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
              {children}
            </div>
          </main>
        </div>
      </div>
    </ProjectProvider>
  );
}
