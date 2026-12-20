"use client";

import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";

import { ensureGsapRegistered, gsap, useGSAP } from "./gsap-setup";

interface WorkflowStepItem {
  step: string;
  title: string;
  detail: string;
  output: string;
  previewLabel: string;
  previewSnippet: string;
}

const WORKFLOW_STEPS: readonly WorkflowStepItem[] = [
  {
    step: "01",
    title: "Create a project",
    detail: "Organize mock APIs and track monthly request usage per workspace.",
    output: "proj_billing_sandbox",
    previewLabel: "Workspace created",
    previewSnippet:
      'POST /api/projects -> 201 Created { "id": "proj_billing_sandbox", "name": "Billing Sandbox" }',
  },
  {
    step: "02",
    title: "Create a mock endpoint",
    detail:
      "Generate a unique public /mock/:publicId URL with optional API key and CORS rules.",
    output: "/mock/ep_4nR8vT2w",
    previewLabel: "Public Mock Base URL",
    previewSnippet:
      "https://api.shadowapi.com/mock/ep_4nR8vT2w (optional x-api-key & CORS origin allowlist)",
  },
  {
    step: "03",
    title: "Configure routes & scenarios",
    detail:
      "Define HTTP methods, paths, default responses, and conditional matching rules.",
    output: "POST /invoices -> 201 | 503",
    previewLabel: "Route + default & conditional scenarios",
    previewSnippet:
      'Default: 201 Created JSON | Conditional (priority 10): header.x-simulate = "down" -> 503 Service Unavailable',
  },
  {
    step: "04",
    title: "Send HTTP requests",
    detail:
      "Call the public mock URL from your app, curl, CI, or the built-in Request Tester.",
    output: "POST /mock/ep_4nR8vT2w/invoices",
    previewLabel: "Live request execution",
    previewSnippet:
      'curl -i -X POST https://api.shadowapi.com/mock/ep_4nR8vT2w/invoices -H "Content-Type: application/json"',
  },
  {
    step: "05",
    title: "Inspect responses & history",
    detail:
      "Verify matched scenarios, response headers, status codes, and recorded latency.",
    output: "matched: true • 14 ms",
    previewLabel: "Recorded request history entry",
    previewSnippet:
      'POST /invoices -> 201 Created | scenario: "default" | duration: 14 ms | matched: true',
  },
];

const STEP_ADVANCE_MS = 4500;

export function InteractiveWorkflowRail() {
  const railRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isSuspended, setIsSuspended] = useState<boolean>(false);
  const [isInteracting, setIsInteracting] = useState<boolean>(false);
  const [isInView, setIsInView] = useState<boolean>(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);

  const isAutoPlaying =
    !isSuspended && !isInteracting && isInView && !isTabHidden && !reducedMotion;

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    setIsTabHidden(document.visibilityState === "hidden");
    const onVisibilityChange = () => {
      setIsTabHidden(document.visibilityState === "hidden");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    const node = railRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setIsInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.2 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isAutoPlaying) {
      return;
    }

    const timer = setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % WORKFLOW_STEPS.length);
    }, STEP_ADVANCE_MS);

    return () => clearTimeout(timer);
  }, [isAutoPlaying, activeIndex]);

  useGSAP(
    () => {
      if (reducedMotion || !previewRef.current) {
        return;
      }
      ensureGsapRegistered();
      gsap.fromTo(
        previewRef.current,
        { y: 6, opacity: 0.7 },
        {
          y: 0,
          opacity: 1,
          duration: 0.28,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    },
    { dependencies: [activeIndex, reducedMotion], scope: railRef },
  );

  const activeStep = WORKFLOW_STEPS[activeIndex] ?? WORKFLOW_STEPS[0];
  const progressScale = activeIndex / (WORKFLOW_STEPS.length - 1);

  return (
    <div
      ref={railRef}
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onFocusCapture={() => setIsInteracting(true)}
      onBlurCapture={(event) => {
        if (
          railRef.current &&
          !railRef.current.contains(event.relatedTarget as Node | null)
        ) {
          setIsInteracting(false);
        }
      }}
      className="mt-8 space-y-6"
    >
      <div className="relative">
        {/* Desktop horizontal connector rail + compositor-friendly scaleX progress */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-5 right-10 left-10 hidden h-px overflow-hidden bg-border lg:block"
        >
          <div
            style={{ transform: `scaleX(${progressScale})` }}
            className="h-full w-full origin-left bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
          />
        </div>

        {/* Mobile vertical connector rail + scaleY progress */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-5 bottom-5 left-5 w-px overflow-hidden bg-border lg:hidden"
        >
          <div
            style={{ transform: `scaleY(${progressScale})` }}
            className="h-full w-full origin-top bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
          />
        </div>

        <ol className="relative grid gap-5 lg:grid-cols-5 lg:gap-6">
          {WORKFLOW_STEPS.map((item, idx) => {
            const isSelected = idx === activeIndex;
            const isReached = idx <= activeIndex;

            return (
              <li key={item.step} className="relative min-w-0">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => {
                    setActiveIndex(idx);
                    setIsSuspended(true);
                  }}
                  className="group flex w-full cursor-pointer flex-row items-start gap-4 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus lg:flex-col lg:gap-3.5"
                >
                  <span
                    className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center border font-mono text-xs font-semibold transition-colors duration-200 ${
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground shadow-xs"
                        : isReached
                          ? "border-primary/60 bg-surface text-accent"
                          : "border-border bg-surface text-muted-foreground group-hover:border-primary/40 group-hover:text-foreground"
                    }`}
                  >
                    {item.step}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1 pt-0.5 lg:w-full lg:pt-0">
                    <h3
                      className={`text-sm font-semibold transition-colors duration-200 ${
                        isSelected
                          ? "text-foreground"
                          : "text-foreground/85 group-hover:text-foreground"
                      }`}
                    >
                      {item.title}
                    </h3>
                    <p
                      className={`type-supporting leading-relaxed transition-colors duration-200 ${
                        isSelected
                          ? "text-muted-foreground"
                          : "text-muted-foreground/85 group-hover:text-muted-foreground"
                      }`}
                    >
                      {item.detail}
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Active step preview readout — primary home for technical details */}
      <div
        ref={previewRef}
        className="border border-border bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                isAutoPlaying ? "landing-pulse-dot bg-success" : "bg-primary"
              }`}
            />
            <p className="type-technical-label truncate text-accent">
              Step {activeStep.step} — {activeStep.previewLabel}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isSuspended && !reducedMotion && (
              <button
                type="button"
                onClick={() => {
                  setIsSuspended(false);
                  setIsInteracting(false);
                }}
                aria-label="Resume workflow progression"
                className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 border border-border-strong bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <Play className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Resume</span>
              </button>
            )}
            <code className="type-code hidden border border-border bg-surface-inset px-2 py-0.5 text-muted-foreground sm:inline-block">
              {activeStep.output}
            </code>
            <span className="type-code shrink-0 text-muted-foreground">
              {activeIndex + 1} / {WORKFLOW_STEPS.length}
            </span>
          </div>
        </div>
        <div className="px-4 py-3.5 sm:px-5">
          <code className="type-code block overflow-x-auto whitespace-pre-wrap break-words text-foreground sm:whitespace-nowrap">
            {activeStep.previewSnippet}
          </code>
        </div>
      </div>
    </div>
  );
}
