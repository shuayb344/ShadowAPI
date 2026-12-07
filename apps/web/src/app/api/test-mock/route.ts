import {
  executeTestRequest,
  MAX_INCOMING_ENVELOPE_BYTES,
  resolveApiBaseUrl,
  TestMockExecutionResult,
  TestMockRequest,
  TestRunnerConfigError,
  TestRunnerPayloadTooLargeError,
  TestRunnerValidationError,
  validateEndpointPublicId,
  validateTestRequestPayload,
  validateUuid,
} from "../../../lib/test-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const OWNERSHIP_CHECK_TIMEOUT_MS = 10_000;

function jsonErrorResponse(status: number, error: string, message: string): Response {
  return Response.json(
    { error, message },
    { status, headers: { "cache-control": "no-store" } },
  );
}

function abortedExecutionResponse(durationMs: number = 0): Response {
  const result: TestMockExecutionResult = {
    outcome: "aborted",
    statusCode: null,
    statusText: null,
    headers: [],
    body: null,
    durationMs: Math.max(0, Math.round(durationMs)),
    error: "Request was cancelled by client",
  };
  return Response.json(result, {
    status: 499,
    headers: { "cache-control": "no-store" },
  });
}

/**
 * Reads the incoming HTTP request stream with an active byte budget.
 * Enforces the 8 MiB envelope ceiling BEFORE attempting JSON parsing.
 */
async function readIncomingRequestStream(
  request: Request,
): Promise<{ ok: true; rawText: string } | { ok: false; status: number; message: string }> {
  if (request.body === null) {
    return { ok: false, status: 400, message: "Request body cannot be empty" };
  }

  // Check declared content-length header if provided
  const declaredLength = request.headers.get("content-length")?.trim();
  if (declaredLength && /^\d+$/.test(declaredLength)) {
    if (Number(declaredLength) > MAX_INCOMING_ENVELOPE_BYTES) {
      return {
        ok: false,
        status: 413,
        message: `Request envelope exceeds maximum allowed size of ${MAX_INCOMING_ENVELOPE_BYTES} bytes (8 MiB)`,
      };
    }
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      receivedBytes += value.byteLength;
      if (receivedBytes > MAX_INCOMING_ENVELOPE_BYTES) {
        await reader.cancel().catch(() => undefined);
        return {
          ok: false,
          status: 413,
          message: `Request envelope exceeds maximum allowed size of ${MAX_INCOMING_ENVELOPE_BYTES} bytes (8 MiB)`,
        };
      }

      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, status: 400, message: "Failed to read incoming request stream" };
  }

  const combined = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, rawText: new TextDecoder("utf-8").decode(combined) };
}

type OwnershipVerificationResult =
  | { ok: true; publicId: string }
  | { ok: false; response: Response };

function classifyVerificationFailure({
  error,
  clientSignal,
  timeoutSignal,
  elapsedMs,
  fallbackMessage,
  fallbackLog,
}: {
  error: unknown;
  clientSignal: AbortSignal;
  timeoutSignal: AbortSignal;
  elapsedMs: number;
  fallbackMessage: string;
  fallbackLog: string;
}): Response {
  if (clientSignal.aborted) {
    return abortedExecutionResponse(elapsedMs);
  }

  if (
    timeoutSignal.aborted ||
    (error instanceof DOMException && error.name === "TimeoutError")
  ) {
    console.error("Test runner endpoint verification timed out");
    return jsonErrorResponse(504, "Gateway Timeout", "Endpoint verification timed out");
  }

  console.error(fallbackLog);
  return jsonErrorResponse(502, "Bad Gateway", fallbackMessage);
}

/**
 * Verifies the caller's Better Auth session and endpoint ownership via Express,
 * returning the authoritative `endpoint.publicId` from the backend database.
 */
