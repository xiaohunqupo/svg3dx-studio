import type {
  AddChildKind,
  AnimationKind,
  ContainerKind,
  GeometryKind,
} from "@/types/file";
import { buildCoreLeafSnippet } from "@/nsdef/index";
import { extractRootProps } from "@/utils/styleClasses";

/** New documents default to draft 0.2 (frame-first). Opening 0.1 files stays supported. */
const NS = "urn:s3dx:draft:0.2";

export type AddChildMenuItem = {
  kind: Exclude<AddChildKind, "group" | "locator">;
  labelZh: string;
  labelEn: string;
  /** Unique dropdown value when several snippets share one element kind. */
  menuValue?: string;
  snippet?: string;
};

/** Leaf insert attrs come from nsdef required `default=` (optional defaults omitted). */
function leafSnippet(kind: GeometryKind, fallback: string): string {
  // Labels and dimensions need a body / measure points; nsdef leaves are empty.
  if (kind === "label" || kind === "dimension") return fallback;
  const fromNsdef = buildCoreLeafSnippet(kind);
  if (!fromNsdef) return fallback;
  // Useful non-default optional: quarter sector instead of full 360.
  if (kind === "sector-cylinder") {
    return fromNsdef.replace(/\/>$/, ` angle="90"/>`);
  }
  return fromNsdef;
}

const GEOMETRY_SNIPPETS: Record<GeometryKind, string> = {
  box: leafSnippet("box", `<s3dx:box length="100" width="100" height="100"/>`),
  cylinder: leafSnippet(
    "cylinder",
    `<s3dx:cylinder diameter="100" height="100"/>`
  ),
  sphere: leafSnippet("sphere", `<s3dx:sphere radius="50"/>`),
  cone: leafSnippet(
    "cone",
    `<s3dx:cone bottomDiameter="100" topDiameter="40" height="100"/>`
  ),
  torus: leafSnippet("torus", `<s3dx:torus diameter1="100" diameter2="25"/>`),
  wedge: leafSnippet(
    "wedge",
    `<s3dx:wedge length="100" width="100" height="100"/>`
  ),
  pyramid: leafSnippet(
    "pyramid",
    `<s3dx:pyramid length="100" width="100" height="100"/>`
  ),
  prism: leafSnippet(
    "prism",
    `<s3dx:prism sides="6" radius="50" height="100"/>`
  ),
  "sector-cylinder": leafSnippet(
    "sector-cylinder",
    `<s3dx:sector-cylinder diameter="100" height="100" angle="90"/>`
  ),
  // Dual-form leaves: nsdef marks side attrs optional; write default-form requireds.
  line: `<s3dx:line form="length" length="100"/>`,
  arc: `<s3dx:arc form="angles" radius="100" startAngle="0" angle="90"/>`,
  path: `<s3dx:path form="segments">
        <s3dx:line form="ends" from="0 0 0" to="100 0 0"/>
        <s3dx:arc form="ends" center="100 0 50"
                  from="100 0 0" to="150 0 50"/>
        <s3dx:line form="ends" from="150 0 50" to="150 0 100"/>
      </s3dx:path>`,
  // Constructs: required attrs written; optionals equal to nsdef default omitted.
  extrude: `<s3dx:extrude length="100">
        <s3dx:section>
          <path d="M 0 0 L 100 0 L 100 100 L 0 100 Z"/>
        </s3dx:section>
      </s3dx:extrude>`,
  revolve: `<s3dx:revolve>
        <s3dx:section s3dx:transform="matrix(1 0 0 0 0 1 0 -1 0 0 0 0)">
          <path d="M 40 0 L 100 0 L 100 100 L 40 60 Z"/>
        </s3dx:section>
      </s3dx:revolve>`,
  loft: `<s3dx:loft>
        <s3dx:section>
          <path d="M -50 -50 L 50 -50 L 50 50 L -50 50 Z"/>
        </s3dx:section>
        <s3dx:section s3dx:transform="translate(0 0 100)">
          <circle cx="0" cy="0" r="40"/>
        </s3dx:section>
      </s3dx:loft>`,
  // Path starts along +Z so identity section (XY) is already ⊥ path — no implied section rewrite.
  sweep: `<s3dx:sweep>
      <s3dx:section>
        <path d="M -20 -10 L 20 -10 L 20 10 L -20 10 Z"/>
      </s3dx:section>
      <s3dx:path form="polyline" points="0 0 0  0 0 100  100 0 100"/>
      </s3dx:sweep>`,
  pipe: `<s3dx:pipe form="child" radius="20" innerRadius="16">
        <s3dx:path form="polyline" points="0 0 0  100 0 0  100 0 100"/>
      </s3dx:pipe>`,
  gltf: `<s3dx:gltf href="assets/model.glb"/>`,
  svg3dx: `<s3dx:svg3dx href="parts/child.svg3dx" model="solid-view"/>`,
  // Standalone zero-thickness face (same element as construct profile child).
  section: `<s3dx:section>
          <circle cx="0" cy="0" r="50"/>
        </s3dx:section>`,
  text: `<s3dx:text x="0" y="0" font-size="24">空间文字</s3dx:text>`,
  label: `<s3dx:label tag="N1">标签</s3dx:label>`,
  dimension: `<s3dx:dimension tag="L" form="linear" from="0 0 0" to="100 0 0" offset="0 20 0"/>`,
};

