"use client";

import type { ReactNode } from "react";

import { BrandMark } from "../BrandMark";
import { ThemeToggle } from "../theme/ThemeToggle";
import { AuthDotBackdrop } from "./AuthDotBackdrop";

export interface AuthSplitShellProps {
  title: string;
  subtitle: string;
  brandHeadline: string;
  brandDescription: string;
  specimenVariant: "sign-in" | "sign-up";
  statusMessage?: string | null;
  footer?: ReactNode;
  children: ReactNode;
}

function AuthBrandSpecimen({
  variant,
}: {
  variant: "sign-in" | "sign-up";
}) {
  const isSignIn = variant === "sign-in";

  return (
    <div className="border border-border bg-surface-inset p-4">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <span className="type-technical-label">
          {isSignIn ? "Sample scenario trace" : "Sample endpoint setup"}
        </span>
        <span
          className={`inline-flex items-center border px-2 py-0.5 text-xs font-medium ${
            isSignIn
              ? "border-warning-border bg-warning-bg text-warning"
              : "border-success-border bg-success-bg text-success"
          }`}
        >
          {isSignIn ? "429 Rate Limited" : "200 OK"}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="border border-info-border bg-info-bg px-1.5 py-0.5 type-code font-medium text-info">
          {isSignIn ? "POST" : "GET"}
        </span>
        <code className="type-code text-foreground">
          {isSignIn ? "/v1/payments/charge" : "/v1/health"}
        </code>
        <span className="ml-auto type-code text-muted-foreground">
          {isSignIn ? "140ms" : "ep_7x9k2m4p"}
        </span>
      </div>

      <pre className="mt-3 overflow-x-auto border-t border-border pt-3 type-code leading-5 text-muted-foreground">
        {isSignIn
          ? `{
  "matchedScenario": "burst-limit",
  "condition": "plan == free",
  "retryAfter": 30
}`
          : `{
  "status": "ok",
  "cors": "enabled",
  "mode": "deterministic"
}`}
      </pre>
    </div>
  );
}

/**
 * Responsive two-panel authentication shell for Sign In and Sign Up.
 * Renders an asymmetric desktop split with an API-inspired brand panel and an
 * unframed authentication column, collapsing to a compact header on mobile.
 */
export function AuthSplitShell({
  title,
  subtitle,
  brandHeadline,
  brandDescription,
  specimenVariant,
  statusMessage,
  footer,
  children,
}: AuthSplitShellProps) {
  const topBar = (
    <header className="flex items-center justify-between border-b border-border bg-surface px-4 py-3.5 sm:px-6 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:top-0 lg:z-20 lg:border-b-0 lg:bg-transparent lg:px-10 lg:py-8">
      <div className="pointer-events-auto">
        <BrandMark />
      </div>
      <div className="pointer-events-auto">
        <ThemeToggle />
      </div>
    </header>
  );

  if (statusMessage) {
    return (
      <div className="relative flex min-h-screen flex-col bg-background text-foreground">
        {topBar}
        <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 lg:px-8">
          <p
            role="status"
            className="type-body font-medium text-muted-foreground"
          >
            {statusMessage}
          </p>
        </main>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-background text-foreground lg:grid lg:grid-cols-[1.15fr_1fr]">
      {topBar}

      <aside
        aria-hidden="true"
        className="relative hidden overflow-hidden border-r border-border bg-surface-elevated dark:bg-surface lg:flex lg:flex-col lg:justify-between lg:px-12 lg:pb-10 lg:pt-28"
      >
        <AuthDotBackdrop />

        <div className="relative z-10 my-auto max-w-lg space-y-6">
          <div className="border-l-2 border-primary pl-4">
            <h2 className="font-display text-3xl font-semibold leading-tight tracking-tight text-foreground">
              {brandHeadline}
            </h2>
            <p className="mt-2.5 type-body text-muted-foreground">
              {brandDescription}
            </p>
          </div>

          <AuthBrandSpecimen variant={specimenVariant} />
        </div>

        <p className="relative z-10 border-t border-border pt-5 type-technical-label">
          Mock Endpoints · Conditional Scenarios · Failure Injection · Request
          Tester
        </p>
      </aside>

      <main className="flex flex-1 flex-col justify-center px-4 py-8 sm:px-6 lg:px-12 lg:py-24">
        <div className="mx-auto w-full max-w-[420px] space-y-6">
          <div className="space-y-1.5">
            <h1 className="type-page-title text-foreground">{title}</h1>
            <p className="type-supporting">{subtitle}</p>
          </div>

          {children}

          {footer && (
            <div className="border-t border-border pt-5">{footer}</div>
          )}
        </div>
      </main>
    </div>
  );
}
