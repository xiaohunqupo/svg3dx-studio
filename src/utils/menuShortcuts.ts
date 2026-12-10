/**
 * Platform menu shortcut labels (secondary text on the right of menu rows).
 */

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

/** Modifier prefix: ⌘ on Apple, Ctrl+ elsewhere. */
export const menuModKey = isMac ? "⌘" : "Ctrl+";

export const undoShortcut = `${menuModKey}Z`;
export const redoShortcut = `${menuModKey}Y`;
export const duplicateShortcut = `${menuModKey}D`;
export const copyShortcut = `${menuModKey}C`;
export const cutShortcut = `${menuModKey}X`;
export const pasteShortcut = `${menuModKey}V`;
export const deleteShortcut = "Del";
export const saveShortcut = `${menuModKey}S`;
export const saveAsShortcut = isMac ? "⇧⌘S" : "Ctrl+Shift+S";
export const viewNodeParamsShortcut = `${menuModKey}1`;
export const viewModelShortcut = `${menuModKey}2`;
export const viewSourceShortcut = `${menuModKey}3`;
export const viewAnimToolsShortcut = `${menuModKey}4`;
export const viewSmartToolbarShortcut = `${menuModKey}5`;
/** Jump from `<s3dx:use>` / reference row to its href target. */
export const jumpToHrefShortcut = `${menuModKey}G`;
/** Open source find/replace panel. */
export const searchSourceShortcut = `${menuModKey}F`;
