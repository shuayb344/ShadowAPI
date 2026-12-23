import { useId, type InputHTMLAttributes, type ReactNode } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  description?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Reusable ShadowAPI text input extending native HTML `<input>` with
 * accessible label, description, validation error, and decorative icon support.
 */
export function Input({
  id,
  label,
  description,
  error,
  leadingIcon,
  trailingIcon,
  required,
  disabled,
  className,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...rest
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const descriptionId = description ? `${inputId}-description` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  const describedBy =
    [descriptionId, errorId, ariaDescribedBy].filter(Boolean).join(" ") ||
    undefined;

  const isInvalid = ariaInvalid ?? (error ? true : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block break-words [overflow-wrap:anywhere] text-sm font-medium text-foreground"
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-1 text-error">
              *
            </span>
          )}
        </label>
      )}

      <div className="relative flex items-center">
        {leadingIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 inline-flex items-center text-muted-foreground"
          >
            {leadingIcon}
          </span>
        )}

        <input
          id={inputId}
          required={required}
          disabled={disabled}
          aria-invalid={isInvalid}
          aria-describedby={describedBy}
          className={joinClasses(
            "h-9 w-full rounded-control border bg-surface px-3 text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50",
            error
              ? "border-error focus:border-error"
              : "border-border hover:border-border-strong focus:border-primary disabled:hover:border-border",
            Boolean(leadingIcon) && "pl-9",
            Boolean(trailingIcon) && "pr-9",
            className,
          )}
          {...rest}
        />

        {trailingIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 inline-flex items-center text-muted-foreground"
          >
            {trailingIcon}
          </span>
        )}
      </div>

      {description && (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-xs text-error">
          {error}
        </p>
      )}
    </div>
  );
}
