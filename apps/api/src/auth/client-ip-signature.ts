import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Shared client-IP canonicalization and HMAC-SHA256 signing/verification
 * contract between Next.js (`apps/web/src/lib/client-ip-signature.ts`) and
 * Express (`apps/api/src/auth/client-ip-signature.ts`).
 *
 * Any change here MUST be mirrored identically in `apps/web/src/lib/client-ip-signature.ts`
 * because both apps are built and deployed independently without a shared
 * workspace package.
 */

export const CLIENT_IP_HEADER = "x-shadowapi-client-ip";
export const CLIENT_IP_TIMESTAMP_HEADER = "x-shadowapi-client-ip-ts";
export const CLIENT_IP_SIGNATURE_HEADER = "x-shadowapi-client-ip-sig";
export const VERIFIED_CLIENT_IP_HEADER = "x-shadowapi-verified-ip";

export const CLIENT_IP_SIGNATURE_VERSION = "v1";
export const CLIENT_IP_SIGNATURE_MAX_SKEW_SECONDS = 30;
export const MIN_CLIENT_IP_SECRET_BYTES = 32;

const STRICT_HEX_SIGNATURE_REGEX = /^v1=([0-9a-f]{64})$/;
const STRICT_TIMESTAMP_REGEX = /^(0|[1-9]\d*)$/;
const STRICT_UPPERCASE_METHOD_REGEX = /^[A-Z][A-Z-]*$/;
const VALID_METHOD_INPUT_REGEX = /^[A-Za-z][A-Za-z-]*$/;
const IPV4_DECIMAL_REGEX = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV4_OCTET_REGEX = /^(0|[1-9]\d{0,2})$/;
const IPV6_HEXTET_REGEX = /^[0-9a-fA-F]{1,4}$/;
const HMAC_DIGEST_BYTES = 32;

export type HeaderValueInput = string | readonly string[] | undefined;

export type SecretValidationFailureReason =
  | "missing"
  | "empty"
  | "whitespace"
  | "too-short";

export type SecretValidationResult =
  | { ok: true; secret: string }
  | { ok: false; reason: SecretValidationFailureReason };

export type SignClientIpFailureReason =
  | "invalid-secret"
  | "invalid-ip"
  | "invalid-timestamp"
  | "invalid-method"
  | "invalid-pathname";

export interface ClientIpSignatureHeaders {
  [CLIENT_IP_HEADER]: string;
  [CLIENT_IP_TIMESTAMP_HEADER]: string;
  [CLIENT_IP_SIGNATURE_HEADER]: string;
}

export type SignClientIpResult =
  | {
      ok: true;
      headers: ClientIpSignatureHeaders;
      canonicalIp: string;
      timestampSeconds: number;
      payload: string;
    }
  | {
      ok: false;
      reason: SignClientIpFailureReason;
    };

export type VerifyClientIpFailureReason =
  | "invalid-secret"
  | "missing-headers"
  | "duplicate-header"
  | "malformed-header"
  | "invalid-timestamp"
  | "timestamp-out-of-window"
  | "invalid-method"
  | "invalid-pathname"
  | "invalid-ip"
  | "non-canonical-ip"
  | "malformed-signature"
  | "invalid-signature";

export type VerifyClientIpResult =
  | {
      valid: true;
      canonicalIp: string;
      timestampSeconds: number;
      matchedSecret: "current" | "previous";
    }
  | {
      valid: false;
      reason: VerifyClientIpFailureReason;
    };

export interface SignClientIpInput {
  ip: string;
  method: string;
  pathname: string;
  secret: string;
  nowMs?: number;
}

export interface VerifyClientIpInput {
  ipHeader: HeaderValueInput;
  timestampHeader: HeaderValueInput;
  signatureHeader: HeaderValueInput;
  method: string;
  pathname: string;
  secret: string;
  previousSecret?: string;
  nowMs?: number;
  maxSkewSeconds?: number;
}

