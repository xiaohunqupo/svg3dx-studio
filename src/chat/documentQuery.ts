/**
 * Structured document queries for the AI tools.
 * Tree handles (`defs:group.0`, `model:id.0`, `material:id`) are the values
 * read/write tools accept. An XML `id` is not a handle unless it is a `<g>`.
 * Index handles expire after a structural edit; `validateDocument` is the
 * document check that preview must not replace with evaluator warnings.
 */

import { extractDocumentMaterials } from "@/utils/documentMaterials";
import { extractDocumentTextures } from "@/utils/documentTextures";
import { getCoreNsdef } from "@/nsdef/index";
import { resolvedAttrs } from "@/nsdef/parse";
import { normalizeAttrCommit } from "@/utils/attrDefault";
import {
  applyAttrsAtPath,
  listChildOpensAtPath,
  listRootAnimOpens,
  nodeKindAtPath,
  readAttrsAtPath,
  readElementTextAtPath,
  replaceElementTextAtPath,
} from "@/utils/nodeXmlEdit";
import { extractClassRules, extractDefsGroups, extractRootProps } from "@/utils/styleClasses";
import {
  allocateElementId,
  collectElementIds,
  snippetForPathInsert,
} from "@/utils/svgEdit";
import { isPlainNumberAttr } from "@/utils/shapeSvgEditor";

export type NodeRole =
  | "definition"
  | "instance"
  | "model"
  | "material"
  | "texture"
  | "animate";

export type ListedNode = {
  handle: string;
  role: NodeRole;
  kind: string;
  id: string | null;
  parent: string | null;
  href?: string;
  /** Element body for text, label, and dimension. */
  text?: string;
};

const TEXT_BODY_KINDS = new Set(["text", "label", "dimension"]);
const BODY_UPDATE_NAMES = new Set(["text", "body", "__textBody"]);

export function hasElementTextBody(kind: string): boolean {
  return TEXT_BODY_KINDS.has(kind);
}