export const LABEL_LEADER_SNIPPET = `<s3dx:label tag="N1" from="0 0 0" terminator="arrow" s3dx:transform="translate(40 0 40)">标签</s3dx:label>`;

export const DIMENSION_SNIPPETS = {
  linear: `<s3dx:dimension tag="L" form="linear" from="0 0 0" to="100 0 0" offset="0 20 0"/>`,
  diameter: `<s3dx:dimension tag="D" form="diameter" from="-50 0 0" to="50 0 0"/>`,
  radius: `<s3dx:dimension tag="R" form="radius" center="0 0 0" to="50 0 0"/>`,
  angle: `<s3dx:dimension tag="sweep" form="angle" center="0 0 0" from="100 0 0" to="0 100 0" radius="60"/>`,
  arc: `<s3dx:dimension tag="arc" form="arc" center="0 0 0" from="100 0 0" to="0 100 0" radius="120"/>`,
  sphereDiameter: `<s3dx:dimension form="diameter" spherical="true" from="-50 0 0" to="50 0 0"/>`,
  sphereRadius: `<s3dx:dimension form="radius" spherical="true" center="0 0 0" to="50 0 0"/>`,
} as const;

/** Empty pose socket (draft 0.2 role=locator). */
export const LOCATOR_SNIPPET = `<g role="locator" s3dx:transform="translate(0 0 0)"/>`;

const CONTAINER_SNIPPETS: Record<ContainerKind, string> = {
  "bool-union": `<s3dx:bool-union>
      </s3dx:bool-union>`,
  "bool-subtract": `<s3dx:bool-subtract>
      </s3dx:bool-subtract>`,
  "bool-intersect": `<s3dx:bool-intersect>
      </s3dx:bool-intersect>`,
  if: `<s3dx:if test="true">
      </s3dx:if>`,
  "if-not": `<s3dx:if-not test="false">
      </s3dx:if-not>`,
  "loop-points": `<s3dx:loop-points points="0 0 0  100 0 0  100 100 0  0 100 0">
      </s3dx:loop-points>`,
  // step optional default 1 → omit; start/end required → write.
  "loop-range": `<s3dx:loop-range start="0" end="3">
      </s3dx:loop-range>`,
};

/** Empty wrapper shell for multi-select wrap (`group` or container kinds). */
export function emptyWrapperSnippet(
  kind: "group" | ContainerKind
): string {
  if (kind === "group") return `<g>\n</g>`;
  return CONTAINER_SNIPPETS[kind];
}

/** Animation snippets (draft §10) — `repeat="0"` = indefinite (non-default). */
const ANIMATION_SNIPPETS: Record<AnimationKind, string> = {
  animate: `<s3dx:animate attributeName="--H" from="0" to="100" dur="2s" repeat="0"/>`,
  animateTransform: `<s3dx:animateTransform type="rotate" from="0 0 0" to="0 0 90" dur="2s" repeat="0"/>`,
};

const DEFAULT_SNIPPETS: Record<Exclude<AddChildKind, "group" | "locator">, string> =
  {
    ...GEOMETRY_SNIPPETS,
    ...CONTAINER_SNIPPETS,
    ...ANIMATION_SNIPPETS,
  };

/** Exactly one section under revolve (XY→XOZ default orientation). */
export const REVOLVE_SECTION_SNIPPET = `<s3dx:section s3dx:transform="matrix(1 0 0 0 0 1 0 -1 0 0 0 0)">
          <path d="M 40 0 L 100 0 L 100 100 L 40 60 Z"/>
        </s3dx:section>`;

/** Plain section for extrude / loft / sweep (no implied orientation rewrite). */
export const SECTION_SNIPPET = `<s3dx:section>
          <path d="M -20 -10 L 20 -10 L 20 10 L -20 10 Z"/>
        </s3dx:section>`;

/** Trajectory path under sweep (starts +Z so identity XY section is ⊥ path). */
export const SWEEP_PATH_SNIPPET = `<s3dx:path form="polyline" points="0 0 0  0 0 100  100 0 100"/>`;

