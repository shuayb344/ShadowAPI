import { z } from "zod";

const MAX_RESPONSE_BODY_BYTES = 64 * 1024;

const SUPPORTED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

const BODYLESS_STATUS_CODES = new Set([204, 205, 304]);

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

function isBodylessStatusCode(statusCode: number): boolean {
  return BODYLESS_STATUS_CODES.has(statusCode);
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

const pathSchema = z
  .string()
  .regex(/^\//, { message: "Path must begin with '/'" })
  .refine((value) => !/[?#]/.test(value), {
    message: "Path must not contain a query string or fragment",
  })
  // eslint-disable-next-line no-control-regex
  .refine((value) => !/[\s\x00-\x1f\x7f]/.test(value), {
    message: "Path must not contain whitespace or control characters",
  });

const responseBodySchema = jsonValueSchema.superRefine((value, ctx) => {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    ctx.addIssue({
      code: "custom",
      message: "Response body must be JSON-serializable",
    });
    return;
  }

  if (serialized === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "Response body must be a JSON value",
    });
    return;
  }

  if (utf8ByteLength(serialized) > MAX_RESPONSE_BODY_BYTES) {
    ctx.addIssue({
      code: "custom",
      message: `Serialized response body must be at most ${MAX_RESPONSE_BODY_BYTES} bytes`,
    });
  }
});

/**
 * A bodyless status code (204, 205, or 304) must carry `responseBody: null`.
 * Non-null bodies are rejected rather than silently dropped or rewritten.
 */
export const mockEndpointConfigSchema = z
  .object({
    method: z.enum(SUPPORTED_METHODS),
    path: pathSchema,
    statusCode: z.number().int().min(200).max(599),
    responseBody: responseBodySchema,
    delayMs: z.number().int().min(0).max(10_000),
  })
  .strict()
  .superRefine((config, ctx) => {
    if (
      isBodylessStatusCode(config.statusCode) &&
      config.responseBody !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["responseBody"],
        message:
          "A bodyless status code (204, 205, 304) requires responseBody to be null",
      });
    }
  });

export type MockEndpointConfig = z.infer<typeof mockEndpointConfigSchema>;
