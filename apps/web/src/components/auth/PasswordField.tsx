"use client";

import { useId, useState, type ChangeEvent } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";

export interface PasswordFieldProps {
  id: string;
  name?: string;
  label: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
}

/**
 * Accessible password input with an integrated visibility toggle button.
 * Preserves the global `:focus-visible` outline on both the input and toggle.
 */
export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  disabled,
  required,
  minLength,
  autoComplete,
  placeholder = "••••••••",
  error,
  hint,
}: PasswordFieldProps) {
  const [showPassword, setShowPassword] = useState(false);
  const hintId = useId();
  const errorId = useId();

  const describedBy =
    [hint ? hintId : undefined, error ? errorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="w-full space-y-1.5">
      <label
        htmlFor={id}
        className="block break-words [overflow-wrap:anywhere] text-sm font-medium text-foreground"
      >
        {label}
        {required && (
          <span aria-hidden="true" className="ml-1 text-error">
            *
          </span>
        )}
      </label>

      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 inline-flex items-center text-muted-foreground"
        >
          <LockKeyhole
            aria-hidden="true"
            focusable="false"
            className="h-4 w-4"
            strokeWidth={1.75}
          />
        </span>

        <input
          id={id}
          name={name ?? id}
          type={showPassword ? "text" : "password"}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          placeholder={placeholder}
          className={`h-9 w-full border bg-surface pl-9 pr-11 text-sm text-foreground placeholder:text-muted-foreground/70 transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 ${
            error
              ? "border-error focus:border-error"
              : "border-border hover:border-border-strong focus:border-primary disabled:hover:border-border"
          }`}
        />

        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          disabled={disabled}
          aria-label={showPassword ? "Hide password" : "Show password"}
          aria-pressed={showPassword}
          className="absolute right-0.5 inline-flex h-9 w-9 cursor-pointer items-center justify-center text-muted-foreground transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-hover hover:text-foreground active:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:active:bg-transparent"
        >
          {showPassword ? (
            <EyeOff
              aria-hidden="true"
              focusable="false"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          ) : (
            <Eye
              aria-hidden="true"
              focusable="false"
              className="h-4 w-4"
              strokeWidth={1.75}
            />
          )}
        </button>
      </div>

      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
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
