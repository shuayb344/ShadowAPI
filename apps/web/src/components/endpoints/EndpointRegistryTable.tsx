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
      <div className="shadowapi-scrollbar overflow-x-auto">
        <table
          aria-label="Endpoints"
          className="w-full border-collapse text-left text-sm"
        >
          <thead>
            <tr className="border-b border-border bg-surface-elevated font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <th scope="col" className="px-2.5 py-3 font-medium sm:px-4">
                Name
              </th>
              <th
                scope="col"
                className="hidden px-2.5 py-3 font-medium sm:table-cell sm:px-4"
              >
                Public ID
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-2.5 py-3 font-medium sm:px-4"
              >
                Status
              </th>
              <th
                scope="col"
                className="hidden whitespace-nowrap px-2.5 py-3 font-medium xl:table-cell xl:px-4"
              >
                Created
              </th>
              <th
                scope="col"
                className="whitespace-nowrap px-2.5 py-3 text-right font-medium sm:px-4"
              >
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
                <td className="px-2.5 py-3 font-medium text-foreground sm:px-4 sm:py-3.5">
                  <span className="block max-w-[110px] break-words sm:max-w-[150px] xl:max-w-[260px] 2xl:max-w-sm">
                    {endpoint.name}
                  </span>
                </td>
                <td className="hidden px-2.5 py-3 sm:table-cell sm:px-4 sm:py-3.5">
                  <code
                    title={endpoint.publicId}
                    className="inline-block max-w-[140px] truncate align-middle border border-border bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground xl:max-w-[260px] 2xl:max-w-[340px]"
                  >
                    {endpoint.publicId}
                  </code>
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 sm:px-4 sm:py-3.5">
                  <Badge variant={endpoint.isEnabled ? "success" : "outline"}>
                    {endpoint.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </td>
                <td className="hidden whitespace-nowrap px-2.5 py-3 font-mono text-xs text-muted-foreground xl:table-cell xl:px-4 xl:py-3.5">
                  {formatEndpointCreatedDate(endpoint.createdAt)}
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 text-right sm:px-4 sm:py-3.5">
                  <Link
                    href={`/endpoints/${endpoint.id}`}
                    className="inline-flex h-9 items-center justify-center gap-1.5 border border-primary/45 bg-primary/10 px-3 text-xs font-semibold text-primary transition-colors duration-150 hover:border-primary hover:bg-primary/20 active:bg-primary/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:h-8"
                  >
                    <span>Details</span>
                    <svg
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="square"
                    >
                      <path d="M3 8H13M13 8L9 4M13 8L9 12" />
                    </svg>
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
