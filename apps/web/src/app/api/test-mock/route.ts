import {
  executeTestRequest,
  MAX_INCOMING_ENVELOPE_BYTES,
  TestMockRequest,
  TestRunnerConfigError,
  TestRunnerPayloadTooLargeError,
  TestRunnerValidationError,
} from "../../../lib/test-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

export async function POST(request: Request): Promise<Response> {
  const readResult = await readIncomingRequestStream(request);
  if (!readResult.ok) {
    return Response.json(
      { error: readResult.status === 413 ? "Payload Too Large" : "Bad Request", message: readResult.message },
      { status: readResult.status, headers: { "cache-control": "no-store" } },
    );
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(readResult.rawText);
  } catch {
    return Response.json(
      { error: "Bad Request", message: "Invalid JSON payload" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  if (typeof parsedPayload !== "object" || parsedPayload === null || Array.isArray(parsedPayload)) {
    return Response.json(
      { error: "Bad Request", message: "Request payload must be a JSON object" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const payload = parsedPayload as Partial<TestMockRequest>;

  try {
    const result = await executeTestRequest({
      request: payload as TestMockRequest,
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
      return Response.json(
        { error: "Bad Request", message: error.message },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    if (error instanceof TestRunnerPayloadTooLargeError) {
      return Response.json(
        { error: "Payload Too Large", message: error.message },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }

    if (error instanceof TestRunnerConfigError) {
      console.error("Test runner configuration error:", error.message);
      return Response.json(
        { error: "Internal Server Error", message: "Test runner is not configured" },
        { status: 500, headers: { "cache-control": "no-store" } },
      );
    }

    console.error("Unhandled test runner error:", error instanceof Error ? error.message : error);
    return Response.json(
      { error: "Internal Server Error", message: "Failed to execute mock test request" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
