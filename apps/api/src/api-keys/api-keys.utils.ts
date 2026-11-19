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

/**
 * Discriminated union representing the structured result of extracting API key credentials
 * from raw HTTP headers.
 *
 * Invariant: Error variants strictly omit credential values to eliminate secret leakage.
 */
export type MockApiKeyExtractionResult =
  | { kind: "none" }
  | {
      kind: "valid";
      key: string;
      source: "x-api-key" | "authorization" | "both_matching";
    }
  | { kind: "conflicting_headers" }
  | { kind: "conflicting_duplicates"; header: "x-api-key" | "authorization" }
  | {
      kind: "malformed_authorization";
      reason: "missing_token" | "multiple_tokens" | "invalid_scheme";
      hasXApiKey: boolean;
    };

/**
 * Extracts and classifies API key credentials from raw HTTP headers without premature rejection.
 *
 * Inspects `rawHeaders` as pairwise name/value tuples to preserve duplicate occurrences
 * that Node.js may join (e.g. comma-separated `x-api-key`) or discard in `req.headers`.
 *
 * @param rawHeaders - Array of raw header strings as received over the wire (`[name, value, ...]`).
 * @returns Structured extraction result classifying credentials or defect types.
 */
export function extractMockApiKeyCredentials(
  rawHeaders: readonly string[],
): MockApiKeyExtractionResult {
  const xApiKeyValues: string[] = [];
  const authValues: string[] = [];

  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i]?.toLowerCase();
    const value = rawHeaders[i + 1];
    if (typeof value !== "string") {
      continue;
    }

    if (name === "x-api-key") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        xApiKeyValues.push(trimmed);
      }
    } else if (name === "authorization") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        authValues.push(trimmed);
      }
    }
  }

  // 1. Resolve duplicate x-api-key occurrences
  let resolvedXApiKey: string | null = null;
  if (xApiKeyValues.length > 0) {
    const first = xApiKeyValues[0];
    const allIdentical = xApiKeyValues.every((val) => val === first);
    if (!allIdentical) {
      return { kind: "conflicting_duplicates", header: "x-api-key" };
    }
    resolvedXApiKey = first;
  }

  const hasXApiKey = resolvedXApiKey !== null;

  // 2. Resolve duplicate authorization occurrences
  let resolvedBearerToken: string | null = null;
  if (authValues.length > 0) {
    const parsedAuths = authValues.map((val) => {
      const match = /^bearer(\s+.*)?$/i.exec(val);
      if (!match) {
        return { valid: false as const, reason: "invalid_scheme" as const };
      }
      const remainder = val.slice(6).trim();
      if (remainder.length === 0) {
        return { valid: false as const, reason: "missing_token" as const };
      }
      if (/\s/.test(remainder)) {
        return { valid: false as const, reason: "multiple_tokens" as const };
      }
      return { valid: true as const, token: remainder };
    });

    const allValid = parsedAuths.every((p) => p.valid);
    if (allValid) {
      const firstToken = parsedAuths[0].token;
      const allTokensIdentical = parsedAuths.every((p) => p.token === firstToken);
      if (!allTokensIdentical) {
        return { kind: "conflicting_duplicates", header: "authorization" };
      }
      resolvedBearerToken = firstToken;
    } else {
      // Check if all occurrences are identical malformed values (e.g. repeated Basic auth)
      const firstValLower = authValues[0].toLowerCase();
      const allStringsIdentical = authValues.every((v) => v.toLowerCase() === firstValLower);
      if (!allStringsIdentical) {
        return { kind: "conflicting_duplicates", header: "authorization" };
      }
      // Return the malformed classification from the first occurrence
      const firstFailure = parsedAuths[0];
      if (!firstFailure.valid) {
        return {
          kind: "malformed_authorization",
          reason: firstFailure.reason,
          hasXApiKey,
        };
      }
    }
  }

  // 3. Evaluate presence and conflicts across both header sources
  if (resolvedXApiKey === null && resolvedBearerToken === null) {
    return { kind: "none" };
  }

  if (resolvedXApiKey !== null && resolvedBearerToken !== null) {
    if (resolvedXApiKey === resolvedBearerToken) {
      return { kind: "valid", key: resolvedXApiKey, source: "both_matching" };
    }
    return { kind: "conflicting_headers" };
  }

  if (resolvedXApiKey !== null) {
    return { kind: "valid", key: resolvedXApiKey, source: "x-api-key" };
  }

  return { kind: "valid", key: resolvedBearerToken!, source: "authorization" };
}
