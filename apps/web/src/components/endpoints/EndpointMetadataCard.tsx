"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { IconButton } from "../ui/IconButton";

export interface EndpointMetadataCardProps {
  endpoint: Endpoint;
}

const TIMESTAMP_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

export function formatEndpointTimestamp(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return TIMESTAMP_FORMATTER.format(parsed);
}

export function EndpointMetadataCard({ endpoint }: EndpointMetadataCardProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopyState("idle");
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [endpoint.id, endpoint.publicId]);

  async function handleCopyPublicId() {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(endpoint.publicId);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }

    resetTimerRef.current = setTimeout(() => {
      setCopyState("idle");
    }, 2000);
  }

  return (
    <section
      aria-labelledby="endpoint-metadata-heading"
      className="border border-border bg-surface p-5"
    >
      <div className="flex flex-col gap-2 border-b border-border pb-3 sm:flex-row sm:items-baseline sm:justify-between">
        <h2
          id="endpoint-metadata-heading"
          className="type-section-title text-foreground"
        >
          Endpoint Metadata
        </h2>

        <p className="type-supporting min-w-0 break-words sm:max-w-[55%] sm:text-right">
          Mock path:{" "}
          <code className="type-code inline-block max-w-full break-all text-foreground">
            /mock/{endpoint.publicId}
          </code>
        </p>
      </div>

      <dl className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 sm:col-span-2 lg:col-span-3">
          <dt className="type-technical-label">Public ID</dt>
          <dd className="mt-1.5 flex min-w-0 flex-wrap items-center gap-3">
            <span className="inline-flex w-fit min-w-0 max-w-full items-center gap-1 border border-border bg-surface-inset py-0 pl-2.5 pr-0.5">
              <code className="type-code min-w-0 break-all text-foreground">
                {endpoint.publicId}
              </code>
              <IconButton
                tone="neutral"
                className="h-7 w-7"
                aria-label="Copy public ID"
                title="Copy public ID"
                onClick={() => void handleCopyPublicId()}
              >
                {copyState === "copied" ? (
                  <Check className="h-[15px] w-[15px] text-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
                )}
              </IconButton>
            </span>
            {copyState === "copied" && (
              <span role="status" className="text-xs font-medium text-success">
                Copied
              </span>
            )}
            {copyState === "failed" && (
              <span role="status" className="text-xs font-medium text-error">
                Copy failed
              </span>
            )}
          </dd>
        </div>

        <div className="min-w-0 sm:col-span-2 lg:col-span-1">
          <dt className="type-technical-label">Endpoint ID</dt>
          <dd className="type-code mt-1.5 min-w-0 break-all text-muted-foreground">
            {endpoint.id}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="type-technical-label">Created</dt>
          <dd className="type-code mt-1.5 text-foreground">
            {formatEndpointTimestamp(endpoint.createdAt)}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="type-technical-label">Updated</dt>
          <dd className="type-code mt-1.5 text-foreground">
            {formatEndpointTimestamp(endpoint.updatedAt)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
