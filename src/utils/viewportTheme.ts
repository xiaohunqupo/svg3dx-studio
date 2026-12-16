function isUsableCssColor(value: string): boolean {
  if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)") {
    return false;
  }
  // THREE.Color cannot parse custom-property references.
  if (value.startsWith("var(")) return false;
  return true;
}

/**
 * Three.js scene background — follows TDesign page background.
 * Resolve through a real `background-color` so we get `rgb(...)` / hex
 * (THREE.Color cannot parse bare `var(--…)` from getPropertyValue).
 */
export function readViewportBackground(): string {
  if (typeof document === "undefined") return "#eeeeee";
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;left:-9999px;top:0;width:1px;height:1px;background-color:var(--td-bg-color-page);pointer-events:none;";
  document.documentElement.appendChild(probe);
  let value = getComputedStyle(probe).backgroundColor.trim();
  probe.remove();
  if (!isUsableCssColor(value)) {
    // Some test DOMs do not resolve var() on the probe; try the token itself
    // when it is already a concrete color.
    value = getComputedStyle(document.documentElement)
      .getPropertyValue("--td-bg-color-page")
      .trim();
  }
  return isUsableCssColor(value) ? value : "#eeeeee";
}
