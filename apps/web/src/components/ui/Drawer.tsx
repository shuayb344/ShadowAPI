"use client";

import type { ReactNode } from "react";

import { Button } from "./Button";
import { useDialogController } from "./useDialogController";

export type DrawerSize = "sm" | "md" | "lg" | "xl";

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  eyebrow?: string;
  size?: DrawerSize;
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
  hideCloseButton?: boolean;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

const SIZE_CLASSES: Record<DrawerSize, string> = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-[680px]",
  xl: "max-w-[720px]",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Right-side slide-over drawer built on native HTML `<dialog>` (`showModal()`),
 * using ShadowAPI dark tokens, full viewport height, and an independently
 * scrollable body between sticky header and footer.
 */
export function Drawer({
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
}: DrawerProps) {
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
        "shadowapi-drawer-right my-0 mr-0 ml-auto h-dvh max-h-dvh w-full border-l-0 border-border bg-surface p-0 text-foreground shadow-overlay backdrop:bg-overlay sm:border-l",
        SIZE_CLASSES[size],
        className,
      )}
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1 space-y-1">
            {eyebrow && (
              <p className="type-technical-label">
                {eyebrow}
              </p>
            )}
            <h2
              id={titleId}
              className="font-display text-lg font-semibold break-words [overflow-wrap:anywhere] text-foreground"
            >
              {title}
            </h2>
            {description && (
              <p
                id={descriptionId}
                className="text-sm break-words [overflow-wrap:anywhere] text-muted-foreground"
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
              className="h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 px-0 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0"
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

        <div className="shadowapi-scrollbar flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {children}
        </div>

        {footer !== undefined && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-3 sm:px-6 sm:py-4">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
