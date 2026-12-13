"use client";

import Link from "next/link";
import { ArrowRight, Play } from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { iconButtonClassName } from "../ui/IconButton";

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
    <section aria-label="Endpoints" className="border border-border bg-surface p-5">
      <div className="shadowapi-scrollbar w-full overflow-x-auto">
        <table
          aria-label="Endpoints"
          className="w-full border-collapse text-left text-sm"
        >
          <thead>
            <tr className="border-b border-border bg-surface-elevated text-left">
              <th scope="col" className="type-technical-label px-3 py-3 font-semibold">
                Name
              </th>
              <th
                scope="col"
                className="type-technical-label hidden px-3 py-3 font-semibold sm:table-cell"
              >
                Public ID
              </th>
              <th
                scope="col"
                className="type-technical-label px-3 py-3 whitespace-nowrap font-semibold"
              >
                Status
              </th>
              <th
                scope="col"
                className="type-technical-label hidden px-3 py-3 whitespace-nowrap font-semibold xl:table-cell"
              >
                Created
              </th>
              <th
                scope="col"
                className="type-technical-label px-3 py-3 text-right whitespace-nowrap font-semibold"
              >
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {endpoints.map((endpoint) => (
              <tr
                key={endpoint.id}
                className="transition-colors hover:bg-surface-hover"
              >
                <td className="px-3 py-3.5 font-medium text-foreground">
                  <Link
                    href={`/endpoints/${endpoint.id}`}
                    className="block max-w-[110px] break-words sm:max-w-[150px] xl:max-w-[260px] 2xl:max-w-sm"
                  >
                    {endpoint.name}
                  </Link>
                </td>
                <td className="hidden px-3 py-3.5 sm:table-cell">
                  <code
                    title={endpoint.publicId}
                    className="type-code inline-block max-w-[140px] truncate align-middle text-muted-foreground xl:max-w-[260px] 2xl:max-w-[340px]"
                  >
                    {endpoint.publicId}
                  </code>
                </td>
                <td className="px-3 py-3.5 whitespace-nowrap">
                  <Badge variant={endpoint.isEnabled ? "success" : "outline"}>
                    {endpoint.isEnabled ? "Enabled" : "Disabled"}
                  </Badge>
                </td>
                <td className="type-code hidden px-3 py-3.5 whitespace-nowrap text-muted-foreground xl:table-cell">
                  {formatEndpointCreatedDate(endpoint.createdAt)}
                </td>
                <td className="px-3 py-3.5 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-2">
                    <Link
                      href={`/tester?endpointId=${endpoint.id}`}
                      aria-label={`Test ${endpoint.name}`}
                      title={`Test ${endpoint.name}`}
                      className={iconButtonClassName("accent")}
                    >
                      <Play className="h-[15px] w-[15px]" aria-hidden="true" />
                    </Link>
                    <Link
                      href={`/endpoints/${endpoint.id}`}
                      aria-label={`Details for ${endpoint.name}`}
                      title={`Details for ${endpoint.name}`}
                      className={iconButtonClassName("neutral")}
                    >
                      <ArrowRight className="h-[15px] w-[15px]" aria-hidden="true" />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
