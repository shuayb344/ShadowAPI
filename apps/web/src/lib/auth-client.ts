import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

/**
 * Shared Better Auth client instance for the Next.js frontend.
 *
 * Configured without an explicit `baseURL` so all requests default to the
 * same-origin `/api/auth/*` path. Requests from the browser stay first-party
 * and are forwarded to the Express API through the Next.js proxy route at
 * `apps/web/src/app/api/auth/[...path]/route.ts` per ADR-004.
 *
 * `oauthProviderClient()` preserves signed `oauth_query` parameters from the
 * browser URL on authentication POST requests so OAuth login/signup flows
 * continue cleanly via Better Auth's redirect response.
 */
export const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
  changePassword,
  listAccounts,
} = authClient;