/** 2D SVG leaves allowed inside `<s3dx:section>`. */
export const SECTION_SHAPE_SNIPPETS: Record<string, string> = {
  "svg-path": `<path d="M 40 0 L 100 0 L 100 100 L 40 60 Z"/>`,
  "svg-circle": `<circle cx="0" cy="50" r="40"/>`,
  "svg-rect": `<rect x="-40" y="0" width="80" height="100"/>`,
  "svg-ellipse": `<ellipse cx="0" cy="50" rx="40" ry="50"/>`,
  "svg-polygon": `<polygon points="40,0 100,0 100,100 40,60"/>`,
  "svg-text": `<text x="0" y="0" font-size="36">文字</text>`,
};

export type PathInsertKind =
  | "section"
  | keyof typeof SECTION_SHAPE_SNIPPETS
  | Exclude<AddChildKind, "group">;

export type PathInsertMenuItem = {
  kind: PathInsertKind;
  labelZh: string;
  labelEn: string;
};

export const SECTION_SHAPE_MENU: PathInsertMenuItem[] = [
  { kind: "svg-path", labelZh: "路径", labelEn: "Path" },
  { kind: "svg-circle", labelZh: "圆", labelEn: "Circle" },
  { kind: "svg-rect", labelZh: "矩形", labelEn: "Rect" },
  { kind: "svg-ellipse", labelZh: "椭圆", labelEn: "Ellipse" },
  { kind: "svg-polygon", labelZh: "多边形", labelEn: "Polygon" },
  { kind: "svg-text", labelZh: "文字", labelEn: "Text" },
];

/** Resolve insert snippet for tree path inserts (section / svg / containers). */
export function snippetForPathInsert(
  kind: string,
  parentKind?: string | null
): string | null {
  if (kind === "section") {
    return parentKind === "revolve"
      ? REVOLVE_SECTION_SNIPPET
      : SECTION_SNIPPET;
  }
  if (kind === "path" && (parentKind === "sweep" || parentKind === "loft")) {
    return SWEEP_PATH_SNIPPET;
  }
  if (kind in SECTION_SHAPE_SNIPPETS) return SECTION_SHAPE_SNIPPETS[kind]!;
  const fromDefault =
    DEFAULT_SNIPPETS[kind as Exclude<AddChildKind, "group" | "locator">];
  return fromDefault ?? null;
}

