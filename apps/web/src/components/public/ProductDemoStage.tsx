"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Send,
} from "lucide-react";

import { Badge } from "../ui/Badge";
import { ensureGsapRegistered, gsap, useGSAP } from "./gsap-setup";
import { handleTabListKeyDown } from "./tablist-keyboard";

interface DemoScene {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  badgeText: string;
  badgeVariant: "default" | "success" | "warning" | "error" | "info";
  durationMs: number;
}

const DEMO_SCENES: readonly DemoScene[] = [
  {
    id: "create-project",
    number: 1,
    title: "Create a project",
    subtitle: "Organize mock endpoints and monthly request quota in a workspace.",
    badgeText: "POST /api/projects -> 201",
    badgeVariant: "info",
    durationMs: 2000,
  },
  {
    id: "create-endpoint",
    number: 2,
    title: "Create an endpoint",
    subtitle: "Generate a unique public /mock/:publicId URL ready for traffic.",
    badgeText: "ep_9xK2mP4q • Enabled",
    badgeVariant: "success",
    durationMs: 2000,
  },
  {
    id: "configure-scenario",
    number: 3,
    title: "Configure a scenario",
    subtitle:
      "Pair a default 200 JSON response with priority-ordered conditional rules.",
    badgeText: "Default + Conditional",
    badgeVariant: "info",
    durationMs: 2500,
  },
  {
    id: "send-request",
    number: 4,
    title: "Send an HTTP request",
    subtitle:
      "Watch the incoming request resolve through ShadowAPI's mock engine.",
    badgeText: "4-stage resolution",
    badgeVariant: "success",
    durationMs: 2800,
  },
  {
    id: "simulate-failures",
    number: 5,
    title: "Simulate failures",
    subtitle:
      "Test 503 errors, 504 timeouts, artificial delays, and connection resets.",
    badgeText: "Resilience testing",
    badgeVariant: "warning",
    durationMs: 2800,
  },
  {
    id: "inspect-history",
    number: 6,
    title: "Inspect request history",
    subtitle:
      "Review method, path, HTTP status, matched scenario, and duration.",
    badgeText: "Recorded in history",
    badgeVariant: "default",
    durationMs: 2500,
  },
];

const PIPELINE_STEPS = [
  "Incoming Request",
  "Route Matching",
  "Scenario Selection",
  "Response Generation",
] as const;

const SCENE_5_FAILURES = [
  {
    label: "200 OK",
    detail: "Default success JSON response",
    variant: "success" as const,
    latency: "14 ms",
  },
  {
    label: "503 HTTP Error",
    detail: 'failureType: "http_error" + Retry-After: 30',
    variant: "error" as const,
    latency: "11 ms",
  },
  {
    label: "504 Timeout",
    detail: 'failureType: "timeout" after simulated hold',
    variant: "warning" as const,
    latency: "5,000 ms",
  },
  {
    label: "1,500 ms Delay",
    detail: "delayMs: 1500 before 200 OK headers/body",
    variant: "warning" as const,
    latency: "1,512 ms",
  },
  {
    label: "Connection Reset",
    detail: 'failureType: "connection_reset" (ECONNRESET)',
    variant: "error" as const,
    latency: "3 ms",
  },
] as const;

type PlaygroundStatusOption =
  | "200"
  | "201"
  | "400"
  | "503"
  | "504"
  | "connection_reset";

const PLAYGROUND_STATUS_OPTIONS: ReadonlyArray<{
  value: PlaygroundStatusOption;
  label: string;
}> = [
  { value: "200", label: "200 OK" },
  { value: "201", label: "201 Created" },
  { value: "400", label: "400 Bad Request" },
  { value: "503", label: "503 Service Unavailable" },
  { value: "504", label: "504 Gateway Timeout" },
  { value: "connection_reset", label: "Connection Reset (ECONNRESET)" },
];