export function normalizeElementTextBody(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function readNodeTextBody(
  content: string,
  handle: string
): string | null {
  const kind = nodeKindAtPath(content, handle)?.kind;
  if (!kind || !hasElementTextBody(kind)) return null;
  const raw = readElementTextAtPath(content, handle);
  if (raw == null) return null;
  return normalizeElementTextBody(raw);
}

export function splitAttrAndTextUpdates(updates: Record<string, string>): {
  attrs: Record<string, string>;
  text?: string;
} {
  const attrs = { ...updates };
  if (!Object.prototype.hasOwnProperty.call(attrs, "__textBody")) {
    return { attrs };
  }
  const text = attrs.__textBody ?? "";
  delete attrs.__textBody;
  return { attrs, text };
}

export type InstanceRef = {
  handle: string;
  modelId: string | null;
  href: string;
};

export type FoundNode = ListedNode & {
  /** Model `<s3dx:use>` nodes that show this definition. Empty if it is not instanced. */
  instances: InstanceRef[];
};

export type NodeListScope =
  | "all"
  | "definitions"
  | "instances"
  | "materials"
  | "textures";

const META_ATTRS = [
  "id",
  "class",
  "style",
  "fill",
  "material",
  "opacity",
  "s3dx:transform",
  "transform",
  /** Pose socket marker on `<g>` (draft 0.2 `role="locator"`). */
  "role",
];

/** Geometry / container attrs the evaluator knows. Meta attrs are added on top. */
const KIND_ATTRS: Record<string, string[]> = {
  box: ["length", "width", "height"],
  cylinder: ["diameter", "height"],
  sphere: ["radius"],
  cone: ["bottomDiameter", "topDiameter", "height"],
  torus: ["diameter1", "diameter2", "angle"],
  wedge: ["length", "width", "height", "topLength"],
  pyramid: ["length", "width", "height", "topLength", "topWidth"],
  prism: ["sides", "radius", "height"],
  "sector-cylinder": ["diameter", "height", "angle"],
  line: ["form", "length", "from", "to"],
  arc: [
    "form",
    "radius",
    "startAngle",
    "angle",
    "center",
    "from",
    "mid",
    "to",
    "major",
  ],
  // `d` / `fill-rule`: also cover unprefixed SVG `<path>` under section
  // (walk kind is `path`, same local name as s3dx:path).
  path: ["form", "points", "d", "fill-rule"],
  extrude: ["length", "dir"],
  revolve: ["angle", "solid"],
  loft: ["solid", "blend"],
  sweep: [
    "refDir",
    "solid",
    "outerCorner",
    "innerCorner",
    "outerCornerRadius",
    "innerCornerRadius",
    "miterLimit",
  ],
  pipe: [
    "form",
    "radius",
    "innerRadius",
    "outerCorner",
    "innerCorner",
    "outerCornerRadius",
    "innerCornerRadius",
    "miterLimit",
  ],
  gltf: ["href", "clip"],
  svg3dx: ["href", "model", "params"],
  group: [],
  use: ["href"],
  model: ["id", "mode", "active"],
  materials: [],
  textures: [],
  fonts: [],
  font: ["family", "href"],
  material: [
    "id",
    "color",
    "metalness",
    "roughness",
    "emissive",
    "emissiveIntensity",
    "ior",
    "transmission",
    "thickness",
    "clearcoat",
    "clearcoatRoughness",
    "occlusion",
    "normalScale",
    "colorMap",
    "metalnessMap",
    "roughnessMap",
    "emissiveMap",
    "normalMap",
    "occlusionMap",
    "ormMap",
  ],
  texture: [
    "id",
    "fn",
    "href",
    "resolution",
    "wrap",
    "offset",
    "repeat",
    "rotation",
    "colorSpace",
    "scale",
    "octaves",
    "persistence",
    "lacunarity",
    "seed",
    "contrast",
    "colorA",
    "colorB",
    "color",
    "axis",
    "duty",
    "ease",
    "radius",
    "source",
    "strength",
  ],
  section: [],
  "svg-path": ["d", "fill-rule"],
  "svg-circle": ["cx", "cy", "r"],
  circle: ["cx", "cy", "r"],
  "svg-rect": ["x", "y", "width", "height"],
  rect: ["x", "y", "width", "height"],
  "svg-ellipse": ["cx", "cy", "rx", "ry"],
  ellipse: ["cx", "cy", "rx", "ry"],
  "svg-polygon": ["points"],
  polygon: ["points"],
  // Walk kind for both `<s3dx:text>` and section SVG `<text>` is `text`.
  text: ["x", "y", "font-size", "font-family", "text-anchor", "dominant-baseline"],
  label: ["tag", "from", "via", "terminator"],
  dimension: ["tag", "form", "from", "to", "center", "offset", "radius", "major", "spherical", "precision", "unit", "text-plane"],
  "svg-text": ["x", "y", "font-size", "font-family", "text-anchor", "dominant-baseline"],
  "bool-union": [],
  "bool-subtract": [],
  "bool-intersect": [],
  if: ["test"],
  "if-not": ["test"],
  "loop-points": ["points"],
  "loop-range": ["start", "end", "step"],
  animate: [
    "attributeName",
    "from",
    "to",
    "dur",
    "repeat",
    "begin",
    "end",
    "calcMode",
    "ease",
    "values",
    "keyTimes",
    "fill",
  ],
  animateTransform: [
    "attributeName",
    "type",
    "from",
    "to",
    "dur",
    "repeat",
    "begin",
    "calcMode",
    "ease",
    "values",
    "keyTimes",
  ],
};

const STRUCTURAL_LOCALS = new Set([
  "svg",
  "defs",
  "style",
  "script",
  "metadata",
  "title",
  "desc",
  "g",
  // SVG 2D annotation layer (samples + §1.3); not evaluated as 3D.
  "text",
  "tspan",
]);

/** Lowercased keys of {@link KIND_ATTRS} for case-insensitive open-tag checks. */
const KNOWN_KIND_LOCALS = new Set(
  Object.keys(KIND_ATTRS).map((k) => k.toLowerCase())
);

/** Structural SVG / Studio hosts plus every kind in {@link KIND_ATTRS}. */
export function isKnownDocumentElement(localName: string): boolean {
  const local = localName.trim().toLowerCase();
  if (!local) return false;
  if (STRUCTURAL_LOCALS.has(local)) return true;
  return KNOWN_KIND_LOCALS.has(local);
}

const WORLD =
  "Z-up. XY is the ground plane. XYZ values are space-separated numbers. Angles are degrees. Placement is s3dx:transform on the node or an ancestor <g>.";

const KIND_NOTES: Record<
  string,
  { coords?: string; children?: string; params?: Record<string, string> }
> = {
  box: {
    coords:
      "Axis-aligned about the local origin. length=X, width=Y, height=Z. Pose with s3dx:transform.",
    params: {
      length: "Size along local X.",
      width: "Size along local Y.",
      height: "Size along local Z.",
    },
  },
  cylinder: {
    coords: "Axis along local +Z from z=0 to z=height, centered on XY. Pose with s3dx:transform.",
    params: { diameter: "Diameter.", height: "Height along +Z." },
  },
  sphere: {
    coords: "Centered on the local origin. Pose with s3dx:transform.",
    params: { radius: "Radius." },
  },
  cone: {
    coords:
      "Axis along local +Z from z=0 to z=height. bottomDiameter at z=0, topDiameter at z=height.",
    params: {
      bottomDiameter: "Diameter at z=0.",
      topDiameter: "Diameter at z=height.",
      height: "Height along +Z.",
    },
  },
  torus: {
    coords: "Ring in the local XY plane, centered on the origin. Pose with s3dx:transform.",
    params: {
      diameter1: "Major diameter (tube centerline).",
      diameter2: "Tube diameter.",
      angle: "Sweep in degrees. 360 is closed.",
    },
  },
  wedge: {
    coords:
      "Corner at the local origin. length=+X, width=+Y, height=+Z. Thick face at length 0.",
    params: {
      topLength: "Top-face length from the thick end. 0 collapses the top to a ridge.",
    },
  },
  pyramid: {
    coords: "Base centered on the local origin in XY; height along +Z.",
    params: {
      topLength: "Top rectangle length. 0 is a point apex.",
      topWidth: "Top rectangle width. Defaults to topLength.",
    },
  },
  prism: {
    coords:
      "Regular n-gonal prism: base center at the origin in XY; height along +Z. Vertex 0 on +X; vertices spaced right-handed about +Z. Arbitrary polygons use extrude.",
    params: {
      sides: "Integer number of base sides (≥3). Recommended insert 6.",
      radius: "Circumradius of the base (positive). Recommended insert 50.",
      height: "Extrusion along +Z. Recommended insert 100.",
    },
  },
  "sector-cylinder": {
    coords: "Partial cylinder: axis along local +Z, angle is the sector sweep in degrees.",
  },
  line: {
    coords:
      "form=length: local origin → +X; length required (recommended 100). form=ends: from/to required (no length); path child may omit from to join previous end.",
  },
  arc: {
    coords:
      "form=angles: radius+startAngle+angle required (rec. 100/0/90). form=ends: to required; center optional (default 0 0 0); from optional on path join; optional major. form=three: from+mid+to required (rec. 100 0 0 / 70.710678 70.710678 0 / 0 100 0); mid selects sweep.",
  },
  path: {
    coords:
      "form=segments uses child s3dx:line / s3dx:arc. form=polyline uses points as XYZ triplets. Under section, unprefixed SVG path uses d + optional fill-rule (nonzero|evenodd) for holed profiles.",
    children: "line and arc children when form=segments.",
    params: {
      "fill-rule":
        "SVG paint on section profile paths: nonzero | evenodd (default nonzero). Multi-subpath d + evenodd makes holes.",
    },
  },
  "svg-path": {
    coords:
      "SVG path under s3dx:section (profile in section XY). Multi-subpath d + fill-rule for holes.",
    params: {
      d: "SVG path data (M/L/H/V/Z; curves flattened for solids).",
      "fill-rule": "nonzero | evenodd (default nonzero).",
    },
  },
  extrude: {
    coords:
      "Extrudes the child section along dir (default section +Z) by length. Section pose is s3dx:transform on the section.",
    children:
      "One s3dx:section containing a 2D path, circle, rect, ellipse, polygon, or SVG text.",
  },
  revolve: {
    coords:
      "Spins the section around local +Z. The default section transform maps the SVG XY profile onto the XOZ plane.",
    children: "One s3dx:section. Under revolve, pass kind=section so the editor inserts the XOZ orientation.",
    params: { angle: "Sweep in degrees.", solid: "true closes the volume." },
  },
  loft: {
    coords:
      "Skins ordered section planes. blend is the shape approach law only (when the profile morphs); it does not change side vertex normals. Circles/arcs shade smooth; arc↔line joins stay hard. Optional child path guides how section origins travel between poses (guide loft); orientation stays from each section transform.",
    children:
      "Two or more s3dx:section nodes; each section pose is s3dx:transform. Optional one s3dx:path centerline.",
    params: {
      blend:
        "Approach law f(t) for profile morph between adjacent sections: linear|sine|cosine|tan|cotan. Centers advance in t (line or guide path).",
      solid: "true closes with flat end caps.",
    },
  },
  sweep: {
    coords:
      "Follow Path: section is the real profile+pose; path moves the origin. Profile stays normal to the tangent. Section plane must be perpendicular to the path start (coplanar → no solid). Default parallel transport banks with bends (t_in×t_out); optional refDir is FixedReference (+X).",
    children: "One s3dx:section, then one s3dx:path trajectory.",
    params: {
      refDir:
        "Optional FixedReference vector in sweep-local space. When set, project onto the tangent normal plane as profile +X.",
    },
  },
  pipe: {
    coords:
      "Tube along a path. radius is the outer radius; innerRadius makes a hollow pipe. form=inline uses path=…; form=child uses a child s3dx:path.",
    children: "One s3dx:path when form=child.",
  },
  gltf: { coords: "External triangle asset. href is a document-relative path such as assets/model.glb. Optional clip names a glTF animation; empty shows the bind pose." },
  svg3dx: {
    coords:
      "Nested svg3dx recipe. href is a document-relative .svg3dx/.svg path (not .svg3dxz). model is the bare id of a child <s3dx:model>. Optional params injects CSS-like --name:value overrides into the child root.",
    params: {
      href: "Document-relative path to another .svg3dx (or 3D-enabled .svg).",
      model: "Bare id of a <s3dx:model> in the child document.",
      params: "Optional --name:value; … declarations evaluated in the parent scope.",
    },
  },
  group: {
    coords: "Definition group under defs. A model shows it with s3dx:use href=\"#id\".",
  },
  use: { coords: "Instance of a defs group. href must be #groupId." },
  model: { coords: "A view. Children are s3dx:use instances, not the geometry definitions." },
  materials: {
    coords: "Document material library. Direct child of root <svg>; children are s3dx:material only.",
  },
  textures: {
    coords: "Document texture library. Direct child of root <svg>; children are s3dx:texture only.",
  },
  fonts: {
    coords: "Document font library. Child of root <svg> or <defs>; children are s3dx:font only.",
  },
  font: {
    coords:
      "Document font file. family is the name font-family matches; href is a document-relative OTF or TTF path.",
    params: {
      family: "Author-facing family name matched by font-family.",
      href: "Document- or package-relative OTF/TTF path.",
    },
  },
  material: {
    coords:
      "Document PBR material. Reference it as material=\"url(#id)\". Map attrs are url(#textureId) only.",
    params: {
      color: "RGBA floats 0..1, e.g. \"0.7 0.2 0.2 1\".",
      metalness: "0..1.",
      roughness: "0..1.",
      emissive: "RGB emissive color.",
      emissiveIntensity: "Emissive scale.",
      transmission: "0..1 physical transmission.",
      ior: "Index of refraction (default 1.5).",
      clearcoat: "0..1 clearcoat weight.",
      colorMap: "url(#textureId) base-color map.",
      ormMap: "url(#textureId) packed occlusion/roughness/metalness. Split maps win if both set.",
      normalMap: "url(#textureId) tangent-space normal map.",
    },
  },
  texture: {
    coords:
      "Document texture resource. Materials reference it with url(#id). fn=image uses external href only (no data:).",
    params: {
      fn: "noise | checker | stripes | gradient | dots | normal-from-height | constant | image.",
      href: "Required for fn=image; package- or document-relative path.",
      source: "For normal-from-height: url(#heightTextureId).",
      color: "For fn=constant: RGBA color.",
      wrap: "repeat | clamp | mirror.",
      colorSpace: "srgb | linear.",
    },
  },
  section: {
    coords:
      "2D profile in section-local XY. Pose with s3dx:transform on the section (no origin/normal attrs).",
    children:
      "A 2D path, circle, rect, ellipse, polygon, or SVG <text>. Each character is an independent holed island.",
  },
  label: {
    coords:
      "Label with its own text. Captions are planar glyphs on local XY, like s3dx:text. Text anchor is the local origin. from and via are parent-assembly points and do not move with s3dx:transform. Optional from draws a leader. Pose the text with s3dx:transform. Body is a single-line string; pass it as text on insert or update. Screen HTML plates are optional host chrome.",
    params: {
      tag: "Short badge such as N1.",
      from: "Feature point in parent assembly coordinates. When written, draw a leader.",
      via: "Optional leader kink in parent assembly coordinates; used only with from.",
      terminator: "arrow | dot | none. Default arrow when from is written.",
    },
  },
  dimension: {
    coords:
      "Dimension annotation with its own value text. Captions are planar glyphs in the dimension-line or dimension-arc plane by default, on the readable front, anchored at the midpoint and offset to the outer side; text-plane=local puts them on the annotation local XY instead. Both follow s3dx:transform. Measure points are local. Empty body shows the measured value; pass text to override that caption. Insert chooses the snippet for form. Screen HTML plates are optional host chrome.",
    params: {
      tag: "Short badge such as L. Only when it names a document parameter does editing the plate write that parameter.",
      form: "linear | diameter | radius | angle | arc. diameter and arc must be written.",
      from: "Linear/diameter start; angle/arc side or arc start.",
      to: "Linear/diameter end; radius point; angle/arc other side or arc end.",
      center: "Radius center, angle vertex, or arc center.",
      offset: "Linear/diameter: shift the dimension line. Insert default is 0 20 0; omitted evaluator value is 0 0 0.",
      radius: "Angle arc radius or arc-length placement radius.",
      major: "true takes the major sweep.",
      spherical: "true means spherical diameter or radius.",
      precision: "Empty-body measured value decimal places, 0-6.",
      unit: "Appended to an empty-body measured value, e.g. mm.",
      "text-plane": "line (default) keeps the value text on the readable front of the dimension-line plane, offset to the outer side; local puts it on the annotation local XY.",
    },
  },
  text: {
    coords:
      "Positioned 3D text. (x, y) is the alignment point in local XY; glyphs grow along local +Y. Pose with s3dx:transform. Body is a single-line string; pass it as text on insert or update.",
    params: {
      x: "Alignment point X.",
      y: "Alignment point Y.",
      "font-size": "Size in model length units.",
      "font-family": "Family name or comma list; matches s3dx:font family.",
      "text-anchor": "start | middle | end.",
      "dominant-baseline":
        "text-before-edge | hanging | central | mathematical | middle | alphabetic | ideographic | text-after-edge. auto matches alphabetic.",
    },
  },
  "svg-text": {
    coords:
      "SVG text under s3dx:section. (x, y) is the alignment point in section XY; glyphs grow along local +Y. Body is a single-line string. Same text-anchor and dominant-baseline rules as s3dx:text.",
    params: {
      x: "Alignment point X.",
      y: "Alignment point Y.",
      "font-size": "Size in section length units.",
      "font-family": "Family name or comma list; matches s3dx:font family.",
      "text-anchor": "start | middle | end.",
      "dominant-baseline":
        "text-before-edge | hanging | central | mathematical | middle | alphabetic | ideographic | text-after-edge. auto matches alphabetic.",
    },
  },
  if: { params: { test: "Shown when the expression is true." } },
  "if-not": { params: { test: "Shown when the expression is false." } },
  "loop-points": {
    coords: "Repeats children at each XYZ in points. The loop variable is available to child attributes.",
    params: { points: "XYZ triplets." },
  },
  "loop-range": {
    params: {
      start: "Inclusive start.",
      end: "Exclusive end.",
      step: "Increment.",
    },
  },
  animate: {
    coords:
      "Parameter timeline. Must be a direct child of the scope host (root svg or a <g> that declares the custom property). attributeName is a dashed-ident such as --H.",
    params: {
      attributeName: "CSS custom property with leading -- (e.g. --H). Must already be declared on the parent scope.",
      from: "Start scalar.",
      to: "End scalar.",
      dur: "One-cycle duration: Ns or Nms.",
      repeat:
        "Non-negative integer play count. 0 = indefinite loop (not Infinity / indefinite). Omit for one play (default 1).",
      begin: "Offset from document clock zero; same syntax as dur. Default 0s.",
      fill: "After the active interval: remove (default) or freeze.",
      calcMode: "Interpolation approach law: linear / sine / cosine / tan / cotan.",
      ease: "Ease direction on calcMode: in (default) / out / inOut. Not texture ease.",
    },
  },
  animateTransform: {
    coords:
      "Transform animation as a direct child of the transformed node. Composites with the author's s3dx:transform; does not rewrite the DOM attribute.",
    params: {
      attributeName: "Fixed as transform (means s3dx:transform, not SVG 2D transform).",
      type: "translate | rotate | scale.",
      from: "Three numbers (rotate in degrees).",
      to: "Three numbers (rotate in degrees).",
      dur: "One-cycle duration: Ns or Nms.",
      repeat:
        "Non-negative integer play count. 0 = indefinite loop (not Infinity / indefinite). Omit for one play (default 1).",
      begin: "Offset from document clock zero; same syntax as dur. Default 0s.",
      fill: "After the active interval: remove (default) or freeze.",
      calcMode: "Interpolation approach law: linear / sine / cosine / tan / cotan.",
      ease: "Ease direction on calcMode: in (default) / out / inOut. Not texture ease.",
    },
  },
};

/**
 * Same built-ins and fallback rules as svg3dx-viewer `materials.ts`.
 * Kept local so tool code does not load the viewer barrel (ViewHelper / fonts).
 */
const BUILTIN_MATERIALS: Record<
  string,
  { color: [number, number, number, number]; metalness: number; roughness: number }
> = {
  default: { color: [1, 1, 1, 1], metalness: 0, roughness: 0.6 },
  steel: { color: [0.56, 0.57, 0.58, 1], metalness: 1, roughness: 0.35 },
  stainless: { color: [0.7, 0.7, 0.72, 1], metalness: 1, roughness: 0.25 },
  aluminum: { color: [0.91, 0.92, 0.92, 1], metalness: 1, roughness: 0.3 },
  copper: { color: [0.95, 0.64, 0.54, 1], metalness: 1, roughness: 0.35 },
  brass: { color: [0.88, 0.78, 0.45, 1], metalness: 1, roughness: 0.3 },
  plastic: { color: [0.85, 0.85, 0.85, 1], metalness: 0, roughness: 0.45 },
  rubber: { color: [0.15, 0.15, 0.15, 1], metalness: 0, roughness: 0.85 },
  concrete: { color: [0.55, 0.55, 0.52, 1], metalness: 0, roughness: 0.9 },
  glass: { color: [0.9, 0.95, 1, 0.25], metalness: 0, roughness: 0.05 },
  wood: { color: [0.55, 0.35, 0.18, 1], metalness: 0, roughness: 0.75 },
};

type MaterialDesc = {
  id: string;
  color: [number, number, number, number] | number[];
  metalness: number;
  roughness: number;
};

function materialLibraryFromResult(
  materials: MaterialDesc[] | undefined | null
): Map<string, MaterialDesc> {
  const map = new Map<string, MaterialDesc>();
  if (!materials) return map;
  for (const m of materials) {
    if (m?.id) map.set(m.id, m);
  }
  return map;
}

function resolveMaterialDesc(
  ref: string,
  library: Map<string, MaterialDesc>,
  warnings?: string[]
): {
  id: string;
  desc: { color: [number, number, number, number]; metalness: number; roughness: number };
} {
  const parsed = parseMaterialRef(ref);
  if (parsed.kind === "id") {
    const custom = library.get(parsed.value);
    if (custom) {
      return {
        id: custom.id,
        desc: {
          color: normalizeColor4(custom.color),
          metalness: custom.metalness,
          roughness: custom.roughness,
        },
      };
    }
    warnings?.push(
      `unknown material url(#${parsed.value}) — falling back to default`
    );
    return { id: "default", desc: { ...BUILTIN_MATERIALS.default! } };
  }
  const builtin = BUILTIN_MATERIALS[parsed.value];
  if (builtin) return { id: parsed.value, desc: { ...builtin } };
  if (library.has(parsed.value)) {
    warnings?.push(
      `material '${parsed.value}' is a document id — use url(#${parsed.value}); falling back to default`
    );
  } else {
    warnings?.push(`unknown material '${parsed.value}' — falling back to default`);
  }
  return { id: "default", desc: { ...BUILTIN_MATERIALS.default! } };
}

function normalizeColor4(
  c: number[] | [number, number, number, number]
): [number, number, number, number] {
  if (c.length >= 4) return [c[0]!, c[1]!, c[2]!, c[3]!];
  if (c.length === 3) return [c[0]!, c[1]!, c[2]!, 1];
  return [1, 1, 1, 1];
}

const BUILTIN_IDS = Object.keys(BUILTIN_MATERIALS);

export function ancestorHandles(handle: string): string[] {
  const parts = handle.split(".");
  const head = parts[0];
  if (!head) return [];
  const out = [head];
  let acc = head;
  for (let i = 1; i < parts.length; i++) {
    acc += `.${parts[i]}`;
    out.push(acc);
  }
  return out;
}

function roleForHandle(handle: string): NodeRole {
  if (handle.startsWith("material:")) return "material";
  if (handle.startsWith("texture:")) return "texture";
  if (handle.startsWith("anim:")) return "animate";
  if (handle.startsWith("model:")) {
    return handle.includes(".") ? "instance" : "model";
  }
  return "definition";
}

function modelIdFromHandle(handle: string): string | null {
  if (!handle.startsWith("model:")) return null;
  const id = handle.slice("model:".length).split(".")[0];
  return id || null;
}

function hrefTarget(href: string | undefined): string | null {
  if (!href) return null;
  const m = /#([^\s"'#)]+)/.exec(href.trim());
  return m?.[1] ?? null;
}

function nodeFromHandle(content: string, handle: string): ListedNode | null {
  const info = nodeKindAtPath(content, handle);
  const attrs = readAttrsAtPath(content, handle);
  if (!info || !attrs) return null;
  const ancestors = ancestorHandles(handle);
  const parent = ancestors.length > 1 ? ancestors[ancestors.length - 2]! : null;
  const href = attrs.href?.trim() || undefined;
  const text = readNodeTextBody(content, handle);
  return {
    handle,
    role: roleForHandle(handle),
    kind: info.kind,
    id: info.id || null,
    parent,
    ...(href ? { href } : {}),
    ...(text != null ? { text } : {}),
  };
}

function listModelIds(content: string): string[] {
  const ids: string[] = [];
  const re = /<s3dx:model\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const id = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1] ?? "");
    const value = (id?.[1] ?? id?.[2] ?? "").trim();
    if (value) ids.push(value);
  }
  return ids;
}

