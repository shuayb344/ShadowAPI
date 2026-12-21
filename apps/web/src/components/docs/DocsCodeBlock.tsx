"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { IconButton } from "../ui/IconButton";

export interface DocsCodeBlockProps {
  code: string;
  label?: string;
  copyLabel?: string;
  className?: string;
}

type CopyState = "idle" | "copied" | "failed";

export function DocsCodeBlock({
  code,
  label,
  copyLabel,
  className = "",
}: DocsCodeBlockProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const isMountedRef = useRef(true);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyRequestIdRef = useRef(0);
  const activeCodeRef = useRef(code);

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
    activeCodeRef.current = code;
    copyRequestIdRef.current += 1;
    setCopyState("idle");
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, [code]);

  async function handleCopy() {
    const targetCode = code;
    const requestId = ++copyRequestIdRef.current;

    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(targetCode);
      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeCodeRef.current !== targetCode
      ) {
        return;
      }
      setCopyState("copied");
    } catch {
      if (
        !isMountedRef.current ||
        copyRequestIdRef.current !== requestId ||
        activeCodeRef.current !== targetCode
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
        activeCodeRef.current === targetCode
      ) {
        setCopyState("idle");
      }
    }, 2000);
    resetTimerRef.current = timer;
  }

  const accessibleCopyLabel =
    copyLabel ?? (label ? `Copy ${label} snippet` : "Copy code snippet");

  return (
    <div
      className={`overflow-hidden border border-border bg-surface-inset ${className}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-elevated/70 px-3.5 py-1.5">
        <span className="font-mono text-xs text-muted-foreground">
          {label ?? "example"}
        </span>

        <div className="flex items-center gap-2">
          {copyState === "copied" && (
            <span
              role="status"
              aria-live="polite"
              className="text-xs font-medium text-success"
            >
              Copied
            </span>
          )}
          {copyState === "failed" && (
            <span
              role="status"
              aria-live="polite"
              className="text-xs font-medium text-error"
            >
              Copy failed
            </span>
          )}
          <IconButton
            tone="neutral"
            className="h-7 w-7"
            aria-label={accessibleCopyLabel}
            title={accessibleCopyLabel}
            onClick={() => void handleCopy()}
          >
            {copyState === "copied" ? (
              <Check
                className="h-[15px] w-[15px] text-success"
                aria-hidden="true"
              />
            ) : (
              <Copy className="h-[15px] w-[15px]" aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </div>

      <pre className="overflow-x-auto p-4 text-left">
        <code className="type-code block whitespace-pre text-foreground">
          {code}
        </code>
      </pre>
    </div>
  );
}
