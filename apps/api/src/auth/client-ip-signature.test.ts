import { describe, expect, it } from "vitest";

import {
  buildClientIpSignaturePayload,
  canonicalizeIpAddress,
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  signClientIpRequest,
  validateClientIpSigningSecret,
  verifyClientIpSignature,
} from "./client-ip-signature.js";

const SECRET_A = "test-client-ip-hmac-secret-32-bytes-minimum!";
const SECRET_B = "rotated-client-ip-hmac-secret-32-bytes-min!!";
const BASE_NOW_MS = 1_700_000_000_000;

describe("canonicalizeIpAddress", () => {
  it("normalizes IPv4 dotted-decimal addresses", () => {
    expect(canonicalizeIpAddress("203.0.113.42")).toBe("203.0.113.42");
    expect(canonicalizeIpAddress("0.0.0.0")).toBe("0.0.0.0");
    expect(canonicalizeIpAddress("255.255.255.255")).toBe("255.255.255.255");
  });

  it("normalizes IPv4-mapped IPv6 addresses to IPv4", () => {
    expect(canonicalizeIpAddress("::ffff:192.0.2.128")).toBe("192.0.2.128");
    expect(canonicalizeIpAddress("::FFFF:192.0.2.128")).toBe("192.0.2.128");
    expect(canonicalizeIpAddress("0:0:0:0:0:ffff:192.0.2.128")).toBe(
      "192.0.2.128",
    );
    expect(canonicalizeIpAddress("::ffff:c000:0280")).toBe("192.0.2.128");
    expect(canonicalizeIpAddress("0000:0000:0000:0000:0000:ffff:c000:0280")).toBe(
      "192.0.2.128",
    );
  });

  it("normalizes IPv6 addresses deterministically per RFC 5952 without /64 masking", () => {
    expect(canonicalizeIpAddress("2001:0db8:0000:0000:0000:ff00:0042:8329")).toBe(
      "2001:db8::ff00:42:8329",
    );
    expect(canonicalizeIpAddress("2001:DB8::1")).toBe("2001:db8::1");
    expect(canonicalizeIpAddress("2001:0db8:0000:0001::0042")).toBe(
      "2001:db8:0:1::42",
    );
    expect(canonicalizeIpAddress("0:0:0:0:0:0:0:1")).toBe("::1");
    expect(canonicalizeIpAddress("0000:0000:0000:0000:0000:0000:0000:0000")).toBe(
      "::",
    );
    // Single zero field must not be compressed.
    expect(canonicalizeIpAddress("2001:db8:0:1:1:1:1:1")).toBe(
      "2001:db8:0:1:1:1:1:1",
    );
    // Equal-length runs compress the leftmost run.
    expect(canonicalizeIpAddress("2001:db8:0:0:1:0:0:1")).toBe(
      "2001:db8::1:0:0:1",
    );
    // Longer run wins over shorter run.
    expect(canonicalizeIpAddress("2001:0:0:1:0:0:0:1")).toBe("2001:0:0:1::1");
    // Embedded IPv4 in non-mapped IPv6 converts deterministically without URL quirks.
    expect(canonicalizeIpAddress("64:ff9b::192.0.2.1")).toBe(
      "64:ff9b::c000:201",
    );
  });

  it("rejects invalid IP addresses", () => {
    const invalidInputs = [
      "",
      " ",
      " 203.0.113.42",
      "203.0.113.42 ",
      "256.0.0.1",
      "192.0.2",
      "192.0.2.1.5",
      "01.2.3.4",
      "192.0.02.1",
      "-1.0.0.1",
      "1.2.3.+4",
      "2001::db8::1",
      ":::",
      "::1:",
      ":1:2:3:4:5:6:7",
      "1:2:3:4:5:6:7:",
      "1:2:3:4:5:6:7:8:9",
      "1:2:3:4::5:6:7:8",
      "gggg::1",
      "[2001:db8::1]",
      "fe80::1%eth0",
      "192.0.2.1::1",
      "::192.0.2.1:1",
      "1:2:3:4:5:6:7:192.0.2.1",
      "::ffff:256.0.0.1",
      "::ffff:01.0.0.1",
      "not-an-ip",
    ];

    for (const candidate of invalidInputs) {
      expect(canonicalizeIpAddress(candidate)).toBeNull();
    }
  });
});

