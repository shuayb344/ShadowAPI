export function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <svg
        aria-hidden="true"
        className="h-6 w-6 shrink-0 text-primary"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="M12 2L21 7V17L12 22L3 17V7L12 2Z"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <path
          d="M12 7L17 10V15L12 18L7 15V10L12 7Z"
          fill="currentColor"
          fillOpacity="0.18"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      <span className="font-display text-xl font-semibold tracking-tight text-foreground">
        ShadowAPI
      </span>
    </div>
  );
}