function pushWalk(
  content: string,
  handle: string,
  role: NodeRole,
  parent: string | null,
  out: ListedNode[],
  cap: number
): boolean {
  if (out.length >= cap) return false;
  const info = nodeKindAtPath(content, handle);
  const attrs = readAttrsAtPath(content, handle);
  if (!info || !attrs) return true;
  const href = attrs.href?.trim() || undefined;
  const text = readNodeTextBody(content, handle);
  out.push({
    handle,
    role,
    kind: info.kind,
    id: info.id || null,
    parent,
    ...(href ? { href } : {}),
    ...(text != null ? { text } : {}),
  });
  if (role !== "definition" && role !== "instance" && role !== "model") {
    return out.length < cap;
  }
  const childRole: NodeRole = role === "definition" ? "definition" : "instance";
  const kids = listChildOpensAtPath(content, handle);
  for (let i = 0; i < kids.length; i++) {
    if (!pushWalk(content, `${handle}.${i}`, childRole, handle, out, cap)) {
      return false;
    }
  }
  return out.length < cap;
}

function walkAll(content: string, cap: number): { nodes: ListedNode[]; truncated: boolean } {
  const nodes: ListedNode[] = [];
  let complete = true;
  for (const group of extractDefsGroups(content)) {
    if (!pushWalk(content, `defs:${group.id}`, "definition", null, nodes, cap)) {
      complete = false;
      break;
    }
  }
  if (complete) {
    for (const id of listModelIds(content)) {
      if (!pushWalk(content, `model:${id}`, "model", null, nodes, cap)) {
        complete = false;
        break;
      }
    }
  }
  if (complete) {
    for (const mat of extractDocumentMaterials(content)) {
      if (nodes.length >= cap) {
        complete = false;
        break;
      }
      const node = nodeFromHandle(content, `material:${mat.id}`);
      if (node) nodes.push(node);
    }
  }
  if (complete) {
    for (const tex of extractDocumentTextures(content)) {
      if (nodes.length >= cap) {
        complete = false;
        break;
      }
      const node = nodeFromHandle(content, `texture:${tex.id}`);
      if (node) nodes.push(node);
    }
  }
  if (complete) {
    const rootAnims = listRootAnimOpens(content).length;
    for (let i = 0; i < rootAnims; i++) {
      if (nodes.length >= cap) {
        complete = false;
        break;
      }
      const node = nodeFromHandle(content, `anim:${i}`);
      if (node) nodes.push(node);
    }
  }
  return { nodes, truncated: !complete };
}

function scopeOk(node: ListedNode, scope: NodeListScope): boolean {
  if (scope === "all") return true;
  if (scope === "definitions") return node.role === "definition";
  if (scope === "instances") return node.role === "instance" || node.role === "model";
  if (scope === "textures") return node.role === "texture";
  // `materials` includes textures so one call covers the appearance library.
  return node.role === "material" || node.role === "texture";
}

export function listDocumentNodes(
  content: string,
  opts: { scope?: NodeListScope; kind?: string; limit?: number } = {}
): { nodes: ListedNode[]; total: number; truncated: boolean } {
  const scope = opts.scope ?? "all";
  const limit = Math.max(1, Math.floor(opts.limit ?? 300));
  const walked = walkAll(content, 5000);
  const kind = opts.kind?.trim();
  const filtered = walked.nodes.filter(
    (n) => scopeOk(n, scope) && (!kind || n.kind === kind)
  );
  return {
    nodes: filtered.slice(0, limit),
    total: filtered.length,
    truncated: walked.truncated || filtered.length > limit,
  };
}

function containingGroupIds(content: string, handle: string): string[] {
  const ids: string[] = [];
  for (const h of ancestorHandles(handle)) {
    const info = nodeKindAtPath(content, h);
    if (info?.kind === "group" && info.id) ids.push(info.id);
  }
  return ids;
}

function instanceRefs(all: ListedNode[], content: string, node: ListedNode): InstanceRef[] {
  if (node.role !== "definition") return [];
  const ids = new Set(containingGroupIds(content, node.handle));
  if (node.kind === "group" && node.id) ids.add(node.id);
  const refs: InstanceRef[] = [];
  for (const item of all) {
    if (item.role !== "instance") continue;
    const target = hrefTarget(item.href);
    if (!target || !ids.has(target) || !item.href) continue;
    refs.push({
      handle: item.handle,
      modelId: modelIdFromHandle(item.handle),
      href: item.href,
    });
  }
  return refs;
}

export function findNodeById(content: string, id: string): FoundNode[] {
  const want = id.trim();
  if (!want) return [];
  const all = walkAll(content, 5000).nodes;
  return all
    .filter((n) => n.id === want)
    .map((n) => ({ ...n, instances: instanceRefs(all, content, n) }));
}

export function resolveNodeHandle(
  content: string,
  ref: string
):
  | { ok: true; handle: string; node: FoundNode; resolvedFromId?: string }
  | { ok: false; message: string; candidates?: FoundNode[] } {
  const trimmed = ref.trim();
  if (!trimmed) return { ok: false, message: "missing handle or id" };
  const direct = nodeFromHandle(content, trimmed);
  if (direct) {
    const all = direct.role === "definition" ? walkAll(content, 5000).nodes : [];
    return {
      ok: true,
      handle: trimmed,
      node: { ...direct, instances: instanceRefs(all, content, direct) },
    };
  }

  const ids: string[] = [];
  if (!trimmed.includes(":")) ids.push(trimmed);
  else {
    const tail = trimmed.slice(trimmed.indexOf(":") + 1);
    const last = tail.split(".").pop() ?? "";
    if (last && !/^\d+$/.test(last)) ids.push(last);
  }
  for (const id of ids) {
    const found = findNodeById(content, id);
    const defs = found.filter(
      (n) => n.role === "definition" || n.role === "material" || n.role === "model"
    );
    const pool = defs.length ? defs : found;
    if (pool.length === 1) {
      return {
        ok: true,
        handle: pool[0]!.handle,
        node: pool[0]!,
        resolvedFromId: id,
      };
    }
    if (pool.length > 1) {
      return {
        ok: false,
        message: `id '${id}' matches ${pool.length} nodes; pass a handle from list_nodes`,
        candidates: pool,
      };
    }
  }
  return {
    ok: false,
    message: `node not found: ${trimmed}. Use list_nodes or find_node_by_id. An xml id is not a tree handle unless it is a <g>.`,
  };
}

