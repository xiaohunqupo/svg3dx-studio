import { isSectionPath, parentTreePath } from "@/interact/sectionProxy";
import { DEFAULT_FILL_HEX } from "@/utils/fillColor";
import {
  findRangeForTreePath,
  localTagName,
  nodeKindAtPath,
} from "@/utils/nodeXmlEdit";
import { splitVecTokens } from "@/utils/nodeSchema";
import {
  parsePathD,
  pathCmdArity,
  pathDForCanvas,
  pointsForCanvas,
  serializePathD,
  type PathSeg,
} from "@/utils/pathDEdit";

export { pathDForCanvas, pointsForCanvas } from "@/utils/pathDEdit";

/** 2D leaves under `<s3dx:section>` that the SVG canvas can edit. */
export const SECTION_SHAPE_EDIT_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "rect",
  "polygon",
  "polyline",
  "text",
]);

const GEOM_ATTRS: Record<string, string[]> = {
  // fill-rule: SVG paint on path (nonzero|evenodd); holes from multi-subpath `d`.
  path: ["d", "fill-rule"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  polygon: ["points"],
  polyline: ["points"],
  text: ["x", "y", "font-size", "font-family", "text-anchor", "dominant-baseline"],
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

/**
 * Origin marker radius in CSS pixels. Geometry scales with the viewBox, so the
 * editor divides this by zoom (screen px per user unit) for a fixed window size.
 * Stroke axes already use `vector-effect="non-scaling-stroke"`; fills do not.
 */
export const SECTION_ORIGIN_SCREEN_R = 4;

/** User-space radius so the origin reads as ~`SECTION_ORIGIN_SCREEN_R` CSS px. */
export function sectionOriginUserRadius(zoomPxPerUnit: number): number {
  const z =
    Number.isFinite(zoomPxPerUnit) && zoomPxPerUnit > 1e-8
      ? zoomPxPerUnit
      : 1;
  return SECTION_ORIGIN_SCREEN_R / z;
}

/** Axes in SVG user space (same numbers as storage). Display Y-up is CSS-only. */
export function sectionAxesMarkupForFrame(
  frame: EditorFrame,
  /** Screen px per SVG user unit; omit for static previews (assumes 1). */
  zoomPxPerUnit = 1
): string {
  const e = Math.max(frame.contentW, frame.contentH);
  const originR = sectionOriginUserRadius(zoomPxPerUnit);
  return `<g id="${SECTION_AXES_GROUP_ID}" class="svg3dx-section-axes" pointer-events="none">
  <line class="axis-x" x1="0" y1="0" x2="${e}" y2="0" fill="none" stroke="#ff0000" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <line class="axis-y" x1="0" y1="0" x2="0" y2="${e}" fill="none" stroke="#00aa00" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <circle class="axis-origin" cx="0" cy="0" r="${originR}" fill="#888888" stroke="none"/>
</g>`;
}

export function sectionAxesMarkup(
  halfExtent: number,
  zoomPxPerUnit = 1
): string {
  const e = Math.max(halfExtent, 100);
  const originR = sectionOriginUserRadius(zoomPxPerUnit);
  return `<g id="${SECTION_AXES_GROUP_ID}" class="svg3dx-section-axes" pointer-events="none">
  <line class="axis-x" x1="0" y1="0" x2="${e}" y2="0" fill="none" stroke="#ff0000" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <line class="axis-y" x1="0" y1="0" x2="0" y2="${e}" fill="none" stroke="#00aa00" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
  <circle class="axis-origin" cx="0" cy="0" r="${originR}" fill="#888888" stroke="none"/>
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
 * Pass `evalToken` so expression path `d` / geom attrs resolve to numbers.
 */
export function buildSectionProfilePreviewSvg(
  content: string,
  path: string,
  evalToken?: (raw: string) => string | null
): string | null {
  const sectionXml = readSectionElementXml(content, path);
  if (!sectionXml) return null;
  const drafts = parseSectionShapeDrafts(sectionXml);
  if (!drafts.length) return null;
  const painted = drafts.map((d) => {
    const xml = evalToken ? shapeXmlForCanvas(d.xml, evalToken) : d.xml;
    return paintShapeXmlForPreview(xml);
  });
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
  if (localTagName(el.tagName) === "text") {
    const outlines = sectionTextOutlinePainter?.(el.outerHTML) ?? null;
    if (outlines) return outlines;
    el.setAttribute("fill", DEFAULT_FILL_HEX);
    el.setAttribute("fill-opacity", "1");
    el.setAttribute("stroke", "none");
    // Container preview is scaleY(-1); native SVG glyphs otherwise draw upside down.
    applySectionTextUprightDisplay(el);
  } else {
    el.setAttribute("fill", "none");
    el.setAttribute("fill-opacity", "0");
    el.setAttribute("stroke", DEFAULT_FILL_HEX);
  }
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
  if (tag === "text") {
    return `<${tag}${attrText}>${escapeText(el.textContent ?? "")}</${tag}>`;
  }
  return `<${tag}${attrText}/>`;
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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

type Mat2 = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

const IDENTITY_MAT: Mat2 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function multiplyMat(m1: Mat2, m2: Mat2): Mat2 {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

function isIdentityMat(m: Mat2): boolean {
  return (
    Math.abs(m.a - 1) < 1e-9 &&
    Math.abs(m.b) < 1e-9 &&
    Math.abs(m.c) < 1e-9 &&
    Math.abs(m.d - 1) < 1e-9 &&
    Math.abs(m.e) < 1e-9 &&
    Math.abs(m.f) < 1e-9
  );
}

function fmtGeomNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 1e4) / 1e4;
  return String(rounded);
}

function mapPoint(m: Mat2, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.c * y + m.e,
    y: m.b * x + m.d * y + m.f,
  };
}

function mapDelta(m: Mat2, dx: number, dy: number): { x: number; y: number } {
  return {
    x: m.a * dx + m.c * dy,
    y: m.b * dx + m.d * dy,
  };
}

/**
 * Live SVG transform list → matrix (does not consolidate / mutate the element).
 * Falls back to parsing the `transform` attribute for detached clones.
 */
export function readElementTransformMatrix(el: Element): Mat2 | null {
  const g = el as SVGGraphicsElement;
  const list = g.transform?.baseVal;
  if (list && list.numberOfItems > 0) {
    let m: Mat2 = { ...IDENTITY_MAT };
    for (let i = 0; i < list.numberOfItems; i++) {
      const item = list.getItem(i).matrix;
      m = multiplyMat(m, {
        a: item.a,
        b: item.b,
        c: item.c,
        d: item.d,
        e: item.e,
        f: item.f,
      });
    }
    return isIdentityMat(m) ? null : m;
  }

  return parseTransformAttribute(el.getAttribute("transform"));
}

function parseTransformAttribute(transform: string | null): Mat2 | null {
  if (!transform) return null;
  let m: Mat2 = { ...IDENTITY_MAT };
  const re =
    /(matrix|translate|scale|rotate)\s*\(\s*([^)]*)\s*\)/gi;
  let match: RegExpExecArray | null;
  let any = false;
  while ((match = re.exec(transform))) {
    any = true;
    const kind = match[1]!.toLowerCase();
    const parts = match[2]!
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (kind === "matrix" && parts.length >= 6) {
      m = multiplyMat(m, {
        a: parts[0]!,
        b: parts[1]!,
        c: parts[2]!,
        d: parts[3]!,
        e: parts[4]!,
        f: parts[5]!,
      });
    } else if (kind === "translate") {
      m = multiplyMat(m, {
        ...IDENTITY_MAT,
        e: parts[0] || 0,
        f: parts[1] || 0,
      });
    } else if (kind === "scale") {
      const sx = parts[0] ?? 1;
      const sy = parts[1] ?? sx;
      m = multiplyMat(m, { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 });
    } else if (kind === "rotate" && parts.length >= 1) {
      const rad = ((parts[0] || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const cx = parts[1] || 0;
      const cy = parts[2] || 0;
      m = multiplyMat(m, { ...IDENTITY_MAT, e: cx, f: cy });
      m = multiplyMat(m, { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
      m = multiplyMat(m, { ...IDENTITY_MAT, e: -cx, f: -cy });
    }
  }
  if (!any || isIdentityMat(m)) return null;
  return m;
}

/**
 * Temporary SvgCanvas drag translate (`translate` / translation-only `matrix`)
 * before bake-on-mouseup. Non-translate matrices return null.
 */
export function readEphemeralTranslate(
  el: Element
): { tx: number; ty: number } | null {
  const m = readElementTransformMatrix(el);
  if (!m) return null;
  if (
    Math.abs(m.a - 1) < 1e-6 &&
    Math.abs(m.b) < 1e-6 &&
    Math.abs(m.c) < 1e-6 &&
    Math.abs(m.d - 1) < 1e-6
  ) {
    return { tx: m.e, ty: m.f };
  }
  return null;
}

function offsetPathDByMatrix(d: string, m: Mat2): string {
  const segs = parsePathD(d);
  const next = segs.map((seg) => {
    const cmd = seg.cmd;
    const upper = cmd.toUpperCase();
    const abs = cmd === upper;
    if (upper === "Z") return seg;
    const values = [...seg.values];
    const arity = pathCmdArity(cmd);
    if (arity <= 0) return seg;
    const map = abs
      ? (x: number, y: number) => mapPoint(m, x, y)
      : (x: number, y: number) => mapDelta(m, x, y);
    if (upper === "H") {
      for (let i = 0; i < values.length; i++) {
        const n = Number(values[i]);
        if (!Number.isFinite(n)) continue;
        // Approximate H as (x, 0) delta / point — keep y from matrix shear.
        const p = abs ? mapPoint(m, n, 0) : mapDelta(m, n, 0);
        values[i] = fmtGeomNum(p.x);
      }
    } else if (upper === "V") {
      for (let i = 0; i < values.length; i++) {
        const n = Number(values[i]);
        if (!Number.isFinite(n)) continue;
        const p = abs ? mapPoint(m, 0, n) : mapDelta(m, 0, n);
        values[i] = fmtGeomNum(p.y);
      }
    } else if (upper === "A") {
      for (let i = 0; i + 6 < values.length; i += 7) {
        const rx = Number(values[i]);
        const ry = Number(values[i + 1]);
        const x = Number(values[i + 5]);
        const y = Number(values[i + 6]);
        if (Number.isFinite(rx)) values[i] = fmtGeomNum(Math.abs(rx * m.a));
        if (Number.isFinite(ry)) values[i + 1] = fmtGeomNum(Math.abs(ry * m.d));
        if (Number.isFinite(x) && Number.isFinite(y)) {
          const p = map(x, y);
          values[i + 5] = fmtGeomNum(p.x);
          values[i + 6] = fmtGeomNum(p.y);
        }
      }
    } else {
      for (let i = 0; i + 1 < values.length; i += 2) {
        const x = Number(values[i]);
        const y = Number(values[i + 1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const p = map(x, y);
        values[i] = fmtGeomNum(p.x);
        values[i + 1] = fmtGeomNum(p.y);
      }
    }
    return { cmd, values };
  });
  return serializePathD(next);
}

function offsetPointsByMatrix(points: string, m: Mat2): string {
  const nums = points.trim().split(/[\s,]+/).filter(Boolean);
  if (nums.length < 2) return points;
  const out: string[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      out.push(nums[i]!, nums[i + 1]!);
      continue;
    }
    const p = mapPoint(m, x, y);
    out.push(fmtGeomNum(p.x), fmtGeomNum(p.y));
  }
  if (nums.length % 2 === 1) out.push(nums[nums.length - 1]!);
  return out.join(" ");
}

/**
 * Geometry attrs as currently drawn (base attrs + ephemeral move/resize transform).
 * Used for the live attribute panel while SvgCanvas has not yet baked on mouseup.
 */
export function liveGeomAttrsFromElement(
  el: Element
): Record<string, string> {
  const tag = localTagName(el.tagName);
  const names = GEOM_ATTRS[tag] ?? [];
  const base: Record<string, string> = {};
  for (const name of names) {
    const v = el.getAttribute(name);
    if (v != null) base[name] = v;
  }
  const m = readElementTransformMatrix(el);
  if (!m) return base;

  if (tag === "path") {
    return {
      ...base,
      d: offsetPathDByMatrix(base.d ?? "", m),
    };
  }
  if (tag === "circle") {
    const cx = Number(base.cx);
    const cy = Number(base.cy);
    const r = Number(base.r);
    const out = { ...base };
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      const c = mapPoint(m, cx, cy);
      out.cx = fmtGeomNum(c.x);
      out.cy = fmtGeomNum(c.y);
    }
    if (Number.isFinite(r)) {
      // Match SvgCanvas remap: r = min of scaled bbox half-axes.
      const w = Math.abs(m.a) * 2 * r;
      const h = Math.abs(m.d) * 2 * r;
      out.r = fmtGeomNum(Math.min(w, h) / 2);
    }
    return out;
  }
  if (tag === "ellipse") {
    const cx = Number(base.cx);
    const cy = Number(base.cy);
    const rx = Number(base.rx);
    const ry = Number(base.ry);
    const out = { ...base };
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      const c = mapPoint(m, cx, cy);
      out.cx = fmtGeomNum(c.x);
      out.cy = fmtGeomNum(c.y);
    }
    if (Number.isFinite(rx)) out.rx = fmtGeomNum(Math.abs(rx * m.a));
    if (Number.isFinite(ry)) out.ry = fmtGeomNum(Math.abs(ry * m.d));
    return out;
  }
  if (tag === "rect") {
    const x = Number(base.x);
    const y = Number(base.y);
    const w = Number(base.width);
    const h = Number(base.height);
    const out = { ...base };
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const p = mapPoint(m, x, y);
      let nw = Number.isFinite(w) ? w * m.a : 0;
      let nh = Number.isFinite(h) ? h * m.d : 0;
      let nx = p.x;
      let ny = p.y;
      if (nw < 0) {
        nx += nw;
        nw = -nw;
      }
      if (nh < 0) {
        ny += nh;
        nh = -nh;
      }
      out.x = fmtGeomNum(nx);
      out.y = fmtGeomNum(ny);
      if (Number.isFinite(w)) out.width = fmtGeomNum(nw);
      if (Number.isFinite(h)) out.height = fmtGeomNum(nh);
    }
    return out;
  }
  if (tag === "polygon" || tag === "polyline") {
    return {
      ...base,
      points: offsetPointsByMatrix(base.points ?? "", m),
    };
  }
  return base;
}

/**
 * Snapshot of geometric attrs before a resize gesture (SvgCanvas base).
 * Used so each mousemove can restore the base, let SvgCanvas re-apply scale,
 * then bake remapped attrs for a non-stretched live preview.
 */
export function readGeomAttrsFromElement(
  el: Element
): Record<string, string> {
  const tag = localTagName(el.tagName);
  const names = GEOM_ATTRS[tag] ?? [];
  const out: Record<string, string> = {};
  for (const name of names) {
    const v = el.getAttribute(name);
    if (v != null) out[name] = v;
  }
  return out;
}

export function writeGeomAttrsToElement(
  el: Element,
  attrs: Record<string, string>
): void {
  for (const [name, v] of Object.entries(attrs)) {
    el.setAttribute(name, v);
  }
}

/**
 * Remap ephemeral resize/move transform into geometric attrs and reset the
 * trailing SvgCanvas resize transform triplet to identity. Keeps stroke width
 * stable and matches mouseup recalculation (esp. circle → min radius).
 */
export function bakeLiveResizePreview(el: Element): boolean {
  const m = readElementTransformMatrix(el);
  if (!m || isIdentityMat(m)) return false;
  const live = liveGeomAttrsFromElement(el);
  const tag = localTagName(el.tagName);
  const names = GEOM_ATTRS[tag] ?? [];
  if (!names.length) return false;
  for (const name of names) {
    const v = live[name];
    if (v != null) el.setAttribute(name, v);
  }
  resetResizeTransformSlots(el);
  return true;
}

/** Keep last 3 transform slots (translate/scale/translate) as identity. */
function resetResizeTransformSlots(el: Element): void {
  const svg = (el as SVGElement).ownerSVGElement;
  const list = (el as SVGGraphicsElement).transform?.baseVal;
  if (!svg || !list) {
    el.removeAttribute("transform");
    return;
  }
  while (list.numberOfItems < 3) {
    list.appendItem(svg.createSVGTransform());
  }
  const n = list.numberOfItems;
  const t0 = svg.createSVGTransform();
  t0.setTranslate(0, 0);
  const s = svg.createSVGTransform();
  s.setScale(1, 1);
  const t1 = svg.createSVGTransform();
  t1.setTranslate(0, 0);
  list.replaceItem(t0, n - 3);
  list.replaceItem(s, n - 2);
  list.replaceItem(t1, n - 1);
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
 * Display-only flip so section `<text>` stays upright under the Y-up canvas.
 * Glyphs are mirrored across the baseline `y`; `x` / text-anchor stay put.
 * Must not be written back into the document.
 */
export function sectionTextUprightTransform(y: number): string {
  const yy = Number.isFinite(y) ? y : 0;
  return `translate(0 ${2 * yy}) scale(1 -1)`;
}

function textBaseline(el: Element): { x: number; y: number } {
  const x = Number(el.getAttribute("x") ?? "0");
  const y = Number(el.getAttribute("y") ?? "0");
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  };
}

function formatSectionNum(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  return String(rounded);
}

/** Live drag delta of a section text baseline, or null when the pose is unchanged. */
export function sectionTextFollowDelta(
  el: Element
): { dx: number; dy: number } | null {
  if (localTagName(el.tagName) !== "text") return null;
  const m =
    parseTransformAttribute(el.getAttribute("transform")) ??
    readElementTransformMatrix(el);
  if (!m) return null;
  const { x, y } = textBaseline(el);
  const mapped = mapPoint(m, x, y);
  const dx = mapped.x - x;
  const dy = mapped.y - y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
  return { dx, dy };
}

/** Apply the Y-up display flip. Replaces any canvas transform on the text. */
export function applySectionTextUprightDisplay(el: Element): void {
  if (localTagName(el.tagName) !== "text") return;
  const { y } = textBaseline(el);
  el.setAttribute("transform", sectionTextUprightTransform(y));
}

/**
 * Fold the display flip (and any SvgCanvas drag composed onto it) back into
 * `x` / `y`, then drop `transform`. No-op when the text has no transform.
 */
export function bakeSectionTextCanvasPose(el: Element): void {
  if (localTagName(el.tagName) !== "text") return;
  // Prefer the attribute: detached / happy-dom `transform.baseVal` can drop
  // later items in `translate(...) scale(...)`.
  const m =
    parseTransformAttribute(el.getAttribute("transform")) ??
    readElementTransformMatrix(el);
  if (!m) {
    el.removeAttribute("transform");
    return;
  }
  const { x, y } = textBaseline(el);
  const mapped = mapPoint(m, x, y);
  if (Math.abs(mapped.x - x) > 1e-6) el.setAttribute("x", formatSectionNum(mapped.x));
  if (Math.abs(mapped.y - y) > 1e-6) el.setAttribute("y", formatSectionNum(mapped.y));
  el.removeAttribute("transform");
}

/**
 * Bake a pure translate into geometric attrs so remount/export keep the move.
 * Leaves non-translate transforms intact.
 */
function bakeEphemeralTranslate(el: Element): void {
  const tag = localTagName(el.tagName);
  if (tag === "text") {
    bakeSectionTextCanvasPose(el);
    return;
  }
  const pan = readEphemeralTranslate(el);
  if (!pan) return;
  el.removeAttribute("transform");
  if (!pan.tx && !pan.ty) return;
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
        (child.getAttribute("id") === SECTION_AXES_GROUP_ID ||
          child.getAttribute(SECTION_TEXT_OUTLINE_ATTR) === "1")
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
  if (localTagName(el.tagName) === "text") {
    out.__textBody = el.textContent ?? "";
  }
  return out;
}

/** Rebuild a shape element from tag + attrs. SVG `<text>` keeps `__textBody`. */
export function buildShapeXml(
  tag: string,
  attrs: Record<string, string>
): string {
  const parts: string[] = [];
  for (const [name, value] of Object.entries(attrs)) {
    if (name === "__textBody") continue;
    if (!value.trim() && name !== "d" && name !== "points") continue;
    parts.push(`${name}="${escapeAttr(value)}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  if (tag === "text") {
    return `<${tag}${attrText}>${escapeText(attrs.__textBody ?? "")}</${tag}>`;
  }
  return `<${tag}${attrText}/>`;
}

/** Display-only glyph outlines. Not a section shape and not persisted. */
export const SECTION_TEXT_OUTLINE_ATTR = "data-s3dx-text-outline";

type SectionTextOutlinePainter = (elementXml: string) => string | null;
let sectionTextOutlinePainter: SectionTextOutlinePainter | null = null;

/** Host registers spec-metric outline markup once fonts can be drawn. */
export function setSectionTextOutlinePainter(
  painter: SectionTextOutlinePainter | null
): void {
  sectionTextOutlinePainter = painter;
}

/** Presentation attrs used only for the profile canvas — not persisted. */
const PROFILE_PRESENTATION_ATTRS = new Set([
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-miterlimit",
  "vector-effect",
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
    // Display flip is canvas-only; a leftover copy must not enter the draft.
    if (tag === "text" && attr.name === "transform") continue;
    parts.push(`${attr.name}="${escapeAttr(attr.value)}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  if (tag === "text") {
    return `<${tag}${attrText}>${escapeText(el.textContent ?? "")}</${tag}>`;
  }
  return `<${tag}${attrText}/>`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

const PLAIN_NUMBER_RE =
  /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

/** True when the token is a bare number (not an expression / param). */
export function isPlainNumberAttr(raw: string): boolean {
  return PLAIN_NUMBER_RE.test(raw.trim());
}

function numsClose(a: string, b: string): boolean {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) {
    return Math.abs(na - nb) <= 1e-6 * Math.max(1, Math.abs(na), Math.abs(nb));
  }
  return a.trim() === b.trim();
}

function tagFromShapeXml(xml: string): string {
  const m = /^<\s*([A-Za-z_][\w:.-]*)/.exec(xml.trim());
  return m ? localTagName(m[1]!) : "";
}

/**
 * Keep authored path operands that still evaluate to the live canvas numbers.
 */
export function mergePathDPreservingExprs(
  authored: string,
  live: string,
  evalToken: (raw: string) => string | null
): string {
  const aSegs = parsePathD(authored);
  const lSegs = parsePathD(live);
  if (!aSegs.length || aSegs.length !== lSegs.length) return live;
  const out: PathSeg[] = [];
  for (let si = 0; si < aSegs.length; si++) {
    const a = aSegs[si]!;
    const l = lSegs[si]!;
    if (a.cmd !== l.cmd || a.values.length !== l.values.length) return live;
    out.push({
      cmd: a.cmd,
      values: a.values.map((av, vi) => {
        const lv = l.values[vi] ?? "";
        if (!av.trim() || isPlainNumberAttr(av)) return lv;
        const ev = evalToken(av.trim()) ?? av.trim();
        return numsClose(ev, lv) ? av : lv;
      }),
    });
  }
  return serializePathD(out);
}

function mergePointsPreservingExprs(
  authored: string,
  live: string,
  evalToken: (raw: string) => string | null
): string {
  const aToks = splitVecTokens(authored);
  const lToks = splitVecTokens(live);
  if (!aToks.length || aToks.length !== lToks.length) return live;
  return aToks
    .map((av, i) => {
      const lv = lToks[i] ?? "";
      if (!av.trim() || isPlainNumberAttr(av)) return lv;
      const ev = evalToken(av.trim()) ?? av.trim();
      return numsClose(ev, lv) ? av : lv;
    })
    .join(" ");
}

/**
 * Evaluate geometric attrs for SvgCanvas (numbers only), including expression
 * tokens inside path `d` / polygon `points`. `evalToken` returns a number
 * string or null.
 */
export function shapeXmlForCanvas(
  xml: string,
  evalToken: (raw: string) => string | null
): string {
  const tag = tagFromShapeXml(xml);
  if (!tag) return xml;
  const attrs = parseElementAttrs(xml);
  const names = GEOM_ATTRS[tag] ?? [];
  let changed = false;
  const next = { ...attrs };
  for (const name of names) {
    const raw = next[name];
    if (raw == null || !raw.trim()) continue;
    if (name === "d") {
      const ev = pathDForCanvas(raw, evalToken);
      if (ev !== raw) {
        next[name] = ev;
        changed = true;
      }
      continue;
    }
    if (name === "points") {
      const ev = pointsForCanvas(raw, evalToken);
      if (ev !== raw) {
        next[name] = ev;
        changed = true;
      }
      continue;
    }
    if (isPlainNumberAttr(raw)) continue;
    const ev = evalToken(raw.trim());
    if (ev == null || !isPlainNumberAttr(ev)) continue;
    if (next[name] !== ev) {
      next[name] = ev;
      changed = true;
    }
  }
  return changed ? buildShapeXml(tag, next) : xml;
}

/**
 * Merge live canvas geometry onto authored shape XML while keeping expression
 * attrs (including path `d` / `points` operands) that still evaluate to the
 * live number.
 */
export function mergeShapeXmlPreservingExprs(
  authoredXml: string,
  liveXml: string,
  evalToken: (raw: string) => string | null
): string {
  const tag = tagFromShapeXml(liveXml) || tagFromShapeXml(authoredXml);
  if (!tag) return liveXml;
  const authored = parseElementAttrs(authoredXml);
  const live = parseElementAttrs(liveXml);
  const out = { ...live };
  for (const name of GEOM_ATTRS[tag] ?? []) {
    const a = authored[name];
    if (a == null || !a.trim()) continue;
    const liveVal = live[name];
    if (liveVal == null) {
      out[name] = a;
      continue;
    }
    if (name === "d") {
      out[name] = mergePathDPreservingExprs(a, liveVal, evalToken);
      continue;
    }
    if (name === "points") {
      out[name] = mergePointsPreservingExprs(a, liveVal, evalToken);
      continue;
    }
    if (isPlainNumberAttr(a)) continue;
    const ev = evalToken(a.trim()) ?? a.trim();
    if (numsClose(ev, liveVal)) out[name] = a;
  }
  for (const [name, value] of Object.entries(authored)) {
    if (name in out) continue;
    if (PROFILE_PRESENTATION_ATTRS.has(name)) continue;
    if (name.startsWith("data-")) continue;
    out[name] = value;
  }
  return buildShapeXml(tag, out);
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
  if (kind === "text") {
    updates.__textBody = el.textContent ?? "";
  }
  return updates;
}

export type Bounds2D = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export function boundsFromShapeEl(el: Element): Bounds2D | null {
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
  if (local === "text") {
    const x = num(el.getAttribute("x"));
    const y = num(el.getAttribute("y"));
    const size = Math.max(num(el.getAttribute("font-size"), 16), 1);
    const n = Math.max((el.textContent ?? "").trim().length, 1);
    return { minX: x, minY: y, maxX: x + size * n * 0.7, maxY: y + size };
  }
  return null;
}

export function unionBounds(boxes: Bounds2D[]): Bounds2D | null {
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

/** Bounds of a single shape element markup (`<path…/>` etc.) in SVG user space. */
export function boundsFromShapeXml(elementXml: string): Bounds2D | null {
  const doc = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${elementXml}</svg>`,
    "image/svg+xml"
  );
  const el = doc.documentElement?.firstElementChild;
  if (!el) return null;
  return boundsFromShapeEl(el);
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
