import { isSectionPath, parentTreePath } from "@/interact/sectionProxy";
import { DEFAULT_FILL_HEX } from "@/utils/fillColor";
import {
  findRangeForTreePath,
  localTagName,
  nodeKindAtPath,
} from "@/utils/nodeXmlEdit";
import {
  parsePathD,
  pathCmdArity,
  serializePathD,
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
 * View bounds for the profile editor camera (section / SVG user space).
 * Path numbers are never rewritten — only the view + display Y-up flip change.
 */
export type EditorFrame = {
  /** Origin-centered section viewBox: minX minY width height */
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

/** Axes in SVG user space (same numbers as storage). Display Y-up is CSS-only. */
export function sectionAxesMarkupForFrame(frame: EditorFrame): string {
  const e = Math.max(frame.contentW, frame.contentH);
  return `<g id="${SECTION_AXES_GROUP_ID}" class="svg3dx-section-axes" pointer-events="none">
  <line class="axis-x" x1="0" y1="0" x2="${e}" y2="0" fill="none" stroke="#ff0000" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <line class="axis-y" x1="0" y1="0" x2="0" y2="${e}" fill="none" stroke="#00aa00" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <circle class="axis-origin" cx="0" cy="0" r="3" fill="#888888" stroke="none" vector-effect="non-scaling-stroke"/>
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
 * Wrap section shapes for SvgCanvas.
 * **No coordinate rewrite** — `d` / cx / cy stay SVG (section) numbers.
 * `frame` only sizes the initial viewBox; Y-up is a display-layer concern.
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
  const { minX, minY, width, height } = frame.section;
  const axes = sectionAxesMarkupForFrame(frame);
  const joined = shapesXml.join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">\n  ${axes}\n  ${joined}\n</svg>`;
}

/** Read the full `<s3dx:section>…</s3dx:section>` element at path. */
export function readSectionElementXml(
  content: string,
  path: string
): string | null {
  if (!isSectionPath(content, path)) return null;
  return readElementXmlAtPath(content, path);
}

/**
 * Compact inspector preview SVG for a section's 2D shapes.
 * Stroke matches the profile editor (`DEFAULT_FILL_HEX`); X/Y axes included.
 */
export function buildSectionProfilePreviewSvg(
  content: string,
  path: string
): string | null {
  const sectionXml = readSectionElementXml(content, path);
  if (!sectionXml) return null;
  const drafts = parseSectionShapeDrafts(sectionXml);
  if (!drafts.length) return null;
  const painted = drafts.map((d) => paintShapeXmlForPreview(d.xml));
  const frame = buildEditorFrame(painted, 1.6);
  const { minX, minY, width, height } = frame.section;
  const axes = sectionAxesMarkupForFrame(frame);
  const joined = painted.join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" preserveAspectRatio="xMidYMid meet">\n  ${axes}\n  ${joined}\n</svg>`;
}

/** Stroke-only paint for inspector thumbnails (not persisted). */
function paintShapeXmlForPreview(elementXml: string): string {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const el = doc.documentElement.firstElementChild;
  if (!el) return elementXml;
  el.setAttribute("fill", "none");
  el.setAttribute("fill-opacity", "0");
  el.setAttribute("stroke", DEFAULT_FILL_HEX);
  el.setAttribute("stroke-width", "2");
  el.setAttribute("stroke-opacity", "1");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  el.setAttribute("vector-effect", "non-scaling-stroke");
  return serializeElementKeepingPresentation(el);
}

function serializeElementKeepingPresentation(el: Element): string {
  const tag = localTagName(el.tagName);
  const parts: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-")) continue;
    if (attr.name === "id" && /^svg_\d+/.test(attr.value)) continue;
    parts.push(`${attr.name}="${escapeAttr(attr.value)}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  return `<${tag}${attrText}/>`;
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
 * Temporary SvgCanvas drag translate (`translate` / translation-only `matrix`)
 * before bake-on-mouseup. Non-translate matrices return null.
 */
export function readEphemeralTranslate(
  el: Element
): { tx: number; ty: number } | null {
  const transform = el.getAttribute("transform");
  if (!transform) return null;
  const matrix = /matrix\(\s*([^)]+)\)/i.exec(transform);
  if (matrix) {
    const parts = matrix[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length >= 6) {
      const [a, b, c, d, e, f] = parts;
      if (
        Math.abs((a ?? 0) - 1) < 1e-6 &&
        Math.abs(b ?? 0) < 1e-6 &&
        Math.abs(c ?? 0) < 1e-6 &&
        Math.abs((d ?? 0) - 1) < 1e-6
      ) {
        return { tx: e ?? 0, ty: f ?? 0 };
      }
    }
    return null;
  }
  const translate = /translate\(\s*([-\d.eE+]+)(?:[\s,]+([-\d.eE+]+))?\s*\)/i.exec(
    transform
  );
  if (!translate) return null;
  return {
    tx: Number(translate[1]) || 0,
    ty: Number(translate[2] ?? 0) || 0,
  };
}

/** Offset absolute path commands by a canvas drag translate. */
export function offsetPathDByTranslate(d: string, tx: number, ty: number): string {
  if (!tx && !ty) return d;
  const segs = parsePathD(d);
  const next = segs.map((seg) => {
    const cmd = seg.cmd;
    const upper = cmd.toUpperCase();
    const abs = cmd === upper;
    if (!abs || upper === "Z") return seg;
    const values = [...seg.values];
    const arity = pathCmdArity(cmd);
    if (arity <= 0) return seg;
    if (upper === "H") {
      for (let i = 0; i < values.length; i++) {
        const n = Number(values[i]);
        if (Number.isFinite(n)) values[i] = String(n + tx);
      }
    } else if (upper === "V") {
      for (let i = 0; i < values.length; i++) {
        const n = Number(values[i]);
        if (Number.isFinite(n)) values[i] = String(n + ty);
      }
    } else if (upper === "A") {
      for (let i = 0; i + 6 < values.length; i += 7) {
        const x = Number(values[i + 5]);
        const y = Number(values[i + 6]);
        if (Number.isFinite(x)) values[i + 5] = String(x + tx);
        if (Number.isFinite(y)) values[i + 6] = String(y + ty);
      }
    } else {
      for (let i = 0; i + 1 < values.length; i += 2) {
        const x = Number(values[i]);
        const y = Number(values[i + 1]);
        if (Number.isFinite(x)) values[i] = String(x + tx);
        if (Number.isFinite(y)) values[i + 1] = String(y + ty);
      }
    }
    return { cmd, values };
  });
  return serializePathD(next);
}

export function offsetPointsByTranslate(
  points: string,
  tx: number,
  ty: number
): string {
  if (!tx && !ty) return points;
  const nums = points.trim().split(/[\s,]+/).filter(Boolean);
  if (nums.length < 2) return points;
  const out: string[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    out.push(
      Number.isFinite(x) ? String(x + tx) : nums[i]!,
      Number.isFinite(y) ? String(y + ty) : nums[i + 1]!
    );
  }
  if (nums.length % 2 === 1) out.push(nums[nums.length - 1]!);
  return out.join(" ");
}

/**
 * Bake a pure translate into geometric attrs so remount/export keep the move.
 * Leaves non-translate transforms intact.
 */
function bakeEphemeralTranslate(el: Element): void {
  const pan = readEphemeralTranslate(el);
  if (!pan) return;
  el.removeAttribute("transform");
  if (!pan.tx && !pan.ty) return;
  const tag = localTagName(el.tagName);
  if (tag === "path") {
    el.setAttribute(
      "d",
      offsetPathDByTranslate(el.getAttribute("d") ?? "", pan.tx, pan.ty)
    );
    return;
  }
  if (tag === "circle" || tag === "ellipse") {
    const cx = Number(el.getAttribute("cx"));
    const cy = Number(el.getAttribute("cy"));
    if (Number.isFinite(cx)) el.setAttribute("cx", String(cx + pan.tx));
    if (Number.isFinite(cy)) el.setAttribute("cy", String(cy + pan.ty));
    return;
  }
  if (tag === "rect") {
    const x = Number(el.getAttribute("x"));
    const y = Number(el.getAttribute("y"));
    if (Number.isFinite(x)) el.setAttribute("x", String(x + pan.tx));
    if (Number.isFinite(y)) el.setAttribute("y", String(y + pan.ty));
    return;
  }
  if (tag === "polygon" || tag === "polyline") {
    el.setAttribute(
      "points",
      offsetPointsByTranslate(el.getAttribute("points") ?? "", pan.tx, pan.ty)
    );
  }
}

/**
 * Pull editable shape elements from an SvgCanvas SVG string (document order).
 * Keeps only supported section tags; drops canvas chrome.
 * Coordinates are left as authored (SVG / section space) — no unbake.
 * Pure drag translates are baked into attrs so remount keeps the pose.
 */
export function extractShapesFromSvg(svgString: string): SectionShapeDraft[] {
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
        const clone = child.cloneNode(true) as Element;
        bakeEphemeralTranslate(clone);
        out.push({
          id: `shape-${i++}`,
          tag,
          xml: serializeElement(clone),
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
