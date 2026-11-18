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