/** Minimal svg3dx shell when the editor is empty (same path as add-node). */
export function ensureSvgShell(content: string): string {
  const trimmed = content.trim();
  if (trimmed.includes("<svg")) return content;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg version="1.1" viewBox="0 0 800 600"
     xmlns="http://www.w3.org/2000/svg"
     xmlns:s3dx="${NS}">
  <defs>
  </defs>
  <s3dx:model id="solid-view" mode="solid" active="true">
  </s3dx:model>
</svg>
`;
}

function nextGroupId(content: string, kind: string): string {
  const re = new RegExp(`id="(group-${kind}-\\d+)"`, "g");
  let max = 0;
  for (const m of content.matchAll(re)) {
    const n = Number(m[1].split("-").pop());
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `group-${kind}-${max + 1}`;
}

/** Every `id` already written in the document. */
export function collectElementIds(content: string): Set<string> {
  const ids = new Set<string>();
  const re = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const m of content.matchAll(re)) {
    const id = (m[1] ?? m[2] ?? "").trim();
    if (id) ids.add(id);
  }
  return ids;
}

/** First free `{kind}-N` id. Adds it to `used`. */
export function allocateElementId(used: Set<string>, kind: string): string {
  const base =
    kind.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
    "node";
  let n = 1;
  let id = `${base}-${n}`;
  while (used.has(id)) {
    n += 1;
    id = `${base}-${n}`;
  }
  used.add(id);
  return id;
}

/**
 * Give the first element of a snippet a document-unique id.
 * An id already on the tag is kept when it is free.
 */
export function ensureSnippetId(
  snippet: string,
  content: string,
  kind?: string
): { snippet: string; id: string } {
  const m = /<([A-Za-z_][\w:.-]*)\b([^>]*)>/.exec(snippet);
  if (!m || m.index === undefined) return { snippet, id: "" };
  const tag = m[1]!;
  const rawBody = m[2] ?? "";
  const self = /\/\s*$/.test(rawBody);
  const attrs = self ? rawBody.replace(/\/\s*$/, "") : rawBody;
  const idMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  const current = (idMatch?.[1] ?? idMatch?.[2] ?? "").trim();
  const used = collectElementIds(content);
  if (current && !used.has(current)) return { snippet, id: current };
  const local = tag.includes(":") ? tag.slice(tag.lastIndexOf(":") + 1) : tag;
  const id = allocateElementId(used, kind || local);
  const attrsOut = current
    ? attrs.replace(/\bid\s*=\s*(?:"[^"]*"|'[^']*')/i, `id="${id}"`)
    : `${attrs} id="${id}"`;
  const open = self ? `<${tag}${attrsOut}/>` : `<${tag}${attrsOut}>`;
  return {
    snippet:
      snippet.slice(0, m.index) + open + snippet.slice(m.index + m[0].length),
    id,
  };
}

function insertGroupIntoDefs(svg: string, groupXml: string): string {
  if (/<\/defs>/i.test(svg)) {
    return svg.replace(/<\/defs>/i, `${groupXml}  </defs>`);
  }
  if (/<defs[^>]*>/i.test(svg)) {
    return svg.replace(/<defs([^>]*)>/i, `<defs$1>\n${groupXml}`);
  }
  return svg.replace(/<svg([^>]*)>/i, `<svg$1>\n  <defs>\n${groupXml}  </defs>\n`);
}

function referenceInActiveModel(svg: string, groupId: string): string {
  const use = `    <s3dx:use href="#${groupId}"/>\n`;
  if (/<s3dx:model[^>]*active="true"[^>]*>/i.test(svg)) {
    return svg.replace(
      /(<s3dx:model[^>]*active="true"[^>]*>)/i,
      `$1\n${use}`
    );
  }
  if (/<\/s3dx:model>/i.test(svg)) {
    return svg.replace(/<\/s3dx:model>/i, `${use}  </s3dx:model>`);
  }
  return svg.replace(
    /<\/svg>/i,
    `  <s3dx:model id="solid-view" mode="solid" active="true">\n${use}  </s3dx:model>\n</svg>`
  );
}

function lineEnding(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function attr(attrs: string, name: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i"
  );
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? "").trim() || null : null;
}

/**
 * Insert `childXml` before the matching close tag of `<g id="parentId">`.
 */
export function insertXmlIntoGroup(
  svg: string,
  parentId: string,
  childXml: string
): string {
  const openRe = /<g\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  let openEnd = -1;
  let selfClosing = false;
  let openAttrs = "";
  let openIndex = -1;

  while ((m = openRe.exec(svg))) {
    const attrs = m[1] ?? "";
    if (attr(attrs, "id") !== parentId) continue;
    openIndex = m.index;
    openEnd = m.index + m[0].length;
    openAttrs = attrs;
    selfClosing = /\/\s*>$/.test(m[0]);
    break;
  }
  if (openIndex < 0) return svg;

  const nl = lineEnding(svg);
  if (selfClosing) {
    const replacement = `<g${openAttrs}>${nl}${childXml}${nl}    </g>`;
    return svg.slice(0, openIndex) + replacement + svg.slice(openEnd);
  }

  let depth = 1;
  const tokenRe = /<\/?g\b[^>]*>/gi;
  tokenRe.lastIndex = openEnd;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(svg))) {
    const full = tm[0];
    if (/^<\//.test(full)) {
      depth -= 1;
      if (depth === 0) {
        const insertAt = tm.index;
        const pad = childXml.endsWith(nl) ? "" : nl;
        return (
          svg.slice(0, insertAt) + childXml + pad + svg.slice(insertAt)
        );
      }
      continue;
    }
    if (!/\/\s*>$/.test(full)) depth += 1;
  }
  return svg;
}

/** Insert an empty `<g>` into `<defs>` (not referenced by models). */
export function insertEmptyGroup(content: string): { content: string; id: string } {
  let svg = ensureSvgShell(content);
  const id = nextGroupId(svg, "new");
  const nl = lineEnding(svg);
  const group = `    <g id="${id}">${nl}    </g>${nl}`;
  svg = insertGroupIntoDefs(svg, group);
  return { content: svg, id };
}

/** Insert a pose-socket `<g role="locator">` into `<defs>`. */
export function insertLocatorGroup(content: string): {
  content: string;
  id: string;
} {
  let svg = ensureSvgShell(content);
  const id = nextGroupId(svg, "locator");
  const nl = lineEnding(svg);
  const group = `    <g id="${id}" role="locator" s3dx:transform="translate(0 0 0)">${nl}    </g>${nl}`;
  svg = insertGroupIntoDefs(svg, group);
  return { content: svg, id };
}

function nextModelId(content: string): string {
  const used = new Set<string>();
  const re = /<s3dx:model\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const id = attr(m[1] ?? "", "id");
    if (id) used.add(id);
  }
  let n = 1;
  while (used.has(`view-${n}`)) n += 1;
  return `view-${n}`;
}

/** Insert an empty `<s3dx:model>` before `</svg>`. */
export function insertEmptyModel(content: string): { content: string; id: string } {
  let svg = ensureSvgShell(content);
  const id = nextModelId(svg);
  const nl = lineEnding(svg);
  const block = `  <s3dx:model id="${id}" mode="solid">${nl}  </s3dx:model>${nl}`;
  if (/<\/svg>/i.test(svg)) {
    svg = svg.replace(/<\/svg>/i, `${block}</svg>`);
  } else {
    svg = `${svg}${nl}${block}`;
  }
  return { content: svg, id };
}

function nextMaterialId(content: string): string {
  const used = new Set<string>();
  const re = /<s3dx:material\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const id = attr(m[1] ?? "", "id");
    if (id) used.add(id);
  }
  let n = 1;
  while (used.has(`material-${n}`)) n += 1;
  return `material-${n}`;
}

/**
 * Insert a document-global `<s3dx:animate>` as a direct child of root `<svg>`
 * (§10.2). Prefers the first `:root` dashed custom property for `attributeName`.
 */
export function insertRootAnimate(
  content: string
): { content: string; attributeName: string } {
  let svg = ensureSvgShell(content);
  const rootProps = extractRootProps(svg);
  const attributeName =
    Object.keys(rootProps).find((k) => k.startsWith("--")) ?? "--H";
  const nl = lineEnding(svg);
  const snip = `  <s3dx:animate attributeName="${attributeName}" from="0" to="100" dur="2s" repeat="0"/>${nl}`;
  if (/<\/svg>/i.test(svg)) {
    svg = svg.replace(/<\/svg>/i, `${snip}</svg>`);
  } else {
    svg = `${svg}${nl}${snip}`;
  }
  return { content: svg, attributeName };
}

/** Insert an empty `<s3dx:material>` into `<s3dx:materials>` (creates the block if needed). */
export function insertEmptyMaterial(
  content: string
): { content: string; id: string } {
  let svg = ensureSvgShell(content);
  const id = nextMaterialId(svg);
  const nl = lineEnding(svg);
  const mat = `    <s3dx:material id="${id}" color="0.7 0.7 0.7 1" metalness="0" roughness="0.5"/>${nl}`;

  if (/<\/s3dx:materials>/i.test(svg)) {
    svg = svg.replace(/<\/s3dx:materials>/i, `${mat}  </s3dx:materials>`);
    return { content: svg, id };
  }

  const selfClose = /<s3dx:materials\b([^>]*)\/>/i.exec(svg);
  if (selfClose) {
    const open = selfClose[0].replace(/\/\s*>$/, ">");
    const replacement = `${open}${nl}${mat}  </s3dx:materials>`;
    svg =
      svg.slice(0, selfClose.index) +
      replacement +
      svg.slice(selfClose.index + selfClose[0].length);
    return { content: svg, id };
  }

  const block = `  <s3dx:materials>${nl}${mat}  </s3dx:materials>${nl}`;
  if (/<defs\b/i.test(svg)) {
    svg = svg.replace(/<defs\b/i, `${block}<defs`);
  } else if (/<\/svg>/i.test(svg)) {
    svg = svg.replace(/<\/svg>/i, `${block}</svg>`);
  } else {
    svg = `${svg}${nl}${block}`;
  }
  return { content: svg, id };
}

function nextTextureId(svg: string): string {
  const used = new Set<string>();
  const re = /<s3dx:texture\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    const id = attr(m[1] ?? "", "id");
    if (id) used.add(id);
  }
  let i = 1;
  while (used.has(`tex${i}`)) i += 1;
  return `tex${i}`;
}

/** Insert an empty `<s3dx:texture>` into `<s3dx:textures>` (creates the block if needed). */
export function insertEmptyTexture(
  content: string
): { content: string; id: string } {
  let svg = ensureSvgShell(content);
  const id = nextTextureId(svg);
  const nl = lineEnding(svg);
  const tex = `    <s3dx:texture id="${id}" fn="noise" scale="4" octaves="1" resolution="256"/>${nl}`;

  if (/<\/s3dx:textures>/i.test(svg)) {
    svg = svg.replace(/<\/s3dx:textures>/i, `${tex}  </s3dx:textures>`);
    return { content: svg, id };
  }

  const selfClose = /<s3dx:textures\b([^>]*)\/>/i.exec(svg);
  if (selfClose) {
    const open = selfClose[0].replace(/\/\s*>$/, ">");
    const replacement = `${open}${nl}${tex}  </s3dx:textures>`;
    svg =
      svg.slice(0, selfClose.index) +
      replacement +
      svg.slice(selfClose.index + selfClose[0].length);
    return { content: svg, id };
  }

  const block = `  <s3dx:textures>${nl}${tex}  </s3dx:textures>${nl}`;
  if (/<s3dx:materials\b/i.test(svg)) {
    svg = svg.replace(/<s3dx:materials\b/i, `${block}<s3dx:materials`);
  } else if (/<defs\b/i.test(svg)) {
    svg = svg.replace(/<defs\b/i, `${block}<defs`);
  } else if (/<\/svg>/i.test(svg)) {
    svg = svg.replace(/<\/svg>/i, `${block}</svg>`);
  } else {
    svg = `${svg}${nl}${block}`;
  }
  return { content: svg, id };
}

/** Span of `<s3dx:model id="…">…</s3dx:model>` (or self-closing), or null. */
function findModelSpan(
  svg: string,
  modelId: string
): { start: number; end: number } | null {
  const openRe = /<s3dx:model\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(svg))) {
    if (attr(m[1] ?? "", "id") !== modelId) continue;
    const full = m[0];
    const start = m.index;
    if (/\/\s*>$/.test(full)) {
      return { start, end: start + full.length };
    }
    let depth = 1;
    const tokenRe = /<\/?s3dx:model\b[^>]*>/gi;
    tokenRe.lastIndex = start + full.length;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(svg))) {
      const tok = tm[0];
      if (/^<\//.test(tok)) {
        depth -= 1;
        if (depth === 0) {
          return { start, end: tm.index + tok.length };
        }
      } else if (!/\/\s*>$/.test(tok)) {
        depth += 1;
      }
    }
    return null;
  }
  return null;
}

/** Remove an `<s3dx:model id>` block. */
export function removeModelById(content: string, modelId: string): string {
  if (!modelId) return content;
  const span = findModelSpan(content, modelId);
  if (!span) return content;
  let start = span.start;
  let end = span.end;
  // Trim a surrounding blank line when present.
  if (content[end] === "\n") end += 1;
  else if (content.slice(end, end + 2) === "\r\n") end += 2;
  return content.slice(0, start) + content.slice(end);
}

/**
 * Insert `<s3dx:use>` into a model. `href` may be bare id or `#id`; empty allowed.
 */
export function insertUseIntoModel(
  content: string,
  modelId: string,
  href = ""
): { content: string; href: string } {
  let svg = ensureSvgShell(content);
  const bare = href.trim().replace(/^#/, "");
  const hrefAttr = bare ? `#${bare}` : "";
  const nl = lineEnding(svg);
  const stamped = ensureSnippetId(`<s3dx:use href="${hrefAttr}"/>`, svg, "use");
  const use = `    ${stamped.snippet}${nl}`;

  const openRe = /<s3dx:model\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  let openEnd = -1;
  let selfClosing = false;
  let openIndex = -1;
  let openFull = "";
  while ((m = openRe.exec(svg))) {
    if (attr(m[1] ?? "", "id") !== modelId) continue;
    openIndex = m.index;
    openFull = m[0];
    openEnd = m.index + m[0].length;
    selfClosing = /\/\s*>$/.test(m[0]);
    break;
  }
  if (openIndex < 0) return { content: svg, href: hrefAttr };

  if (selfClosing) {
    const openTag = openFull.replace(/\/\s*>$/, ">");
    const replacement = `${openTag}${nl}${use}  </s3dx:model>`;
    svg = svg.slice(0, openIndex) + replacement + svg.slice(openEnd);
    return { content: svg, href: hrefAttr };
  }

  let depth = 1;
  const tokenRe = /<\/?s3dx:model\b[^>]*>/gi;
  tokenRe.lastIndex = openEnd;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(svg))) {
    const full = tm[0];
    if (/^<\//.test(full)) {
      depth -= 1;
      if (depth === 0) {
        svg = svg.slice(0, tm.index) + use + svg.slice(tm.index);
        return { content: svg, href: hrefAttr };
      }
      continue;
    }
    if (!/\/\s*>$/.test(full)) depth += 1;
  }
  return { content: svg, href: hrefAttr };
}

