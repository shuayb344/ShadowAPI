"use client";

import { useEffect, useRef, useState } from "react";

import type { Endpoint } from "../../lib/api";
import { Button } from "../ui/Button";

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
      className="border border-border bg-surface p-6 clip-angular"
    >
      <div className="flex flex-col gap-2 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Identity & Routing
          </p>
          <h2
            id="endpoint-metadata-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            Endpoint Metadata
          </h2>
        </div>

        <p className="min-w-0 break-words font-mono text-xs text-muted-foreground sm:max-w-[55%] sm:text-right">
          Mock path:{" "}
          <code className="inline-block max-w-full break-all border border-border bg-background px-2 py-0.5 text-foreground">
            /mock/{endpoint.publicId}
          </code>
        </p>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0 border border-border bg-surface-elevated p-4">
          <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Public ID
          </dt>
          <dd className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <code className="max-w-full break-all border border-border bg-background px-2 py-1 font-mono text-xs text-foreground">
              {endpoint.publicId}
            </code>
            <div className="flex items-center gap-2">
              {copyState === "copied" && (
                <span role="status" className="font-mono text-xs text-success">
                  Copied
                </span>
              )}
              {copyState === "failed" && (
                <span role="status" className="font-mono text-xs text-error">
                  Copy failed
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="h-9 sm:h-8"
                aria-label="Copy public ID"
                onClick={() => void handleCopyPublicId()}
              >
                Copy Public ID
              </Button>
            </div>
          </dd>
        </div>

        <div className="min-w-0 border border-border bg-surface-elevated p-4">
          <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Endpoint ID
          </dt>
          <dd className="mt-2 break-all font-mono text-xs text-muted-foreground">
            {endpoint.id}
          </dd>
        </div>

        <div className="border border-border bg-surface-elevated p-4">
          <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Created
          </dt>
          <dd className="mt-2 font-mono text-xs text-foreground">
            {formatEndpointTimestamp(endpoint.createdAt)}
          </dd>
        </div>

        <div className="border border-border bg-surface-elevated p-4">
          <dt className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Updated
          </dt>
          <dd className="mt-2 font-mono text-xs text-foreground">
            {formatEndpointTimestamp(endpoint.updatedAt)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