function parseIPv4Octets(
  input: string,
): [number, number, number, number] | null {
  if (!IPV4_DECIMAL_REGEX.test(input)) {
    return null;
  }

  const parts = input.split(".");
  if (parts.length !== 4) {
    return null;
  }

  const octets: number[] = [];
  for (const part of parts) {
    if (!IPV4_OCTET_REGEX.test(part)) {
      return null;
    }
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }

  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function parseIPv6SegmentList(
  tokens: readonly string[],
  allowTrailingIpv4: boolean,
): number[] | null {
  const words: number[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const isLast = i === tokens.length - 1;

    if (token.includes(".")) {
      if (!allowTrailingIpv4 || !isLast) {
        return null;
      }
      const octets = parseIPv4Octets(token);
      if (!octets) {
        return null;
      }
      words.push(((octets[0] << 8) | octets[1]) >>> 0);
      words.push(((octets[2] << 8) | octets[3]) >>> 0);
      continue;
    }

    if (!IPV6_HEXTET_REGEX.test(token)) {
      return null;
    }
    words.push(Number.parseInt(token, 16));
  }

  return words;
}

function parseIPv6Words(input: string): number[] | null {
  if (
    input.length === 0 ||
    input.includes("%") ||
    input.includes("[") ||
    input.includes("]")
  ) {
    return null;
  }

  const compressionParts = input.split("::");
  if (compressionParts.length > 2) {
    return null;
  }

  if (compressionParts.length === 1) {
    const tokens = input.split(":");
    const words = parseIPv6SegmentList(tokens, true);
    if (!words || words.length !== 8) {
      return null;
    }
    return words;
  }

  const [leftRaw, rightRaw] = compressionParts as [string, string];
  const leftTokens = leftRaw === "" ? [] : leftRaw.split(":");
  const rightTokens = rightRaw === "" ? [] : rightRaw.split(":");

  const leftWords = parseIPv6SegmentList(leftTokens, false);
  if (!leftWords) {
    return null;
  }

  const rightWords = parseIPv6SegmentList(rightTokens, rightTokens.length > 0);
  if (!rightWords) {
    return null;
  }

  const totalPresent = leftWords.length + rightWords.length;
  // `::` must compress at least one 16-bit zero field.
  if (totalPresent >= 8) {
    return null;
  }

  const missingZeros = 8 - totalPresent;
  return [
    ...leftWords,
    ...new Array<number>(missingZeros).fill(0),
    ...rightWords,
  ];
}

function formatIPv6RFC5952(words: readonly number[]): string {
  let bestStart = -1;
  let bestLength = 0;
  let currentStart = -1;
  let currentLength = 0;

  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === 0) {
      if (currentStart === -1) {
        currentStart = i;
        currentLength = 1;
      } else {
        currentLength += 1;
      }
      if (currentLength > bestLength) {
        bestStart = currentStart;
        bestLength = currentLength;
      }
    } else {
      currentStart = -1;
      currentLength = 0;
    }
  }

  // RFC 5952: do not compress a single 16-bit zero field.
  if (bestLength < 2) {
    return words.map((word) => word.toString(16)).join(":");
  }

  const left = words.slice(0, bestStart).map((word) => word.toString(16));
  const right = words
    .slice(bestStart + bestLength)
    .map((word) => word.toString(16));

  return `${left.join(":")}::${right.join(":")}`;
}

/**
 * Validates and canonicalizes an IPv4, IPv4-mapped IPv6, or IPv6 address.
 *
 * - Rejects whitespace, leading zeros in IPv4 octets, zone IDs, and brackets.
 * - Normalizes IPv4-mapped IPv6 (`::ffff:0:0/96`) to dotted-decimal IPv4.
 * - Normalizes IPv6 to lowercase RFC 5952 compressed form without `/64` masking.
 */
export function canonicalizeIpAddress(raw: string): string | null {
  if (typeof raw !== "string" || raw.length === 0 || /\s/.test(raw)) {
    return null;
  }

  const ipv4 = parseIPv4Octets(raw);
  if (ipv4) {
    return `${ipv4[0]}.${ipv4[1]}.${ipv4[2]}.${ipv4[3]}`;
  }

  const words = parseIPv6Words(raw);
  if (!words) {
    return null;
  }

  // Normalize RFC 4291 IPv4-mapped IPv6 (`::ffff:0:0/96`) to IPv4.
  const isIpv4Mapped =
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0xffff;

  if (isIpv4Mapped) {
    const o0 = (words[6]! >> 8) & 0xff;
    const o1 = words[6]! & 0xff;
    const o2 = (words[7]! >> 8) & 0xff;
    const o3 = words[7]! & 0xff;
    return `${o0}.${o1}.${o2}.${o3}`;
  }

  return formatIPv6RFC5952(words);
}

