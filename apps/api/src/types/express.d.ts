import type { Auth } from "../auth/auth.js";

type BetterAuthSession = Auth["$Infer"]["Session"];

declare global {
  namespace Express {
    interface Request {
      user?: BetterAuthSession["user"];
      session?: BetterAuthSession["session"];
      /**
       * Correlation identifier assigned by the request-ID middleware. It is
       * for logging only and never affects authentication, authorization,
       * rate limiting, or routing.
       */
      id?: string;
    }
  }
}

export {};
