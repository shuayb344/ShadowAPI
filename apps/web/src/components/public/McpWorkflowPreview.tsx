"use client";

import { useId, useRef, useState } from "react";

import { Badge } from "../ui/Badge";
import { ensureGsapRegistered, gsap, prefersReducedMotion, useGSAP } from "./gsap-setup";
import { handleTabListKeyDown } from "./tablist-keyboard";

interface McpWorkflowStep {
  id: string;
  label: string;
  toolName: string;
  scope: string;
  restTarget: string;
  description: string;
  requestJson: string;
  responseJson: string;
}

const MCP_WORKFLOWS: readonly McpWorkflowStep[] = [
  {
    id: "projects",
    label: "Discover Projects",
    toolName: "list_projects",
    scope: "projects:read",
    restTarget: "GET /api/projects",
    description:
      "AI clients authenticate via OAuth 2.1 + PKCE and list projects within granted read scopes.",
    requestJson: `{
  "tool": "list_projects",
  "arguments": { "limit": 25, "offset": 0 }
}`,
    responseJson: `{
  "projects": [
    { "id": "proj_01J9...", "name": "Checkout Sandbox" }
  ]
}`,
  },
  {
    id: "endpoints",
    label: "Create Endpoints",
    toolName: "create_endpoint",
    scope: "endpoints:write",
    restTarget: "POST /api/projects/:id/endpoints",
    description:
      "Provision a new mock endpoint and receive its public /mock/:publicId routing identifier.",
    requestJson: `{
  "tool": "create_endpoint",
  "arguments": {
    "projectId": "proj_01J9...",
    "name": "Payments API"
  }
}`,
    responseJson: `{
  "endpoint": {
    "id": "endp_01J9...",
    "publicId": "ep_9xK2mP4q",
    "isEnabled": true
  }
}`,
  },
  {
    id: "routes",
    label: "Update Routes",
    toolName: "create_route",
    scope: "routes:write",
    restTarget: "POST /api/projects/:id/endpoints/:id/routes",
    description:
      "Register or toggle HTTP methods and paths under an endpoint using scoped write access.",
    requestJson: `{
  "tool": "create_route",
  "arguments": {
    "projectId": "proj_01J9...",
    "endpointId": "endp_01J9...",
    "method": "POST",
    "path": "/charges"
  }
}`,
    responseJson: `{
  "route": {
    "id": "rte_01J9...",
    "method": "POST",
    "path": "/charges",
    "isEnabled": true
  }
}`,
  },
  {
    id: "scenarios",
    label: "Configure Scenarios",
    toolName: "create_scenario",
    scope: "scenarios:write",
    restTarget: "POST /api/.../routes/:id/scenarios",
    description:
      "Add conditional rules, custom status codes, headers, delays, or failure simulations.",
    requestJson: `{
  "tool": "create_scenario",
  "arguments": {
    "name": "declined-card",
    "priority": 10,
    "statusCode": 402,
    "conditions": [
      { "source": "body", "property": "card", "operator": "equals", "value": "declined" }
    ]
  }
}`,
    responseJson: `{
  "scenario": {
    "id": "scn_01J9...",
    "name": "declined-card",
    "statusCode": 402
  }
}`,
  },
  {
    id: "history",
    label: "Inspect History",
    toolName: "get_request_history",
    scope: "history:read",
    restTarget: "GET /api/.../endpoints/:id/history",
    description:
      "Inspect recorded mock requests, matched scenarios, status codes, and response latency.",
    requestJson: `{
  "tool": "get_request_history",
  "arguments": {
    "projectId": "proj_01J9...",
    "endpointId": "endp_01J9...",
    "limit": 10
  }
}`,
    responseJson: `{
  "records": [
    {
      "method": "POST",
      "path": "/charges",
      "statusCode": 402,
      "matched": true,
      "durationMs": 14
    }
  ]
}`,
  },
];

