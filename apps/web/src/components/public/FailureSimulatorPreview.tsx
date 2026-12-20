"use client";

import { useId, useRef, useState } from "react";
import { AlertTriangle, Clock, ShieldAlert, Unplug } from "lucide-react";

import { Badge } from "../ui/Badge";
import { ensureGsapRegistered, gsap, prefersReducedMotion, useGSAP } from "./gsap-setup";
import { handleTabListKeyDown } from "./tablist-keyboard";

interface FailureModeSample {
  id: string;
  label: string;
  badge: string;
  badgeVariant: "warning" | "error";
  timelineScale: number;
  timelineLabel: string;
  timelineTone: "warning" | "error";
  lifecycleStage: string;
  socketState: "delivered" | "error-return" | "held-timeout" | "severed";
  configSummary: string;
  testsTarget: string;
  outcomeTitle: string;
  outcomeDetail: string;
  curlCommand: string;
  payload: string;
}

const FAILURE_MODES: readonly FailureModeSample[] = [
  {
    id: "delay",
    label: "Slow Responses",
    badge: "delayMs: 1500",
    badgeVariant: "warning",
    timelineScale: 0.68,
    timelineLabel: "0 ms ──── 1,500 ms hold ────▶ 200 OK",
    timelineTone: "warning",
    lifecycleStage: "Edge Router holds response stream for 1,500 ms before flush",
    socketState: "delivered",
    configSummary: "statusCode: 200, delayMs: 1500, failureType: null",
    testsTarget: "Loading states, skeleton screens, and duplicate-submit guards.",
    outcomeTitle: "HTTP 200 OK after 1,500 ms",
    outcomeDetail:
      "Delays headers and body before responding; aborts cleanly if the client cancels early.",
    curlCommand: "curl -i https://api.shadowapi.com/mock/ep_9xK2mP4q/orders",
    payload: `{
  "ok": true,
  "message": "Delivered after 1500ms artificial delay"
}`,
  },
  {
    id: "http_error",
    label: "HTTP Errors",
    badge: 'failureType: "http_error"',
    badgeVariant: "error",
    timelineScale: 0.24,
    timelineLabel: "0 ms ─▶ 503 Service Unavailable",
    timelineTone: "error",
    lifecycleStage: "Fault Injector short-circuits handler and emits 503 + Retry-After",
    socketState: "error-return",
    configSummary: 'statusCode: 503, delayMs: 0, failureType: "http_error"',
    testsTarget: "Retry backoff, fallback banners, and non-2xx error parsing.",
    outcomeTitle: "HTTP 503 Service Unavailable",
    outcomeDetail:
      "Returns any configured 4xx/5xx status code with custom headers and JSON error payload.",
    curlCommand:
      'curl -i -H "x-simulate: upstream-down" https://api.shadowapi.com/mock/ep_9xK2mP4q/orders',
    payload: `{
  "error": "Service Unavailable",
  "retryable": true
}`,
  },
  {
    id: "timeout",
    label: "Timeouts",
    badge: 'failureType: "timeout"',
    badgeVariant: "warning",
    timelineScale: 1,
    timelineLabel: "0 ms ────── 5,000 ms timeout window ──────▶ 504",
    timelineTone: "warning",
    lifecycleStage: "Request held open across timeout window before emitting 504",
    socketState: "held-timeout",
    configSummary: 'statusCode: 504, failureType: "timeout"',
    testsTarget: "AbortController timeouts, request cancellation, and hung-API recovery.",
    outcomeTitle: "HTTP 504 Gateway Timeout",
    outcomeDetail:
      "Holds the connection for the simulated timeout window before returning 504 Gateway Timeout.",
    curlCommand:
      'curl -i --max-time 6 https://api.shadowapi.com/mock/ep_9xK2mP4q/checkout',
    payload: `{
  "error": "Gateway Timeout",
  "message": "Upstream did not respond in time"
}`,
  },
  {
    id: "connection_reset",
    label: "Connection Resets",
    badge: 'failureType: "connection_reset"',
    badgeVariant: "error",
    timelineScale: 0.16,
    timelineLabel: "0 ms ─✕ TCP socket destroyed",
    timelineTone: "error",
    lifecycleStage: "TCP socket destroyed mid-flight with zero HTTP status bytes sent",
    socketState: "severed",
    configSummary: 'failureType: "connection_reset"',
    testsTarget: "Network-layer error boundaries when sockets drop mid-flight.",
    outcomeTitle: "Socket destroyed (ECONNRESET)",
    outcomeDetail:
      "Terminates the underlying TCP socket immediately without sending an HTTP response.",
    curlCommand:
      "curl -i https://api.shadowapi.com/mock/ep_9xK2mP4q/payments",
    payload: `curl: (56) Recv failure: Connection reset by peer
// Client receives network error:
// TypeError: fetch failed / ECONNRESET (no HTTP status)`,
  },
];

