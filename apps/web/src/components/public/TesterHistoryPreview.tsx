"use client";

import { useState } from "react";

interface TesterPreset {
  id: string;
  label: string;
  note: string;
  testerRequest: {
    method: string;
    targetPath: string;
    query: Record<string, string>;
    headers: Record<string, string>;
    body: string | null;
  };
  testerResponse: {
    status: string;
    statusVariant: "success" | "default";
    headers: Record<string, string>;
    body: string | null;
    durationMs: number;
  };
  persistedHistoryRecord: {
    id: string;
    projectId: string;
    endpointId: string;
    routeId: string;
    scenarioId: string;
    scenarioName: string;
    httpMethod: string;
    path: string;
    statusCode: number;
    durationMs: number;
    delayMs: number;
    matched: boolean;
    failureType: string | null;
    createdAt: string;
  };
}

const TESTER_PRESETS: readonly TesterPreset[] = [
  {
    id: "post-invoice",
    label: "POST /invoices",
    note: "Query token & auth header visible in Tester; stripped from History",
    testerRequest: {
      method: "POST",
      targetPath: "/mock/ep_4nR8vT2w/invoices?token=sk_live_991",
      query: { token: "sk_live_991" },
      headers: {
        "content-type": "application/json",
        "x-api-key": "epk_demo_8a1c",
      },
      body: '{\n  "currency": "USD",\n  "amount": 4900\n}',
    },
    testerResponse: {
      status: "201 Created",
      statusVariant: "success",
      headers: {
        "content-type": "application/json",
        "x-mock-scenario": "authorized-usd",
      },
      body: '{\n  "invoiceId": "inv_8821",\n  "status": "authorized"\n}',
      durationMs: 18,
    },
    persistedHistoryRecord: {
      id: "8b4e2f10-4a12-4c9a-9f11-000000000101",
      projectId: "3d8a1c40-9b2e-4f10-a001-000000000010",
      endpointId: "7f1c9a20-2e4b-4d88-b002-000000000020",
      routeId: "5a2b3c4d-1111-4222-8333-000000000030",
      scenarioId: "11111111-1111-4111-8111-111111111111",
      scenarioName: "authorized-usd",
      httpMethod: "POST",
      path: "/invoices",
      statusCode: 201,
      durationMs: 18,
      delayMs: 0,
      matched: true,
      failureType: null,
      createdAt: "2026-12-20T18:40:12.410Z",
    },
  },
  {
    id: "head-fallback",
    label: "HEAD /invoices",
    note: "HEAD-to-GET fallback suppresses body while keeping Content-Length",
    testerRequest: {
      method: "HEAD",
      targetPath: "/mock/ep_4nR8vT2w/invoices",
      query: {},
      headers: {
        accept: "application/json",
      },
      body: null,
    },
    testerResponse: {
      status: "200 OK",
      statusVariant: "success",
      headers: {
        "content-type": "application/json",
        "content-length": "54",
      },
      body: null,
      durationMs: 11,
    },
    persistedHistoryRecord: {
      id: "8b4e2f10-4a12-4c9a-9f11-000000000102",
      projectId: "3d8a1c40-9b2e-4f10-a001-000000000010",
      endpointId: "7f1c9a20-2e4b-4d88-b002-000000000020",
      routeId: "5a2b3c4d-1111-4222-8333-000000000031",
      scenarioId: "44444444-4444-4444-8444-444444444444",
      scenarioName: "default-invoices",
      httpMethod: "HEAD",
      path: "/invoices",
      statusCode: 200,
      durationMs: 11,
      delayMs: 0,
      matched: true,
      failureType: null,
      createdAt: "2026-12-20T18:41:03.105Z",
    },
  },
  {
    id: "delete-bodyless",
    label: "DELETE /sessions/current",
    note: "Bodyless 204 status code returns empty response body",
    testerRequest: {
      method: "DELETE",
      targetPath: "/mock/ep_4nR8vT2w/sessions/current",
      query: {},
      headers: {
        authorization: "Bearer tok_demo_42",
      },
      body: null,
    },
    testerResponse: {
      status: "204 No Content",
      statusVariant: "default",
      headers: {
        "x-mock-route": "sessions-revoke",
      },
      body: null,
      durationMs: 9,
    },
    persistedHistoryRecord: {
      id: "8b4e2f10-4a12-4c9a-9f11-000000000103",
      projectId: "3d8a1c40-9b2e-4f10-a001-000000000010",
      endpointId: "7f1c9a20-2e4b-4d88-b002-000000000020",
      routeId: "5a2b3c4d-1111-4222-8333-000000000032",
      scenarioId: "55555555-5555-4555-8555-555555555555",
      scenarioName: "session-revoked",
      httpMethod: "DELETE",
      path: "/sessions/current",
      statusCode: 204,
      durationMs: 9,
      delayMs: 0,
      matched: true,
      failureType: null,
      createdAt: "2026-12-20T18:42:19.882Z",
    },
  },
];

