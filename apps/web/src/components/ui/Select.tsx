import { useId, type SelectHTMLAttributes } from "react";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
}

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Reusable ShadowAPI select extending native HTML `<select>` with accessible
 * label, description, error state, and optional placeholder option.
 */
export function Select({
  id,
  label,
  description,
  error,
  placeholder,
  required,
  disabled,
  className,
  children,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...rest
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const descriptionId = description ? `${selectId}-description` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;

  const describedBy =
    [descriptionId, errorId, ariaDescribedBy].filter(Boolean).join(" ") ||
    undefined;

  const isInvalid = ariaInvalid ?? (error ? true : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="block text-sm font-medium text-foreground"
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
        <select
          id={selectId}
          required={required}
          disabled={disabled}
          aria-invalid={isInvalid}
          aria-describedby={describedBy}
          className={joinClasses(
            "h-9 w-full appearance-none border bg-surface px-3 pr-9 text-sm text-foreground transition-colors duration-150 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            error
              ? "border-error focus:border-error"
              : "border-border-strong focus:border-primary",
            className,
          )}
          {...rest}
        >
          {placeholder !== undefined && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {children}
        </select>

        <svg
          aria-hidden="true"
          className="pointer-events-none absolute right-3 h-4 w-4 text-muted-foreground"
          viewBox="0 0 20 20"
          fill="none"
        >
          <path
            d="M6 8l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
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