/** Insert a primitive group into defs and reference it from the active model. */
export function insertPrimitive(content: string, kind: GeometryKind): string {
  let svg = ensureSvgShell(content);
  const id = nextGroupId(svg, kind);
  const nl = lineEnding(svg);
  const body = ensureSnippetId(DEFAULT_SNIPPETS[kind], svg, kind).snippet;
  const group = `    <g id="${id}">${nl}      ${body}${nl}    </g>${nl}`;
  svg = insertGroupIntoDefs(svg, group);
  return referenceInActiveModel(svg, id);
}

export type InsertChildResult = {
  content: string;
  /** Id written on the new element. */
  childId?: string;
  kind: AddChildKind;
};

/** Insert a nested group or basic solid into an existing `<g id>`. */
export function insertChildIntoGroup(
  content: string,
  parentGroupId: string,
  kind: AddChildKind,
  opts?: { snippet?: string }
): InsertChildResult {
  const svg = ensureSvgShell(content);
  const nl = lineEnding(svg);

  if (kind === "group") {
    const id = nextGroupId(svg, "new");
    const child = `      <g id="${id}">${nl}      </g>${nl}`;
    return {
      content: insertXmlIntoGroup(svg, parentGroupId, child),
      childId: id,
      kind,
    };
  }

  if (kind === "locator") {
    const id = nextGroupId(svg, "locator");
    const child = `      <g id="${id}" role="locator" s3dx:transform="translate(0 0 0)">${nl}      </g>${nl}`;
    return {
      content: insertXmlIntoGroup(svg, parentGroupId, child),
      childId: id,
      kind,
    };
  }

  let body = opts?.snippet ?? DEFAULT_SNIPPETS[kind];
  if (!body) {
    return { content: svg, kind };
  }
  const stamped = ensureSnippetId(body, svg, kind);
  body = stamped.snippet;
  const child = `      ${body}${nl}`;
  return {
    content: insertXmlIntoGroup(svg, parentGroupId, child),
    kind,
    childId: stamped.id || undefined,
  };
}