const PLAYGROUND_DELAY_OPTIONS = [0, 350, 1500, 3000] as const;

interface SimulatedPlaygroundOutput {
  statusLabel: string;
  badgeVariant: "success" | "warning" | "error";
  headers: string;
  body: string;
  durationMs: number;
  scenarioLabel: string;
}

function buildSimulatedOutput(
  status: PlaygroundStatusOption,
  delayMs: number,
): SimulatedPlaygroundOutput {
  const baseOverhead = 12;
  switch (status) {
    case "200":
      return {
        statusLabel: "200 OK",
        badgeVariant: "success",
        headers: "Content-Type: application/json",
        durationMs: delayMs + baseOverhead,
        scenarioLabel:
          delayMs > 0
            ? `delayed-success (${delayMs}ms)`
            : "success (default)",
        body: JSON.stringify(
          {
            ok: true,
            message:
              delayMs > 0
                ? `Mock endpoint responded after ${delayMs}ms delay`
                : "Mock endpoint is ready",
            data: { id: 1, name: "Example resource" },
          },
          null,
          2,
        ),
      };
    case "201":
      return {
        statusLabel: "201 Created",
        badgeVariant: "success",
        headers: "Content-Type: application/json",
        durationMs: delayMs + baseOverhead,
        scenarioLabel: "created-order (priority 10)",
        body: JSON.stringify(
          {
            ok: true,
            orderId: "ord_9482",
            status: "created",
          },
          null,
          2,
        ),
      };
    case "400":
      return {
        statusLabel: "400 Bad Request",
        badgeVariant: "error",
        headers: "Content-Type: application/json",
        durationMs: delayMs + 9,
        scenarioLabel: "validation-error (priority 5)",
        body: JSON.stringify(
          {
            error: "Bad Request",
            message: "Simulated validation failure",
          },
          null,
          2,
        ),
      };
    case "503":
      return {
        statusLabel: "503 Service Unavailable",
        badgeVariant: "error",
        headers: "Content-Type: application/json\nRetry-After: 30",
        durationMs: delayMs + 11,
        scenarioLabel: 'upstream-outage (failureType: "http_error")',
        body: JSON.stringify(
          {
            error: "Service Unavailable",
            message: "Simulated upstream dependency failure",
          },
          null,
          2,
        ),
      };
    case "504":
      return {
        statusLabel: "504 Gateway Timeout",
        badgeVariant: "warning",
        headers: "Content-Type: application/json",
        durationMs: Math.max(delayMs, 5000),
        scenarioLabel: 'gateway-timeout (failureType: "timeout")',
        body: JSON.stringify(
          {
            error: "Gateway Timeout",
            message: "Simulated upstream timeout",
          },
          null,
          2,
        ),
      };
    case "connection_reset":
      return {
        statusLabel: "ECONNRESET (Socket Destroyed)",
        badgeVariant: "error",
        headers: "(No HTTP headers — TCP socket terminated)",
        durationMs: 3,
        scenarioLabel: 'socket-drop (failureType: "connection_reset")',
        body: "// Client network error:\n// TypeError: fetch failed (ECONNRESET)",
      };
  }
}

