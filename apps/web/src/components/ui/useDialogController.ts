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

/**
 * Synchronizes a controlled React `open` state with a native `<dialog>` element
 * via `showModal()` and `close()`, handling Escape cancellation, backdrop
 * clicks (without false closes during text-selection drags), and focus restoration.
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

  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = hasDescription ? `${baseId}-description` : undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open) {
      if (!dialog.open) {
        const active = document.activeElement;
        previousFocusRef.current =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      restorePreviousFocus(previousFocusRef.current);
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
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
