/**
 * Type definitions for API key management.
 *
 * Defines the public-facing metadata model and key creation response structures.
 */

/**
 * Public metadata representation of an API key.
 *
 * Raw keys and key hashes are strictly excluded from this representation to prevent
 * accidental credential leakage across list, read, or revoke operations.
 */
export interface ApiKey {
  id: string;
  endpointId: string;
  name: string;
  keyPrefix: string;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

/**
 * Result of creating a new API key.
 *
 * Extends {@link ApiKey} with the one-time raw secret string (`key`).
 * The raw secret is returned exactly once upon creation and is never persisted
 * or retrievable again.
 */
export interface CreatedApiKey extends ApiKey {
  key: string;
}
