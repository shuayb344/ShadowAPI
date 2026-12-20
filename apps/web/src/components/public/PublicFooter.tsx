import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { BrandMark } from "../BrandMark";
import { InteractiveWordmark } from "./InteractiveWordmark";
import { GITHUB_REPO_URL, GitHubIcon } from "./PublicHeader";

export function PublicFooter() {
  return (
    <footer className="border-t border-border bg-[#FAF7F3] dark:bg-surface">
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="space-y-3 md:col-span-5">
            <Link href="/" className="inline-flex items-center">
              <BrandMark />
            </Link>
            <p className="type-supporting max-w-sm">
              API mocking, conditional scenarios, failure simulation, and remote
              MCP workflows for developers.
            </p>
            <div className="pt-1">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-sm font-medium text-foreground transition-colors hover:text-accent"
              >
                <GitHubIcon className="h-4 w-4 shrink-0" />
                <span>shuayb344/ShadowAPI</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div className="space-y-2.5">
              <h2 className="type-card-title text-foreground">Product</h2>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link
                    href="/#product-demo"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Product Demo
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#how-it-works"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    How it Works
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#capabilities"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Capabilities
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#failure-simulation"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Failure Simulation
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#mcp-integration"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    MCP Integration
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h2 className="type-card-title text-foreground">Documentation</h2>
              <span id="footer-external-link-hint" className="sr-only">
                Opens in a new tab
              </span>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link
                    href="/docs"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    ShadowAPI Docs
                  </Link>
                </li>
                <li>
                  <Link
                    href="/docs/mcp"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    MCP Docs
                  </Link>
                </li>
                <li>
                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby="footer-external-link-hint"
                    className="inline-flex min-h-8 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>GitHub Repository</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${GITHUB_REPO_URL}/pulls`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby="footer-external-link-hint"
                    className="inline-flex min-h-8 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>Contribute</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <a
                    href={`${GITHUB_REPO_URL}/issues`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-describedby="footer-external-link-hint"
                    className="inline-flex min-h-8 items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>Report an Issue</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h2 className="type-card-title text-foreground">Account</h2>
              <ul className="space-y-1 text-sm">
                <li>
                  <Link
                    href="/sign-in"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Sign in
                  </Link>
                </li>
                <li>
                  <Link
                    href="/sign-up"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Sign up
                  </Link>
                </li>
                <li>
                  <Link
                    href="/dashboard"
                    className="inline-flex min-h-8 items-center text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Dashboard
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Interactive ShadowAPI wordmark between main footer content and attribution strip */}
        <InteractiveWordmark />

        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>ShadowAPI — Open-source API mocking and failure simulation.</p>
          <p>Built with Next.js, Express, PostgreSQL, and MCP.</p>
        </div>
      </div>
    </footer>
  );
}