/** Build a `s3dx:gltf` element snippet with the given href. */
export function gltfSnippet(href: string): string {
  const safe = href.replace(/"/g, "&quot;");
  return `<s3dx:gltf href="${safe}"/>`;
}

/** Span of `<g id="…">…</g>` (or self-closing), or null. */
function findGroupSpan(
  svg: string,
  groupId: string
): { start: number; end: number } | null {
  const openRe = /<g\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(svg))) {
    const attrs = m[1] ?? "";
    if (attr(attrs, "id") !== groupId) continue;
    const full = m[0];
    const start = m.index;
    if (/\/\s*>$/.test(full)) {
      return { start, end: start + full.length };
    }
    let depth = 1;
    const tokenRe = /<\/?g\b[^>]*\/?>/gi;
    tokenRe.lastIndex = start + full.length;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(svg))) {
      const tok = tm[0];
      if (/^<\//.test(tok)) {
        depth -= 1;
        if (depth === 0) {
          return { start, end: tm.index + tok.length };
        }
      } else if (!/\/\s*>$/.test(tok)) {
        depth += 1;
      }
    }
    return null;
  }
  return null;
}

/** Rewrite `href="#from"` / `href='#from'` (use targets) when a defs `<g id>` is renamed. */
export function rewriteGroupHrefRefs(
  content: string,
  from: string,
  to: string
): string {
  if (!from || !to || from === to) return content;
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return content
    .replace(new RegExp(`(\\bhref\\s*=\\s*")#${esc}(")`, "gi"), `$1#${to}$2`)
    .replace(new RegExp(`(\\bhref\\s*=\\s*')#${esc}(')`, "gi"), `$1#${to}$2`);
}