export function lastChildHandle(content: string, parentPath: string): string | null {
  const kids = listChildOpensAtPath(content, parentPath);
  if (!kids.length) return null;
  return `${parentPath}.${kids.length - 1}`;
}

function parseAttrMap(attrs: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs))) out[m[1]!] = m[2] ?? m[3] ?? "";
  return out;
}

function serializeAttrs(map: Record<string, string>, original: string): string {
  const order: string[] = [];
  const seen = new Set<string>();
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"[^"]*"|'[^']*')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(original))) {
    if (!seen.has(m[1]!)) {
      seen.add(m[1]!);
      order.push(m[1]!);
    }
  }
  for (const name of Object.keys(map)) {
    if (!seen.has(name)) order.push(name);
  }
  const parts: string[] = [];
  for (const name of order) {
    const value = map[name];
    if (value === undefined) continue;
    parts.push(
      `${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`
    );
  }
  return parts.length ? ` ${parts.join(" ")}` : "";
}

/** Merge attributes onto the first open tag of a snippet. Empty values remove. */
export function applyAttrsToSnippet(
  snippet: string,
  updates: Record<string, string>
): string {
  if (!Object.keys(updates).length) return snippet;
  const m = /<([A-Za-z_][\w:.-]*)\b([^>]*)>/.exec(snippet);
  if (!m) return snippet;
  const body = m[2] ?? "";
  const self = /\/\s*$/.test(body);
  const attrs = self ? body.replace(/\/\s*$/, "") : body;
  const map = parseAttrMap(attrs);
  for (const [name, raw] of Object.entries(updates)) {
    const value = raw.trim();
    if (!value) delete map[name];
    else map[name] = value;
  }
  const tag = m[1]!;
  const text = serializeAttrs(map, attrs);
  const open = self ? `<${tag}${text}/>` : `<${tag}${text}>`;
  return snippet.slice(0, m.index) + open + snippet.slice(m.index + m[0].length);
}

function allowedNames(kind: string): Set<string> | null {
  const listed = KIND_ATTRS[kind];
  if (!listed) return null;
  if (kind === "materials" || kind === "textures" || kind === "fonts") {
    return new Set(["id", "class"]);
  }
  if (kind === "material" || kind === "texture" || kind === "font") {
    return new Set([...listed, "class", "style"]);
  }
  return new Set([...listed, ...META_ATTRS]);
}

function xmlNameOk(name: string): boolean {
  return /^[A-Za-z_:][\w:.-]*$/.test(name);
}

function idUsedByOther(content: string, id: string, selfHandle: string): boolean {
  return findNodeById(content, id).some((n) => n.handle !== selfHandle);
}

function attrCommitMeta(
  kind: string,
  name: string
): { required: boolean; defaultHint: string | null } {
  const meta = nsdefAttrMeta(kind, name);
  return {
    required: meta?.required ?? (REQUIRED_PARAMS[kind] ?? []).includes(name),
    // Omit against the evaluator/nsdef default, not the editor insert snippet.
    // Snippet values such as dimension offset="0 20 0" or tag="N1" must stay
    // when written; the omitted evaluator value can differ.
    defaultHint: meta?.defaultValue ?? null,
  };
}

/** Match Inspector commits: required defaults stay written; optional defaults omit. */
function commitAttrValue(kind: string, name: string, value: string): string {
  const { required, defaultHint } = attrCommitMeta(kind, name);
  return normalizeAttrCommit(value, defaultHint, name, required);
}

export function validateNodeAttrs(
  content: string,
  kind: string,
  handle: string | null,
  updates: Record<string, string>,
  opts: { allowIdentityRename?: boolean } = {}
):
  | { ok: true; updates: Record<string, string>; notes: string[] }
  | { ok: false; message: string } {
  const allow = allowedNames(kind);
  const next: Record<string, string> = {};
  const notes: string[] = [];
  const errors: string[] = [];
  for (const [name, raw] of Object.entries(updates)) {
    if (BODY_UPDATE_NAMES.has(name)) {
      if (!hasElementTextBody(kind)) {
        errors.push(`'${name}' is not an attribute of ${kind}. Body text is only for text, label, and dimension.`);
        continue;
      }
      next.__textBody = normalizeElementTextBody(raw);
      continue;
    }
    if (!xmlNameOk(name)) {
      errors.push(`invalid attribute name '${name}'`);
      continue;
    }
    if (allow && !allow.has(name)) {
      errors.push(
        `'${name}' is not an attribute of ${kind}. Allowed: ${[...allow, ...(hasElementTextBody(kind) ? ["text"] : [])].join(", ")}`
      );
      continue;
    }
    if (name === "material") {
      const canon = canonicalMaterialAttribute(content, raw);
      if (!canon.ok) {
        errors.push(canon.message);
        continue;
      }
      next.material = canon.attribute;
      if (canon.note) notes.push(canon.note);
      continue;
    }
    if (
      (kind === "material" && MATERIAL_MAP_ATTRS.has(name)) ||
      (kind === "texture" && name === "source")
    ) {
      const value = commitAttrValue(kind, name, raw.trim());
      if (value) {
        const found = textureReferenceIssue(content, value, name);
        if (found) {
          errors.push(found.message);
          continue;
        }
      }
      next[name] = value;
      continue;
    }
    if (kind === "texture" && name === "fn") {
      const value = commitAttrValue(kind, name, raw.trim().toLowerCase());
      if (value && !TEXTURE_FNS.has(value)) {
        errors.push(`unknown texture fn '${raw.trim()}'`);
        continue;
      }
      next.fn = value;
      continue;
    }
    if (kind === "texture" && name === "href") {
      const value = commitAttrValue(kind, name, raw.trim());
      if (/^data:/i.test(value)) {
        errors.push("texture href data: URI is forbidden");
        continue;
      }
      next.href = value;
      continue;
    }
    const value = commitAttrValue(kind, name, raw.trim());
    if (kind === "dimension" && name === "form") {
      const form = value.toLowerCase();
      if (
        form &&
        !["linear", "diameter", "radius", "angle", "arc"].includes(form)
      ) {
        errors.push(
          `unknown dimension form '${value}'. Use linear, diameter, radius, angle, or arc.`
        );
        continue;
      }
      next.form = form;
      continue;
    }
    if (name === "id" && value) {
      const taken = handle
        ? idUsedByOther(content, value, handle)
        : findNodeById(content, value).length > 0;
      if (taken) {
        errors.push(`id '${value}' is already used`);
        continue;
      }
    }
    if (
      !opts.allowIdentityRename &&
      (kind === "material" || kind === "texture" || kind === "model") &&
      name === "id" &&
      value &&
      handle
    ) {
      const current = nodeKindAtPath(content, handle)?.id ?? "";
      if (current && value !== current) {
        errors.push(
          `renaming a ${kind} id is handled by rename_node_id / update_node_attrs, not the batch editor`
        );
        continue;
      }
    }
    next[name] = value;
  }
  if (errors.length) return { ok: false, message: errors.join("; ") };
  if (!Object.keys(next).length) return { ok: false, message: "missing updates" };
  return { ok: true, updates: next, notes };
}

export type MaterialWrite =
  | {
      ok: true;
      attribute: string;
      id: string;
      source: "builtin" | "document" | "cleared";
      note?: string;
    }
  | { ok: false; message: string };

/** `url(#id)` → id; otherwise the keyword. Same rule as the viewer. */
function parseMaterialRef(ref: string): { kind: "id" | "keyword"; value: string } {
  const m = /^url\(\s*#([^)\s]+)\s*\)$/i.exec(ref.trim());
  if (m) return { kind: "id", value: m[1]! };
  return { kind: "keyword", value: ref.trim() };
}

function normalizeRefToken(raw: string): string {
  const t = raw.trim();
  const quoted = /^url\(\s*["']#([^"')\s]+)["']\s*\)$/i.exec(t);
  if (quoted) return `url(#${quoted[1]})`;
  if (t.startsWith("#")) return `url(${t})`;
  return t;
}

export function canonicalMaterialAttribute(
  content: string,
  rawInput: string
): MaterialWrite {
  const raw = rawInput.trim();
  if (!raw) {
    return { ok: true, attribute: "", id: "", source: "cleared" };
  }
  const parsed = parseMaterialRef(normalizeRefToken(raw));
  const docIds = new Set(extractDocumentMaterials(content).map((d) => d.id));
  const docList = [...docIds].join(", ") || "(none)";
  const builtinList = BUILTIN_IDS.join(", ");
  if (parsed.kind === "id") {
    if (!docIds.has(parsed.value)) {
      return {
        ok: false,
        message: `no document material '${parsed.value}'. Built-ins: ${builtinList}. Document: ${docList}.`,
      };
    }
    return {
      ok: true,
      attribute: `url(#${parsed.value})`,
      id: parsed.value,
      source: "document",
    };
  }
  const keyword = parsed.value;
  if (Object.prototype.hasOwnProperty.call(BUILTIN_MATERIALS, keyword)) {
    return {
      ok: true,
      attribute: keyword,
      id: keyword,
      source: "builtin",
      ...(docIds.has(keyword)
        ? {
            note: `bare '${keyword}' is the built-in. The document material with the same id is url(#${keyword}).`,
          }
        : {}),
    };
  }
  if (docIds.has(keyword)) {
    return {
      ok: true,
      attribute: `url(#${keyword})`,
      id: keyword,
      source: "document",
      note: `document materials are stored as url(#${keyword}), not the bare id.`,
    };
  }
  return {
    ok: false,
    message: `unknown material '${keyword}'. Built-ins: ${builtinList}. Document: ${docList}.`,
  };
}

function color4(raw: string | undefined): [number, number, number, number] {
  if (!raw) return [1, 1, 1, 1];
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
    const a = parts.length >= 4 && Number.isFinite(parts[3]!) ? parts[3]! : 1;
    return [parts[0]!, parts[1]!, parts[2]!, a];
  }
  return [1, 1, 1, 1];
}

