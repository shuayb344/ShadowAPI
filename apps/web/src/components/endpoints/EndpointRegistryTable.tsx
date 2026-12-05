"use client";

import Link from "next/link";

import type { Endpoint } from "../../lib/api";
import { Badge } from "../ui/Badge";

export interface EndpointRegistryTableProps {
  endpoints: Endpoint[];
}

const DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatEndpointCreatedDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return DATE_FORMATTER.format(parsed);
}

export function EndpointRegistryTable({ endpoints }: EndpointRegistryTableProps) {
  return (
    <div className="border border-border bg-surface clip-angular">
      <div className="overflow-x-auto">
        <table
          aria-label="Endpoints"
          className="w-full min-w-[640px] border-collapse text-left text-sm"
        >
          <thead>
            <tr className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="px-4 py-3 font-medium">
                Name
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Public ID
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Status
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Created
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {endpoints.map((endpoint) => (
              <tr
                key={endpoint.id}
                className="transition-colors hover:bg-surface-elevated/60"
              >
                <td className="px-4 py-3.5 font-medium text-foreground">
                  {endpoint.name}
                </td>
                <td className="px-4 py-3.5">
                  <code className="border border-border bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    {endpoint.publicId}
                  </code>
                </td>
                <td className="px-4 py-3.5">
                  <Badge variant={endpoint.isEnabled ? "success" : "outline"}>
                    {endpoint.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </td>
                <td className="px-4 py-3.5 font-mono text-xs text-muted-foreground">
                  {formatEndpointCreatedDate(endpoint.createdAt)}
                </td>
                <td className="px-4 py-3.5 text-right">
                  <Link
                    href={`/endpoints/${endpoint.id}`}
                    className="inline-flex h-8 items-center border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/70 hover:text-primary"
                  >
                    Details
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
