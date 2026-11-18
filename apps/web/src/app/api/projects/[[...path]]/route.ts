import { createManagementProxyHandler } from "../../../../lib/management-proxy";

// The API base URL is server-only config; a Node runtime keeps it out of any
// client bundle. Request bodies are limited to 8 MiB, and upstream response bodies
// are streamed directly to the browser.
export const runtime = "nodejs";

// Management responses must never be statically cached or cached per path.
export const dynamic = "force-dynamic";

const handleManagementProxyRequest = createManagementProxyHandler();

// Export the supported HTTP methods. Next.js rejects unexported methods for this route.
export const GET = handleManagementProxyRequest;
export const POST = handleManagementProxyRequest;
export const PATCH = handleManagementProxyRequest;
export const DELETE = handleManagementProxyRequest;
export const HEAD = handleManagementProxyRequest;
export const OPTIONS = handleManagementProxyRequest;