function numOr(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function libraryFromContent(content: string) {
  const docs: MaterialDesc[] = extractDocumentMaterials(content).map((d) => ({
    id: d.id,
    color: color4(d.color),
    metalness: numOr(d.metalness, 0),
    roughness: numOr(d.roughness, 0.5),
  }));
  return materialLibraryFromResult(docs);
}

export type ResolvedMaterial = {
  raw: string | null;
  effectiveId: string;
  source: "builtin" | "document" | "fallback";
  fellBack: boolean;
  reason: string | null;
  color: string;
  metalness: number;
  roughness: number;
};

function describeRef(content: string, ref: string): ResolvedMaterial {
  const warnings: string[] = [];
  const { id, desc } = resolveMaterialDesc(ref, libraryFromContent(content), warnings);
  const parsed = parseMaterialRef(ref);
  const source = warnings.length
    ? "fallback"
    : parsed.kind === "id"
      ? "document"
      : "builtin";
  const color = desc.color ?? [1, 1, 1, 1];
  return {
    raw: ref,
    effectiveId: id,
    source,
    fellBack: warnings.length > 0,
    reason: warnings[0] ?? null,
    color: color.map((n) => Number(n.toFixed(4))).join(" "),
    metalness: desc.metalness,
    roughness: desc.roughness,
  };
}

function inlineDecls(style: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const decl of style.split(";")) {
    const i = decl.indexOf(":");
    if (i <= 0) continue;
    const name = decl.slice(0, i).trim();
    const value = decl.slice(i + 1).trim();
    if (name && value) out[name] = value;
  }
  return out;
}

type MatLayer = {
  ref: string;
  via: "root" | "attribute" | "class" | "inline";
  handle: string | null;
};

export function materialView(content: string, handle: string): {
  handle: string;
  role: NodeRole;
  kind: string;
  ownAttribute: string | null;
  ownResolution: ResolvedMaterial | null;
  effective: ResolvedMaterial;
  via: MatLayer["via"] | "unset";
  viaHandle: string | null;
  inherited: boolean;
  overridden: boolean;
  instances: InstanceRef[];
} | null {
  const node = nodeFromHandle(content, handle);
  if (!node) return null;
  const rules = extractClassRules(content);
  const layers: MatLayer[] = [];
  const root = extractRootProps(content)["--material"]?.trim();
  if (root) layers.push({ ref: root, via: "root", handle: null });
  for (const h of ancestorHandles(handle)) {
    const attrs = readAttrsAtPath(content, h);
    if (!attrs) continue;
    const attr = attrs.material?.trim();
    if (attr) layers.push({ ref: attr, via: "attribute", handle: h });
    for (const className of (attrs.class ?? "").split(/\s+/).filter(Boolean)) {
      const rule = rules[className];
      const ref = (rule?.["--material"] || rule?.material || "").trim();
      if (ref) layers.push({ ref, via: "class", handle: h });
    }
    const inline = inlineDecls(attrs.style)["--material"]?.trim();
    if (inline) layers.push({ ref: inline, via: "inline", handle: h });
  }
  const ownAttribute = readAttrsAtPath(content, handle)?.material?.trim() || null;
  const winner = layers[layers.length - 1];
  const effective = winner
    ? describeRef(content, winner.ref)
    : describeRef(content, "default");
  if (!winner) effective.raw = null;
  const ownResolution = ownAttribute ? describeRef(content, ownAttribute) : null;
  const all = node.role === "definition" ? walkAll(content, 5000).nodes : [];
  return {
    handle,
    role: node.role,
    kind: node.kind,
    ownAttribute,
    ownResolution,
    effective,
    via: winner?.via ?? "unset",
    viaHandle: winner?.handle ?? null,
    inherited: winner ? winner.handle !== handle : false,
    overridden: Boolean(
      ownAttribute &&
        winner &&
        (winner.handle !== handle || winner.via !== "attribute")
    ),
    instances: instanceRefs(all, content, node),
  };
}

export function rootAttrDefaults(kind: string): Record<string, string> {
  const parent = kind === "section" ? "extrude" : undefined;
  const snippet = snippetForPathInsert(kind, parent);
  if (!snippet) return {};
  const m = /<([A-Za-z_][\w:.-]*)\b([^>]*)>/.exec(snippet);
  if (!m) return {};
  const body = m[2] ?? "";
  const attrs = /\/\s*$/.test(body) ? body.replace(/\/\s*$/, "") : body;
  return parseAttrMap(attrs);
}

export type SchemaParam = {
  name: string;
  type: string;
  required: boolean;
  /** Value the editor writes on a new node. This is not the evaluator default. */
  insertDefault: string | null;
  note: string;
  onInvalid: string;
  /** Value the evaluator uses when the attribute is absent. */
  whenOmitted?: string;
  min?: number;
  max?: number;
  minCount?: number;
  values?: string[];
};

const ENUM_VALUES: Record<string, readonly string[]> = {
  "line.form": ["length", "ends"],
  "arc.form": ["angles", "ends", "three"],
  "path.form": ["polyline", "segments"],
  "path.fill-rule": ["nonzero", "evenodd"],
  "svg-path.fill-rule": ["nonzero", "evenodd"],
  "pipe.form": ["inline", "child"],
  "sweep.outerCorner": ["round", "bevel", "miter"],
  "sweep.innerCorner": ["round", "bevel", "miter"],
  "pipe.outerCorner": ["round", "bevel", "miter"],
  "pipe.innerCorner": ["round", "bevel", "miter"],
  "loft.blend": ["linear", "sine", "cosine", "tan", "cotan"],
  "animate.calcMode": ["linear", "sine", "cosine", "tan", "cotan"],
  "animate.ease": ["in", "out", "inOut"],
  "animateTransform.calcMode": ["linear", "sine", "cosine", "tan", "cotan"],
  "animateTransform.ease": ["in", "out", "inOut"],
  "animate.fill": ["remove", "freeze"],
  "revolve.solid": ["true", "false"],
  "loft.solid": ["true", "false"],
  "sweep.solid": ["true", "false"],
  "arc.major": ["true", "false"],
  "model.active": ["true", "false"],
  "texture.fn": [
    "noise",
    "checker",
    "stripes",
    "gradient",
    "dots",
    "normal-from-height",
    "constant",
    "image",
  ],
  "texture.wrap": ["repeat", "clamp", "mirror"],
  "texture.colorSpace": ["srgb", "linear"],
  "texture.axis": ["u", "v"],
  "texture.ease": ["linear", "smooth"],
  "text.text-anchor": ["start", "middle", "end"],
  "text.dominant-baseline": [
    "text-before-edge",
    "hanging",
    "central",
    "mathematical",
    "middle",
    "alphabetic",
    "ideographic",
    "text-after-edge",
  ],
  "svg-text.text-anchor": ["start", "middle", "end"],
  "svg-text.dominant-baseline": [
    "text-before-edge",
    "hanging",
    "central",
    "mathematical",
    "middle",
    "alphabetic",
    "ideographic",
    "text-after-edge",
  ],
};

const REQUIRED_PARAMS: Record<string, readonly string[]> = {
  prism: ["sides", "radius", "height"],
  use: ["href"],
  gltf: ["href"],
  svg3dx: ["href", "model"],
  material: ["id"],
  texture: ["id", "fn"],
  font: ["family", "href"],
};

/**
 * Spec §3.2.2: length / diameter / radius (and axial height) must be > 0.
 * Cone `topDiameter` may be 0 (pointed tip) and is checked separately.
 */
const POSITIVE_DIM_BY_KIND: Record<string, readonly string[]> = {
  box: ["length", "width", "height"],
  cylinder: ["diameter", "height"],
  sphere: ["radius"],
  cone: ["bottomDiameter", "height"],
  torus: ["diameter1", "diameter2"],
  wedge: ["length", "width", "height"],
  pyramid: ["length", "width", "height"],
  prism: ["radius", "height"],
  "sector-cylinder": ["diameter", "height"],
  pipe: ["radius"],
  extrude: ["length"],
};

/** Explicit angle="0" is degenerate (omitted → evaluator default 360). */
const NONZERO_ANGLE_KINDS = new Set([
  "sector-cylinder",
  "torus",
  "revolve",
]);

const MATERIAL_MAP_ATTRS = new Set([
  "colorMap",
  "metalnessMap",
  "roughnessMap",
  "emissiveMap",
  "normalMap",
  "occlusionMap",
  "ormMap",
]);

const TEXTURE_FNS = new Set([
  "noise",
  "checker",
  "stripes",
  "gradient",
  "dots",
  "normal-from-height",
  "constant",
  "image",
]);

const XYZ_NAMES = new Set([
  "dir",
  "refDir",
  "center",
  "from",
  "mid",
  "to",
  "via",
  "offset",
]);

const NUMBER_NAMES = new Set([
  "length",
  "width",
  "height",
  "sides",
  "radius",
  "precision",
  "diameter",
  "diameter1",
  "diameter2",
  "bottomDiameter",
  "topDiameter",
  "topLength",
  "topWidth",
  "metalness",
  "roughness",
  "emissiveIntensity",
  "ior",
  "transmission",
  "thickness",
  "clearcoat",
  "clearcoatRoughness",
  "occlusion",
  "opacity",
  "resolution",
  "rotation",
  "scale",
  "octaves",
  "persistence",
  "lacunarity",
  "seed",
  "contrast",
  "duty",
  "strength",
  "outerCornerRadius",
  "innerCornerRadius",
  "miterLimit",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "font-size",
]);

function nsdefAttrMeta(
  kind: string,
  name: string
): {
  required: boolean;
  defaultValue?: string;
  type?: string;
  enumValues?: string[];
} | null {
  const el = getCoreNsdef().elements[kind];
  if (!el) return null;
  const a = resolvedAttrs(getCoreNsdef(), el).find((x) => x.name === name);
  if (!a) return null;
  return {
    required: a.use === "required",
    defaultValue: a.defaultValue,
    type: a.type,
    enumValues: a.enumValues,
  };
}