export function ProductDemoStage() {
  const baseId = useId();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [isTempPaused, setIsTempPaused] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(3);

  // Interactive playground state (independent from guided playback)
  const [statusOption, setStatusOption] =
    useState<PlaygroundStatusOption>("200");
  const [delayMs, setDelayMs] = useState<number>(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [playgroundOutput, setPlaygroundOutput] =
    useState<SimulatedPlaygroundOutput>(() => buildSimulatedOutput("200", 0));
  const [runCount, setRunCount] = useState(0);

  const playgroundTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pipelineTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const isMountedRef = useRef(true);
  const sceneContainerRef = useRef<HTMLDivElement | null>(null);
  const playgroundOutputRef = useRef<HTMLDivElement | null>(null);

  const isAutoPlaying =
    !userPaused &&
    !isTempPaused &&
    isInView &&
    !isTabHidden &&
    !prefersReducedMotion;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (playgroundTimerRef.current !== null) {
        clearTimeout(playgroundTimerRef.current);
      }
      for (const t of pipelineTimersRef.current) {
        clearTimeout(t);
      }
    };
  }, []);

  // Track prefers-reduced-motion changes
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  // Pause when browser tab becomes hidden, resume when visible again
  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    setIsTabHidden(document.visibilityState === "hidden");
    const handleVisibilityChange = () => {
      setIsTabHidden(document.visibilityState === "hidden");
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  // Start autoplay when entering viewport, pause when outside viewport
  useEffect(() => {
    const node = stageRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsInView(entry.isIntersecting);
        }
      },
      { threshold: 0.2 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const activeScene = DEMO_SCENES[sceneIndex] ?? DEMO_SCENES[0];

  // Continuous looping auto-advancement across all 6 scenes
  useEffect(() => {
    if (!isAutoPlaying) {
      return;
    }

    const timer = setTimeout(() => {
      setSceneIndex((prev) => (prev + 1) % DEMO_SCENES.length);
    }, activeScene.durationMs);

    return () => clearTimeout(timer);
  }, [isAutoPlaying, sceneIndex, activeScene.durationMs]);

  // Animate Scene 4 pipeline steps when entering Scene 4
  useEffect(() => {
    for (const t of pipelineTimersRef.current) {
      clearTimeout(t);
    }
    pipelineTimersRef.current = [];

    if (sceneIndex !== 3 || prefersReducedMotion) {
      setPipelineStep(3);
      return;
    }

    setPipelineStep(0);
    for (let step = 1; step < PIPELINE_STEPS.length; step++) {
      const id = setTimeout(() => {
        if (isMountedRef.current) {
          setPipelineStep(step);
        }
      }, step * 550);
      pipelineTimersRef.current.push(id);
    }
  }, [sceneIndex, prefersReducedMotion]);

  const progressScale = (sceneIndex + 1) / DEMO_SCENES.length;

  useGSAP(
    () => {
      if (prefersReducedMotion || !sceneContainerRef.current) {
        return;
      }
      ensureGsapRegistered();
      gsap.fromTo(
        sceneContainerRef.current,
        { y: 10, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.34,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    },
    { dependencies: [sceneIndex, prefersReducedMotion], scope: stageRef },
  );

  useGSAP(
    () => {
      if (prefersReducedMotion || runCount === 0 || !playgroundOutputRef.current) {
        return;
      }
      ensureGsapRegistered();
      gsap.fromTo(
        playgroundOutputRef.current,
        { y: 6, opacity: 0.65 },
        {
          y: 0,
          opacity: 1,
          duration: 0.26,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    },
    { dependencies: [runCount, prefersReducedMotion], scope: stageRef },
  );

  function handleTogglePause() {
    setUserPaused((prev) => !prev);
  }

  function handlePrevStep() {
    setUserPaused(true);
    setSceneIndex((prev) =>
      prev === 0 ? DEMO_SCENES.length - 1 : prev - 1,
    );
  }

  function handleNextStep() {
    setUserPaused(true);
    setSceneIndex((prev) => (prev + 1) % DEMO_SCENES.length);
  }

  function handleSelectScene(index: number) {
    setUserPaused(true);
    setSceneIndex(index);
  }

  function handleTriggerSimulation() {
    setUserPaused(true);
    if (playgroundTimerRef.current !== null) {
      clearTimeout(playgroundTimerRef.current);
      playgroundTimerRef.current = null;
    }

    if (prefersReducedMotion || delayMs === 0) {
      setIsSimulating(false);
      setPlaygroundOutput(buildSimulatedOutput(statusOption, delayMs));
      setRunCount((c) => c + 1);
      return;
    }

    const visualDelay = Math.min(delayMs, 600);
    setIsSimulating(true);
    playgroundTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) {
        return;
      }
      setIsSimulating(false);
      setPlaygroundOutput(buildSimulatedOutput(statusOption, delayMs));
      setRunCount((c) => c + 1);
      playgroundTimerRef.current = null;
    }, visualDelay);
  }

  // Resets only the playground, preserving selected walkthrough scene
  function handleResetPlayground() {
    setUserPaused(true);
    if (playgroundTimerRef.current !== null) {
      clearTimeout(playgroundTimerRef.current);
      playgroundTimerRef.current = null;
    }
    setStatusOption("200");
    setDelayMs(0);
    setIsSimulating(false);
    setPlaygroundOutput(buildSimulatedOutput("200", 0));
    setRunCount(0);
  }

  return (
    <div
      ref={stageRef}
      onMouseEnter={() => setIsTempPaused(true)}
      onMouseLeave={() => setIsTempPaused(false)}
      onFocusCapture={() => setIsTempPaused(true)}
      onBlurCapture={(event) => {
        if (
          stageRef.current &&
          !stageRef.current.contains(event.relatedTarget as Node | null)
        ) {
          setIsTempPaused(false);
        }
      }}
      className="border border-border bg-surface"
    >
      {/* Top Studio Header & Streamlined Controls */}
      <div className="border-b border-border bg-surface-elevated p-4 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
              <span
                aria-hidden="true"
                className={`inline-block h-2 w-2 rounded-full ${
                  isAutoPlaying ? "landing-pulse-dot bg-success" : "bg-primary"
                }`}
              />
              ShadowAPI Interactive Walkthrough
            </span>
            <Badge variant="outline">Frontend simulation</Badge>
            <span className="type-code text-muted-foreground">
              Scene {activeScene.number} of {DEMO_SCENES.length}:{" "}
              {activeScene.title}
            </span>
          </div>

          <div
            role="group"
            aria-label="Walkthrough navigation controls"
            className="flex flex-wrap items-center gap-1.5"
          >
            {!prefersReducedMotion && (
              <button
                type="button"
                aria-pressed={userPaused}
                aria-label={
                  userPaused ? "Resume walkthrough" : "Pause walkthrough"
                }
                onClick={handleTogglePause}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 border border-border-strong bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                {userPaused ? (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    <span>Pause</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handlePrevStep}
              aria-label="Previous step"
              className="inline-flex h-8 cursor-pointer items-center gap-1 border border-border-strong bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Previous</span>
            </button>

            <button
              type="button"
              onClick={handleNextStep}
              aria-label="Next step"
              className="inline-flex h-8 cursor-pointer items-center gap-1 border border-border-strong bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Progress timeline & scene selector */}
        <div className="mt-4 space-y-2">
          <div
            role="progressbar"
            aria-label="Walkthrough progress"
            aria-valuemin={1}
            aria-valuemax={DEMO_SCENES.length}
            aria-valuenow={activeScene.number}
            className="h-1.5 w-full overflow-hidden bg-surface-inset"
          >
            <div
              style={{ transform: `scaleX(${progressScale})` }}
              className="h-full w-full origin-left bg-primary transition-transform duration-300 ease-out motion-reduce:transition-none"
            />
          </div>

          <div
            role="tablist"
            aria-label="Demonstration scenes"
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {DEMO_SCENES.map((scene, idx) => {
              const isSelected = idx === sceneIndex;
              return (
                <button
                  key={scene.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`${baseId}-tab-${scene.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`${baseId}-panel`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => handleSelectScene(idx)}
                  onKeyDown={(event) =>
                    handleTabListKeyDown({
                      event,
                      currentIndex: idx,
                      total: DEMO_SCENES.length,
                      onSelect: handleSelectScene,
                      focusTab: (nextIdx) => tabRefs.current[nextIdx]?.focus(),
                    })
                  }
                  className={`min-h-[38px] cursor-pointer border px-2.5 py-1.5 text-left text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                    isSelected
                      ? "border-primary bg-surface font-semibold text-foreground shadow-xs"
                      : "border-border bg-surface/60 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  <span className="type-code mr-1.5 text-accent">
                    {scene.number}.
                  </span>
                  <span>{scene.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Split Stage: Guided Scene (7 cols) + Interactive Playground (5 cols) */}
      <div className="grid divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left: Guided Scene Canvas */}
        <div
          id={`${baseId}-panel`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeScene.id}`}
          className="min-w-0 space-y-5 p-5 sm:p-6 lg:col-span-7"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div className="min-w-0">
              <p className="type-technical-label">
                Scene {activeScene.number} of {DEMO_SCENES.length}
              </p>
              <h3 className="type-section-title mt-1 text-foreground">
                {activeScene.title}
              </h3>
              <p className="type-supporting mt-1">{activeScene.subtitle}</p>
            </div>
            <Badge variant={activeScene.badgeVariant}>
              {activeScene.badgeText}
            </Badge>
          </div>

          {/* Stable-height scene container prevents layout shift on transitions */}
          <div ref={sceneContainerRef} className="min-h-[245px]">
            {activeScene.id === "create-project" && (
              <div className="space-y-4">
                <div className="border border-border bg-surface-inset p-4">
                  <p className="type-technical-label">New Project</p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <div>
                      <span className="text-xs text-muted-foreground">Name</span>
                      <p className="type-code mt-1 border border-border bg-surface px-2.5 py-1.5 text-foreground">
                        Payments Sandbox
                        <span aria-hidden="true" className="demo-cursor ml-1" />
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">
                        Project ID
                      </span>
                      <p className="type-code mt-1 border border-border bg-surface px-2.5 py-1.5 text-muted-foreground">
                        proj_payments_sandbox
                      </p>
                    </div>
                  </div>
                </div>
                <div className="demo-row-enter demo-row-delay-1 grid grid-cols-3 gap-3 border border-border bg-background p-4 text-xs">
                  <div>
                    <span className="type-technical-label">Endpoints</span>
                    <p className="mt-1 font-semibold text-foreground">0 / 10</p>
                  </div>
                  <div>
                    <span className="type-technical-label">Monthly Usage</span>
                    <p className="mt-1 font-semibold text-foreground">
                      0 / 10,000
                    </p>
                  </div>
                  <div>
                    <span className="type-technical-label">Status</span>
                    <p className="mt-1 font-semibold text-success">Ready</p>
                  </div>
                </div>
              </div>
            )}

            {activeScene.id === "create-endpoint" && (
              <div className="space-y-4">
                <div className="border border-border bg-surface-inset p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      Checkout API
                    </span>
                    <Badge variant="success">Enabled</Badge>
                  </div>
                  <div className="mt-4 space-y-2">
                    <p className="type-technical-label">Mock Base URL</p>
                    <code className="type-code demo-row-enter demo-row-delay-1 block break-all border border-border bg-surface px-3 py-2 text-foreground">
                      https://api.shadowapi.com/mock/ep_9xK2mP4q
                    </code>
                    <p className="type-supporting">
                      Route paths are appended to this base URL. Optional
                      endpoint API keys and CORS rules protect callers.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {activeScene.id === "configure-scenario" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border border-border bg-surface-inset px-4 py-2.5">
                  <span className="type-code font-semibold text-foreground">
                    POST /orders
                  </span>
                  <span className="type-technical-label">
                    2 configured scenarios
                  </span>
                </div>
                <div className="divide-y divide-border border border-border bg-surface-inset">
                  <div className="demo-row-enter flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          pro-tier-order
                        </span>
                        <Badge variant="info">Priority 10</Badge>
                      </div>
                      <p className="type-code mt-1 text-muted-foreground">
                        header.x-tier equals &quot;pro&quot;
                      </p>
                    </div>
                    <Badge variant="success">201 Created</Badge>
                  </div>
                  <div className="demo-row-enter demo-row-delay-1 flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          success
                        </span>
                        <Badge variant="default">Default</Badge>
                      </div>
                      <p className="type-code mt-1 text-muted-foreground">
                        Content-Type: application/json
                      </p>
                    </div>
                    <Badge variant="success">200 OK</Badge>
                  </div>
                </div>
              </div>
            )}

            {activeScene.id === "send-request" && (
              <div className="space-y-4">
                <ol
                  aria-label="Scene 4 request pipeline"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  {PIPELINE_STEPS.map((label, idx) => {
                    const isActive = idx <= pipelineStep;
                    const isCurrent = idx === pipelineStep;
                    return (
                      <li
                        key={label}
                        className={`border p-3 transition-colors duration-200 ${
                          isCurrent
                            ? "border-primary bg-surface-elevated"
                            : isActive
                              ? "border-border bg-surface-inset"
                              : "border-border bg-background opacity-55"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="type-code text-accent">
                            Step {idx + 1}
                          </span>
                          {isCurrent && (
                            <span
                              aria-hidden="true"
                              className="landing-pulse-dot inline-block h-1.5 w-1.5 rounded-full bg-primary"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 text-xs font-semibold text-foreground">
                          {label}
                        </p>
                      </li>
                    );
                  })}
                </ol>

                <div className="flex items-center gap-2 border border-border bg-surface-inset px-3.5 py-2.5">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 36 12"
                    className="h-3 w-7 shrink-0 text-primary"
                    fill="none"
                  >
                    <line
                      x1="1"
                      y1="6"
                      x2="31"
                      y2="6"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      className="landing-flow-line"
                    />
                    <path
                      d="M28 2l4 4-4 4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="type-code truncate text-foreground">
                    {pipelineStep >= 3
                      ? "Response returning -> 201 Created (14 ms)"
                      : `Executing: ${PIPELINE_STEPS[pipelineStep]}...`}
                  </span>
                </div>

                <div className="border border-border bg-surface-inset p-3.5">
                  <p className="type-technical-label">Resolved Output</p>
                  <pre className="type-code mt-1.5 overflow-x-auto text-foreground">
{`POST /mock/ep_9xK2mP4q/orders  ->  201 Created (14 ms)
Matched: pro-tier-order (header.x-tier = "pro")`}
                  </pre>
                </div>
              </div>
            )}

            {activeScene.id === "simulate-failures" && (
              <div className="divide-y divide-border border border-border bg-surface-inset">
                {SCENE_5_FAILURES.map((row, idx) => (
                  <div
                    key={row.label}
                    className={`demo-row-enter ${
                      idx === 1
                        ? "demo-row-delay-1"
                        : idx >= 2
                          ? "demo-row-delay-2"
                          : ""
                    } flex flex-wrap items-center justify-between gap-2 px-4 py-2.5`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant={row.variant}>{row.label}</Badge>
                      </div>
                      <p className="type-code mt-1 break-words text-muted-foreground">
                        {row.detail}
                      </p>
                    </div>
                    <span className="type-code text-foreground">
                      {row.latency}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {activeScene.id === "inspect-history" && (
              <div className="overflow-x-auto border border-border bg-surface-inset">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-surface-elevated">
                      <th className="type-technical-label px-3 py-2">Method</th>
                      <th className="type-technical-label px-3 py-2">Path</th>
                      <th className="type-technical-label px-3 py-2">Status</th>
                      <th className="type-technical-label px-3 py-2">
                        Scenario
                      </th>
                      <th className="type-technical-label px-3 py-2 text-right">
                        Duration
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <tr className="demo-row-enter bg-surface-elevated/60">
                      <td className="type-code px-3 py-2 font-semibold text-accent">
                        POST
                      </td>
                      <td className="type-code px-3 py-2 text-foreground">
                        /orders
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="success">201</Badge>
                          <Badge variant="info">Latest</Badge>
                        </div>
                      </td>
                      <td className="type-code px-3 py-2 text-foreground">
                        pro-tier-order
                      </td>
                      <td className="type-code px-3 py-2 text-right text-foreground">
                        14 ms
                      </td>
                    </tr>
                    <tr className="demo-row-enter demo-row-delay-1">
                      <td className="type-code px-3 py-2 font-semibold text-accent">
                        POST
                      </td>
                      <td className="type-code px-3 py-2 text-foreground">
                        /orders
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="error">503</Badge>
                      </td>
                      <td className="type-code px-3 py-2 text-muted-foreground">
                        upstream-outage
                      </td>
                      <td className="type-code px-3 py-2 text-right text-foreground">
                        11 ms
                      </td>
                    </tr>
                    <tr className="demo-row-enter demo-row-delay-2">
                      <td className="type-code px-3 py-2 font-semibold text-accent">
                        GET
                      </td>
                      <td className="type-code px-3 py-2 text-foreground">
                        /orders
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="warning">200</Badge>
                      </td>
                      <td className="type-code px-3 py-2 text-muted-foreground">
                        success
                      </td>
                      <td className="type-code px-3 py-2 text-right text-foreground">
                        1,512 ms
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Independent Interactive Playground */}
        <div className="min-w-0 space-y-4 bg-background/50 p-5 sm:p-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
              <p className="type-technical-label">Interactive Playground</p>
              <p className="mt-0.5 text-sm font-semibold text-foreground">
                Experiment without signing up
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetPlayground}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 border border-border bg-surface px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-foreground">
                Simulated Status
              </span>
              <select
                aria-label="Simulated HTTP status"
                value={statusOption}
                onChange={(e) => {
                  setUserPaused(true);
                  setStatusOption(e.target.value as PlaygroundStatusOption);
                }}
                className="h-9 w-full border border-border bg-surface px-2.5 text-xs text-foreground transition-colors duration-150 motion-reduce:transition-none hover:border-border-strong focus:border-primary"
              >
                {PLAYGROUND_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5 text-xs">
              <span className="font-medium text-foreground">
                Artificial Delay
              </span>
              <select
                aria-label="Simulated artificial delay"
                value={String(delayMs)}
                onChange={(e) => {
                  setUserPaused(true);
                  setDelayMs(Number(e.target.value));
                }}
                className="h-9 w-full border border-border bg-surface px-2.5 text-xs text-foreground transition-colors duration-150 motion-reduce:transition-none hover:border-border-strong focus:border-primary"
              >
                {PLAYGROUND_DELAY_OPTIONS.map((ms) => (
                  <option key={ms} value={String(ms)}>
                    {ms === 0 ? "0 ms (instant)" : `${ms} ms`}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={handleTriggerSimulation}
            disabled={isSimulating}
            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 clip-angular-sm"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isSimulating
                ? "Simulating request..."
                : "Send Simulated Request"}
            </span>
          </button>

          <div
            ref={playgroundOutputRef}
            aria-live="polite"
            className="space-y-2 border border-border bg-surface p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={playgroundOutput.badgeVariant}>
                {playgroundOutput.statusLabel}
              </Badge>
              <span className="type-code text-muted-foreground">
                {playgroundOutput.durationMs} ms
                {runCount > 0 ? ` • run #${runCount}` : ""}
              </span>
            </div>

            <p className="type-code text-muted-foreground">
              Scenario: {playgroundOutput.scenarioLabel}
            </p>

            <div className="border border-border bg-surface-inset p-2.5">
              <pre className="type-code overflow-x-auto text-muted-foreground">
                {playgroundOutput.headers}
              </pre>
            </div>

            <div className="border border-border bg-surface-inset p-3">
              <pre className="type-code shadowapi-scrollbar overflow-x-auto leading-relaxed text-foreground">
                {playgroundOutput.body}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
