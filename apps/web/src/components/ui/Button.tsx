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
  "inline-flex items-center justify-center gap-2 font-medium transition-colors duration-150 motion-reduce:transition-none select-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground font-semibold hover:bg-primary-hover active:bg-primary-hover disabled:hover:bg-primary disabled:active:bg-primary clip-angular-sm",
  secondary:
    "bg-surface-elevated text-foreground border border-border-strong hover:bg-surface-hover active:bg-surface-hover disabled:hover:bg-surface-elevated disabled:active:bg-surface-elevated",
  destructive:
    "bg-destructive-bg text-destructive border border-destructive-border hover:border-destructive active:border-destructive disabled:hover:border-destructive-border disabled:active:border-destructive-border",
  ghost:
    "bg-transparent text-muted-foreground hover:bg-surface-hover hover:text-foreground active:bg-surface-hover disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-4 text-sm",
  lg: "h-11 px-5 text-sm",
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

export interface ButtonClassNameOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

/**
 * Shared classes for button-styled controls and navigation links (`<Link>` / `<a>`).
 * Keeps primary cut-corner, secondary, destructive, and ghost surfaces aligned with `Button`.
 */
export function buttonClassName({
  variant = "primary",
  size = "md",
  className,
}: ButtonClassNameOptions = {}): string {
  return joinClasses(
    BASE_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    className,
  );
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
      className={buttonClassName({ variant, size, className })}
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