function schemaParam(
  kind: string,
  name: string,
  fallback: string | null,
  note: string
): SchemaParam {
  let values = ENUM_VALUES[`${kind}.${name}`];
  const anim = kind === "animate" || kind === "animateTransform";
  const meta = nsdefAttrMeta(kind, name);
  let type = "string";
  if (values)
    type =
      name === "solid" || name === "active" || name === "major"
        ? "boolean"
        : "enum";
  else if (name === "material") type = "material";
  else if (name === "color") type = "color";
  else if (
    name === "points" &&
    ["path", "loop-points", "polygon", "svg-polygon"].includes(kind)
  ) {
    type = "xyz-list";
  } else if (name === "angle" || name === "startAngle") type = "angle";
  else if ((name === "from" || name === "to") && (kind === "line" || kind === "arc")) {
    type = "xyz";
  } else if (XYZ_NAMES.has(name) && !anim) type = "xyz";
  else if (NUMBER_NAMES.has(name) && !anim) type = "number";
  else if (kind === "loop-range" && (name === "start" || name === "end" || name === "step")) {
    type = "number";
  } else if (kind === "material" && MATERIAL_MAP_ATTRS.has(name)) {
    type = "texture-ref";
  } else if (kind === "texture" && name === "source") {
    type = "texture-ref";
  } else if (kind === "texture" && name === "href") {
    type = "href";
  } else if (
    (kind === "material" && name === "emissive") ||
    (kind === "texture" && (name === "colorA" || name === "colorB" || name === "color"))
  ) {
    type = "color";
  } else if (meta?.type === "enum" && meta.enumValues?.length) {
    type = "enum";
    values = meta.enumValues;
  } else if (meta?.type === "boolean") {
    type = "boolean";
    values = ["true", "false"];
  } else if (meta?.type === "point" || meta?.type === "vector") {
    type = "xyz";
  } else if (meta?.type === "number") {
    type = "number";
  }

  let onInvalid = "The evaluator skips the primitive or ignores the attribute.";
  if (type === "material") {
    onInvalid =
      "A bare document id, an unknown url(#id), or an unknown keyword falls back to the default material. Write document materials as url(#id).";
  } else if (type === "texture-ref") {
    onInvalid = "Must be url(#textureId) naming an existing <s3dx:texture>.";
  } else if (type === "href" && kind === "texture") {
    onInvalid = "External or package-relative path only. data: URIs are forbidden.";
  } else if (kind === "prism" && name === "sides") {
    onInvalid =
      "sides must be an integer ≥ 3 (truncates toward zero). Values below 3 produce no mesh.";
  } else if (
    (POSITIVE_DIM_BY_KIND[kind] ?? []).includes(name) ||
    (kind === "cone" && name === "topDiameter")
  ) {
    onInvalid =
      kind === "cone" && name === "topDiameter"
        ? "topDiameter must be ≥ 0 (0 = pointed tip). A negative value produces no mesh."
        : `${name} must be positive (spec §3.2.2). Non-positive values produce no mesh.`;
  } else if (name === "angle" && NONZERO_ANGLE_KINDS.has(kind)) {
    onInvalid =
      "angle must be non-zero (omit for the default 360° sweep). angle=0 produces no mesh.";
  } else if (type === "enum" || type === "boolean") {
    onInvalid = `Use one of: ${values!.join(", ")}.`;
  } else if (type === "xyz") {
    onInvalid = "Need three numbers. A short vector is ignored or the primitive is skipped.";
  } else if (type === "xyz-list") {
    onInvalid = "Values are space-separated XYZ triplets.";
  } else if (type === "number" || type === "angle") {
    onInvalid = "A non-numeric value fails the primitive.";
  } else if (type === "color") {
    onInvalid = "RGBA floats in 0..1, e.g. \"0.7 0.2 0.2 1\".";
  } else if (name === "href" && kind === "use") {
    onInvalid = "href must be #groupId of a <g> under defs. An unknown target draws nothing.";
  } else if (name === "href" && kind === "gltf") {
    onInvalid = "href is a document-relative asset path. A missing file draws nothing.";
  } else if (name === "repeat" && anim) {
    onInvalid =
      "Must be a non-negative integer. 0 means indefinite loop. Values such as Infinity or indefinite warn and play once.";
  }

  const param: SchemaParam = {
    name,
    type,
    required:
      meta?.required ?? (REQUIRED_PARAMS[kind] ?? []).includes(name),
    insertDefault: fallback ?? meta?.defaultValue ?? null,
    note,
    onInvalid,
  };
  if (kind === "prism" && name === "sides") param.min = 3;
  if ((POSITIVE_DIM_BY_KIND[kind] ?? []).includes(name)) param.min = 0;
  if (kind === "cone" && name === "topDiameter") param.min = 0;
  // Optional nsdef default = when-omitted evaluator value.
  if (meta && !meta.required && meta.defaultValue) {
    param.whenOmitted = meta.defaultValue;
  }
  if (name === "repeat" && anim) {
    param.type = "number";
    param.min = 0;
    if (!param.whenOmitted) param.whenOmitted = "1";
  }
  if (name === "metalness" || name === "roughness" || name === "opacity") {
    param.min = 0;
    param.max = 1;
  }
  if (kind === "dimension" && name === "precision") {
    param.min = 0;
    param.max = 6;
  }
  if (values) param.values = [...values];
  return param;
}

function textBodySchemaParam(kind: string): SchemaParam {
  const insertDefault =
    kind === "label" ? "标签" : kind === "text" ? "空间文字" : "";
  return {
    name: "text",
    type: "string",
    required: kind === "text",
    insertDefault,
    note:
      kind === "dimension"
        ? "Optional caption body. Empty body shows the measured value. Write with updates.text."
        : "Single-line caption body. Write with add_child / update_node_attrs updates.text.",
    onInvalid: "Body is a single-line string. Nested markup is not kept.",
  };
}

const TRANSFORM_NOTE =
  "Local placement. World = ancestor transforms · this transform · local geometry (column vector, p' = M p). Two syntaxes, not mixed in one value: matrix(a b c d e f g h i tx ty tz) or the same 12 numbers bare — columns are xdir, ydir, zdir, translation; identity is 1 0 0 0 1 0 0 0 1 0 0 0. Or translate(tx ty tz) rotate(rx ry rz) scale(sx sy sz), any subset. Written function order does not change the matrix: M = T · R · S. Inside R, R = Rz · Ry · Rx (fixed-axis X, then Y, then Z; Three.js Euler XYZ), so p' = Rz Ry Rx p. rotate(90 90 0) applies Rx then Ry and equals matrix(0 0 -1 1 0 0 0 -1 0 0 0 0); local +X (1 0 0) lands on (0 0 -1). Empty or identity removes the attribute.";

const WITHOUT_SHARED = new Set([
  "animate",
  "animateTransform",
  "material",
  "materials",
  "texture",
  "textures",
  "font",
  "fonts",
]);

function sharedAttrParams(): SchemaParam[] {
  return [
    {
      name: "id",
      type: "id",
      required: false,
      insertDefault: null,
      whenOmitted: "no id; the index handle expires when an earlier sibling changes",
      note: "Document-unique XML id. Stable address for find_node_by_id and edit_document.",
      onInvalid: "A duplicate id is rejected. New nodes receive {kind}-N.",
    },
    {
      name: "class",
      type: "string",
      required: false,
      insertDefault: null,
      note: "Space-separated class names. A class rule may set --material, which overrides the material attribute.",
      onInvalid: "An unknown class name adds no declarations.",
    },
    {
      name: "style",
      type: "style",
      required: false,
      insertDefault: null,
      note: "Inline CSS declarations. --material on this node wins over its material attribute.",
      onInvalid: "An unparsable declaration is ignored.",
    },
    {
      name: "fill",
      type: "color",
      required: false,
      insertDefault: null,
      note: "SVG fill. Used as presentation color when no material resolves.",
      onInvalid: "An unparsable color is ignored.",
    },
    {
      name: "material",
      type: "material",
      required: false,
      insertDefault: null,
      whenOmitted: "inherit from an ancestor, otherwise the built-in default",
      note: "Built-in keyword (steel, plastic, default, …) or url(#documentId). A bare document id falls back to default.",
      onInvalid:
        "A bare document id, an unknown url(#id), or an unknown keyword falls back to the default material. Write document materials as url(#id).",
    },
    {
      name: "opacity",
      type: "number",
      required: false,
      insertDefault: null,
      whenOmitted: "1",
      min: 0,
      max: 1,
      note: "Opacity from 0 to 1.",
      onInvalid: "A non-numeric value is ignored.",
    },
    {
      name: "s3dx:transform",
      type: "transform",
      required: false,
      insertDefault: null,
      whenOmitted: "identity",
      note: TRANSFORM_NOTE,
      onInvalid:
        "A matrix that is not 12 numbers, or a TRS function with a non-numeric argument, is ignored and the transform stays identity. Do not mix matrix() with translate/rotate/scale.",
    },
    {
      name: "transform",
      type: "transform",
      required: false,
      insertDefault: null,
      whenOmitted: "identity",
      note: `Unprefixed alias of s3dx:transform. Prefer s3dx:transform. ${TRANSFORM_NOTE}`,
      onInvalid:
        "Same rules as s3dx:transform. Prefer the prefixed attribute so it is not read as an SVG transform.",
    },
  ];
}

function sharedQuery(name: string): SchemaParam[] | null {
  const key = name.trim().toLowerCase();
  if (key === "shared" || key === "attrs" || key === "attributes") {
    return sharedAttrParams();
  }
  if (key === "transform" || key === "s3dx:transform") {
    return sharedAttrParams().filter((p) => p.name === "s3dx:transform");
  }
  if (key === "material") return null;
  const params = sharedAttrParams();
  const hit = params.find((p) => p.name.toLowerCase() === key);
  return hit ? [hit] : null;
}

export function getNodeSchema(kind: string):
  | {
      ok: true;
      schema: {
        kind: string;
        element: string;
        coords: string;
        children?: string;
        shared?: boolean;
        insertDefaults: Record<string, string>;
        params: SchemaParam[];
      };
    }
  | { ok: false; message: string; kinds: string[] } {
  const name = kind.trim();
  const kinds = Object.keys(KIND_ATTRS);
  const shared = sharedQuery(name);
  if (shared) {
    return {
      ok: true,
      schema: {
        kind: name.toLowerCase() === "transform" ? "s3dx:transform" : name,
        element: "",
        coords: WORLD,
        shared: true,
        insertDefaults: {},
        params: shared,
      },
    };
  }
  if (!name || name === "list" || name === "*") {
    return {
      ok: true,
      schema: {
        kind: "list",
        element: "",
        coords: WORLD,
        insertDefaults: {},
        params: kinds.map((k) => ({
          name: k,
          type: "kind",
          required: false,
          insertDefault: null,
          note: "pass this kind to get_node_schema",
          onInvalid: "Unknown kinds are rejected. Shared attributes: get_node_schema('shared') or get_node_schema('s3dx:transform').",
        })),
      },
    };
  }
  if (!KIND_ATTRS[name] && name !== "group") {
    return {
      ok: false,
      message: `unknown kind '${name}'. Shared attributes: get_node_schema('shared') or get_node_schema('s3dx:transform').`,
      kinds,
    };
  }
  const notes = KIND_NOTES[name];
  const insertDefaults = rootAttrDefaults(name);
  const names = new Set([...(KIND_ATTRS[name] ?? []), ...Object.keys(insertDefaults)]);
  const params = [...names].map((param) =>
    schemaParam(name, param, insertDefaults[param] ?? null, notes?.params?.[param] ?? "")
  );
  if (!WITHOUT_SHARED.has(name)) {
    const have = new Set(params.map((p) => p.name));
    for (const attr of sharedAttrParams()) {
      if (!have.has(attr.name)) params.push(attr);
    }
  }
  if (hasElementTextBody(name) && !params.some((p) => p.name === "text")) {
    params.unshift(textBodySchemaParam(name));
  }
  const svgLeaf = new Set(["circle", "rect", "ellipse", "polygon"]);
  const element =
    name === "group"
      ? "g"
      : name.startsWith("svg-")
        ? name.slice(4)
        : svgLeaf.has(name)
          ? name
          : `s3dx:${name}`;
  return {
    ok: true,
    schema: {
      kind: name,
      element,
      coords: [WORLD, notes?.coords].filter(Boolean).join(" "),
      ...(notes?.children ? { children: notes.children } : {}),
      insertDefaults,
      params,
    },
  };
}

