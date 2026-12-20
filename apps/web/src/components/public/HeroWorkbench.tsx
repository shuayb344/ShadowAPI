"use client";

import { useEffect, useId, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

import { Badge } from "../ui/Badge";
import { ensureGsapRegistered, gsap, prefersReducedMotion, useGSAP } from "./gsap-setup";
import { handleTabListKeyDown } from "./tablist-keyboard";

interface HeroScenarioSample {
  id: string;
  label: string;
  method: string;
  path: string;
  requestHeader: string;
  routeMatch: string;
  scenarioName: string;
  matchRule: string;
  responseGen: string;
  statusCode: number;
  statusText: string;
  badgeVariant: "success" | "warning" | "error";
  latency: string;
  headers: string;
  body: string;
}

const PIPELINE_STAGES = [
  "Incoming HTTP",
  "Route Match",
  "Scenario Select",
  "Response Gen",
  "HTTP Response",
] as const;

const HERO_SAMPLES: readonly HeroScenarioSample[] = [
  {
    id: "default",
    label: "Default 200",
    method: "GET",
    path: "/mock/ep_9xK2mP4q/orders",
    requestHeader: "Accept: application/json",
    routeMatch: "Matched GET /orders on ep_9xK2mP4q",
    scenarioName: "success (default)",
    matchRule: "Fallback when no conditional rule matches",
    responseGen: "Apply 200 OK + Content-Type: application/json",
    statusCode: 200,
    statusText: "200 OK",
    badgeVariant: "success",
    latency: "12 ms",
    headers: "Content-Type: application/json",
    body: `{
  "ok": true,
  "message": "Mock endpoint is ready",
  "data": {
    "id": 1,
    "name": "Example resource"
  }
}`,
  },
  {
    id: "conditional",
    label: "Conditional Rule",
    method: "GET",
    path: "/mock/ep_9xK2mP4q/orders?status=open",
    requestHeader: "x-tier: pro",
    routeMatch: "Matched GET /orders on ep_9xK2mP4q",
    scenarioName: "pro-open-orders (priority 10)",
    matchRule: 'header.x-tier = "pro" AND query.status = "open"',
    responseGen: "Apply 200 OK + x-mock-tier: pro",
    statusCode: 200,
    statusText: "200 OK",
    badgeVariant: "success",
    latency: "18 ms",
    headers: "Content-Type: application/json\nx-mock-tier: pro",
    body: `{
  "orders": [
    { "id": "ord_419", "total": 14800, "currency": "USD" },
    { "id": "ord_420", "total": 6200, "currency": "USD" }
  ],
  "hasMore": false
}`,
  },
  {
    id: "http_error",
    label: "503 Error",
    method: "POST",
    path: "/mock/ep_9xK2mP4q/orders",
    requestHeader: "x-simulate: upstream-down",
    routeMatch: "Matched POST /orders on ep_9xK2mP4q",
    scenarioName: "upstream-outage (priority 5)",
    matchRule: 'header.x-simulate = "upstream-down"',
    responseGen: 'failureType: "http_error" -> 503 + Retry-After: 30',
    statusCode: 503,
    statusText: "503 Service Unavailable",
    badgeVariant: "error",
    latency: "15 ms",
    headers: "Content-Type: application/json\nRetry-After: 30",
    body: `{
  "error": "Service Unavailable",
  "message": "Simulated upstream dependency failure"
}`,
  },
  {
    id: "timeout",
    label: "504 Timeout",
    method: "GET",
    path: "/mock/ep_9xK2mP4q/orders",
    requestHeader: "x-simulate: slow-gateway",
    routeMatch: "Matched GET /orders on ep_9xK2mP4q",
    scenarioName: "gateway-timeout (priority 5)",
    matchRule: 'header.x-simulate = "slow-gateway"',
    responseGen: 'failureType: "timeout" -> hold connection -> 504',
    statusCode: 504,
    statusText: "504 Gateway Timeout",
    badgeVariant: "warning",
    latency: "5000 ms",
    headers: "Content-Type: application/json",
    body: `{
  "error": "Gateway Timeout",
  "message": "Simulated upstream timeout"
}`,
  },
];

export function HeroWorkbench() {
  const baseId = useId();
  const [selectedId, setSelectedId] = useState<string>(HERO_SAMPLES[0].id);
  const [activeStage, setActiveStage] = useState<number>(PIPELINE_STAGES.length - 1);
  const timerIdsRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const workbenchRef = useRef<HTMLDivElement | null>(null);
  const responsePanelRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const active =
    HERO_SAMPLES.find((sample) => sample.id === selectedId) ?? HERO_SAMPLES[0];
  const panelId = `${baseId}-panel`;
  const activeTabId = `${baseId}-tab-${active.id}`;

  const { contextSafe } = useGSAP(
    () => {
      ensureGsapRegistered();
    },
    { scope: workbenchRef },
  );

  const animateResponsePanel = contextSafe(() => {
    if (!responsePanelRef.current || prefersReducedMotion()) {
      return;
    }
    gsap.fromTo(
      responsePanelRef.current,
      { y: 8, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.28,
        ease: "power2.out",
        clearProps: "transform,opacity",
      },
    );
  });

  function clearTimers() {
    for (const id of timerIdsRef.current) {
      clearTimeout(id);
    }
    timerIdsRef.current = [];
  }

  function runPipelineTrace() {
    clearTimers();
    if (prefersReducedMotion()) {
      setActiveStage(PIPELINE_STAGES.length - 1);
      return;
    }

    setActiveStage(0);
    for (let step = 1; step < PIPELINE_STAGES.length; step++) {
      const id = setTimeout(() => {
        setActiveStage(step);
      }, step * 140);
      timerIdsRef.current.push(id);
    }
    animateResponsePanel();
  }

  useEffect(() => {
    runPipelineTrace();
    return () => clearTimers();
    // Run initial pipeline progression once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectSample(sampleId: string) {
    setSelectedId(sampleId);
    runPipelineTrace();
  }

  const statusDotClass =
    active.badgeVariant === "error"
      ? "bg-error"
      : active.badgeVariant === "warning"
        ? "bg-warning"
        : "bg-success";

  const pipelineScale = (activeStage + 1) / PIPELINE_STAGES.length;

  return (
    <div
      ref={workbenchRef}
      className="border border-border bg-surface shadow-overlay"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-elevated px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`landing-pulse-dot inline-block h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
          />
          <span className="type-code font-semibold text-accent">
            {active.method}
          </span>
          <code className="type-code truncate text-foreground">
            {active.path}
          </code>
        </div>
        <div className="flex items-center gap-3">
          <span className="type-technical-label">Simulated preview</span>
          <button
            type="button"
            onClick={runPipelineTrace}
            className="inline-flex min-h-9 sm:min-h-8 cursor-pointer items-center gap-1.5 border border-border bg-surface px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Replay flow</span>
          </button>
        </div>
      </div>

      {/* 5-stage request pipeline with compositor-friendly scaleX progression bar */}
      <div className="border-b border-border bg-background/60 px-4 py-2.5">
        <div className="mb-2 h-1 w-full overflow-hidden bg-surface-inset">
          <div
            style={{ transform: `scaleX(${pipelineScale})` }}
            className="h-full w-full origin-left bg-primary transition-transform duration-200 ease-out motion-reduce:transition-none"
          />
        </div>
        <ol
          aria-label="Mock request pipeline"
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-5"
        >
          {PIPELINE_STAGES.map((stage, index) => {
            const isReached = index <= activeStage;
            const isCurrent = index === activeStage;
            return (
              <li
                key={stage}
                className={`flex items-center gap-1.5 border px-2 py-1 text-[11px] font-medium transition-colors duration-200 ${
                  isCurrent
                    ? "border-primary bg-surface text-foreground"
                    : isReached
                      ? "border-border bg-surface-elevated text-foreground"
                      : "border-border bg-surface/50 text-muted-foreground opacity-60"
                }`}
              >
                <span
                  className={`type-code text-[10px] ${
                    isReached ? "text-accent" : "text-muted-foreground"
                  }`}
                >
                  {index + 1}
                </span>
                <span className="truncate">{stage}</span>
              </li>
            );
          })}
        </ol>
      </div>

      <div
        role="tablist"
        aria-label="Mock scenario examples"
        className="grid grid-cols-2 border-b border-border bg-surface-elevated sm:grid-cols-4"
      >
        {HERO_SAMPLES.map((sample, idx) => {
          const isSelected = sample.id === active.id;
          return (
            <button
              key={sample.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${baseId}-tab-${sample.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => handleSelectSample(sample.id)}
              onKeyDown={(event) =>
                handleTabListKeyDown({
                  event,
                  currentIndex: idx,
                  total: HERO_SAMPLES.length,
                  onSelect: (nextIdx) =>
                    handleSelectSample(HERO_SAMPLES[nextIdx].id),
                  focusTab: (nextIdx) => tabRefs.current[nextIdx]?.focus(),
                })
              }
              className={`min-h-10 cursor-pointer border-b-2 px-3 py-2 text-left text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${
                isSelected
                  ? "border-primary bg-surface text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-surface-hover/60 hover:text-foreground"
              }`}
            >
              {sample.label}
            </button>
          );
        })}
      </div>

      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        className="grid divide-y divide-border md:grid-cols-12 md:divide-x md:divide-y-0"
      >
        <div className="min-w-0 space-y-3.5 p-4 md:col-span-5">
          <div>
            <p className="type-technical-label">1. Incoming Request</p>
            <div className="mt-1.5 border border-border bg-surface-inset p-2.5">
              <p className="type-code break-all text-foreground">
                {active.method} {active.path}
              </p>
              <p className="type-code mt-1 break-all text-muted-foreground">
                {active.requestHeader}
              </p>
            </div>
          </div>

          <div>
            <p className="type-technical-label">2–3. Route &amp; Scenario</p>
            <div className="mt-1.5 space-y-1 border border-border bg-surface-inset p-2.5">
              <p className="type-code text-muted-foreground">
                {active.routeMatch}
              </p>
              <p className="text-xs font-semibold text-foreground">
                {active.scenarioName}
              </p>
              <p className="type-code break-words text-muted-foreground">
                {active.matchRule}
              </p>
            </div>
          </div>

          <div>
            <p className="type-technical-label">4. Response Generation</p>
            <div className="mt-1.5 border border-border bg-surface-inset p-2.5">
              <p className="type-code break-words text-foreground">
                {active.responseGen}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
            <span className="text-muted-foreground">Simulated latency</span>
            <span className="type-code text-foreground">{active.latency}</span>
          </div>
        </div>

        <div
          ref={responsePanelRef}
          className="min-w-0 space-y-3 p-4 md:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-technical-label">5. HTTP Response</p>
            <Badge variant={active.badgeVariant}>{active.statusText}</Badge>
          </div>

          <div className="border border-border bg-surface-inset p-2.5">
            <pre className="type-code overflow-x-auto text-muted-foreground">
              {active.headers}
            </pre>
          </div>

          <div className="border border-border bg-surface-inset p-3">
            <pre className="type-code shadowapi-scrollbar overflow-x-auto leading-relaxed text-foreground">
              {active.body}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
