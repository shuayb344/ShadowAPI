import type { Auth } from "../auth/auth.js";

type BetterAuthSession = Auth["$Infer"]["Session"];

declare global {
  namespace Express {
    interface Request {
      user?: BetterAuthSession["user"];
      session?: BetterAuthSession["session"];
    }
  }
}

export {};
