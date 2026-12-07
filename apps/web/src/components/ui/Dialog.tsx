"use client";

import type { ReactNode } from "react";

import { Button } from "./Button";
import { useDialogController } from "./useDialogController";

export type DialogSize = "sm" | "md" | "lg";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  eyebrow?: string;
  size?: DialogSize;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
  hideCloseButton?: boolean;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Centered modal dialog built on native HTML `<dialog>` (`showModal()`),
 * using ShadowAPI dark tokens, sticky header/footer, and scrollable body.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  eyebrow,
  size = "md",
  closeOnEscape = true,
  closeOnBackdropClick = true,
  hideCloseButton = false,
  footer,
  className,
  children,
}: DialogProps) {
  const {
    dialogRef,
    titleId,
    descriptionId,
    handleCancel,
    handleMouseDown,
    handleClick,
  } = useDialogController({
    open,
    onOpenChange,
    closeOnEscape,
    closeOnBackdropClick,
    hasDescription: Boolean(description),
  });

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={handleCancel}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      className={joinClasses(
        "m-auto w-[calc(100%-2rem)] border border-border-strong bg-surface-elevated p-0 text-foreground shadow-2xl backdrop:bg-background/80",
        SIZE_CLASSES[size],
        className,
      )}
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1 space-y-1">
            {eyebrow && (
              <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                {eyebrow}
              </p>
            )}
            <h2
              id={titleId}
              className="break-words font-display text-lg font-semibold text-foreground"
            >
              {title}
            </h2>
            {description && (
              <p
                id={descriptionId}
                className="break-words text-sm text-muted-foreground"
              >
                {description}
              </p>
            )}
          </div>

          {!hideCloseButton && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Close"
              onClick={() => onOpenChange(false)}
              className="h-9 min-h-[36px] min-w-[36px] shrink-0 sm:h-8 sm:min-h-0 sm:min-w-0"
              leadingIcon={
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  viewBox="0 0 20 20"
                  fill="none"
                >
                  <path
                    d="M5 5l10 10M15 5L5 15"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="square"
                  />
                </svg>
              }
            />
          )}
        </div>

        <div className="shadowapi-scrollbar flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          {children}
        </div>

        {footer !== undefined && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-4 sm:px-6">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
