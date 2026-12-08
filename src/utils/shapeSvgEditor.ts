import { isSectionPath, parentTreePath } from "@/interact/sectionProxy";
import {
  findRangeForTreePath,
  localTagName,
  nodeKindAtPath,
} from "@/utils/nodeXmlEdit";
import {
  parsePathD,
  serializePathD,
  type PathSeg,
} from "@/utils/pathDEdit";

/** 2D leaves under `<s3dx:section>` that the SVG canvas can edit. */
export const SECTION_SHAPE_EDIT_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "polygon",
  "polyline",
]);

const GEOM_ATTRS: Record<string, string[]> = {
  path: ["d"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  polygon: ["points"],
  polyline: ["points"],
};

export function geomAttrsForTag(tag: string): string[] {
  return GEOM_ATTRS[tag] ?? [];
}

export type SectionShapeDraft = {
  /** Stable id within the dialog session. */
  id: string;
  tag: string;
  /** Full element markup (`<path …/>` etc.). */
  xml: string;
};

/** True when the tree path points at an `<s3dx:section>`. */
export function isSectionEditable(
  content: string,
  path: string
): boolean {
  return isSectionPath(content, path);
}

/** Inspector field that hosts the pen-tool button for this shape kind. */
export function shapeEditorTriggerAttr(kind: string): string | null {
  const names = GEOM_ATTRS[kind];
  return names?.[0] ?? null;
}

const CANVAS_W = 640;
const CANVAS_H = 480;
const VIEW_PAD = 24;

export function isSectionShapeEditable(
  content: string,
  path: string
): boolean {
  const kind = nodeKindAtPath(content, path)?.kind;
  if (!kind || !SECTION_SHAPE_EDIT_TAGS.has(kind)) return false;
  const parent = parentTreePath(path);
  return !!parent && isSectionPath(content, parent);
}

export function readElementXmlAtPath(
  content: string,
  path: string
): string | null {
  const range = findRangeForTreePath(content, path);
  if (!range) return null;
  return content.slice(range.start, range.end).trim();
}

/** Overlay group id — never exported as a section shape. */
export const SECTION_AXES_GROUP_ID = "svg3dx-section-axes";

export type OriginViewBox = {
  minX: number;
  minY: number;
  width: number;
  height: number;
};

/** Parse `estimateViewBox` string → numbers. */
export function parseViewBox(raw: string): OriginViewBox {
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  const minX = Number.isFinite(parts[0]) ? parts[0]! : 0;
  const minY = Number.isFinite(parts[1]) ? parts[1]! : 0;
  const width = Number.isFinite(parts[2]) && parts[2]! > 0 ? parts[2]! : CANVAS_W;
  const height = Number.isFinite(parts[3]) && parts[3]! > 0 ? parts[3]! : CANVAS_H;
  return { minX, minY, width, height };
}

/**
 * ViewBox centered on section origin (0,0), large enough for content + pad,
 * matched to host aspect so (0,0) sits in the middle of the canvas.
 */
export function originCenteredViewBox(
  shapesXml: string | string[],
  hostAspect: number
): OriginViewBox {
  const joined = Array.isArray(shapesXml)
    ? shapesXml.join("\n")
    : shapesXml;
  const fitted = parseViewBox(
    estimateViewBox(joined || '<rect x="0" y="0" width="100" height="100"/>')
  );
  const contentMinX = fitted.minX;
  const contentMinY = fitted.minY;
  const contentMaxX = fitted.minX + fitted.width;
  const contentMaxY = fitted.minY + fitted.height;
  const pad = VIEW_PAD;
  let halfW = Math.max(Math.abs(contentMinX), Math.abs(contentMaxX), 50) + pad;
  let halfH = Math.max(Math.abs(contentMinY), Math.abs(contentMaxY), 50) + pad;
  const aspect =
    Number.isFinite(hostAspect) && hostAspect > 0.05 ? hostAspect : CANVAS_W / CANVAS_H;
  if (halfW / halfH > aspect) halfH = halfW / aspect;
  else halfW = halfH * aspect;
  return {
    minX: -halfW,
    minY: -halfH,
    width: halfW * 2,
    height: halfH * 2,
  };
}

export function formatViewBox(vb: OriginViewBox): string {
  return `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
}

/**
 * SvgCanvas-native editor frame: viewBox is always `0 0 contentW contentH`
 * so selectors / path grips (coord × zoom) stay aligned.
 *
 * Mapping is **translation only** (no Y flip in stored numbers). The profile
 * editor then applies one shared parent-space Y-up flip to both the content
 * SVG and the selector layer so the canvas reads **X right, Y up** while the
 * selection box stays glued to the shape. Draft / document coordinates remain
 * section space (eval: +Y with no flip).
 */
export type EditorFrame = {
  section: OriginViewBox;
  contentW: number;
  contentH: number;
};

export function buildEditorFrame(
  shapesXml: string | string[],
  hostAspect: number
): EditorFrame {
  const section = originCenteredViewBox(shapesXml, hostAspect);
  return {
    section,
    contentW: section.width,
    contentH: section.height,
  };
}

/** Section (u,v) → editor SVG user units (translate so frame min → 0,0). */
export function sectionToEditor(
  ux: number,
  uy: number,
  frame: EditorFrame
): { x: number; y: number } {
  const { minX, minY } = frame.section;
  return {
    x: ux - minX,
    y: uy - minY,
  };
}

export function editorToSection(
  ex: number,
  ey: number,
  frame: EditorFrame
): { x: number; y: number } {
  const { minX, minY } = frame.section;
  return {
    x: ex + minX,
    y: ey + minY,
  };
}

function mapNumericToken(
  raw: string,
  f: (n: number) => number
): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  const out = f(n);
  return Number.isInteger(out) ? String(out) : String(Number(out.toFixed(6)));
}

/** Map path `d` between section ↔ editor (translation only; relative cmds unchanged). */
export function transformPathD(
  d: string,
  frame: EditorFrame,
  toEditor: boolean
): string {
  const segs = parsePathD(d);
  const mapX = (n: number) =>
    toEditor
      ? sectionToEditor(n, 0, frame).x
      : editorToSection(n, 0, frame).x;
  const mapY = (n: number) =>
    toEditor
      ? sectionToEditor(0, n, frame).y
      : editorToSection(0, n, frame).y;

  const out: PathSeg[] = segs.map((seg) => {
    const upper = seg.cmd.toUpperCase();
    const rel = seg.cmd === seg.cmd.toLowerCase() && upper !== "Z";
    const v = [...seg.values];
    const set = (i: number, f: (n: number) => number) => {
      if (v[i] !== undefined) v[i] = mapNumericToken(v[i]!, f);
    };

    if (upper === "Z") return { cmd: seg.cmd, values: v };
    // Relative operands are deltas — translation does not change them.
    if (rel) return { cmd: seg.cmd, values: v };

    if (upper === "H") {
      set(0, mapX);
      return { cmd: seg.cmd, values: v };
    }
    if (upper === "V") {
      set(0, mapY);
      return { cmd: seg.cmd, values: v };
    }
    if (upper === "A") {
      set(5, mapX);
      set(6, mapY);
      return { cmd: seg.cmd, values: v };
    }

    for (let i = 0; i + 1 < v.length; i += 2) {
      set(i, mapX);
      set(i + 1, mapY);
    }
    return { cmd: seg.cmd, values: v };
  });
  return serializePathD(out);
}

function transformPointsAttr(
  points: string,
  frame: EditorFrame,
  toEditor: boolean
): string {
  const nums = points
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      out.push(nums[i]!, nums[i + 1]!);
      continue;
    }
    const p = toEditor
      ? sectionToEditor(x, y, frame)
      : editorToSection(x, y, frame);
    out.push(String(p.x), String(p.y));
  }
  return out.join(" ");
}

/** Transform one shape element XML between section ↔ editor coordinates. */
export function transformShapeXml(
  elementXml: string,
  frame: EditorFrame,
  toEditor: boolean
): string {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const el = doc.documentElement?.firstElementChild;
  if (!el) return elementXml;
  const tag = localTagName(el.tagName);

  const mapAttrXY = (xName: string, yName: string) => {
    const xs = el.getAttribute(xName);
    const ys = el.getAttribute(yName);
    if (xs === null || ys === null) return;
    const x = Number(xs);
    const y = Number(ys);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const p = toEditor
      ? sectionToEditor(x, y, frame)
      : editorToSection(x, y, frame);
    el.setAttribute(xName, String(p.x));
    el.setAttribute(yName, String(p.y));
  };

  if (tag === "path") {
    const d = el.getAttribute("d");
    if (d) el.setAttribute("d", transformPathD(d, frame, toEditor));
  } else if (tag === "circle" || tag === "ellipse") {
    mapAttrXY("cx", "cy");
  } else if (tag === "rect") {
    mapAttrXY("x", "y");
  } else if (tag === "polygon" || tag === "polyline") {
    const pts = el.getAttribute("points");
    if (pts) {
      el.setAttribute("points", transformPointsAttr(pts, frame, toEditor));
    }
  }
  return serializeElement(el);
}

/** +X / +Y rays in editor space (section origin). Y-up on screen via display flip. */
export function sectionAxesMarkupForFrame(frame: EditorFrame): string {
  const o = sectionToEditor(0, 0, frame);
  const e = Math.max(frame.contentW, frame.contentH);
  return `<g id="${SECTION_AXES_GROUP_ID}" class="svg3dx-section-axes" pointer-events="none">
  <line class="axis-x" x1="${o.x}" y1="${o.y}" x2="${o.x + e}" y2="${o.y}" fill="none" stroke="#ff0000" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <line class="axis-y" x1="${o.x}" y1="${o.y}" x2="${o.x}" y2="${o.y + e}" fill="none" stroke="#00aa00" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <circle class="axis-origin" cx="${o.x}" cy="${o.y}" r="3" fill="#888888" stroke="none" vector-effect="non-scaling-stroke"/>
</g>`;
}

export function sectionAxesMarkup(halfExtent: number): string {
  const e = Math.max(halfExtent, 100);
  return `<g id="${SECTION_AXES_GROUP_ID}" class="svg3dx-section-axes" pointer-events="none">
  <line class="axis-x" x1="0" y1="0" x2="${e}" y2="0" fill="none" stroke="#ff0000" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <line class="axis-y" x1="0" y1="0" x2="0" y2="${e}" fill="none" stroke="#00aa00" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <circle class="axis-origin" cx="0" cy="0" r="3" fill="#888888" stroke="none" vector-effect="non-scaling-stroke"/>
</g>`;
}

/** Wrap a single shape element in a standalone SVG for SvgCanvas. */
export function wrapShapeInSvg(elementXml: string): string {
  const viewBox = estimateViewBox(elementXml);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_W}" height="${CANVAS_H}" viewBox="${viewBox}">\n  ${elementXml}\n</svg>`;
}

/**
 * Wrap section shapes for SvgCanvas. Coordinates are baked into editor space
 * (`0 0 contentW contentH`) so grips stay aligned; drafts stay in section space.
 */
export function wrapShapesInSvg(
  shapesXml: string[],
  dims?: [number, number],
  opts?: { frame?: EditorFrame }
): string {
  const [w, h] = dims ?? [CANVAS_W, CANVAS_H];
  const frame =
    opts?.frame ??
    buildEditorFrame(
      shapesXml.join("\n") || '<rect x="0" y="0" width="100" height="100"/>',
      w / Math.max(h, 1)
    );
  const baked = shapesXml.map((xml) => transformShapeXml(xml, frame, true));
  const axes = sectionAxesMarkupForFrame(frame);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.contentW}" height="${frame.contentH}" viewBox="0 0 ${frame.contentW} ${frame.contentH}">\n  ${axes}\n  ${baked.join("\n  ")}\n</svg>`;
}

