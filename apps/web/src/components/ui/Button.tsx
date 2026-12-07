import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingText?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

const BASE_CLASSES =
  "inline-flex items-center justify-center gap-2 font-medium transition-colors duration-150 select-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-background font-semibold hover:bg-primary-hover active:bg-primary-hover clip-angular-sm",
  secondary:
    "bg-surface-elevated text-foreground border border-border-strong hover:border-primary/70 hover:bg-surface active:bg-surface",
  destructive:
    "bg-red-600/20 text-error border border-red-500/65 hover:bg-red-600/35 hover:border-red-400 hover:text-red-200 active:bg-red-600/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500",
  ghost:
    "bg-transparent text-muted-foreground hover:bg-surface-elevated hover:text-foreground active:bg-surface-elevated",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-4 text-sm",
  lg: "h-11 px-5 text-sm",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

function LoadingSpinner() {
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4 shrink-0 animate-spin"
      viewBox="0 0 24 24"
      fill="none"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3"
      />
      <path
        className="opacity-90"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
      />
    </svg>
  );
}

/**
 * Reusable ShadowAPI button supporting semantic variants, sizes, loading
 * announcements, decorative icons, and native HTML button attributes.
 */
export function Button({
  variant = "primary",
  size = "md",
  type = "button",
  loading = false,
  loadingText,
  leadingIcon,
  trailingIcon,
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={joinClasses(
        BASE_CLASSES,
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <LoadingSpinner />
      ) : (
        leadingIcon && (
          <span aria-hidden="true" className="inline-flex shrink-0 items-center">
            {leadingIcon}
          </span>
        )
      )}

      {loading && loadingText ? (
        <span role="status">{loadingText}</span>
      ) : (
        children
      )}

      {!loading && trailingIcon && (
        <span aria-hidden="true" className="inline-flex shrink-0 items-center">
          {trailingIcon}
        </span>
      )}
    </button>
  );
}