export function applyAttrAndTextAtPath(
  content: string,
  handle: string,
  updates: Record<string, string>
): string | null {
  const { attrs, text } = splitAttrAndTextUpdates(updates);
  let next = content;
  if (Object.keys(attrs).length) {
    const patched = applyAttrsAtPath(next, handle, attrs);
    if (!patched) return null;
    next = patched;
  } else if (!readAttrsAtPath(next, handle)) {
    return null;
  }
  if (text !== undefined) {
    const patched = replaceElementTextAtPath(next, handle, text);
    if (!patched) return null;
    next = patched;
  }
  return next;
}

export type NodeEdit = { handle: string; updates: Record<string, string> };

export function applyNodeUpdates(
  content: string,
  edits: NodeEdit[]
):
  | {
      ok: true;
      content: string;
      results: {
        handle: string;
        resolvedFromId?: string;
        attrs: Record<string, string> | null;
        text?: string;
        notes?: string[];
        material?: ReturnType<typeof materialView>;
      }[];
    }
  | { ok: false; message: string; errors: { handle: string; message: string }[] } {
  if (!edits.length) {
    return { ok: false, message: "missing edits", errors: [] };
  }
  const errors: { handle: string; message: string }[] = [];
  const planned: {
    handle: string;
    resolvedFromId?: string;
    updates: Record<string, string>;
    notes: string[];
    wantMaterial: boolean;
  }[] = [];
  for (const edit of edits) {
    const resolved = resolveNodeHandle(content, edit.handle);
    if (!resolved.ok) {
      errors.push({ handle: edit.handle, message: resolved.message });
      continue;
    }
    const kind = resolved.node.kind;
    const valid = validateNodeAttrs(
      content,
      kind,
      resolved.handle,
      edit.updates
    );
    if (!valid.ok) {
      errors.push({ handle: resolved.handle, message: valid.message });
      continue;
    }
    planned.push({
      handle: resolved.handle,
      ...(resolved.resolvedFromId
        ? { resolvedFromId: resolved.resolvedFromId }
        : {}),
      updates: valid.updates,
      notes: valid.notes,
      wantMaterial: Object.prototype.hasOwnProperty.call(edit.updates, "material"),
    });
  }
  if (errors.length) {
    return {
      ok: false,
      message: errors.map((e) => `${e.handle}: ${e.message}`).join(" | "),
      errors,
    };
  }
  let next = content;
  for (const edit of planned) {
    const updated = applyAttrAndTextAtPath(next, edit.handle, edit.updates);
    if (!updated) {
      errors.push({ handle: edit.handle, message: "path not found during apply" });
      break;
    }
    next = updated;
  }
  if (errors.length) {
    return {
      ok: false,
      message: errors.map((e) => `${e.handle}: ${e.message}`).join(" | "),
      errors,
    };
  }
  return {
    ok: true,
    content: next,
    results: planned.map((edit) => {
      const text = readNodeTextBody(next, edit.handle);
      return {
        handle: edit.handle,
        ...(edit.resolvedFromId ? { resolvedFromId: edit.resolvedFromId } : {}),
        attrs: readAttrsAtPath(next, edit.handle),
        ...(text != null ? { text } : {}),
        ...(edit.notes.length ? { notes: edit.notes } : {}),
        ...(edit.wantMaterial
          ? { material: materialView(next, edit.handle) }
          : {}),
      };
    }),
  };
}

export function classifyRenderWarning(
  message: string
): "material" | "geometry" | "other" {
  if (/material|\bfill\b|opacity/i.test(message)) return "material";
  if (
    /unknown s3dx|unknown attribute|skipped|ref\(#|invertible|requires |invalid|not a multiple|operand/i.test(
      message
    )
  ) {
    return "geometry";
  }
  return "other";
}

/** Evaluator warnings do not include host material-reference fallback. */
export const RUNTIME_WARNING_SCOPE =
  "runtimeWarnings are evaluator messages only (unknown elements, bad parameters, missing geometry). They do not include material-reference fallback. documentValid is the document check, the same field as validate_document. The call's ok only means the preview was captured. documentValid is true only when documentErrors is 0.";

export const HANDLE_LIFETIME =
  "Index handles such as defs:main.7 address the child currently at that position. They stay valid until an earlier sibling is inserted, deleted, or moved; after that the same string can address a different node. In one edit_document transaction, bind an index handle before any insert, delete, or move. An unbound or shifted index fails with handle.stale and writes nothing. Ids are stable and resolve again through find_node_by_id. Assigning an id does not shift indexes. New nodes receive an id; ensure_node_ids fills any that are still missing.";

/** `defs:main.7` and `anim:0` name a position. `defs:main` and a bare id do not. */
export function isPositionalHandle(ref: string): boolean {
  const trimmed = ref.trim();
  const colon = trimmed.indexOf(":");
  if (colon < 0) return false;
  return trimmed
    .slice(colon + 1)
    .split(".")
    .some((seg) => /^\d+$/.test(seg));
}

export type MaterialReferenceIssue = {
  code: string;
  message: string;
  fix: string;
};

