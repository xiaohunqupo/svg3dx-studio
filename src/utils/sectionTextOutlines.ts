/**
 * Spec-metric section text outlines for the profile editor and inspector preview.
 * Kept out of shapeSvgEditor so document tests do not load the viewer font stack.
 */
import { DEFAULT_FILL_HEX } from "@/utils/fillColor";
import { DEFAULT_FONT_FAMILY } from "@/utils/documentFonts";
import { localTagName } from "@/utils/nodeXmlEdit";
import {
  SECTION_TEXT_OUTLINE_ATTR,
  sectionTextFollowDelta,
  setSectionTextOutlinePainter,
} from "@/utils/shapeSvgEditor";
import {
  layoutTextProfiles,
  textFontsReady,
  type TextLayout,
} from "svg3dx-viewer";

const SVG_NS = "http://www.w3.org/2000/svg";

function formatOutlineNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 1e4) / 1e4;
  return String(rounded);
}

function ringPathD(points: Array<{ x: number; y: number }>): string {
  if (points.length < 2) return "";
  const head = points[0]!;
  let d = `M ${formatOutlineNum(head.x)} ${formatOutlineNum(head.y)}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    d += ` L ${formatOutlineNum(p.x)} ${formatOutlineNum(p.y)}`;
  }
  return `${d} Z`;
}

function sectionTextLayoutFromElement(el: Element): TextLayout {
  const size = Number(el.getAttribute("font-size") ?? "16");
  const x = Number(el.getAttribute("x") ?? "0");
  const y = Number(el.getAttribute("y") ?? "0");
  return {
    text: el.textContent ?? "",
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    fontSize: Number.isFinite(size) && size > 0 ? size : 16,
    fontFamily:
      (el.getAttribute("font-family") ?? "").trim() || DEFAULT_FONT_FAMILY,
    textAnchor: (el.getAttribute("text-anchor") ?? "start").trim() || "start",
    dominantBaseline:
      (el.getAttribute("dominant-baseline") ?? "alphabetic").trim() ||
      "alphabetic",
  };
}

function sectionTextProfiles(el: Element) {
  if (!textFontsReady()) return null;
  const layout = sectionTextLayoutFromElement(el);
  const profiles = layoutTextProfiles(layout);
  if (!profiles.length && layout.text.trim()) return null;
  return profiles;
}

function appendOutlinePaths(
  group: Element,
  profiles: NonNullable<ReturnType<typeof sectionTextProfiles>>
): void {
  const doc = group.ownerDocument;
  for (const profile of profiles) {
    const parts = [ringPathD(profile.outer.points)];
    for (const hole of profile.holes) parts.push(ringPathD(hole.points));
    const d = parts.filter(Boolean).join(" ");
    if (!d) continue;
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", DEFAULT_FILL_HEX);
    path.setAttribute("fill-rule", "nonzero");
    path.setAttribute("stroke", "none");
    group.appendChild(path);
  }
}

/** Spec-metric outlines in section Y-up space, or null when fonts are not ready. */
export function sectionTextOutlineMarkup(elementXml: string): string | null {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="${SVG_NS}">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const el = doc.documentElement.firstElementChild;
  if (!el || localTagName(el.tagName) !== "text") return null;
  const profiles = sectionTextProfiles(el);
  if (!profiles) return null;
  const group = doc.createElementNS(SVG_NS, "g");
  group.setAttribute(SECTION_TEXT_OUTLINE_ATTR, "1");
  group.setAttribute("pointer-events", "none");
  appendOutlinePaths(group, profiles);
  return group.outerHTML;
}

function outlineSibling(text: Element): Element | null {
  const next = text.nextElementSibling;
  if (next?.getAttribute(SECTION_TEXT_OUTLINE_ATTR) === "1") return next;
  return null;
}

/**
 * Replace native section text paint with spec-metric outlines.
 * Returns false when fonts are not ready and the caller should keep native text.
 */
export function paintSectionTextOutlines(text: Element): boolean {
  if (localTagName(text.tagName) !== "text") return false;
  outlineSibling(text)?.remove();
  const profiles = sectionTextProfiles(text);
  if (!profiles) return false;
  const doc = text.ownerDocument;
  const group = doc.createElementNS(SVG_NS, "g");
  group.setAttribute(SECTION_TEXT_OUTLINE_ATTR, "1");
  group.setAttribute("pointer-events", "none");
  appendOutlinePaths(group, profiles);
  text.setAttribute("fill-opacity", "0");
  text.parentNode?.insertBefore(group, text.nextSibling);
  return true;
}

/** Keep display outlines on the live drag pose of their text. */
export function followSectionTextOutlines(root: Element): void {
  for (const text of Array.from(root.querySelectorAll("text"))) {
    const group = outlineSibling(text);
    if (!group) continue;
    const delta = sectionTextFollowDelta(text);
    if (!delta) {
      group.removeAttribute("transform");
      continue;
    }
    group.setAttribute(
      "transform",
      `translate(${formatOutlineNum(delta.dx)} ${formatOutlineNum(delta.dy)})`
    );
  }
}

setSectionTextOutlinePainter(sectionTextOutlineMarkup);