/**
 * Remove a `<g id>` and any `<s3dx:use href="#id">` references.
 * Nested markup inside the group is removed with it.
 */
export function removeGroupById(content: string, groupId: string): string {
  if (!groupId) return content;
  let svg = content;
  const span = findGroupSpan(svg, groupId);
  if (span) {
    let start = span.start;
    let end = span.end;
    // Trim a surrounding blank line when present.
    if (svg[end] === "\n") end += 1;
    else if (svg.slice(end, end + 2) === "\r\n") end += 2;
    svg = svg.slice(0, start) + svg.slice(end);
  }
  const useRe = new RegExp(
    `\\s*<s3dx:use\\b[^>]*\\bhref\\s*=\\s*[\"']#${groupId.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    )}[\"'][^>]*\\/?>`,
    "gi"
  );
  svg = svg.replace(useRe, "");
  return svg;
}

/** Curves / wire — draft §3.2.3 (menu: 二维图元). */
export const CURVE_MENU: AddChildMenuItem[] = [
  { kind: "line", labelZh: "直线", labelEn: "Line" },
  { kind: "arc", labelZh: "圆弧", labelEn: "Arc" },
  { kind: "path", labelZh: "路径", labelEn: "Path" },
];

/** Basic solids — draft §3.2.2 (menu: 三维图元). */
export const SOLID_MENU: AddChildMenuItem[] = [
  { kind: "box", labelZh: "长方体", labelEn: "Box" },
  { kind: "cylinder", labelZh: "圆柱", labelEn: "Cylinder" },
  { kind: "sphere", labelZh: "球体", labelEn: "Sphere" },
  { kind: "cone", labelZh: "圆锥", labelEn: "Cone" },
  { kind: "torus", labelZh: "圆环", labelEn: "Torus" },
  { kind: "wedge", labelZh: "楔体", labelEn: "Wedge" },
  { kind: "prism", labelZh: "棱柱", labelEn: "Prism" },
  { kind: "sector-cylinder", labelZh: "扇形柱", labelEn: "Sector Cylinder" },
  { kind: "pyramid", labelZh: "棱锥", labelEn: "Pyramid" },
];

/** Construction solids — draft §3.2.4 (menu: 造型图元). */
export const MODELING_MENU: AddChildMenuItem[] = [
  { kind: "extrude", labelZh: "拉伸体", labelEn: "Extrude" },
  { kind: "revolve", labelZh: "旋转体", labelEn: "Revolve" },
  { kind: "loft", labelZh: "放样体", labelEn: "Loft" },
  { kind: "sweep", labelZh: "扫掠体", labelEn: "Sweep" },
  { kind: "pipe", labelZh: "圆管", labelEn: "Pipe" },
  { kind: "section", labelZh: "截面", labelEn: "Section" },
  { kind: "text", labelZh: "文字", labelEn: "Text" },
];