/**
 * Validates a client-IP HMAC secret without logging or leaking its value.
 */
export function validateClientIpSigningSecret(
  secret: unknown,
): SecretValidationResult {
  if (typeof secret !== "string") {
    return { ok: false, reason: "missing" };
  }

  if (secret.length === 0) {
    return { ok: false, reason: "empty" };
  }

  if (secret.trim() !== secret) {
    return { ok: false, reason: "whitespace" };
  }

  if (Buffer.byteLength(secret, "utf8") < MIN_CLIENT_IP_SECRET_BYTES) {
    return { ok: false, reason: "too-short" };
  }

  return { ok: true, secret };
}

function isValidCanonicalPathname(pathname: string): boolean {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) {
    return false;
  }
  if (
    pathname.includes("?") ||
    pathname.includes("#") ||
    // eslint-disable-next-line no-control-regex
    /[\s\u0000-\u001f\u007f]/.test(pathname)
  ) {
    return false;
  }
  return true;
}

/**
 * Builds the canonical newline-delimited v1 HMAC payload.
 */
export function buildClientIpSignaturePayload(input: {
  timestampSeconds: number;
  method: string;
  pathname: string;
  canonicalIp: string;
}): string {
  return [
    CLIENT_IP_SIGNATURE_VERSION,
    String(input.timestampSeconds),
    input.method,
    input.pathname,
    input.canonicalIp,
  ].join("\n");
}

function computeHmacDigest(secret: string, payload: string): Buffer {
  return createHmac("sha256", secret).update(payload, "utf8").digest();
}

/**
 * Canonicalizes inputs and produces signed client-IP forwarding headers.
 * Never throws on malformed inputs or invalid secrets.
 */
export function signClientIpRequest(
  input: SignClientIpInput,
): SignClientIpResult {
  const secretCheck = validateClientIpSigningSecret(input.secret);
  if (!secretCheck.ok) {
    return { ok: false, reason: "invalid-secret" };
  }

  const canonicalIp = canonicalizeIpAddress(input.ip);
  if (!canonicalIp) {
    return { ok: false, reason: "invalid-ip" };
  }

  if (
    typeof input.method !== "string" ||
    !VALID_METHOD_INPUT_REGEX.test(input.method)
  ) {
    return { ok: false, reason: "invalid-method" };
  }
  const uppercaseMethod = input.method.toUpperCase();

  if (!isValidCanonicalPathname(input.pathname)) {
    return { ok: false, reason: "invalid-pathname" };
  }

  const nowMs = input.nowMs ?? Date.now();
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    return { ok: false, reason: "invalid-timestamp" };
  }
  const timestampSeconds = Math.floor(nowMs / 1_000);

  const payload = buildClientIpSignaturePayload({
    timestampSeconds,
    method: uppercaseMethod,
    pathname: input.pathname,
    canonicalIp,
  });

  const digestHex = computeHmacDigest(secretCheck.secret, payload).toString(
    "hex",
  );

  return {
    ok: true,
    headers: {
      [CLIENT_IP_HEADER]: canonicalIp,
      [CLIENT_IP_TIMESTAMP_HEADER]: String(timestampSeconds),
      [CLIENT_IP_SIGNATURE_HEADER]: `${CLIENT_IP_SIGNATURE_VERSION}=${digestHex}`,
    },
    canonicalIp,
    timestampSeconds,
    payload,
  };
}

function readSingleHeaderValue(
  value: HeaderValueInput,
):
  | { ok: true; value: string }
  | { ok: false; reason: "missing-headers" | "duplicate-header" | "malformed-header" } {
  if (value === undefined) {
    return { ok: false, reason: "missing-headers" };
  }

  if (Array.isArray(value)) {
    return { ok: false, reason: "duplicate-header" };
  }

  if (typeof value !== "string") {
    return { ok: false, reason: "malformed-header" };
  }

  if (value.includes(",")) {
    return { ok: false, reason: "duplicate-header" };
  }

  if (value.length === 0 || /\s/.test(value)) {
    return { ok: false, reason: "malformed-header" };
  }

  return { ok: true, value };
}

