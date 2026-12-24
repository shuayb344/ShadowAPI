import type { NextFunction, Request, Response } from "express";
import type { endpoints, routes } from "../db/app-schema.js";
import type { ScenarioFailureType } from "../scenarios/scenarios.schema.js";

export type EndpointRecord = typeof endpoints.$inferSelect;
export type RouteRecord = typeof routes.$inferSelect;

export interface MockEndpointContext {
  id: string;
  projectId: string;
  name: string;
  publicId: string;
  isEnabled: boolean;
}

export interface MockRouteContext {
  id: string;
  endpointId: string;
  method: string;
  path: string;
  isEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockDefaultScenarioContext {
  id: string;
  statusCode: number;
  responseHeaders: Record<string, string> | null;
  responseBody: string | null;
  delayMs: number;
  failureType: ScenarioFailureType | null;
}

export interface MockScenarioContext {
  id: string;
  name: string;
  isDefault: boolean;
  priority: number | null;
  createdAt: Date;
  statusCode: number;
  responseHeaders: Record<string, string> | null;
  responseBody: string | null;
  delayMs: number;
  failureType: ScenarioFailureType | null;
}

export type MockMatchType = "exact" | "head_fallback";

/**
 * Request execution context produced during mock route resolution.
 * Captured on the request and passed downstream for default scenario response dispatch.
 */
export interface MockResolutionContext {
  endpoint: MockEndpointContext;
  route: MockRouteContext;
  matchType: MockMatchType;
  normalizedPath: string;
  defaultScenario: MockDefaultScenarioContext | null;
  selectedScenario: MockScenarioContext | null;
  simulatedTimeoutMs?: number;
}

/**
 * Express Request guaranteed to have a resolved mockContext after successful route matching.
 */
export interface MockResolvedRequest extends Request {
  mockContext: MockResolutionContext;
}

/**
 * Downstream dispatch handler type, invoked only upon successful route resolution.
 */
export type MockDispatchHandler = (
  req: MockResolvedRequest,
  res: Response,
  next: NextFunction,
) => void | Promise<void>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      mockContext?: MockResolutionContext;
    }
  }
}

export type {
  MockRequestData,
  ScenarioConditionRecord,
  EvaluatableScenario,
  PropertyResolution,
} from "./mock.evaluator.js";
