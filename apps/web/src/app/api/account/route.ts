import { createManagementProxyHandler } from "../../../lib/management-proxy";

// The API base URL is server-only config; a Node runtime keeps it out of any
// client bundle.
export const runtime = "nodejs";

// Management responses must never be statically cached or cached per path.
export const dynamic = "force-dynamic";

const handleAccountProxyRequest = createManagementProxyHandler(undefined, {
  basePath: "/api/account",
});

// Export supported HTTP methods. Next.js App Router rejects unexported methods
// for this route with 405 Method Not Allowed.
export const DELETE = handleAccountProxyRequest;
export const OPTIONS = handleAccountProxyRequest;