/** Read the full `<s3dx:section>…</s3dx:section>` element at path. */
export function readSectionElementXml(
  content: string,
  path: string
): string | null {
  if (!isSectionPath(content, path)) return null;
  return readElementXmlAtPath(content, path);
}

/** Parse direct 2D shape children out of a section element string. */
export function parseSectionShapeDrafts(sectionXml: string): SectionShapeDraft[] {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="https://svg3dx.org/ns">${sectionXml}</svg>`,
    "image/svg+xml"
  );
  if (doc.querySelector("parsererror")) return [];
  let section: Element | null = null;
  for (const child of Array.from(doc.documentElement.children)) {
    if (localTagName(child.tagName) === "section") {
      section = child;
      break;
    }
  }
  if (!section) section = doc.documentElement.firstElementChild;
  if (!section) return [];
  const out: SectionShapeDraft[] = [];
  let i = 0;
  for (const child of Array.from(section.children)) {
    const tag = localTagName(child.tagName);
    if (!SECTION_SHAPE_EDIT_TAGS.has(tag)) continue;
    out.push({
      id: `shape-${i++}`,
      tag,
      xml: serializeElement(child),
    });
  }
  return out;
}

/** Serialize drafts back to indented child markup for `replaceChildrenAtPath`. */
export function serializeSectionShapeDrafts(
  drafts: SectionShapeDraft[]
): string {
  return drafts.map((d) => d.xml.trim()).join("\n");
}

/**
 * Pull editable shape elements from an SvgCanvas SVG string (document order).
 * Keeps only supported section tags; drops canvas chrome.
 * When `frame` is set, unbakes editor coordinates back to section space.
 */
export function extractShapesFromSvg(
  svgString: string,
  frame?: EditorFrame | null
): SectionShapeDraft[] {
  const doc = new DOMParser().parseFromString(svgString, "image/svg+xml");
  if (doc.querySelector("parsererror")) return [];
  const root = doc.documentElement;
  if (!root || localTagName(root.tagName) !== "svg") return [];
  const out: SectionShapeDraft[] = [];
  let i = 0;
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = localTagName(child.tagName);
      if (tag === "defs" || tag === "title" || tag === "desc") continue;
      if (
        tag === "g" &&
        child.getAttribute("id") === SECTION_AXES_GROUP_ID
      ) {
        continue;
      }
      if (SECTION_SHAPE_EDIT_TAGS.has(tag)) {
        let xml = serializeElement(child);
        if (frame) xml = transformShapeXml(xml, frame, false);
        out.push({
          id: `shape-${i++}`,
          tag,
          xml,
        });
        continue;
      }
      if (tag === "g") walk(child);
    }
  };
  walk(root);
  return out;
}

export function parseElementAttrs(elementXml: string): Record<string, string> {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const el = doc.documentElement?.firstElementChild;
  if (!el) return {};
  const out: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    out[attr.name] = attr.value;
  }
  return out;
}

/** Rebuild a shape element from tag + attrs (self-closing). */
export function buildShapeXml(
  tag: string,
  attrs: Record<string, string>
): string {
  const parts: string[] = [];
  for (const [name, value] of Object.entries(attrs)) {
    if (!value.trim() && name !== "d" && name !== "points") continue;
    parts.push(`${name}="${escapeAttr(value)}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  return `<${tag}${attrText}/>`;
}

