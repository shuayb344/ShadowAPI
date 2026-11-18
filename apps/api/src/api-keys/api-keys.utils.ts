import crypto from "node:crypto";

/**
 * Standard prefix prepended to all live ShadowAPI mock API keys.
 */
export const API_KEY_PREFIX = "sh_live_";

/**
 * Entropy byte length for newly generated API keys (256 bits).
 */
export const API_KEY_ENTROPY_BYTES = 32;

/**
 * Generates a cryptographically secure random API key.
 *
 * Format: `sh_live_<base64url>` (51 characters total: 8 prefix + 43 base64url characters).
 */
export function generateRawApiKey(): string {
  const entropy = crypto.randomBytes(API_KEY_ENTROPY_BYTES);
  return `${API_KEY_PREFIX}${entropy.toString("base64url")}`;
}

/**
 * Computes the SHA-256 digest of a raw API key as a lowercase hexadecimal string.
 *
 * All database key lookups and uniqueness checks execute against this SHA-256 digest.
 */
export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

/**
 * Creates the display prefix stored alongside the key hash for identification.
 *
 * Takes the first 16 characters of the raw key and appends an ellipsis (`...`).
 * Example: `sh_live_8F1aBc9d...`
 */
export function createKeyPrefix(rawKey: string): string {
  return `${rawKey.slice(0, 16)}...`;
}

/**
 * Determines whether an API key expiration timestamp has elapsed.
 *
 * @param expiresAt - The expiration date/timestamp, or null/undefined if key does not expire.
 * @param now - Reference timestamp to evaluate against (defaults to `new Date()`).
 * @returns `true` if expired, `false` otherwise.
 */
export function isApiKeyExpired(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!expiresAt) {
    return false;
  }

  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(expiry.getTime())) {
    return false;
  }

  return expiry.getTime() <= now.getTime();
}
