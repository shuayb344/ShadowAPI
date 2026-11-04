/**
 * Root schema module for Drizzle ORM and Drizzle Kit.
 *
 * Exports all database schema definitions across schemas. Per ADR-016, Better
 * Auth owns the "auth" schema, while ShadowAPI application tables will reside
 * in the "public" schema.
 */
export * from "./auth-schema.js";
