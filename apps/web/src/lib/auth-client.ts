import { createAuthClient } from "better-auth/react";

/**
 * Shared Better Auth client instance for the Next.js frontend.
 *
 * Configured without an explicit `baseURL` so all requests default to the
 * same-origin `/api/auth/*` path. Requests from the browser stay first-party
 * and are forwarded to the Express API through the Next.js proxy route at
 * `apps/web/src/app/api/auth/[...path]/route.ts` per ADR-004.
 *
 * `changePassword` and `listAccounts` are real Better Auth actions backed by
 * the server's `emailAndPassword` configuration and account records. The
 * server only registers the Google provider when Google credentials exist,
 * and `listAccounts` reports what is actually linked for the signed-in user.
 */
export const authClient = createAuthClient();

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
  changePassword,
  listAccounts,
} = authClient;
