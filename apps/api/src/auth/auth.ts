import { betterAuth } from "better-auth";
import {
  drizzleAdapter,
  type DB as DrizzleAdapterDB,
} from "@better-auth/drizzle-adapter";

import type { Database } from "../db/client.js";
import { VERIFIED_CLIENT_IP_HEADER } from "./client-ip-signature.js";
import type { AuthConfig, GoogleCredentials } from "./config.js";

/**
 * Builds a Better Auth instance backed by the supplied Drizzle database.
 *
 * This function owns nothing: it does not create a pool, it does not read
 * environment variables, and it does not take ownership of the connection.
 * The caller creates and manages the single PostgreSQL pool for the whole
 * process and passes the ready Drizzle instance in. This preserves the
 * single-pool-per-process architecture.
 *
 * Validation happens before the instance is created: the caller passes an
 * already-validated `AuthConfig` from `getAuthConfig()`. `BETTER_AUTH_SECRET`
 * is read only from that object and is never re-read from `process.env`, so
 * this module cannot run with a different secret than the one that was
 * validated.
 *
 * Better Auth reuses the supplied Drizzle instance; it reads table definitions
 * from the instance's schema (`db._.fullSchema`) and only issues queries when
 * an authentication request is actually handled. Constructing the instance
 * performs no database I/O.
 */
export function createAuth(db: Database, config: AuthConfig) {
  return betterAuth({
    secret: config.secret,
    baseURL: config.baseUrl,
    database: drizzleAdapter(db as unknown as DrizzleAdapterDB, {
      provider: "pg",
      schemaName: "auth",
    }),
    emailAndPassword: {
      enabled: true,
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
      ipAddress: {
        ipAddressHeaders: [VERIFIED_CLIENT_IP_HEADER],
      },
    },
    // Replaced by category-based Express rate limiting ahead of toNodeHandler.
    rateLimit: {
      enabled: false,
    },
    telemetry: {
      enabled: false,
    },
    ...(config.google ? { socialProviders: toSocialProviders(config.google) } : {}),
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Google sign-in is configured only when both credentials were validated. The
 * provider function is a lazy factory, so calling `createAuth` does not perform
 * network access or OAuth discovery; Better Auth invokes it when a provider is
 * actually needed.
 */
function toSocialProviders(credentials: GoogleCredentials) {
  return {
    google: () => ({
      clientId: credentials.clientId,
      clientSecret: credentials.clientSecret,
    }),
  };
}