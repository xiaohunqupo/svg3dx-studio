import { computed, ref } from "vue";

export type ColorScheme = "light" | "dark";

/** Root class for the Studio embed island (Browse / Edit pages). */
export const STUDIO_PAGE_ISLAND_CLASS = "graphics-studio-page";

const STORAGE_KEY = "svg3dx-studio-color-scheme";

/** OS / browser color preference when the user has not chosen yet. */
function detectBrowserScheme(): ColorScheme {
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }
  return "light";
}

/**
 * Resolve color scheme:
 * 1. User setting in localStorage (if present)
 * 2. Otherwise browser / OS preference
 */
function resolveScheme(): ColorScheme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    /* ignore */
  }
  return detectBrowserScheme();
}

function applyToElement(el: Element, scheme: ColorScheme): void {
  el.setAttribute("data-theme", scheme);
  el.setAttribute("theme-mode", scheme);
  if (el instanceof HTMLElement) {
    el.style.colorScheme = scheme;
  }
  el.classList.toggle("dark", scheme === "dark");
}

/**
 * Sync scheme to `<html>` (TDesign tokens) and every Studio island root.
 * Hosts that own `theme-mode` should drive documentElement themselves; Studio
 * still mirrors onto `.graphics-studio-page` for island-scoped CSS.
 */
function applyScheme(scheme: ColorScheme): void {
  if (typeof document === "undefined") return;
  applyToElement(document.documentElement, scheme);
  document
    .querySelectorAll(`.${STUDIO_PAGE_ISLAND_CLASS}`)
    .forEach((el) => applyToElement(el, scheme));
}

export const colorScheme = ref<ColorScheme>(resolveScheme());

/** Persist only after an explicit user choice. */
export function setColorScheme(next: ColorScheme): void {
  colorScheme.value = next;
  applyScheme(next);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
}

/** Apply persisted / detected scheme once at startup. */
export function initTheme(): void {
  applyScheme(colorScheme.value);
}

/** Call when an island mounts so late-created pages pick up the current scheme. */
export function syncIslandTheme(el: Element | null | undefined): void {
  if (!el) return;
  applyToElement(el, colorScheme.value);
}

export function useTheme() {
  const scheme = colorScheme;
  return {
    colorScheme: scheme,
    setColorScheme,
    isDark: computed(() => scheme.value === "dark"),
  };
}