export function TesterHistoryPreview() {
  const [selectedId, setSelectedId] = useState<string>(TESTER_PRESETS[0].id);

  const preset =
    TESTER_PRESETS.find((p) => p.id === selectedId) ?? TESTER_PRESETS[0];

  const queryKeys = Object.keys(preset.testerRequest.query);
  const rec = preset.persistedHistoryRecord;

  const primaryFields: ReadonlyArray<{
    key: string;
    value: string | number | boolean | null;
    tone?: "accent" | "success" | "default";
  }> = [
    { key: "httpMethod", value: rec.httpMethod, tone: "accent" },
    { key: "path", value: rec.path },
    { key: "statusCode", value: rec.statusCode, tone: "success" },
    { key: "scenarioName", value: rec.scenarioName },
    { key: "durationMs", value: rec.durationMs },
    { key: "delayMs", value: rec.delayMs },
    { key: "matched", value: rec.matched },
    { key: "failureType", value: rec.failureType },
    { key: "createdAt", value: rec.createdAt },
  ];

  const idFields: ReadonlyArray<{ key: string; value: string }> = [
    { key: "id", value: rec.id },
    { key: "projectId", value: rec.projectId },
    { key: "endpointId", value: rec.endpointId },
    { key: "routeId", value: rec.routeId },
    { key: "scenarioId", value: rec.scenarioId },
  ];

  return (
    <div className="border border-border bg-surface">
      {/* Preset selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Simulated request presets"
        >
          {TESTER_PRESETS.map((item) => {
            const isActive = item.id === preset.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setSelectedId(item.id)}
                className={`cursor-pointer border min-h-10 px-3 py-2 font-mono text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-8 sm:px-2.5 sm:py-1 ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface-elevated text-foreground hover:border-border-strong"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-muted-foreground">
          Simulated frontend demonstration
        </span>
      </div>

      {/* Preset explanation strip */}
      <div className="border-b border-border bg-surface-elevated/50 px-4 py-2 text-xs text-muted-foreground sm:px-5">
        {preset.note}
      </div>

      {/* Split comparison: Ephemeral Tester vs Persisted History */}
      <div
        className="grid divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0"
        aria-live="polite"
      >
        {/* Left: Built-in Request Tester (Ephemeral) */}
        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <h4 className="text-xs font-semibold text-foreground">
              Built-in Request Tester
            </h4>
            <span className="font-mono text-[11px] text-muted-foreground">
              Complete inspection • Ephemeral
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            <div className="border border-border bg-surface-inset p-3">
              <p className="font-mono text-[11px] text-muted-foreground">
                Request ({preset.testerRequest.method})
              </p>
              <p className="type-code mt-1 break-all text-foreground">
                {preset.testerRequest.targetPath}
              </p>

              <div className="mt-2.5 border-t border-border/70 pt-2">
                <p className="mb-1.5 font-mono text-[11px] text-accent">
                  Not persisted in Request History
                </p>

                {queryKeys.length > 0 && (
                  <p className="type-code text-muted-foreground">
                    query: {JSON.stringify(preset.testerRequest.query)}
                  </p>
                )}

                <pre className="type-code mt-1 overflow-x-auto text-muted-foreground">
                  headers: {JSON.stringify(preset.testerRequest.headers, null, 2)}
                </pre>

                {preset.testerRequest.body !== null && (
                  <pre className="type-code mt-1.5 overflow-x-auto text-foreground">
                    body: {preset.testerRequest.body}
                  </pre>
                )}
              </div>
            </div>

            <div className="border border-border bg-surface-inset p-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-mono text-xs font-semibold ${
                    preset.testerResponse.statusVariant === "success"
                      ? "text-success"
                      : "text-foreground"
                  }`}
                >
                  {preset.testerResponse.status}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {preset.testerResponse.durationMs} ms
                </span>
              </div>

              <pre className="type-code mt-1.5 overflow-x-auto text-muted-foreground">
                {JSON.stringify(preset.testerResponse.headers, null, 2)}
              </pre>

              <pre className="type-code mt-1.5 overflow-x-auto text-foreground">
                {preset.testerResponse.body !== null
                  ? preset.testerResponse.body
                  : "(empty body)"}
              </pre>
            </div>
          </div>
        </div>

        {/* Right: Request History (Structured 14-Field Metadata Record) */}
        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <h4 className="text-xs font-semibold text-foreground">
              Request History Record
            </h4>
            <span className="font-mono text-[11px] text-accent">
              14-field metadata • 7-day retention
            </span>
          </div>

          {/* Primary operational metadata (9 fields) */}
          <div className="mt-3 border border-border bg-surface-inset px-3 py-2.5">
            <dl className="grid grid-cols-1 gap-y-1.5 font-mono text-xs">
              {primaryFields.map((field) => (
                <div
                  key={field.key}
                  className="flex items-baseline justify-between gap-3 border-b border-border/50 pb-1 last:border-b-0 last:pb-0"
                >
                  <dt className="shrink-0 text-muted-foreground">
                    {field.key}
                  </dt>
                  <dd
                    className={`min-w-0 truncate text-right ${
                      field.value === null
                        ? "italic text-muted-foreground/75"
                        : field.tone === "accent"
                          ? "font-semibold text-accent"
                          : field.tone === "success"
                            ? "font-semibold text-success"
                            : "text-foreground"
                    }`}
                    title={field.value === null ? "null" : String(field.value)}
                  >
                    {field.value === null
                      ? "null"
                      : typeof field.value === "string"
                        ? `"${field.value}"`
                        : String(field.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Secondary UUID identifiers (5 fields) */}
          <div className="mt-2.5 border border-border bg-surface-inset/70 px-3 py-2">
            <p className="mb-1.5 font-mono text-[11px] text-muted-foreground">
              Persisted record &amp; resource IDs (5 fields)
            </p>
            <dl className="grid grid-cols-1 gap-x-3 gap-y-1 font-mono text-[11px] sm:grid-cols-2">
              {idFields.map((field) => (
                <div
                  key={field.key}
                  className="flex min-w-0 items-baseline justify-between gap-2"
                >
                  <dt className="shrink-0 text-muted-foreground">
                    {field.key}
                  </dt>
                  <dd
                    className="min-w-0 truncate text-right text-foreground/85"
                    title={field.value}
                  >
                    {field.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
            All 14 persisted{" "}
            <code className="type-code text-foreground">request_history</code>{" "}
            fields. Query strings, headers, cookies, auth secrets, and bodies
            are never stored.
          </p>
        </div>
      </div>
    </div>
  );
}
