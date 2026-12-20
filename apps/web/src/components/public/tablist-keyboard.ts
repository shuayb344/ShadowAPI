export interface TabListKeyDownEvent {
  key: string;
  preventDefault: () => void;
}

export interface HandleTabListKeyDownOptions {
  event: TabListKeyDownEvent;
  currentIndex: number;
  total: number;
  onSelect: (nextIndex: number) => void;
  focusTab: (nextIndex: number) => void;
}

/**
 * Computes the next tab index for horizontal WAI-ARIA tablist keys
 * (`ArrowRight`, `ArrowLeft`, `Home`, `End`) with wrap-around.
 * Returns `null` for any other key so normal browser `Tab` navigation is preserved.
 */
export function getNextTabIndex(
  currentIndex: number,
  total: number,
  key: string,
): number | null {
  if (total <= 0) {
    return null;
  }

  switch (key) {
    case "ArrowRight":
      return (currentIndex + 1) % total;
    case "ArrowLeft":
      return (currentIndex - 1 + total) % total;
    case "Home":
      return 0;
    case "End":
      return total - 1;
    default:
      return null;
  }
}

/**
 * Handles WAI-ARIA automatic-activation tablist keyboard navigation:
 * prevents default scrolling/key action, selects the target tab, and moves focus.
 */
export function handleTabListKeyDown({
  event,
  currentIndex,
  total,
  onSelect,
  focusTab,
}: HandleTabListKeyDownOptions): boolean {
  const nextIndex = getNextTabIndex(currentIndex, total, event.key);
  if (nextIndex === null) {
    return false;
  }

  event.preventDefault();
  onSelect(nextIndex);
  focusTab(nextIndex);
  return true;
}
