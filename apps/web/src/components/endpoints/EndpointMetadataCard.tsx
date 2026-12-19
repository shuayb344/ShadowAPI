"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

import type { Endpoint } from "../../lib/api";
import { buildMockBaseUrl } from "../../lib/mock-url";
import { IconButton, iconButtonClassName } from "../ui/IconButton";

export interface EndpointMetadataCardProps {
  endpoint: Endpoint;
  apiBaseUrl?: string | null;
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

type CopyState = "idle" | "copied" | "failed";

function useClipboardCopy(resetKey: string) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const copyRequestIdRef = useRef(0);
  const activeResetKeyRef = useRef(resetKey);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      copyRequestIdRef.current += 1;
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    activeResetKeyRef.current = resetKey;
    copyRequestIdRef.current += 1;
    setCopyState("idle");
    return () => {
      if (resetTimerRef.current !== null) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [resetKey]);

  async function copy(text: string) {
    const targetResetKey = resetKey;
    const requestId = ++copyRequestIdRef.current;

    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeResetKeyRef.current !== targetResetKey
      ) {
        return;
      }
      setCopyState("copied");
    } catch {
      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeResetKeyRef.current !== targetResetKey
      ) {
        return;
      }
      setCopyState("failed");
    }

    const timer = setTimeout(() => {
      if (resetTimerRef.current === timer) {
        resetTimerRef.current = null;
      }
      if (
        isMountedRef.current &&
        copyRequestIdRef.current === requestId &&
        activeResetKeyRef.current === targetResetKey
      ) {
        setCopyState("idle");
      }
    }, 2000);
    resetTimerRef.current = timer;
  }

  return { copyState, copy };
}

export function EndpointMetadataCard({
  endpoint,
  apiBaseUrl = null,
}: EndpointMetadataCardProps) {
  const resetKey = `${endpoint.id}:${endpoint.publicId}:${apiBaseUrl ?? ""}`;
  const publicIdCopy = useClipboardCopy(resetKey);
  const mockUrlCopy = useClipboardCopy(resetKey);
  const { url: mockBaseUrl, isAbsoluteHttpUrl } = buildMockBaseUrl(
    apiBaseUrl,
    endpoint.publicId,
  );

  return (
    <section
      aria-labelledby="endpoint-metadata-heading"
      className="border border-border bg-surface p-5"
    >
      <div className="border-b border-border pb-3">
        <h2
          id="endpoint-metadata-heading"
          className="type-section-title text-foreground"
        >
          Endpoint Metadata
        </h2>
      </div>

      <dl className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0 sm:col-span-2 lg:col-span-3">
          <dt className="type-technical-label">Mock Base URL</dt>
          <dd className="mt-1.5 space-y-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <span className="inline-flex w-fit min-w-0 max-w-full items-center gap-1 border border-border bg-surface-inset py-0 pl-2.5 pr-0.5">
                <code className="type-code min-w-0 break-all text-foreground">
                  {mockBaseUrl}
                </code>
                <IconButton
                  tone="neutral"
                  className="h-7 w-7"
                  aria-label="Copy mock base URL"
                  title="Copy mock base URL"
                  onClick={() => void mockUrlCopy.copy(mockBaseUrl)}
                >
                  {mockUrlCopy.copyState === "copied" ? (
                    <Check
                      className="h-[15px] w-[15px] text-success"
                      aria-hidden="true"
                    />
                  ) : (
                    <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
                  )}
                </IconButton>
                {isAbsoluteHttpUrl && (
                  <a
                    href={mockBaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open mock base URL"
                    title="Open mock base URL"
                    className={iconButtonClassName("neutral", "h-7 w-7")}
                  >
                    <ExternalLink
                      className="h-[15px] w-[15px]"
                      aria-hidden="true"
                    />
                  </a>
                )}
              </span>
              {mockUrlCopy.copyState === "copied" && (
                <span role="status" className="text-xs font-medium text-success">
                  Copied!
                </span>
              )}
              {mockUrlCopy.copyState === "failed" && (
                <span role="status" className="text-xs font-medium text-error">
                  Copy failed
                </span>
              )}
            </div>
            <p className="type-supporting">
              Route paths are appended to this base URL.
            </p>
          </dd>
        </div>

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
                onClick={() => void publicIdCopy.copy(endpoint.publicId)}
              >
                {publicIdCopy.copyState === "copied" ? (
                  <Check
                    className="h-[15px] w-[15px] text-success"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
                )}
              </IconButton>
            </span>
            {publicIdCopy.copyState === "copied" && (
              <span role="status" className="text-xs font-medium text-success">
                Copied
              </span>
            )}
            {publicIdCopy.copyState === "failed" && (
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
