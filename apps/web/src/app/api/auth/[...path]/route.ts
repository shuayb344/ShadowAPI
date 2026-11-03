import { createAuthProxyHandler } from "../../../../lib/auth-proxy";

// The API base URL is server-only config; a Node runtime keeps it out of any
// client bundle. Request and response bodies are buffered in this handler
// (request bodies are capped at 64 KiB), not streamed to the browser as they
// arrive.
export const runtime = "nodejs";

// Authentication responses must never be statically cached or cached per path.
export const dynamic = "force-dynamic";

const handleAuthProxyRequest = createAuthProxyHandler();

// Only the methods Better Auth needs are exported. Any other method is not
// forwarded: Next.js rejects unexported methods for this route.
export const GET = handleAuthProxyRequest;
export const POST = handleAuthProxyRequest;
export const OPTIONS = handleAuthProxyRequest;
