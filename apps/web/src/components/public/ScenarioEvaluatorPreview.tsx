"use client";

import { useMemo, useState } from "react";

type ConditionSource = "header" | "query" | "body";
type ConditionOperator = "equals" | "not_equals" | "exists" | "not_exists";

interface DemoCondition {
  id: string;
  source: ConditionSource;
  property: string;
  operator: ConditionOperator;
  value?: string;
}

interface DemoScenario {
  id: string;
  name: string;
  priority: number;
  createdAt: Date;
  statusCode: number;
  statusText: string;
  responseBody: string;
  conditions: readonly DemoCondition[];
}

interface DemoRequestState {
  currency: "USD" | "EUR";
  hasIdempotencyKey: boolean;
  queryMode: "omitted" | "dry_run";
}

const CONDITIONAL_SCENARIOS: readonly DemoScenario[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "authorized-usd",
    priority: 20,
    createdAt: new Date("2026-01-10T10:00:00.000Z"),
    statusCode: 201,
    statusText: "201 Created",
    responseBody: JSON.stringify(
      {
        invoiceId: "inv_8821",
        status: "authorized",
        currency: "USD",
      },
      null,
      2,
    ),
    conditions: [
      {
        id: "c1",
        source: "body",
        property: "currency",
        operator: "equals",
        value: "USD",
      },
      {
        id: "c2",
        source: "header",
        property: "x-idempotency-key",
        operator: "exists",
      },
    ],
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "dry-run-preview",
    priority: 10,
    createdAt: new Date("2026-01-10T10:05:00.000Z"),
    statusCode: 200,
    statusText: "200 OK",
    responseBody: JSON.stringify(
      {
        dryRun: true,
        valid: true,
      },
      null,
      2,
    ),
    conditions: [
      {
        id: "c3",
        source: "query",
        property: "mode",
        operator: "equals",
        value: "dry_run",
      },
      {
        id: "c4",
        source: "body",
        property: "currency",
        operator: "exists",
      },
    ],
  },
];

const DEFAULT_SCENARIO: Omit<DemoScenario, "priority" | "createdAt" | "conditions"> = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "default-validation-error",
  statusCode: 422,
  statusText: "422 Unprocessable Entity",
  responseBody: JSON.stringify(
    {
      error: "Unprocessable Entity",
      message: "No conditional scenario matched; fell back to default",
    },
    null,
    2,
  ),
};

const DANGEROUS_PROPERTIES = new Set(["__proto__", "prototype", "constructor"]);

