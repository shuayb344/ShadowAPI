export interface MobileNavIconProps {
  open: boolean;
}

/**
 * Shared 24×24 branching-node navigation icon with animated open/close state,
 * used by both the authenticated Topbar and public PublicHeader mobile triggers.
 */
export function MobileNavIcon({ open }: MobileNavIconProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      className="h-6 w-6"
    >
      {/* Closed state: branching-path / connected-node routing mark */}
      <g
        className={`transition-all duration-200 ease-out motion-reduce:transition-none ${
          open ? "scale-75 opacity-0" : "scale-100 opacity-100"
        }`}
        style={{ transformOrigin: "12px 12px" }}
      >
        <path
          d="M7 10.5L12 6H17.25"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M7.25 12H17.25"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
        />
        <path
          d="M7 13.5L12 18H17.25"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="5" cy="12" r="2.25" className="fill-primary" />
        <circle cx="19" cy="6" r="1.75" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="19" cy="12" r="1.75" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="19" cy="18" r="1.75" stroke="currentColor" strokeWidth="1.6" />
      </g>

      {/* Open state: geometric close crosshair with central accent node */}
      <g
        className={`transition-all duration-200 ease-out motion-reduce:transition-none ${
          open
            ? "scale-100 rotate-0 opacity-100"
            : "scale-75 -rotate-45 opacity-0"
        }`}
        style={{ transformOrigin: "12px 12px" }}
      >
        <path
          d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="1.5" className="fill-primary" />
      </g>
    </svg>
  );
}
