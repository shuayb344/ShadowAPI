/**
 * Approved creation caps (ADR-027).
 *
 * Caps keep every collection bounded even when pagination is bypassed, so a
 * single account cannot grow a table or a response without limit. They are
 * enforced inside the creating transaction with the parent row locked, so
 * concurrent creates cannot overshoot.
 */
export interface ResourceLimits {
  /** Maximum projects owned by one authenticated user. */
  maxProjectsPerUser: number;
  /** Maximum endpoints inside one project. */
  maxEndpointsPerProject: number;
  /** Maximum routes inside one endpoint. */
  maxRoutesPerEndpoint: number;
  /** Maximum API keys (including revoked keys) inside one endpoint. */
  maxApiKeysPerEndpoint: number;
  /** Maximum CORS rules inside one endpoint. */
  maxCorsRulesPerEndpoint: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  maxProjectsPerUser: 50,
  maxEndpointsPerProject: 100,
  maxRoutesPerEndpoint: 100,
  maxApiKeysPerEndpoint: 50,
  maxCorsRulesPerEndpoint: 50,
};

/** Returns true when one more child would exceed the cap. */
export function isAtCap(currentCount: number, maximum: number): boolean {
  return currentCount >= maximum;
}

/** Consistent conflict message used when a creation cap is reached. */
export function capReachedMessage(
  resource: "project" | "endpoint" | "route" | "API key" | "CORS rule",
  maximum: number,
  scope: "user" | "project" | "endpoint",
): string {
  return `Limit reached: at most ${maximum} ${resource === "API key" ? "API keys" : `${resource}s`} are allowed per ${scope}`;
}