function resolveProperty(
  req: {
    headers: Record<string, string | undefined>;
    query: Record<string, string | undefined>;
    body: Record<string, unknown>;
  },
  source: ConditionSource,
  property: string,
): { present: true; value: unknown } | { present: false } {
  if (source === "header") {
    const key = property.toLowerCase();
    if (
      DANGEROUS_PROPERTIES.has(key) ||
      !Object.prototype.hasOwnProperty.call(req.headers, key) ||
      req.headers[key] === undefined
    ) {
      return { present: false };
    }
    return { present: true, value: req.headers[key] };
  }

  if (source === "query") {
    if (
      DANGEROUS_PROPERTIES.has(property) ||
      !Object.prototype.hasOwnProperty.call(req.query, property) ||
      req.query[property] === undefined
    ) {
      return { present: false };
    }
    return { present: true, value: req.query[property] };
  }

  const segments = property.split(".");
  let current: unknown = req.body;
  for (const segment of segments) {
    if (
      DANGEROUS_PROPERTIES.has(segment) ||
      current === null ||
      current === undefined ||
      typeof current !== "object" ||
      !Object.prototype.hasOwnProperty.call(current, segment)
    ) {
      return { present: false };
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return { present: true, value: current };
}

function evaluateCondition(
  condition: DemoCondition,
  req: {
    headers: Record<string, string | undefined>;
    query: Record<string, string | undefined>;
    body: Record<string, unknown>;
  },
): boolean {
  const resolution = resolveProperty(req, condition.source, condition.property);

  if (condition.operator === "exists") {
    return resolution.present;
  }
  if (condition.operator === "not_exists") {
    return !resolution.present;
  }
  if (!resolution.present) {
    return false;
  }
  if (condition.operator === "equals") {
    return resolution.value === condition.value;
  }
  if (condition.operator === "not_equals") {
    return resolution.value !== condition.value;
  }
  return false;
}

/**
 * Mirrors `selectMatchingScenario` in `apps/api/src/mock/mock.evaluator.ts`:
 * sorts by priority DESC, createdAt ASC, id ASC, and picks the first scenario
 * whose conditions all pass under strict AND logic.
 */
function evaluateScenarios(state: DemoRequestState) {
  const req = {
    headers: state.hasIdempotencyKey
      ? { "x-idempotency-key": "idem_9f2a" }
      : {},
    query: state.queryMode === "dry_run" ? { mode: "dry_run" } : {},
    body: { currency: state.currency, amount: 4900 },
  };

  const sorted = [...CONDITIONAL_SCENARIOS].sort((a, b) => {
    if (a.priority !== b.priority) {
      return b.priority - a.priority;
    }
    const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const evaluated = sorted.map((scenario) => {
    const conditionResults = scenario.conditions.map((cond) => ({
      condition: cond,
      matched: evaluateCondition(cond, req),
    }));
    const allMatched =
      conditionResults.length > 0 && conditionResults.every((r) => r.matched);
    return {
      scenario,
      conditionResults,
      allMatched,
    };
  });

  const winner = evaluated.find((entry) => entry.allMatched)?.scenario ?? null;

  return {
    req,
    evaluated,
    winner,
  };
}

export function ScenarioEvaluatorPreview() {
  const [requestState, setRequestState] = useState<DemoRequestState>({
    currency: "USD",
    hasIdempotencyKey: true,
    queryMode: "omitted",
  });

  const { evaluated, winner } = useMemo(
    () => evaluateScenarios(requestState),
    [requestState],
  );

  const activeResponse = winner ?? DEFAULT_SCENARIO;

  return (
    <div className="border border-border bg-surface">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold text-foreground">
            POST /mock/ep_4nR8vT2w/invoices
            {requestState.queryMode === "dry_run" ? "?mode=dry_run" : ""}
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          Simulated frontend evaluation
        </span>
      </div>

      {/* Request input controls */}
      <div className="border-b border-border bg-surface-elevated/60 px-4 py-3.5 sm:px-5">
        <p className="mb-2.5 text-xs font-medium text-muted-foreground">
          Adjust incoming request inputs
        </p>
        <div className="flex flex-wrap gap-4">
          <div className="flex items-center gap-1.5" role="group" aria-label="Body currency">
            <span className="font-mono text-xs text-muted-foreground">
              body.currency:
            </span>
            {(["USD", "EUR"] as const).map((val) => (
              <button
                key={val}
                type="button"
                aria-pressed={requestState.currency === val}
                onClick={() =>
                  setRequestState((prev) => ({ ...prev, currency: val }))
                }
                className={`cursor-pointer border min-h-10 px-3 py-1.5 font-mono text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-8 sm:px-2.5 sm:py-1 ${
                  requestState.currency === val
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-foreground hover:border-border-strong"
                }`}
              >
                &quot;{val}&quot;
              </button>
            ))}
          </div>

          <div
            className="flex items-center gap-1.5"
            role="group"
            aria-label="Idempotency header"
          >
            <span className="font-mono text-xs text-muted-foreground">
              x-idempotency-key:
            </span>
            {(
              [
                { label: "present", value: true },
                { label: "absent", value: false },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={requestState.hasIdempotencyKey === opt.value}
                onClick={() =>
                  setRequestState((prev) => ({
                    ...prev,
                    hasIdempotencyKey: opt.value,
                  }))
                }
                className={`cursor-pointer border min-h-10 px-3 py-1.5 font-mono text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-8 sm:px-2.5 sm:py-1 ${
                  requestState.hasIdempotencyKey === opt.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-foreground hover:border-border-strong"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5" role="group" aria-label="Query mode">
            <span className="font-mono text-xs text-muted-foreground">
              query.mode:
            </span>
            {(
              [
                { label: "omitted", value: "omitted" },
                { label: '"dry_run"', value: "dry_run" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={requestState.queryMode === opt.value}
                onClick={() =>
                  setRequestState((prev) => ({ ...prev, queryMode: opt.value }))
                }
                className={`cursor-pointer border min-h-10 px-3 py-1.5 font-mono text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-8 sm:px-2.5 sm:py-1 ${
                  requestState.queryMode === opt.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface text-foreground hover:border-border-strong"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Candidate scenario evaluation list */}
      <div className="divide-y divide-border" aria-live="polite">
        {evaluated.map(({ scenario, conditionResults, allMatched }) => {
          const isWinner = winner?.id === scenario.id;
          const isOverridden = allMatched && !isWinner;

          return (
            <div
              key={scenario.id}
              className={`px-4 py-3 transition-colors duration-150 motion-reduce:transition-none sm:px-5 ${
                isWinner ? "bg-primary/5 dark:bg-primary/10" : ""
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <span className="font-mono text-xs font-semibold text-foreground">
                    Priority {scenario.priority}
                  </span>
                  <span className="font-mono text-xs text-foreground">
                    {scenario.name}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    → {scenario.statusText}
                  </span>
                </div>

                <span
                  className={`font-mono text-xs font-medium ${
                    isWinner
                      ? "text-accent"
                      : isOverridden
                        ? "text-muted-foreground"
                        : "text-muted-foreground/80"
                  }`}
                >
                  {isWinner
                    ? "Selected"
                    : isOverridden
                      ? `Matched (overridden by Priority ${winner?.priority})`
                      : "Skipped"}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-2">
                {conditionResults.map(({ condition, matched }, index) => (
                  <div
                    key={condition.id}
                    className="flex items-center gap-2 border border-border bg-surface-inset px-2.5 py-1 font-mono text-xs"
                  >
                    {index > 0 && (
                      <span className="text-muted-foreground">AND</span>
                    )}
                    <span className="text-foreground">
                      {condition.source}.{condition.property}{" "}
                      <span className="text-accent">{condition.operator}</span>
                      {condition.value !== undefined
                        ? ` "${condition.value}"`
                        : ""}
                    </span>
                    <span
                      className={
                        matched
                          ? "font-semibold text-success"
                          : "text-muted-foreground"
                      }
                    >
                      {matched ? "match" : "miss"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}

        {/* Default fallback row */}
        <div
          className={`px-4 py-3 transition-colors duration-150 motion-reduce:transition-none sm:px-5 ${
            winner === null ? "bg-primary/5 dark:bg-primary/10" : ""
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <span className="font-mono text-xs font-semibold text-foreground">
                Default fallback
              </span>
              <span className="font-mono text-xs text-foreground">
                {DEFAULT_SCENARIO.name}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                → {DEFAULT_SCENARIO.statusText}
              </span>
            </div>
            <span
              className={`font-mono text-xs font-medium ${
                winner === null ? "text-accent" : "text-muted-foreground/80"
              }`}
            >
              {winner === null ? "Selected (fallback)" : "Standby"}
            </span>
          </div>
        </div>
      </div>

      {/* Selected response output */}
      <div className="border-t border-border bg-surface-inset px-4 py-3.5 sm:px-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Evaluated response ({activeResponse.name})
          </span>
          <span
            className={`font-mono text-xs font-semibold ${
              activeResponse.statusCode < 400 ? "text-success" : "text-error"
            }`}
          >
            {activeResponse.statusText}
          </span>
        </div>
        <pre className="type-code mt-2 overflow-x-auto text-foreground">
          {activeResponse.responseBody}
        </pre>
      </div>
    </div>
  );
}