/** Presentation attrs used only for the profile canvas — not persisted. */
const PROFILE_PRESENTATION_ATTRS = new Set([
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "opacity",
  "style",
  "class",
]);

function serializeElement(el: Element): string {
  const tag = localTagName(el.tagName);
  const parts: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    // Drop svgcanvas bookkeeping attrs / generated ids.
    if (attr.name.startsWith("data-")) continue;
    if (attr.name === "id" && /^svg_\d+/.test(attr.value)) continue;
    // Contour editor paints stroke/fill for preview only.
    if (PROFILE_PRESENTATION_ATTRS.has(attr.name)) continue;
    parts.push(`${attr.name}="${escapeAttr(attr.value)}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  return `<${tag}${attrText}/>`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

export function canvasDimensions(): [number, number] {
  return [CANVAS_W, CANVAS_H];
}

/**
 * Pull geometry attrs from the edited SVG back onto the original tag.
 * Prefers an element with the same local name; otherwise the first editable shape.
 */
export function extractShapeAttrUpdates(
  svgString: string,
  originalKind: string
): Record<string, string> | null {
  const doc = new DOMParser().parseFromString(svgString, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  if (!root || localTagName(root.tagName) !== "svg") return null;

  const want = originalKind.toLowerCase();
  let el: Element | null = null;
  for (const child of Array.from(root.querySelectorAll("*"))) {
    const local = localTagName(child.tagName);
    if (local === want) {
      el = child;
      break;
    }
  }
  if (!el) {
    for (const child of Array.from(root.children)) {
      const local = localTagName(child.tagName);
      if (SECTION_SHAPE_EDIT_TAGS.has(local)) {
        el = child;
        break;
      }
    }
  }
  if (!el) return null;

  const kind = localTagName(el.tagName);
  const names = GEOM_ATTRS[kind] ?? [];
  if (!names.length) return null;
  const updates: Record<string, string> = {};
  for (const name of names) {
    // Empty string clears optional attrs removed in the editor (e.g. rect rx).
    updates[name] = el.getAttribute(name) ?? "";
  }
  return updates;
}

type Bounds2D = { minX: number; minY: number; maxX: number; maxY: number };

function boundsFromShapeEl(el: Element): Bounds2D | null {
  const local = localTagName(el.tagName);
  if (local === "path") return boundsFromPathD(el.getAttribute("d") ?? "");
  if (local === "circle") {
    const cx = num(el.getAttribute("cx"));
    const cy = num(el.getAttribute("cy"));
    const r = Math.max(num(el.getAttribute("r"), 1), 1);
    return { minX: cx - r, minY: cy - r, maxX: cx + r, maxY: cy + r };
  }
  if (local === "ellipse") {
    const cx = num(el.getAttribute("cx"));
    const cy = num(el.getAttribute("cy"));
    const rx = Math.max(num(el.getAttribute("rx"), 1), 1);
    const ry = Math.max(num(el.getAttribute("ry"), rx), 1);
    return { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry };
  }
  if (local === "rect") {
    const x = num(el.getAttribute("x"));
    const y = num(el.getAttribute("y"));
    const w = Math.max(num(el.getAttribute("width"), 1), 1);
    const h = Math.max(num(el.getAttribute("height"), 1), 1);
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }
  if (local === "polygon" || local === "polyline") {
    return boundsFromPoints(el.getAttribute("points") ?? "");
  }
  return null;
}

function unionBounds(boxes: Bounds2D[]): Bounds2D | null {
  if (!boxes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/** Content-fitted viewBox; numbers stay SVG user space (no Y flip). */
function estimateViewBox(elementXml: string): string {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const root = doc.documentElement;
  if (!root) return `0 0 ${CANVAS_W} ${CANVAS_H}`;

  const boxes: Bounds2D[] = [];
  for (const child of Array.from(root.children)) {
    if (!SECTION_SHAPE_EDIT_TAGS.has(localTagName(child.tagName))) continue;
    const box = boundsFromShapeEl(child);
    if (box) boxes.push(box);
  }
  const united =
    unionBounds(boxes) ??
    (root.firstElementChild
      ? boundsFromShapeEl(root.firstElementChild)
      : null) ?? {
      minX: 0,
      minY: 0,
      maxX: 100,
      maxY: 100,
    };

  const pad = VIEW_PAD;
  const w = Math.max(united.maxX - united.minX, 1) + pad * 2;
  const h = Math.max(united.maxY - united.minY, 1) + pad * 2;
  return `${united.minX - pad} ${united.minY - pad} ${w} ${h}`;
}

function num(raw: string | null, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function boundsFromPoints(
  points: string
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const nums = points
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  if (nums.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i]!;
    const y = nums[i + 1]!;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Approximate path bounds from endpoints / control points (M/L/H/V/C/S/Q/T/A/Z).
 * Good enough for editor viewBox padding — not a tight curve AABB.
 */
function boundsFromPathD(
  d: string
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!d.trim()) return null;
  let x = 0;
  let y = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const touch = (px: number, py: number) => {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
  };
  const re =
    /([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  let cmd = "M";
  let m: RegExpExecArray | null;
  const nums: number[] = [];
  const flush = () => {
    if (!nums.length && cmd.toUpperCase() !== "Z") return;
    const upper = cmd.toUpperCase();
    const rel = cmd === cmd.toLowerCase() && upper !== "Z";
    if (upper === "M" || upper === "L" || upper === "T") {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x = rel ? x + nums[i]! : nums[i]!;
        y = rel ? y + nums[i + 1]! : nums[i + 1]!;
        touch(x, y);
      }
    } else if (upper === "H") {
      for (const n of nums) {
        x = rel ? x + n : n;
        touch(x, y);
      }
    } else if (upper === "V") {
      for (const n of nums) {
        y = rel ? y + n : n;
        touch(x, y);
      }
    } else if (upper === "C") {
      for (let i = 0; i + 5 < nums.length; i += 6) {
        const x1 = rel ? x + nums[i]! : nums[i]!;
        const y1 = rel ? y + nums[i + 1]! : nums[i + 1]!;
        const x2 = rel ? x + nums[i + 2]! : nums[i + 2]!;
        const y2 = rel ? y + nums[i + 3]! : nums[i + 3]!;
        const nx = rel ? x + nums[i + 4]! : nums[i + 4]!;
        const ny = rel ? y + nums[i + 5]! : nums[i + 5]!;
        touch(x1, y1);
        touch(x2, y2);
        x = nx;
        y = ny;
        touch(x, y);
      }
    } else if (upper === "S" || upper === "Q") {
      for (let i = 0; i + 3 < nums.length; i += 4) {
        const x1 = rel ? x + nums[i]! : nums[i]!;
        const y1 = rel ? y + nums[i + 1]! : nums[i + 1]!;
        const nx = rel ? x + nums[i + 2]! : nums[i + 2]!;
        const ny = rel ? y + nums[i + 3]! : nums[i + 3]!;
        touch(x1, y1);
        x = nx;
        y = ny;
        touch(x, y);
      }
    } else if (upper === "A") {
      for (let i = 0; i + 6 < nums.length; i += 7) {
        const nx = rel ? x + nums[i + 5]! : nums[i + 5]!;
        const ny = rel ? y + nums[i + 6]! : nums[i + 6]!;
        x = nx;
        y = ny;
        touch(x, y);
      }
    }
    nums.length = 0;
  };
  while ((m = re.exec(d))) {
    if (m[1]) {
      flush();
      cmd = m[1];
    } else if (m[2]) {
      nums.push(Number(m[2]));
    }
  }
  flush();
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}