/** Camera-facing labels and dimensions — draft §3.2.4 (menu: 标注). */
export const ANNOTATION_MENU: AddChildMenuItem[] = [
  { kind: "label", labelZh: "标签", labelEn: "Label", menuValue: "label" },
  {
    kind: "label",
    labelZh: "引线标签",
    labelEn: "Leader label",
    menuValue: "label-leader",
    snippet: LABEL_LEADER_SNIPPET,
  },
  {
    kind: "dimension",
    labelZh: "线性尺寸",
    labelEn: "Linear dimension",
    menuValue: "dimension-linear",
    snippet: DIMENSION_SNIPPETS.linear,
  },
  {
    kind: "dimension",
    labelZh: "直径尺寸",
    labelEn: "Diameter dimension",
    menuValue: "dimension-diameter",
    snippet: DIMENSION_SNIPPETS.diameter,
  },
  {
    kind: "dimension",
    labelZh: "半径尺寸",
    labelEn: "Radius dimension",
    menuValue: "dimension-radius",
    snippet: DIMENSION_SNIPPETS.radius,
  },
  {
    kind: "dimension",
    labelZh: "角度尺寸",
    labelEn: "Angle dimension",
    menuValue: "dimension-angle",
    snippet: DIMENSION_SNIPPETS.angle,
  },
  {
    kind: "dimension",
    labelZh: "弧长尺寸",
    labelEn: "Arc length dimension",
    menuValue: "dimension-arc",
    snippet: DIMENSION_SNIPPETS.arc,
  },
  {
    kind: "dimension",
    labelZh: "球面直径",
    labelEn: "Spherical diameter",
    menuValue: "dimension-sphere-diameter",
    snippet: DIMENSION_SNIPPETS.sphereDiameter,
  },
  {
    kind: "dimension",
    labelZh: "球面半径",
    labelEn: "Spherical radius",
    menuValue: "dimension-sphere-radius",
    snippet: DIMENSION_SNIPPETS.sphereRadius,
  },
];

/** External triangle asset / nested recipe — draft §3.2.5 / §3.2.7. */
export const ASSET_MENU: AddChildMenuItem[] = [
  { kind: "gltf", labelZh: "glTF 引用", labelEn: "glTF" },
  { kind: "svg3dx", labelZh: "嵌套配方", labelEn: "Nested svg3dx" },
];

/** Boolean ops — 并集 / 差集 / 交集. */
export const BOOL_MENU: AddChildMenuItem[] = [
  { kind: "bool-union", labelZh: "并集", labelEn: "Union" },
  { kind: "bool-subtract", labelZh: "差集", labelEn: "Subtract" },
  { kind: "bool-intersect", labelZh: "交集", labelEn: "Intersect" },
];

export const LOGIC_MENU: AddChildMenuItem[] = [
  { kind: "if", labelZh: "如果", labelEn: "If" },
  { kind: "if-not", labelZh: "如果非", labelEn: "If not" },
];

export const LOOP_MENU: AddChildMenuItem[] = [
  { kind: "loop-points", labelZh: "点列循环", labelEn: "Loop points" },
  { kind: "loop-range", labelZh: "范围循环", labelEn: "Loop range" },
];

/** Parameter + transform animation — draft §10 (menu: 动画). */
export const ANIM_MENU: AddChildMenuItem[] = [
  { kind: "animate", labelZh: "参数动画", labelEn: "Animate" },
  { kind: "animateTransform", labelZh: "变换动画", labelEn: "Animate transform" },
];

/**
 * Transform animation only — for figure / bool hosts that are not parameter
 * scope (`<g>` / root `<svg>`). Spec §10.3.
 */
export const ANIM_TRANSFORM_MENU: AddChildMenuItem[] = [
  { kind: "animateTransform", labelZh: "变换动画", labelEn: "Animate transform" },
];

/** All insertable geometry kinds (curves + solids + modeling + annotations + assets). */
export const PRIMITIVE_MENU: AddChildMenuItem[] = [
  ...CURVE_MENU,
  ...SOLID_MENU,
  ...MODELING_MENU,
  ...ANNOTATION_MENU,
  ...ASSET_MENU,
];

/** Every non-group add-child kind (for type guards / menus). */
export const ADD_CHILD_MENU: AddChildMenuItem[] = [
  ...PRIMITIVE_MENU,
  ...BOOL_MENU,
  ...LOGIC_MENU,
  ...LOOP_MENU,
  ...ANIM_MENU,
];

/** @deprecated Prefer SOLID_MENU; kept for callers expecting solid list. */
export const BASIC_SOLID_KINDS: GeometryKind[] = SOLID_MENU.map(
  (p) => p.kind as GeometryKind
);
