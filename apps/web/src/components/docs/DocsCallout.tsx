import type { ReactNode } from "react";
import { AlertCircle, AlertTriangle, Info } from "lucide-react";

export type DocsCalloutVariant = "note" | "warning" | "limitation";

export interface DocsCalloutProps {
  variant?: DocsCalloutVariant;
  title?: string;
  children: ReactNode;
  className?: string;
}

const VARIANT_CONFIG: Record<
  DocsCalloutVariant,
  {
    defaultTitle: string;
    containerClasses: string;
    iconClasses: string;
    Icon: typeof Info;
  }
> = {
  note: {
    defaultTitle: "Note",
    containerClasses:
      "border-y border-r border-border border-l-2 border-l-info bg-info-bg/50",
    iconClasses: "text-info",
    Icon: Info,
  },
  warning: {
    defaultTitle: "Warning",
    containerClasses:
      "border-y border-r border-border border-l-2 border-l-warning bg-warning-bg/60",
    iconClasses: "text-warning",
    Icon: AlertTriangle,
  },
  limitation: {
    defaultTitle: "Limitation",
    containerClasses:
      "border-y border-r border-border border-l-2 border-l-border-strong bg-surface-elevated",
    iconClasses: "text-muted-foreground",
    Icon: AlertCircle,
  },
};

export function DocsCallout({
  variant = "note",
  title,
  children,
  className = "",
}: DocsCalloutProps) {
  const config = VARIANT_CONFIG[variant];
  const resolvedTitle = title ?? config.defaultTitle;
  const Icon = config.Icon;

  return (
    <aside
      aria-label={resolvedTitle}
      data-callout-variant={variant}
      className={`p-4 ${config.containerClasses} ${className}`}
    >
      <div className="flex items-start gap-3">
        <Icon
          aria-hidden="true"
          className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconClasses}`}
          strokeWidth={1.75}
        />
        <div className="min-w-0 space-y-1">
          <p className="font-display text-sm font-semibold text-foreground">
            {resolvedTitle}
          </p>
          <div className="text-sm leading-relaxed text-muted-foreground">
            {children}
          </div>
        </div>
      </div>
    </aside>
  );
}
