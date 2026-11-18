/**
 * Representation of an allowed CORS origin rule for an endpoint.
 */
export interface CorsRule {
  id: string;
  endpointId: string;
  origin: string;
  allowCredentials: boolean;
  createdAt: Date;
}

/**
 * Result of matching an incoming Origin header against an endpoint's configured CORS rules.
 */
export interface CorsMatchResult {
  origin: string;
  allowCredentials: boolean;
}