export function McpWorkflowPreview() {
  const baseId = useId();
  const [selectedId, setSelectedId] = useState<string>(MCP_WORKFLOWS[0].id);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inspectorBodyRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const active =
    MCP_WORKFLOWS.find((item) => item.id === selectedId) ?? MCP_WORKFLOWS[0];
  const panelId = `${baseId}-panel`;
  const activeTabId = `${baseId}-tab-${active.id}`;

  useGSAP(
    () => {
      if (prefersReducedMotion() || !inspectorBodyRef.current) {
        return;
      }
      ensureGsapRegistered();
      gsap.fromTo(
        inspectorBodyRef.current,
        { y: 6, opacity: 0.7 },
        {
          y: 0,
          opacity: 1,
          duration: 0.25,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    },
    { dependencies: [selectedId], scope: containerRef },
  );

  return (
    <div ref={containerRef} className="space-y-5">
      {/* Spacious 3-Node Architecture Flow: AI Client -> Remote MCP -> REST API */}
      <div className="border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <span className="type-technical-label">
            Delegated Architecture Flow
          </span>
          <span className="type-code text-muted-foreground">
            Zero direct DB access • 60s delegated JWTs
          </span>
        </div>

        <div className="mt-5 grid items-stretch gap-3 md:grid-cols-11">
          <div className="flex min-w-0 flex-col justify-between border border-border bg-surface-inset p-4 md:col-span-3">
            <div>
              <p className="type-technical-label">Step 1 • Authorize</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                AI Client
              </p>
            </div>
            <p className="type-code mt-3 text-muted-foreground">
              Remote Streamable HTTP + OAuth 2.1 (PKCE / CIMD)
            </p>
          </div>

          <div className="hidden items-center justify-center md:col-span-1 md:flex">
            <svg
              aria-hidden="true"
              viewBox="0 0 48 16"
              className="h-4 w-full text-primary"
              fill="none"
            >
              <line
                x1="2"
                y1="8"
                x2="42"
                y2="8"
                stroke="currentColor"
                strokeWidth="1.75"
                className="landing-flow-line"
              />
              <path
                d="M38 4l5 4-5 4"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div className="flex min-w-0 flex-col justify-between border border-primary/70 bg-surface-inset p-4 md:col-span-3">
            <div>
              <p className="type-technical-label text-accent">
                Step 2 • Exchange &amp; Invoke
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                ShadowAPI MCP Server
              </p>
            </div>
            <p className="type-code mt-3 text-accent">
              14 tools • RFC 8693 exchange ({active.toolName})
            </p>
          </div>

          <div className="hidden items-center justify-center md:col-span-1 md:flex">
            <svg
              aria-hidden="true"
              viewBox="0 0 48 16"
              className="h-4 w-full text-primary"
              fill="none"
            >
              <line
                x1="2"
                y1="8"
                x2="42"
                y2="8"
                stroke="currentColor"
                strokeWidth="1.75"
                className="landing-flow-line"
              />
              <path
                d="M38 4l5 4-5 4"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <div className="flex min-w-0 flex-col justify-between border border-border bg-surface-inset p-4 md:col-span-3">
            <div>
              <p className="type-technical-label">Step 3 • Execute</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                ShadowAPI REST API
              </p>
            </div>
            <p className="type-code mt-3 truncate text-foreground">
              {active.restTarget}
            </p>
          </div>
        </div>
      </div>

      {/* Interactive MCP Tool Inspector */}
      <div className="border border-border bg-surface">
        <div
          role="tablist"
          aria-label="MCP workflow examples"
          className="flex flex-nowrap overflow-x-auto border-b border-border bg-surface-elevated px-1 sm:px-0"
        >
          {MCP_WORKFLOWS.map((step, idx) => {
            const isSelected = step.id === active.id;
            return (
              <button
                key={step.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`${baseId}-tab-${step.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={panelId}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setSelectedId(step.id)}
                onKeyDown={(event) =>
                  handleTabListKeyDown({
                    event,
                    currentIndex: idx,
                    total: MCP_WORKFLOWS.length,
                    onSelect: (nextIdx) => setSelectedId(MCP_WORKFLOWS[nextIdx].id),
                    focusTab: (nextIdx) => tabRefs.current[nextIdx]?.focus(),
                  })
                }
                className={`min-h-11 shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-4 py-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus sm:min-h-[42px] ${
                  isSelected
                    ? "border-primary bg-surface text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-surface-hover/60 hover:text-foreground"
                }`}
              >
                {step.label}
              </button>
            );
          })}
        </div>

        <div
          ref={inspectorBodyRef}
          id={panelId}
          role="tabpanel"
          aria-labelledby={activeTabId}
          className="space-y-4 p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">{active.toolName}</Badge>
              <Badge variant="default">scope: {active.scope}</Badge>
            </div>
            <span className="type-technical-label">Sample tool call</span>
          </div>

          <p className="type-supporting">{active.description}</p>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="min-w-0 border border-border bg-surface-inset p-4">
              <p className="type-technical-label">MCP Tool Request</p>
              <pre className="type-code scrollbar-hidden mt-2 overflow-x-auto text-foreground">
                {active.requestJson}
              </pre>
            </div>

            <div className="min-w-0 border border-border bg-surface-inset p-4">
              <p className="type-technical-label">Tool Response</p>
              <pre className="type-code scrollbar-hidden mt-2 overflow-x-auto text-foreground">
                {active.responseJson}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
