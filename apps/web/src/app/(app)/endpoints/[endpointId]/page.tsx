import { resolveServerApiOrigin } from "../../../../lib/env";
import { EndpointDetailsClient } from "./EndpointDetailsClient";

export const dynamic = "force-dynamic";

export default function EndpointDetailsPage() {
  const apiBaseUrl = resolveServerApiOrigin(process.env);
  return <EndpointDetailsClient apiBaseUrl={apiBaseUrl} />;
}