describe("validateClientIpSigningSecret", () => {
  it("accepts secrets with at least 32 UTF-8 bytes and no surrounding whitespace", () => {
    expect(validateClientIpSigningSecret(SECRET_A)).toEqual({
      ok: true,
      secret: SECRET_A,
    });
    expect(validateClientIpSigningSecret("a".repeat(32))).toEqual({
      ok: true,
      secret: "a".repeat(32),
    });
    expect(validateClientIpSigningSecret("é".repeat(16))).toEqual({
      ok: true,
      secret: "é".repeat(16),
    });
  });

  it("rejects missing, empty, whitespace-padded, and short secrets", () => {
    expect(validateClientIpSigningSecret(undefined)).toEqual({
      ok: false,
      reason: "missing",
    });
    expect(validateClientIpSigningSecret("")).toEqual({
      ok: false,
      reason: "empty",
    });
    expect(validateClientIpSigningSecret(` ${"a".repeat(32)}`)).toEqual({
      ok: false,
      reason: "whitespace",
    });
    expect(validateClientIpSigningSecret(`${"a".repeat(32)}\n`)).toEqual({
      ok: false,
      reason: "whitespace",
    });
    expect(validateClientIpSigningSecret("a".repeat(31))).toEqual({
      ok: false,
      reason: "too-short",
    });
  });
});