/**
 * Verifies signed client-IP headers in constant time against `secret` and
 * optional `previousSecret`. Never throws on malformed inputs.
 */
export function verifyClientIpSignature(
  input: VerifyClientIpInput,
): VerifyClientIpResult {
  const secretCheck = validateClientIpSigningSecret(input.secret);
  if (!secretCheck.ok) {
    return { valid: false, reason: "invalid-secret" };
  }

  let previousSecret: string | undefined;
  if (input.previousSecret !== undefined) {
    const prevCheck = validateClientIpSigningSecret(input.previousSecret);
    if (!prevCheck.ok) {
      return { valid: false, reason: "invalid-secret" };
    }
    previousSecret = prevCheck.secret;
  }

  const ipRaw = readSingleHeaderValue(input.ipHeader);
  if (!ipRaw.ok) {
    return { valid: false, reason: ipRaw.reason };
  }

  const tsRaw = readSingleHeaderValue(input.timestampHeader);
  if (!tsRaw.ok) {
    return { valid: false, reason: tsRaw.reason };
  }

  const sigRaw = readSingleHeaderValue(input.signatureHeader);
  if (!sigRaw.ok) {
    return { valid: false, reason: sigRaw.reason };
  }

  if (
    typeof input.method !== "string" ||
    !STRICT_UPPERCASE_METHOD_REGEX.test(input.method)
  ) {
    return { valid: false, reason: "invalid-method" };
  }

  if (!isValidCanonicalPathname(input.pathname)) {
    return { valid: false, reason: "invalid-pathname" };
  }

  if (!STRICT_TIMESTAMP_REGEX.test(tsRaw.value)) {
    return { valid: false, reason: "invalid-timestamp" };
  }
  const timestampSeconds = Number(tsRaw.value);
  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds < 0) {
    return { valid: false, reason: "invalid-timestamp" };
  }

  const nowMs = input.nowMs ?? Date.now();
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    return { valid: false, reason: "invalid-timestamp" };
  }
  const nowSeconds = Math.floor(nowMs / 1_000);

  const maxSkewSeconds =
    input.maxSkewSeconds ?? CLIENT_IP_SIGNATURE_MAX_SKEW_SECONDS;
  if (!Number.isFinite(maxSkewSeconds) || maxSkewSeconds < 0) {
    return { valid: false, reason: "invalid-timestamp" };
  }

  if (Math.abs(nowSeconds - timestampSeconds) > maxSkewSeconds) {
    return { valid: false, reason: "timestamp-out-of-window" };
  }

  const canonicalIp = canonicalizeIpAddress(ipRaw.value);
  if (!canonicalIp) {
    return { valid: false, reason: "invalid-ip" };
  }
  if (canonicalIp !== ipRaw.value) {
    return { valid: false, reason: "non-canonical-ip" };
  }

  const sigMatch = STRICT_HEX_SIGNATURE_REGEX.exec(sigRaw.value);
  if (!sigMatch) {
    return { valid: false, reason: "malformed-signature" };
  }

  const actualDigest = Buffer.from(sigMatch[1]!, "hex");
  if (actualDigest.length !== HMAC_DIGEST_BYTES) {
    return { valid: false, reason: "malformed-signature" };
  }

  const payload = buildClientIpSignaturePayload({
    timestampSeconds,
    method: input.method,
    pathname: input.pathname,
    canonicalIp,
  });

  const expectedCurrent = computeHmacDigest(secretCheck.secret, payload);
  if (
    expectedCurrent.length === actualDigest.length &&
    timingSafeEqual(expectedCurrent, actualDigest)
  ) {
    return {
      valid: true,
      canonicalIp,
      timestampSeconds,
      matchedSecret: "current",
    };
  }

  if (previousSecret !== undefined) {
    const expectedPrevious = computeHmacDigest(previousSecret, payload);
    if (
      expectedPrevious.length === actualDigest.length &&
      timingSafeEqual(expectedPrevious, actualDigest)
    ) {
      return {
        valid: true,
        canonicalIp,
        timestampSeconds,
        matchedSecret: "previous",
      };
    }
  }

  return { valid: false, reason: "invalid-signature" };
}
