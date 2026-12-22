/**
 * Shared ShadowAPI dropdown/popover menu classes for consistent surface,
 * hairline border, elevation, item hover, and entry motion.
 */
export const MENU_SURFACE_CLASSES =
  "shadowapi-menu-enter overflow-hidden rounded-control border border-border bg-surface shadow-menu";

export const MENU_ITEM_BASE_CLASSES =
  "flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 rounded-control px-2 py-2 text-left text-xs transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus";

export const MENU_ITEM_DEFAULT_CLASSES = `${MENU_ITEM_BASE_CLASSES} font-medium text-foreground hover:bg-surface-hover focus-visible:bg-surface-hover`;

export const MENU_ITEM_MUTED_CLASSES = `${MENU_ITEM_BASE_CLASSES} font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground focus-visible:bg-surface-hover focus-visible:text-foreground`;

export const MENU_ITEM_ACTIVE_CLASSES = `${MENU_ITEM_BASE_CLASSES} bg-surface-elevated font-semibold text-foreground`;

export const MENU_ITEM_ACCENT_CLASSES = `${MENU_ITEM_BASE_CLASSES} font-medium text-accent hover:bg-surface-hover focus-visible:bg-surface-hover`;

export const MENU_ITEM_DESTRUCTIVE_CLASSES = `${MENU_ITEM_BASE_CLASSES} font-medium text-destructive hover:bg-destructive-bg active:bg-destructive-bg focus-visible:bg-destructive-bg`;
