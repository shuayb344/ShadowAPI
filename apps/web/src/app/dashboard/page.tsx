"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { signOut, useSession } from "../../lib/auth-client";

export default function DashboardPage() {
  const router = useRouter();
  const { data: session, isPending, error } = useSession();
  const isSigningOutRef = useRef(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    if (!isPending && !session?.user && !error) {
      router.push("/sign-in");
    }
  }, [isPending, session, error, router]);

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

  if (isPending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <div role="status" className="text-sm font-medium text-slate-600">
          Loading session...
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <div
          role="alert"
          className="w-full max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-800 shadow-sm"
        >
          Failed to verify session. Please try refreshing or signing in again.
        </div>
      </main>
    );
  }

  if (!session?.user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
        <div role="status" className="text-sm font-medium text-slate-600">
          Redirecting to sign in...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Dashboard
            </h1>
            <p className="text-sm text-slate-600">
              Welcome back,{" "}
              <span className="font-medium text-slate-900">
                {session.user.name || session.user.email}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSigningOut ? (
              <span role="status">Signing out...</span>
            ) : (
              "Sign out"
            )}
          </button>
        </header>

        {signOutError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            {signOutError}
          </div>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Account Overview
          </h2>
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Email
              </dt>
              <dd className="mt-1 text-sm font-medium text-slate-900">
                {session.user.email}
              </dd>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-4">
              <dt className="text-xs font-medium uppercase tracking-wider text-slate-500">
                User ID
              </dt>
              <dd className="mt-1 font-mono text-xs text-slate-700">
                {session.user.id}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}