async function verifyEndpointOwnership({
  baseUrl,
  projectId,
  endpointId,
  cookieHeader,
  clientSignal,
}: {
  baseUrl: URL;
  projectId: string;
  endpointId: string;
  cookieHeader: string;
  clientSignal: AbortSignal;
}): Promise<OwnershipVerificationResult> {
  const endpointUrl = new URL(
    `/api/projects/${encodeURIComponent(projectId)}/endpoints/${encodeURIComponent(endpointId)}`,
    baseUrl,
  );

  const startTime = performance.now();
  const timeoutSignal = AbortSignal.timeout(OWNERSHIP_CHECK_TIMEOUT_MS);
  const combinedSignal = AbortSignal.any([clientSignal, timeoutSignal]);

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(endpointUrl.toString(), {
      method: "GET",
      headers: {
        accept: "application/json",
        cookie: cookieHeader,
      },
      redirect: "manual",
      cache: "no-store",
      signal: combinedSignal,
    });
  } catch (error: unknown) {
    return {
      ok: false,
      response: classifyVerificationFailure({
        error,
        clientSignal,
        timeoutSignal,
        elapsedMs: performance.now() - startTime,
        fallbackMessage: "Failed to verify endpoint ownership",
        fallbackLog: "Test runner endpoint verification failed",
      }),
    };
  }

  if (clientSignal.aborted) {
    await upstreamResponse.body?.cancel().catch(() => undefined);
    return { ok: false, response: abortedExecutionResponse(performance.now() - startTime) };
  }

  if (upstreamResponse.status === 401) {
    await upstreamResponse.body?.cancel().catch(() => undefined);
    return {
      ok: false,
      response: jsonErrorResponse(401, "Unauthorized", "Authentication required"),
    };
  }

  if (upstreamResponse.status === 404) {
    await upstreamResponse.body?.cancel().catch(() => undefined);
    return {
      ok: false,
      response: jsonErrorResponse(404, "Not Found", "Resource not found"),
    };
  }

  if (upstreamResponse.status !== 200) {
    await upstreamResponse.body?.cancel().catch(() => undefined);
    console.error("Unexpected endpoint verification status:", upstreamResponse.status);
    return {
      ok: false,
      response: jsonErrorResponse(502, "Bad Gateway", "Failed to verify endpoint ownership"),
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = await upstreamResponse.json();
  } catch (error: unknown) {
    return {
      ok: false,
      response: classifyVerificationFailure({
        error,
        clientSignal,
        timeoutSignal,
        elapsedMs: performance.now() - startTime,
        fallbackMessage: "Invalid endpoint verification response",
        fallbackLog: "Invalid JSON from endpoint verification response",
      }),
    };
  }

  const endpointRecord =
    typeof parsedBody === "object" && parsedBody !== null && !Array.isArray(parsedBody)
      ? (parsedBody as { endpoint?: unknown }).endpoint
      : undefined;

  if (typeof endpointRecord !== "object" || endpointRecord === null || Array.isArray(endpointRecord)) {
    console.error("Missing endpoint object in verification response");
    return {
      ok: false,
      response: jsonErrorResponse(502, "Bad Gateway", "Invalid endpoint verification response"),
    };
  }

  const record = endpointRecord as {
    id?: unknown;
    projectId?: unknown;
    publicId?: unknown;
  };

  if (record.id !== endpointId || record.projectId !== projectId) {
    console.error("Mismatched endpoint identifiers in verification response");
    return {
      ok: false,
      response: jsonErrorResponse(502, "Bad Gateway", "Invalid endpoint verification response"),
    };
  }

  try {
    const verifiedPublicId = validateEndpointPublicId(record.publicId);
    return { ok: true, publicId: verifiedPublicId };
  } catch {
    console.error("Invalid endpoint publicId in verification response");
    return {
      ok: false,
      response: jsonErrorResponse(502, "Bad Gateway", "Invalid endpoint verification response"),
    };
  }
}

export async function POST(request: Request): Promise<Response> {
  const cookieHeader = request.headers.get("cookie")?.trim();
  if (!cookieHeader) {
    return jsonErrorResponse(401, "Unauthorized", "Authentication required");
  }

  if (request.signal.aborted) {
    return abortedExecutionResponse(0);
  }

  const readResult = await readIncomingRequestStream(request);
  if (request.signal.aborted) {
    return abortedExecutionResponse(0);
  }

  if (!readResult.ok) {
    return jsonErrorResponse(
      readResult.status,
      readResult.status === 413 ? "Payload Too Large" : "Bad Request",
      readResult.message,
    );
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(readResult.rawText);
  } catch {
    return jsonErrorResponse(400, "Bad Request", "Invalid JSON payload");
  }

  if (typeof parsedPayload !== "object" || parsedPayload === null || Array.isArray(parsedPayload)) {
    return jsonErrorResponse(400, "Bad Request", "Request payload must be a JSON object");
  }

  const payload = parsedPayload as {
    projectId?: unknown;
    endpointId?: unknown;
    path?: unknown;
    method?: unknown;
    query?: unknown;
    headers?: unknown;
    body?: unknown;
  };

  try {
    const projectId = validateUuid(payload.projectId, "projectId");
    const endpointId = validateUuid(payload.endpointId, "endpointId");
    const validatedFields = validateTestRequestPayload(payload);

    const baseUrl = resolveApiBaseUrl(process.env.API_BASE_URL);

    const verification = await verifyEndpointOwnership({
      baseUrl,
      projectId,
      endpointId,
      cookieHeader,
      clientSignal: request.signal,
    });
    if (!verification.ok) {
      return verification.response;
    }

    // Always construct the mock execution target from the Express-verified publicId,
    // never from any browser-supplied endpointPublicId.
    const verifiedRequest: TestMockRequest = {
      ...validatedFields,
      endpointPublicId: verification.publicId,
    };

    const result = await executeTestRequest({
      request: verifiedRequest,
      clientSignal: request.signal,
    });

    if (request.signal.aborted || result.outcome === "aborted") {
      return Response.json(result, {
        status: 499,
        headers: { "cache-control": "no-store" },
      });
    }

    return Response.json(result, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  } catch (error: unknown) {
    if (error instanceof TestRunnerValidationError) {
      return jsonErrorResponse(400, "Bad Request", error.message);
    }

    if (error instanceof TestRunnerPayloadTooLargeError) {
      return jsonErrorResponse(413, "Payload Too Large", error.message);
    }

    if (error instanceof TestRunnerConfigError) {
      console.error("Test runner configuration error:", error.message);
      return jsonErrorResponse(500, "Internal Server Error", "Test runner is not configured");
    }

    console.error("Unhandled test runner error:", error instanceof Error ? error.message : error);
    return jsonErrorResponse(500, "Internal Server Error", "Failed to execute mock test request");
  }
}