function ModeIcon({ id }: { id: string }) {
  switch (id) {
    case "delay":
      return <Clock className="h-4 w-4 shrink-0 text-warning dark:text-amber-400" aria-hidden="true" />;
    case "http_error":
      return <ShieldAlert className="h-4 w-4 shrink-0 text-error dark:text-red-400" aria-hidden="true" />;
    case "timeout":
      return <AlertTriangle className="h-4 w-4 shrink-0 text-warning dark:text-amber-400" aria-hidden="true" />;
    default:
      return <Unplug className="h-4 w-4 shrink-0 text-error dark:text-red-400" aria-hidden="true" />;
  }
}

export function FailureSimulatorPreview() {
  const baseId = useId();
  const [selectedId, setSelectedId] = useState<string>(FAILURE_MODES[0].id);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const active =
    FAILURE_MODES.find((mode) => mode.id === selectedId) ?? FAILURE_MODES[0];
  const panelId = `${baseId}-panel`;
  const activeTabId = `${baseId}-tab-${active.id}`;

  const isErrorTone = active.timelineTone === "error";

  useGSAP(
    () => {
      if (prefersReducedMotion()) {
        return;
      }
      ensureGsapRegistered();

      const nodes = gsap.utils.toArray<HTMLElement>(
        "[data-lifecycle-node]",
        containerRef.current,
      );
      const tl = gsap.timeline();
      if (nodes.length > 0) {
        tl.fromTo(
          nodes,
          { y: 6, opacity: 0.65 },
          {
            y: 0,
            opacity: 1,
            duration: 0.26,
            stagger: 0.08,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
        );
      }
      if (terminalRef.current) {
        tl.fromTo(
          terminalRef.current,
          { y: 8, opacity: 0.6 },
          {
            y: 0,
            opacity: 1,
            duration: 0.28,
            ease: "power2.out",
            clearProps: "transform,opacity",
          },
          "<0.08",
        );
      }
    },
    { dependencies: [selectedId], scope: containerRef },
  );

  return (
    <div
      ref={containerRef}
      className="border border-border bg-surface text-foreground dark:border-[#332B26] dark:bg-[#1D1815] dark:text-[#F5F1EC]"
    >
      {/* Mode selector tabs */}
      <div
        role="tablist"
        aria-label="Failure simulation modes"
        className="grid grid-cols-2 border-b border-border sm:grid-cols-4 dark:border-[#332B26]"
      >
        {FAILURE_MODES.map((mode, idx) => {
          const isSelected = mode.id === active.id;
          return (
            <button
              key={mode.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${baseId}-tab-${mode.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setSelectedId(mode.id)}
              onKeyDown={(event) =>
                handleTabListKeyDown({
                  event,
                  currentIndex: idx,
                  total: FAILURE_MODES.length,
                  onSelect: (nextIdx) => setSelectedId(FAILURE_MODES[nextIdx].id),
                  focusTab: (nextIdx) => tabRefs.current[nextIdx]?.focus(),
                })
              }
              className={`min-h-[48px] cursor-pointer border-b-2 px-4 py-3 text-left text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${
                isSelected
                  ? "border-primary bg-surface-elevated text-foreground dark:bg-[#26201C] dark:text-[#FAF7F3]"
                  : "border-transparent bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground dark:bg-[#1D1815] dark:text-[#B5ACA3] dark:hover:bg-[#221C18] dark:hover:text-[#F5F1EC]"
              }`}
            >
              <span className="flex items-center gap-2">
                <ModeIcon id={mode.id} />
                <span>{mode.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={activeTabId}>
      {/* Animated Request Lifecycle Strip */}
      <div className="border-b border-border bg-surface-inset px-5 py-4 sm:px-6 dark:border-[#332B26] dark:bg-[#151210]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground dark:text-[#B5ACA3]">
            Simulated Request Lifecycle
          </span>
          <span className="font-mono text-xs text-foreground dark:text-[#EBE5DE]">
            {active.timelineLabel}
          </span>
        </div>

        <div className="mt-3 grid items-center gap-2 sm:grid-cols-7">
          <div
            data-lifecycle-node=""
            className="border border-border bg-surface px-3 py-2 sm:col-span-2 dark:border-[#332B26] dark:bg-[#1F1A17]"
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground dark:text-[#B5ACA3]">
              1. Client Caller
            </p>
            <p className="mt-0.5 text-xs font-medium text-foreground dark:text-[#F5F1EC]">
              HTTP Request Sent
            </p>
          </div>

          <div className="hidden items-center justify-center sm:col-span-1 sm:flex">
            <svg
              aria-hidden="true"
              viewBox="0 0 64 16"
              className="h-4 w-full text-primary"
              fill="none"
            >
              <line
                x1="2"
                y1="8"
                x2="56"
                y2="8"
                stroke="currentColor"
                strokeWidth="1.75"
                className="landing-flow-line"
              />
              <path
                d="M52 4l5 4-5 4"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div
            data-lifecycle-node=""
            className={`border px-3 py-2 sm:col-span-2 ${
              isErrorTone
                ? "border-error-border bg-error-bg dark:border-red-500/40 dark:bg-red-950/25"
                : "border-warning-border bg-warning-bg dark:border-amber-500/40 dark:bg-amber-950/25"
            }`}
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground dark:text-[#B5ACA3]">
              2. Mock Fault Engine
            </p>
            <p className="mt-0.5 font-mono text-xs font-semibold text-foreground dark:text-[#FAF7F3]">
              {active.badge}
            </p>
          </div>

          <div className="hidden items-center justify-center sm:col-span-1 sm:flex">
            {active.socketState === "severed" ? (
              <div className="flex w-full items-center justify-center gap-1 text-error dark:text-red-400">
                <span className="h-px flex-1 border-t border-dashed border-error/60 dark:border-red-400/60" />
                <span className="font-mono text-xs font-bold">✕</span>
                <span className="h-px flex-1 border-t border-dashed border-error/30 dark:border-red-400/30" />
              </div>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 64 16"
                className={`h-4 w-full ${isErrorTone ? "text-error dark:text-red-400" : "text-warning dark:text-amber-400"}`}
                fill="none"
              >
                <line
                  x1="2"
                  y1="8"
                  x2="56"
                  y2="8"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="landing-flow-line"
                />
                <path
                  d="M52 4l5 4-5 4"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>

          <div
            data-lifecycle-node=""
            className={`border px-3 py-2 sm:col-span-1 ${
              active.socketState === "severed"
                ? "border-dashed border-error-border bg-error-bg dark:border-red-500/60 dark:bg-red-950/20"
                : "border-border bg-surface dark:border-[#332B26] dark:bg-[#1F1A17]"
            }`}
          >
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground dark:text-[#B5ACA3]">
              3. Result
            </p>
            <p
              className={`mt-0.5 font-mono text-xs font-semibold ${
                isErrorTone
                  ? "text-error dark:text-red-400"
                  : "text-warning dark:text-amber-300"
              }`}
            >
              {active.socketState === "severed"
                ? "ECONNRESET"
                : active.id === "delay"
                  ? "200 OK"
                  : active.id === "http_error"
                    ? "503"
                    : "504"}
            </p>
          </div>
        </div>

        {/* Timeline progress bar (compositor-friendly scaleX) */}
        <div className="mt-3 space-y-1.5">
          <div className="h-2 w-full overflow-hidden border border-border bg-surface dark:border-[#332B26] dark:bg-[#100D0B]">
            <div
              style={{ transform: `scaleX(${active.timelineScale})` }}
              className={`h-full w-full origin-left transition-transform duration-300 ease-out motion-reduce:transition-none ${
                isErrorTone ? "bg-red-500" : "bg-amber-400"
              }`}
            />
          </div>
          <p className="text-xs text-muted-foreground dark:text-[#B5ACA3]">
            {active.lifecycleStage}
          </p>
        </div>
      </div>

      {/* Details & Terminal Output */}
      <div className="grid gap-6 p-5 lg:grid-cols-12 lg:p-7">
        <div className="min-w-0 space-y-4 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={active.badgeVariant}>{active.badge}</Badge>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground dark:text-[#B5ACA3]">
              Frontend simulation
            </span>
          </div>

          <div>
            <h3 className="font-display text-xl font-semibold tracking-tight text-foreground dark:text-[#FAF7F3]">
              {active.outcomeTitle}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground dark:text-[#D7CFC7]">
              {active.outcomeDetail}
            </p>
          </div>

          <div className="border-t border-border pt-4 dark:border-[#332B26]">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground dark:text-[#B5ACA3]">
              What your app tests
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-foreground dark:text-[#EBE5DE]">
              {active.testsTarget}
            </p>
          </div>

          <div className="border border-border bg-surface-inset p-3 dark:border-[#332B26] dark:bg-[#151210]">
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground dark:text-[#B5ACA3]">
              Scenario Configuration
            </p>
            <p className="mt-1 font-mono text-xs text-foreground dark:text-[#EBE5DE]">
              {active.configSummary}
            </p>
          </div>
        </div>

        <div ref={terminalRef} className="min-w-0 space-y-3 lg:col-span-7">
          <div className="border border-border bg-surface-inset p-4 dark:border-[#332B26] dark:bg-[#100D0B]">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5 dark:border-[#332B26]">
              <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground dark:text-[#B5ACA3]">
                Simulated Terminal Session
              </span>
              <span className="font-mono text-[11px] text-muted-foreground dark:text-[#B5ACA3]">
                Frontend simulation
              </span>
            </div>
            <p className="mt-3 overflow-x-auto font-mono text-xs text-warning dark:text-amber-200">
              $ {active.curlCommand}
            </p>
            <pre className="mt-3 overflow-x-auto border-t border-border pt-3 font-mono text-xs leading-relaxed text-foreground dark:border-[#26201C] dark:text-[#EBE5DE]">
              {active.payload}
            </pre>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