describe("signClientIpRequest & verifyClientIpSignature (HMAC contract & parity vectors)", () => {
  it("matches exact parity test vectors for IPv4, IPv4-mapped IPv6, and IPv6", () => {
    const ipv4Signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "post",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    expect(ipv4Signed).toEqual({
      ok: true,
      canonicalIp: "203.0.113.42",
      timestampSeconds: 1_700_000_000,
      payload: "v1\n1700000000\nPOST\n/api/auth/sign-in/email\n203.0.113.42",
      headers: {
        [CLIENT_IP_HEADER]: "203.0.113.42",
        [CLIENT_IP_TIMESTAMP_HEADER]: "1700000000",
        [CLIENT_IP_SIGNATURE_HEADER]:
          "v1=99a3910c69a5387104c32d52161be8851e2e8c416f7383ddb90a7498f4b121d6",
      },
    });

    const mappedSigned = signClientIpRequest({
      ip: "::ffff:192.0.2.128",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    expect(mappedSigned).toEqual({
      ok: true,
      canonicalIp: "192.0.2.128",
      timestampSeconds: 1_700_000_000,
      payload: "v1\n1700000000\nPOST\n/api/auth/sign-in/email\n192.0.2.128",
      headers: {
        [CLIENT_IP_HEADER]: "192.0.2.128",
        [CLIENT_IP_TIMESTAMP_HEADER]: "1700000000",
        [CLIENT_IP_SIGNATURE_HEADER]:
          "v1=016a2961e66e95116ac31b877ad305ca2dd98db56329a694a53eecccecc57057",
      },
    });

    const ipv6Signed = signClientIpRequest({
      ip: "2001:0DB8:0000:0000::0001",
      method: "GET",
      pathname: "/api/auth/get-session",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    expect(ipv6Signed).toEqual({
      ok: true,
      canonicalIp: "2001:db8::1",
      timestampSeconds: 1_700_000_000,
      payload: "v1\n1700000000\nGET\n/api/auth/get-session\n2001:db8::1",
      headers: {
        [CLIENT_IP_HEADER]: "2001:db8::1",
        [CLIENT_IP_TIMESTAMP_HEADER]: "1700000000",
        [CLIENT_IP_SIGNATURE_HEADER]:
          "v1=a226b0a619d4800f4afaac2e9bd17e2ec5890ea1f83f7634311e78a361abf83e",
      },
    });

    if (!ipv6Signed.ok) throw new Error("unreachable");
    expect(
      verifyClientIpSignature({
        ipHeader: ipv6Signed.headers[CLIENT_IP_HEADER],
        timestampHeader: ipv6Signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: ipv6Signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "GET",
        pathname: "/api/auth/get-session",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({
      valid: true,
      canonicalIp: "2001:db8::1",
      timestampSeconds: 1_700_000_000,
      matchedSecret: "current",
    });
  });

  it("constructs the exact newline-delimited payload", () => {
    expect(
      buildClientIpSignaturePayload({
        timestampSeconds: 1_700_000_000,
        method: "POST",
        pathname: "/api/auth/sign-up/email",
        canonicalIp: "203.0.113.42",
      }),
    ).toBe("v1\n1700000000\nPOST\n/api/auth/sign-up/email\n203.0.113.42");
  });

  it("rejects wrong methods, non-uppercase methods, and wrong pathnames", () => {
    const signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signature");

    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "GET",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-signature" });

    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "post",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-method" });

    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-up/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-signature" });

    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email?foo=bar",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-pathname" });
  });

  it("enforces ±30 second timestamp skew and strict integer syntax", () => {
    const signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signature");

    // +30s boundary is accepted.
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS + 30_000,
      }).valid,
    ).toBe(true);

    // -30s boundary (server behind proxy clock by 30s) is accepted.
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS - 30_000,
      }).valid,
    ).toBe(true);

    // Expired by 31s.
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS + 31_000,
      }),
    ).toEqual({ valid: false, reason: "timestamp-out-of-window" });

    // Future-dated by 31s.
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS - 31_000,
      }),
    ).toEqual({ valid: false, reason: "timestamp-out-of-window" });

    // Non-canonical timestamps rejected.
    for (const badTs of ["01700000000", "+1700000000", "1700000000.0", "abc"]) {
      expect(
        verifyClientIpSignature({
          ipHeader: signed.headers[CLIENT_IP_HEADER],
          timestampHeader: badTs,
          signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
          method: "POST",
          pathname: "/api/auth/sign-in/email",
          secret: SECRET_A,
          nowMs: BASE_NOW_MS,
        }),
      ).toEqual({ valid: false, reason: "invalid-timestamp" });
    }
  });

  it("rejects malformed signatures, duplicate headers, non-canonical IPs, and wrong secrets", () => {
    const signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signature");

    const validHex = signed.headers[CLIENT_IP_SIGNATURE_HEADER].slice(3);

    for (const badSig of [
      validHex,
      `v2=${validHex}`,
      `v1=${validHex.toUpperCase()}`,
      `v1=${validHex.slice(0, 62)}`,
      `v1=${validHex}aa`,
      `v1=${"z".repeat(64)}`,
    ]) {
      expect(
        verifyClientIpSignature({
          ipHeader: signed.headers[CLIENT_IP_HEADER],
          timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
          signatureHeader: badSig,
          method: "POST",
          pathname: "/api/auth/sign-in/email",
          secret: SECRET_A,
          nowMs: BASE_NOW_MS,
        }),
      ).toEqual({ valid: false, reason: "malformed-signature" });
    }

    // Wrong signature of valid format fails HMAC comparison cleanly.
    const flippedHex = `${validHex.startsWith("0") ? "1" : "0"}${validHex.slice(1)}`;
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: `v1=${flippedHex}`,
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-signature" });

    // Duplicate headers (array or comma-joined) rejected.
    expect(
      verifyClientIpSignature({
        ipHeader: ["203.0.113.42", "203.0.113.42"],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "duplicate-header" });

    expect(
      verifyClientIpSignature({
        ipHeader: "203.0.113.42,198.51.100.1",
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "duplicate-header" });

    // Non-canonical raw IP header rejected even if canonical form matches.
    expect(
      verifyClientIpSignature({
        ipHeader: "::ffff:203.0.113.42",
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "non-canonical-ip" });

    // Wrong verification secret fails.
    expect(
      verifyClientIpSignature({
        ipHeader: signed.headers[CLIENT_IP_HEADER],
        timestampHeader: signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_B,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-signature" });
  });

  it("supports zero-downtime secret rotation via previousSecret without throwing on malformed inputs", () => {
    const signedOld = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_A,
      nowMs: BASE_NOW_MS,
    });
    const signedNew = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_B,
      nowMs: BASE_NOW_MS,
    });
    if (!signedOld.ok || !signedNew.ok) throw new Error("expected signatures");

    expect(
      verifyClientIpSignature({
        ipHeader: signedOld.headers[CLIENT_IP_HEADER],
        timestampHeader: signedOld.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signedOld.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_B,
        previousSecret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({
      valid: true,
      canonicalIp: "203.0.113.42",
      timestampSeconds: 1_700_000_000,
      matchedSecret: "previous",
    });

    expect(
      verifyClientIpSignature({
        ipHeader: signedNew.headers[CLIENT_IP_HEADER],
        timestampHeader: signedNew.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signedNew.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_B,
        previousSecret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({
      valid: true,
      canonicalIp: "203.0.113.42",
      timestampSeconds: 1_700_000_000,
      matchedSecret: "current",
    });

    // Malformed secret or previousSecret returns invalid-secret safely.
    expect(
      verifyClientIpSignature({
        ipHeader: signedNew.headers[CLIENT_IP_HEADER],
        timestampHeader: signedNew.headers[CLIENT_IP_TIMESTAMP_HEADER],
        signatureHeader: signedNew.headers[CLIENT_IP_SIGNATURE_HEADER],
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_B,
        previousSecret: "short",
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ valid: false, reason: "invalid-secret" });

    expect(
      signClientIpRequest({
        ip: "invalid-ip",
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_A,
        nowMs: BASE_NOW_MS,
      }),
    ).toEqual({ ok: false, reason: "invalid-ip" });
  });
});
