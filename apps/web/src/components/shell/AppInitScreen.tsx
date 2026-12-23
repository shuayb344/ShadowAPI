export interface AppInitScreenProps {
  message?: string;
  fullScreen?: boolean;
}

/**
 * Animated ShadowAPI session initialization screen featuring the hexagonal
 * BrandMark as an active signal-routing node with incoming/outgoing API paths.
 * Pure CSS/SVG motion respects `prefers-reduced-motion` and avoids SSR drift.
 */
export function AppInitScreen({
  message = "Loading session...",
  fullScreen = true,
}: AppInitScreenProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center bg-background px-4 py-12 text-foreground ${
        fullScreen ? "min-h-screen" : "flex-1"
      }`}
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <div className="relative flex w-full items-center justify-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 360 120"
            fill="none"
            className="h-28 w-full max-w-[360px]"
          >
            {/* Base structural routing paths */}
            <path
              d="M24 34 H104 L132 54 H152"
              stroke="var(--shadowapi-border)"
              strokeWidth="1.5"
              strokeLinecap="square"
            />
            <path
              d="M44 86 H104 L132 66 H152"
              stroke="var(--shadowapi-border)"
              strokeWidth="1.5"
              strokeLinecap="square"
            />
            <path
              d="M208 54 H228 L256 34 H336"
              stroke="var(--shadowapi-border)"
              strokeWidth="1.5"
              strokeLinecap="square"
            />
            <path
              d="M208 66 H228 L256 86 H316"
              stroke="var(--shadowapi-border)"
              strokeWidth="1.5"
              strokeLinecap="square"
            />

            {/* Animated signal packets along paths */}
            <path
              d="M24 34 H104 L132 54 H152"
              stroke="var(--shadowapi-primary)"
              strokeWidth="1.75"
              strokeLinecap="square"
              strokeDasharray="24 140"
              className="shadowapi-init-trace"
            />
            <path
              d="M44 86 H104 L132 66 H152"
              stroke="var(--shadowapi-primary)"
              strokeWidth="1.75"
              strokeLinecap="square"
              strokeDasharray="20 140"
              className="shadowapi-init-trace shadowapi-init-trace-delay-1"
            />
            <path
              d="M208 54 H228 L256 34 H336"
              stroke="var(--shadowapi-primary)"
              strokeWidth="1.75"
              strokeLinecap="square"
              strokeDasharray="24 140"
              className="shadowapi-init-trace shadowapi-init-trace-delay-2"
            />
            <path
              d="M208 66 H228 L256 86 H316"
              stroke="var(--shadowapi-primary)"
              strokeWidth="1.75"
              strokeLinecap="square"
              strokeDasharray="20 140"
              className="shadowapi-init-trace shadowapi-init-trace-delay-3"
            />

            {/* Terminal endpoint nodes */}
            <circle
              cx="24"
              cy="34"
              r="3"
              fill="var(--shadowapi-surface)"
              stroke="var(--shadowapi-border-strong)"
              strokeWidth="1.5"
            />
            <circle
              cx="24"
              cy="34"
              r="1.5"
              fill="var(--shadowapi-primary)"
              className="shadowapi-init-node"
            />

            <circle
              cx="44"
              cy="86"
              r="3"
              fill="var(--shadowapi-surface)"
              stroke="var(--shadowapi-border-strong)"
              strokeWidth="1.5"
            />
            <circle
              cx="44"
              cy="86"
              r="1.5"
              fill="var(--shadowapi-primary)"
              className="shadowapi-init-node shadowapi-init-trace-delay-1"
            />

            <circle
              cx="336"
              cy="34"
              r="3"
              fill="var(--shadowapi-surface)"
              stroke="var(--shadowapi-border-strong)"
              strokeWidth="1.5"
            />
            <circle
              cx="336"
              cy="34"
              r="1.5"
              fill="var(--shadowapi-primary)"
              className="shadowapi-init-node shadowapi-init-trace-delay-2"
            />

            <circle
              cx="316"
              cy="86"
              r="3"
              fill="var(--shadowapi-surface)"
              stroke="var(--shadowapi-border-strong)"
              strokeWidth="1.5"
            />
            <circle
              cx="316"
              cy="86"
              r="1.5"
              fill="var(--shadowapi-primary)"
              className="shadowapi-init-node shadowapi-init-trace-delay-3"
            />

            {/* Central ShadowAPI BrandMark hexagon */}
            <g transform="translate(152, 32) scale(2.3333)">
              <path
                d="M12 2L21 7V17L12 22L3 17V7L12 2Z"
                fill="var(--shadowapi-surface)"
                stroke="var(--shadowapi-primary)"
                strokeWidth="1.25"
              />
              <path
                d="M12 7L17 10V15L12 18L7 15V10L12 7Z"
                fill="var(--shadowapi-primary)"
                fillOpacity="0.22"
                stroke="var(--shadowapi-primary)"
                strokeWidth="1.15"
                className="shadowapi-init-core"
              />
            </g>
          </svg>
        </div>

        <div className="flex flex-col items-center gap-3">
          <span className="font-display text-2xl font-semibold tracking-tight text-foreground">
            ShadowAPI
          </span>

          <div
            aria-hidden="true"
            className="relative h-0.5 w-44 overflow-hidden bg-border"
          >
            <div className="shadowapi-init-beam h-full w-1/2 bg-primary" />
          </div>

          <div
            role="status"
            className="type-technical-label text-center text-muted-foreground"
          >
            {message}
          </div>
        </div>
      </div>
    </div>
  );
}
