import type { HTMLAttributes, ReactNode } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";

export type AlertVariant = "success" | "info" | "warning" | "error";

export interface AlertProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  variant?: AlertVariant;
  title?: ReactNode;
  description?: ReactNode;
  hideIcon?: boolean;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  success: "border-success-border bg-success-bg text-success",
  info: "border-info-border bg-info-bg text-info",
  warning: "border-warning-border bg-warning-bg text-warning",
  error: "border-error-border bg-error-bg text-error",
};

const VARIANT_ICONS: Record<AlertVariant, typeof Info> = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
};

function joinClasses(...classes: Array<string | undefined | false>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Reusable inline feedback and status alert built on ShadowAPI semantic
 * status triples (`text-*`, `bg-*-bg`, `border-*-border`).
 *
 * Uses `role="alert"` for urgent `error` messages and `role="status"` for
 * non-urgent `success`, `info`, and `warning` messages by default.
 */
export function Alert({
  variant = "info",
  title,
  description,
  hideIcon = false,
  role,
  className,
  children,
  ...rest
}: AlertProps) {
  const Icon = VARIANT_ICONS[variant];
  const resolvedRole =
    role !== undefined ? role : variant === "error" ? "alert" : "status";
  const bodyContent = children ?? description;

  return (
    <div
      role={resolvedRole}
      className={joinClasses(
        "flex items-start gap-3 border px-4 py-3 text-sm",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...rest}
    >
      {!hideIcon && (
        <Icon
          aria-hidden="true"
          focusable="false"
          className="mt-0.5 h-4 w-4 shrink-0"
          strokeWidth={1.75}
        />
      )}

      <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        {title !== undefined && title !== null && (
          <p className="font-sans text-sm font-semibold leading-5">{title}</p>
        )}
        {bodyContent !== undefined && bodyContent !== null && (
          <div
            className={joinClasses(
              "font-sans text-sm leading-5",
              title !== undefined && title !== null && "mt-1",
            )}
          >
            {bodyContent}
          </div>
        )}
      </div>
    </div>
  );
}
