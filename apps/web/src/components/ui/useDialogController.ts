"use client";

import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";

export interface UseDialogControllerOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  closeOnEscape: boolean;
  closeOnBackdropClick: boolean;
  hasDescription: boolean;
}

export interface DialogControllerResult {
  dialogRef: RefObject<HTMLDialogElement | null>;
  titleId: string;
  descriptionId: string | undefined;
  handleCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  handleMouseDown: (event: MouseEvent<HTMLDialogElement>) => void;
  handleClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

function isFocusableElement(element: unknown): element is HTMLElement {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  if (!element.isConnected) {
    return false;
  }
  if ("disabled" in element && Boolean((element as HTMLButtonElement).disabled)) {
    return false;
  }
  return element.getAttribute("aria-disabled") !== "true";
}

function restorePreviousFocus(previous: HTMLElement | null): void {
  if (!previous || !isFocusableElement(previous)) {
    return;
  }
  if (document.activeElement !== previous) {
    previous.focus();
  }
}

function parseMaxTransitionMs(dialog: HTMLDialogElement): number {
  if (typeof window === "undefined") {
    return 0;
  }

  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return 0;
  }

  const raw = window.getComputedStyle(dialog).transitionDuration;
  if (!raw) {
    return 0;
  }

  let maxMs = 0;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.endsWith("ms")) {
      const value = Number.parseFloat(trimmed);
      if (Number.isFinite(value) && value > maxMs) {
        maxMs = value;
      }
    } else if (trimmed.endsWith("s")) {
      const value = Number.parseFloat(trimmed) * 1000;
      if (Number.isFinite(value) && value > maxMs) {
        maxMs = value;
      }
    }
  }

  return maxMs;
}

/**
 * Synchronizes a controlled React `open` state with a native `<dialog>` element
 * via `showModal()` and `close()`, handling entry/exit transitions, Escape
 * cancellation, backdrop clicks (without false closes during text-selection
 * drags), and focus restoration.
 */
export function useDialogController({
  open,
  onOpenChange,
  closeOnEscape,
  closeOnBackdropClick,
  hasDescription,
}: UseDialogControllerOptions): DialogControllerResult {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const startedInsideRef = useRef(false);
  const closeCleanupRef = useRef<(() => void) | null>(null);

  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = hasDescription ? `${baseId}-description` : undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open) {
      closeCleanupRef.current?.();
      closeCleanupRef.current = null;
      dialog.removeAttribute("data-state");

      if (!dialog.open) {
        const active = document.activeElement;
        previousFocusRef.current =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
        dialog.showModal();
      }
      return;
    }

    if (!dialog.open) {
      return;
    }

    const finalizeClose = () => {
      closeCleanupRef.current = null;
      dialog.removeAttribute("data-state");
      if (dialog.open) {
        dialog.close();
      }
      restorePreviousFocus(previousFocusRef.current);
      previousFocusRef.current = null;
    };

    const durationMs = parseMaxTransitionMs(dialog);
    if (durationMs <= 0) {
      finalizeClose();
      return;
    }

    dialog.setAttribute("data-state", "closing");

    let settled = false;
    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.target === dialog && !settled) {
        settled = true;
        cleanup();
        finalizeClose();
      }
    };

    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        finalizeClose();
      }
    }, Math.ceil(durationMs) + 40);

    const cleanup = () => {
      dialog.removeEventListener("transitionend", handleTransitionEnd);
      window.clearTimeout(fallbackTimer);
    };

    dialog.addEventListener("transitionend", handleTransitionEnd);
    closeCleanupRef.current = cleanup;
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      closeCleanupRef.current?.();
      closeCleanupRef.current = null;
      if (dialog) {
        dialog.removeAttribute("data-state");
      }
      if (dialog?.open) {
        dialog.close();
        restorePreviousFocus(previousFocusRef.current);
        previousFocusRef.current = null;
      }
    };
  }, []);

  function handleCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    if (closeOnEscape) {
      onOpenChange(false);
    }
  }

  function handleMouseDown(event: MouseEvent<HTMLDialogElement>) {
    startedInsideRef.current = event.target !== dialogRef.current;
  }

  function handleClick(event: MouseEvent<HTMLDialogElement>) {
    const startedInside = startedInsideRef.current;
    startedInsideRef.current = false;

    if (startedInside || !closeOnBackdropClick) {
      return;
    }

    if (event.target === dialogRef.current) {
      onOpenChange(false);
    }
  }

  return {
    dialogRef,
    titleId,
    descriptionId,
    handleCancel,
    handleMouseDown,
    handleClick,
  };
}