/** Parse `url(#id)` → id. Null when the token is not that form. */
function parseUrlHashId(raw: string): string | null {
  const m = /^url\(\s*#([^)\s]+)\s*\)$/i.exec(raw.trim());
  return m?.[1] ?? null;
}

/** Material map / texture source must be url(#existingTexture). */
export function textureReferenceIssue(
  content: string,
  raw: string,
  attr: string
): MaterialReferenceIssue | null {
  const token = raw.trim();
  if (!token) return null;
  const id = parseUrlHashId(token);
  if (!id) {
    return {
      code: "texture.unparsed",
      message: `${attr}='${token}' must be url(#textureId)`,
      fix: "url(#textureId)",
    };
  }
  const docs = new Set(extractDocumentTextures(content).map((t) => t.id));
  if (docs.has(id)) return null;
  return {
    code: "texture.unknown-url",
    message: `${attr}=url(#${id}) — texture id not found`,
    fix: "Create that texture, or point the map at an existing url(#id).",
  };
}

/** Host material fallback. Null when the reference resolves. */
export function materialReferenceIssue(
  content: string,
  raw: string
): MaterialReferenceIssue | null {
  const token = normalizeRefToken(raw);
  if (!token) return null;
  if (/url\s*\(/i.test(raw) && !/^url\(\s*#([^)\s]+)\s*\)$/i.test(token)) {
    return {
      code: "material.unparsed",
      message: `could not parse material '${raw.trim()}' — falling back to default`,
      fix: "url(#id)",
    };
  }
  const parsed = parseMaterialRef(token);
  const docs = new Set(extractDocumentMaterials(content).map((d) => d.id));
  if (parsed.kind === "id") {
    if (docs.has(parsed.value)) return null;
    return {
      code: "material.unknown-url",
      message: `unknown material url(#${parsed.value}) — falling back to default`,
      fix: "Create that material, or set material to a built-in keyword or an existing url(#id).",
    };
  }
  const keyword = parsed.value;
  if (!keyword) return null;
  if (Object.prototype.hasOwnProperty.call(BUILTIN_MATERIALS, keyword)) return null;
  if (docs.has(keyword)) {
    return {
      code: "material.bare-document-id",
      message: `material '${keyword}' is a document id — use url(#${keyword}); falling back to default`,
      fix: `url(#${keyword})`,
    };
  }
  return {
    code: "material.unknown-keyword",
    message: `unknown material '${keyword}' — falling back to default`,
    fix: "Use a built-in keyword (steel, plastic, default, …) or url(#documentId).",
  };
}

/** One attribute write. Pass a list of these as edit_document ops; nothing is written until then. */
export type IssueRepair = {
  op: "update";
  handle: string;
  updates: Record<string, string>;
};

export type DocumentIssue = {
  handle: string;
  id: string | null;
  kind: string;
  attribute: string;
  code: string;
  severity: "error" | "info";
  message: string;
  fix: string;
  /** Present when the fix is an attribute write. Infos are omitted from the top-level repairs batch. */
  repair?: IssueRepair;
};

const CONCRETE_MATERIAL = /^(?:url\(\s*#[^)\s]+\s*\)|[A-Za-z_][\w.-]*)$/;
const CONCRETE_ID = /^[A-Za-z_][\w:.-]*$/;

function repairFor(issue: {
  handle: string;
  id: string | null;
  attribute: string;
  code: string;
  fix: string;
}): IssueRepair | undefined {
  if (!issue.handle || issue.handle.startsWith("style:")) return undefined;
  const fix = issue.fix.trim();
  if (issue.attribute === "material" && CONCRETE_MATERIAL.test(fix)) {
    return {
      op: "update",
      handle: issue.id || issue.handle,
      updates: { material: fix },
    };
  }
  if (
    (issue.code === "id.missing" || issue.code === "id.duplicate") &&
    CONCRETE_ID.test(fix)
  ) {
    return {
      op: "update",
      handle: issue.handle,
      updates: { id: fix },
    };
  }
  if (issue.code === "attr.unknown" && issue.attribute && !issue.attribute.includes(" ")) {
    return {
      op: "update",
      handle: issue.id || issue.handle,
      updates: { [issue.attribute]: "" },
    };
  }
  return undefined;
}

function inferDimensionForm(attrs: Record<string, string>): string {
  const written = attrs.form?.trim();
  if (written) return written;
  const hasCenter = Boolean(attrs.center?.trim());
  const hasFrom = Boolean(attrs.from?.trim());
  const hasTo = Boolean(attrs.to?.trim());
  if (hasCenter && hasFrom && hasTo) return "angle";
  if (hasCenter && hasTo && !hasFrom) return "radius";
  return "linear";
}

function dimensionMissingAttrs(
  form: string,
  attrs: Record<string, string>
): string[] {
  const missing: string[] = [];
  const need = (name: string) => {
    if (!attrs[name]?.trim()) missing.push(name);
  };
  if (form === "linear" || form === "diameter") {
    need("from");
    need("to");
  } else if (form === "radius") {
    need("center");
    need("to");
  } else if (form === "angle" || form === "arc") {
    need("center");
    need("from");
    need("to");
  }
  return missing;
}

function pushIssue(issues: DocumentIssue[], issue: DocumentIssue): void {
  issues.push(issue);
}

export function validateDocument(content: string): {
  issues: DocumentIssue[];
  errorCount: number;
  infoCount: number;
  /** True when errorCount is 0. Infos such as id.missing do not clear this. */
  documentValid: boolean;
  /** Error repairs only. Pass to edit_document for one undo. This call does not write. */
  repairs: IssueRepair[];
  handleLifetime: string;
} {
  const issues: DocumentIssue[] = [];
  const walked = walkAll(content, 5000);
  const used = collectElementIds(content);
  const seen = new Map<string, string>();
  const groupIds = new Set(extractDefsGroups(content).map((g) => g.id));
  const rules = extractClassRules(content);

  for (const node of walked.nodes) {
    if (!node.id) {
      const id = allocateElementId(used, node.kind);
      pushIssue(issues, {
        handle: node.handle,
        id: null,
        kind: node.kind,
        attribute: "id",
        code: "id.missing",
        severity: "info",
        message: `${node.kind} has no id. Index handles for it expire when an earlier sibling changes.`,
        fix: id,
      });
    } else {
      const first = seen.get(node.id);
      if (first) {
        const id = allocateElementId(used, node.kind);
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "id",
          code: "id.duplicate",
          severity: "error",
          message: `id '${node.id}' is already used at ${first}.`,
          fix: id,
        });
      } else {
        seen.set(node.id, node.handle);
      }
    }

    const attrs = readAttrsAtPath(content, node.handle);
    if (!attrs) continue;
    const allow = allowedNames(node.kind);
    if (allow) {
      for (const name of Object.keys(attrs)) {
        if (name.startsWith("xmlns")) continue;
        if (!allow.has(name)) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: name,
            code: "attr.unknown",
            severity: "error",
            message: `'${name}' is not an attribute of ${node.kind}.`,
            fix: "Remove it, or see get_node_schema for the allowed names.",
          });
        }
      }
    }

    const ownMaterial = attrs.material?.trim();
    if (ownMaterial) {
      const found = materialReferenceIssue(content, ownMaterial);
      if (found) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "material",
          code: found.code,
          severity: "error",
          message: found.message,
          fix: found.fix,
        });
      }
    }
    const inline = inlineDecls(attrs.style)["--material"]?.trim();
    if (inline) {
      const found = materialReferenceIssue(content, inline);
      if (found) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "style",
          code: found.code,
          severity: "error",
          message: found.message,
          fix: found.fix,
        });
      }
    }

    if (node.kind === "label") {
      const body = readNodeTextBody(content, node.handle) ?? "";
      const tag = attrs.tag?.trim() ?? "";
      if (!tag && !body) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "text",
          code: "label.empty",
          severity: "error",
          message: "label has an empty tag and body, so it draws nothing.",
          fix: "Set tag or the caption body.",
        });
      }
      if (!attrs.from?.trim() && (attrs.via?.trim() || attrs.terminator?.trim())) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: attrs.via?.trim() ? "via" : "terminator",
          code: "label.leader-unused",
          severity: "info",
          message: "label via/terminator are used only when from is written.",
          fix: "Write from, or remove via and terminator.",
        });
      }
    }

    if (node.kind === "dimension") {
      const form = inferDimensionForm(attrs);
      const missing = dimensionMissingAttrs(form, attrs);
      if (!["linear", "diameter", "radius", "angle", "arc"].includes(form)) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "form",
          code: "dimension.form-unknown",
          severity: "error",
          message: `dimension form '${form}' is not linear, diameter, radius, angle, or arc.`,
          fix: "form=\"linear\" | diameter | radius | angle | arc",
        });
      } else if (missing.length) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: missing[0]!,
          code: "dimension.measure-missing",
          severity: "error",
          message: `dimension form=${form} needs ${missing.join(", ")}.`,
          fix: `Write ${missing.join(", ")} for form=${form}.`,
        });
      }
    }

    if (node.kind === "prism") {
      const sidesRaw = attrs.sides ?? "";
      if (sidesRaw.trim() === "") {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "sides",
          code: "prism.sides-too-few",
          severity: "error",
          message: "prism sides must be an integer ≥ 3 or it produces no mesh.",
          fix: "Set sides to an integer ≥ 3 (e.g. 6).",
        });
      } else if (isPlainNumberAttr(sidesRaw)) {
        const sides = Number.parseFloat(sidesRaw);
        if (!Number.isFinite(sides) || Math.trunc(sides) < 3) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: "sides",
            code: "prism.sides-too-few",
            severity: "error",
            message: "prism sides must be an integer ≥ 3 or it produces no mesh.",
            fix: "Set sides to an integer ≥ 3 (e.g. 6).",
          });
        }
      }
    }

    const positiveAttrs = POSITIVE_DIM_BY_KIND[node.kind];
    if (positiveAttrs) {
      for (const attr of positiveAttrs) {
        const raw = attrs[attr] ?? "";
        if (raw.trim() === "") continue; // required-missing is reported elsewhere
        // Only plain numeric literals — skip var()/calc(); evaluator resolves those.
        if (!isPlainNumberAttr(raw)) continue;
        const value = Number.parseFloat(raw);
        if (!Number.isFinite(value) || !(value > 0)) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: attr,
            code: "dim.non-positive",
            severity: "error",
            message: `${node.kind} ${attr} must be positive or it produces no mesh.`,
            fix: `Set ${attr} to a positive number.`,
          });
        }
      }
    }

    if (node.kind === "cone") {
      const raw = attrs.topDiameter ?? "";
      if (raw.trim() !== "" && isPlainNumberAttr(raw)) {
        const value = Number.parseFloat(raw);
        if (!Number.isFinite(value) || value < 0) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: "topDiameter",
            code: "cone.topDiameter-negative",
            severity: "error",
            message:
              "cone topDiameter must be ≥ 0 (0 = pointed tip) or it produces no mesh.",
            fix: "Set topDiameter to 0 or a positive number.",
          });
        }
      }
    }

    if (NONZERO_ANGLE_KINDS.has(node.kind)) {
      const raw = attrs.angle ?? "";
      // Only flag literal angle="0"; var(--A) / calc(...) are runtime values.
      if (raw.trim() !== "" && isPlainNumberAttr(raw)) {
        const value = Number.parseFloat(raw);
        if (!Number.isFinite(value) || value === 0) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: "angle",
            code: "angle.zero",
            severity: "error",
            message: `${node.kind} angle must be non-zero or it produces no mesh.`,
            fix: "Omit angle (defaults to 360) or set a non-zero sweep.",
          });
        }
      }
    }

    if (node.kind === "use") {
      const target = hrefTarget(attrs.href);
      if (!target || !groupIds.has(target)) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "href",
          code: "use.unknown-target",
          severity: "error",
          message: target
            ? `use href="#${target}" does not match a <g> under defs.`
            : "use is missing href.",
          fix: target ? "href=\"#groupId\" of an existing defs group." : "href=\"#groupId\"",
        });
      }
    }

    if (node.kind === "material") {
      for (const mapAttr of MATERIAL_MAP_ATTRS) {
        const raw = attrs[mapAttr]?.trim();
        if (!raw) continue;
        const found = textureReferenceIssue(content, raw, mapAttr);
        if (!found) continue;
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: mapAttr,
          code: found.code,
          severity: "error",
          message: found.message,
          fix: found.fix,
        });
      }
    }

    if (node.kind === "texture") {
      const fn = (attrs.fn ?? "").trim().toLowerCase();
      if (!fn) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "fn",
          code: "texture.fn-missing",
          severity: "error",
          message: "texture requires fn.",
          fix: "fn=\"noise\" (or checker, stripes, gradient, dots, normal-from-height, constant, image)",
        });
      } else if (!TEXTURE_FNS.has(fn)) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "fn",
          code: "texture.fn-unknown",
          severity: "error",
          message: `unknown texture fn '${attrs.fn}'.`,
          fix: "fn=\"noise\" | checker | stripes | gradient | dots | normal-from-height | constant | image",
        });
      }
      const href = attrs.href?.trim();
      if (fn === "image") {
        if (!href) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: "href",
            code: "texture.image-missing-href",
            severity: "error",
            message: "fn=image requires href.",
            fix: "href=\"assets/map.png\"",
          });
        } else if (/^data:/i.test(href)) {
          pushIssue(issues, {
            handle: node.handle,
            id: node.id,
            kind: node.kind,
            attribute: "href",
            code: "texture.image-data-uri",
            severity: "error",
            message: "fn=image data: URI is forbidden.",
            fix: "Use a package- or document-relative path.",
          });
        }
      } else if (href) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "href",
          code: "texture.href-ignored",
          severity: "info",
          message: "href is ignored unless fn=image.",
          fix: "Remove href, or set fn=\"image\".",
        });
      }
      if (fn === "normal-from-height") {
        const source = attrs.source?.trim();
        if (source) {
          const found = textureReferenceIssue(content, source, "source");
          if (found) {
            pushIssue(issues, {
              handle: node.handle,
              id: node.id,
              kind: node.kind,
              attribute: "source",
              code: found.code,
              severity: "error",
              message: found.message,
              fix: found.fix,
            });
          } else {
            const srcId = parseUrlHashId(source);
            if (srcId && srcId === node.id) {
              pushIssue(issues, {
                handle: node.handle,
                id: node.id,
                kind: node.kind,
                attribute: "source",
                code: "texture.source-self",
                severity: "error",
                message: "source cannot reference the same texture.",
                fix: "url(#otherHeightTexture)",
              });
            }
          }
        }
      }
      const wrap = attrs.wrap?.trim();
      if (wrap && !["repeat", "clamp", "mirror"].includes(wrap)) {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "wrap",
          code: "texture.wrap-unknown",
          severity: "error",
          message: `unknown wrap '${wrap}'.`,
          fix: "wrap=\"repeat\" | clamp | mirror",
        });
      }
      const colorSpace = attrs.colorSpace?.trim().toLowerCase();
      if (colorSpace && colorSpace !== "srgb" && colorSpace !== "linear") {
        pushIssue(issues, {
          handle: node.handle,
          id: node.id,
          kind: node.kind,
          attribute: "colorSpace",
          code: "texture.colorspace-unknown",
          severity: "error",
          message: `unknown colorSpace '${attrs.colorSpace}'.`,
          fix: "colorSpace=\"srgb\" | linear",
        });
      }
    }
  }

  for (const [name, decls] of Object.entries(rules)) {
    const ref = (decls["--material"] || decls.material || "").trim();
    if (!ref) continue;
    const found = materialReferenceIssue(content, ref);
    if (!found) continue;
    pushIssue(issues, {
      handle: `style:.${name}`,
      id: null,
      kind: "style",
      attribute: "--material",
      code: found.code,
      severity: "error",
      message: found.message,
      fix: found.fix,
    });
  }

  if (walked.truncated) {
    pushIssue(issues, {
      handle: "",
      id: null,
      kind: "document",
      attribute: "",
      code: "document.truncated",
      severity: "info",
      message: "Node walk stopped at the safety cap. Later nodes were not checked.",
      fix: "Split the document or inspect the remaining tree with list_nodes.",
    });
  }

  for (const issue of issues) {
    const repair = repairFor(issue);
    if (repair) issue.repair = repair;
  }
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const infoCount = issues.length - errorCount;
  const repairs = issues
    .filter((i) => i.severity === "error" && i.repair)
    .map((i) => i.repair!);
  return {
    issues,
    errorCount,
    infoCount,
    documentValid: errorCount === 0,
    repairs,
    handleLifetime: HANDLE_LIFETIME,
  };
}

/** Write an id onto every walked node that lacks one. Indexes do not move. */
export function assignMissingNodeIds(content: string): {
  content: string;
  assigned: { handle: string; id: string; kind: string }[];
} {
  const missing = walkAll(content, 5000).nodes.filter((n) => !n.id);
  const used = collectElementIds(content);
  let next = content;
  const assigned: { handle: string; id: string; kind: string }[] = [];
  for (const node of missing) {
    const id = allocateElementId(used, node.kind);
    const updated = applyAttrsAtPath(next, node.handle, { id });
    if (!updated) continue;
    next = updated;
    assigned.push({ handle: node.handle, id, kind: node.kind });
  }
  return { content: next, assigned };
}
