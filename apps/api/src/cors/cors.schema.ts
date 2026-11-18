import { z } from "zod";

import { canonicalizeOrigin } from "./cors.utils.js";

export const corsParamsSchema = z.strictObject({
  projectId: z.string().uuid("Invalid project ID format"),
  endpointId: z.string().uuid("Invalid endpoint ID format"),
});

export const corsSingleParamsSchema = z.strictObject({
  projectId: z.string().uuid("Invalid project ID format"),
  endpointId: z.string().uuid("Invalid endpoint ID format"),
  corsId: z.string().uuid("Invalid CORS ID format"),
});

export const createCorsRuleSchema = z
  .strictObject({
    origin: z
      .string({
        error: "Origin is required",
      })
      .trim()
      .superRefine((val, ctx) => {
        try {
          canonicalizeOrigin(val);
        } catch (err) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: err instanceof Error ? err.message : "Invalid origin",
          });
        }
      })
      .transform((val) => canonicalizeOrigin(val)),
    allowCredentials: z
      .boolean({
        error: "allowCredentials must be a boolean",
      })
      .default(false),
  })
  .superRefine((data, ctx) => {
    if (data.origin === "*" && data.allowCredentials) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allowCredentials"],
        message: "Credentials cannot be enabled when origin is '*'",
      });
    }
  });

export type CreateCorsRuleInput = z.infer<typeof createCorsRuleSchema>;
