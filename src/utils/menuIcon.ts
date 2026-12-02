/**
 * Shared leading-icon size for head-menu + dropdown menus (TDesign + Lucide).
 * Matches AppMenus popup track (16px).
 */

import { h, type Component, type VNode } from "vue";

export const MENU_ICON_SIZE = 16;

/** Render a menu icon at {@link MENU_ICON_SIZE}. */
export function renderMenuIcon(icon: Component): VNode {
  return h(icon, { size: MENU_ICON_SIZE });
}

/** TDesign dropdown `prefixIcon` factory at menu size. */
export function menuPrefixIcon(icon: Component): () => VNode {
  return () => renderMenuIcon(icon);
}

/**
 * TDesign `divider: true` means “draw a line after this item”, not “this row
 * is a divider”. Prefer marking the previous real option instead of inserting
 * an empty `{ content: "", divider: true }` row (that leaves a blank ~6px li).
 */
export function markLastDivider(opts: { divider?: boolean }[]): void {
  const last = opts[opts.length - 1];
  if (last) last.divider = true;
}
