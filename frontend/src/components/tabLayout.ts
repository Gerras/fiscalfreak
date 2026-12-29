const fullRowBuffer = 16;

/** Size the row independently of selection, then pin the active tab if needed. */
export function visibleTabs(
  widths: number[],
  selected: number,
  available: number,
  menu: number,
  gap: number,
) {
  const fullWidth = widths.reduce((sum, width) => sum + width + gap, -gap);
  if (widths.length < 2 || fullWidth + fullRowBuffer <= available) {
    return new Set(widths.keys());
  }

  // Reserve the last visible slot for the widest tab that could move out of the menu.
  const visible = new Set<number>();
  let remaining = available - menu - gap;
  for (let i = 0; i < widths.length - 2; i++) {
    remaining -= widths[i] + gap;
    if (remaining < Math.max(...widths.slice(i + 1))) {
      break;
    }
    visible.add(i);
  }
  visible.add(visible.has(selected) ? visible.size : selected);
  return visible;
}
