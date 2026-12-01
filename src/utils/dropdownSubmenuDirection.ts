/** Nested dropdown column opens right by default; flip left when clipped. */
export type DropdownSubmenuDirection = "left" | "right";

/**
 * Pick nested-submenu side from a trigger near the viewport edge.
 * Assumes primary menu uses `placement="bottom-right"` (right-aligned to trigger).
 */
export function pickDropdownSubmenuDirection(
  trigger: Element | null | undefined,
  submenuWidth = 160
): DropdownSubmenuDirection {
  if (!trigger || !(trigger instanceof Element)) return "right";
  const rect = trigger.getBoundingClientRect();
  // With bottom-right placement the menu's right edge ≈ trigger.right;
  // a right-opening submenu grows past that edge.
  const spaceRight = window.innerWidth - rect.right;
  return spaceRight >= submenuWidth + 8 ? "right" : "left";
}
