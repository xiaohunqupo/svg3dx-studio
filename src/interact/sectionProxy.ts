import * as THREE from "three";
import {
  parseSectionShapes2D,
  setPickData,
  REVOLVE_DEFAULT_SECTION_XF,
  type Value,
} from "svg3dx-viewer";
import { readElementXmlAtPath } from "@/utils/shapeSvgEditor";
import {
  evaluateTransformToMatrix12,
  matrix4ToMat4x3,
  matrix12ToTransformAttr,
  type TransformForm,
} from "@/utils/nodeSchema";
import { previewExprResult } from "@/utils/exprEval";
import {
  listChildOpensAtPath,
  nodeKindAtPath,
  readAttrsAtPath,
} from "@/utils/nodeXmlEdit";
import { pathDForCanvas, pointsForCanvas } from "@/utils/pathDEdit";
import { collectParamSourceGroups } from "@/utils/paramScope";

/**
 * Editor guide wires (section profiles, sweep/pipe trajectories).
 * Red — distinct from selection orange.
 */
export const EDITOR_GUIDE_LINE_COLOR = 0xff2020;
const SECTION_PROFILE_COLOR = EDITOR_GUIDE_LINE_COLOR;

const SECTION_SHAPE_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "rect",
  "text",
]);

const REVOLVE_DEFAULT_XF = mat4From12(REVOLVE_DEFAULT_SECTION_XF);

function mat4From12(m: ArrayLike<number>): THREE.Matrix4 {
  const mat = new THREE.Matrix4();
  mat.set(
    Number(m[0]),
    Number(m[3]),
    Number(m[6]),
    Number(m[9]),
    Number(m[1]),
    Number(m[4]),
    Number(m[7]),
    Number(m[10]),
    Number(m[2]),
    Number(m[5]),
    Number(m[8]),
    Number(m[11]),
    0,
    0,
    0,
    1
  );
  return mat;
}

/** Resolve one transform component (`0`, `var(--H)`, `calc(...)`, …). */
export type SectionTransformEvalToken = (tok: string) => number | null;

function sectionTransformMatrix(
  attrs: Record<string, string>,
  parentKind: string | null,
  evalToken?: SectionTransformEvalToken
): THREE.Matrix4 {
  const raw = (attrs["s3dx:transform"] ?? attrs.transform ?? "").trim();
  if (raw) {
    // Must evaluate TRS / matrix expressions (e.g. translate(0 0 var(--H))).
    // Plain parseTransform12 only accepts bare numeric 12-vectors and silently
    // dropped offsets — overlays then sat on the parent origin.
    const token = evalToken ?? ((tok: string) => {
      const n = Number(tok.trim());
      return Number.isFinite(n) ? n : null;
    });
    const nums = evaluateTransformToMatrix12(raw, token);
    if (nums) return mat4From12(nums);
  }
  // Unset transform under revolve → XY→XOZ default orientation.
  if (parentKind === "revolve") return REVOLVE_DEFAULT_XF.clone();
  return new THREE.Matrix4();
}

export function parentTreePath(path: string): string | null {
  const i = path.lastIndexOf(".");
  if (i < 0) return null;
  return path.slice(0, i);
}

export function isSectionPath(content: string, path: string | null | undefined): boolean {
  if (!path || !content) return false;
  return nodeKindAtPath(content, path)?.kind === "section";
}

/** Parent kinds whose `<s3dx:section>` is a construct profile (not a standalone face). */
const CONSTRUCT_SECTION_PARENTS = new Set([
  "extrude",
  "revolve",
  "loft",
  "sweep",
]);

/**
 * Section under extrude/revolve/loft/sweep — editor overlays + section-local
 * helper frame. Standalone assembly sections are ordinary planar faces.
 */
export function isConstructSection(
  content: string,
  path: string | null | undefined
): boolean {
  if (!isSectionPath(content, path)) return false;
  const parent = parentTreePath(path!);
  if (!parent) return false;
  const kind = nodeKindAtPath(content, parent)?.kind;
  return !!kind && CONSTRUCT_SECTION_PARENTS.has(kind);
}

/** Nearest ancestor path that is a `<s3dx:section>`, or the path itself. */
export function sectionAncestorPath(
  content: string,
  path: string | null | undefined
): string | null {
  let p = path ?? null;
  while (p) {
    if (isSectionPath(content, p)) return p;
    p = parentTreePath(p);
  }
  return null;
}

/** Direct child `<s3dx:section>` paths under a construct (e.g. revolve). */
export function listSectionChildPaths(content: string, parentPath: string): string[] {
  return listChildOpensAtPath(content, parentPath)
    .map((c, i) => (c.local === "section" ? `${parentPath}.${i}` : null))
    .filter((p): p is string => !!p);
}

/** Parse raw open-tag attribute text (`a="…" b='…'`). */
function parseOpenAttrMap(attrs: string): Record<string, string> | null {
  if (!attrs.trim()) return null;
  const out: Record<string, string> = {};
  const re =
    /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs))) {
    out[m[1]!] = m[2] ?? m[3] ?? "";
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Params visible at `path` (:root, ancestor classes, inline).
 * Shared by section profiles and trajectory guides — session `resolveAttr`
 * is `:root`-only, so class-scoped vars need this cascade.
 */
export function paramValuesAtPath(
  content: string,
  path: string
): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of collectParamSourceGroups(content, path)) {
    for (const it of g.items) {
      if (!it.overridden) map.set(it.bare, it.value);
    }
  }
  return map;
}

/**
 * Resolve one geom/transform token for editor overlays (section + trajectory).
 * Prefer live WASM `resolveAttr` (document session); fall back to the same
 * JS preview eval the inspector uses — nested `calc`/`sqrt`/`max` often
 * succeed there when session resolve fails or params are class-scoped.
 */
export function resolveSectionToken(
  tok: string,
  evalToken: SectionTransformEvalToken | undefined,
  params: ReadonlyMap<string, string>
): number | null {
  const t = tok.trim();
  if (!t) return null;
  if (evalToken) {
    try {
      const n = evalToken(t);
      if (n != null && Number.isFinite(n)) return n;
    } catch {
      // WASM resolveAttr throws on some nested calc forms — fall through.
    }
  }
  try {
    const preview = previewExprResult(t, params);
    if (preview == null) return null;
    const n = Number(preview);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function shapeValueFromOpen(
  local: string,
  attrs: Record<string, string>,
  evalToken?: SectionTransformEvalToken,
  params: ReadonlyMap<string, string> = new Map()
): Record<string, Value> {
  const out: Record<string, Value> = { tag: local };
  const asStringToken = (tok: string): string | null => {
    const n = resolveSectionToken(tok, evalToken, params);
    return n != null ? String(n) : null;
  };
  for (const [k, v] of Object.entries(attrs)) {
    // Path/polyline expressions must be numeric before parseSvgPath2D.
    if (k === "d") {
      out[k] = pathDForCanvas(v, asStringToken);
      continue;
    }
    if (k === "points") {
      out[k] = pointsForCanvas(v, asStringToken);
      continue;
    }
    const n = Number(v);
    if (Number.isFinite(n)) {
      out[k] = n;
      continue;
    }
    // Resolve `r="var(--topR)"` etc. — otherwise parseSectionShapes2D falls
    // back to r=1 and the editor wire is tiny vs the evaluated solid.
    const resolved = resolveSectionToken(v, evalToken, params);
    if (resolved != null) {
      out[k] = resolved;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function tagSectionProxy(
  obj: THREE.Object3D,
  path: string,
  extra?: { sectionProfile?: boolean }
): void {
  setPickData(obj, {
    treePath: path,
    defsPath: path.startsWith("defs:") ? path : undefined,
  });
  obj.userData.sectionProxy = true;
  if (extra?.sectionProfile) obj.userData.sectionProfile = true;
}

/**
 * Proxy Object3D for a `<s3dx:section>`: carries `s3dx:transform` plus editor-only
 * profile wires for 2D shapes. No XOY rectangle — the construct solid / standalone
 * face already shows the plane; viewer AxesHelper uses `helperFrame` alone.
 * Parent under the construct solid so the gizmo edits section-local transform.
 */
export class SectionProxy {
  readonly root: THREE.Group;
  readonly path: string;
  private readonly planeHost: THREE.Group;
  private readonly profiles = new THREE.Group();
  private readonly profileByPath = new Map<string, THREE.Object3D>();
  /** Live attr resolver for transform + profile numbers (`var` / `calc`). */
  private evalToken: SectionTransformEvalToken | undefined;

  /**
   * Same Object3D TransformControls edits (`root`).
   * Do not use the identity child host — lagging matrixWorld makes axes/plane
   * fly to the parent origin for a frame while dragging.
   */
  get helperFrame(): THREE.Object3D {
    return this.root;
  }

  constructor(path: string) {
    this.path = path;
    this.root = new THREE.Group();
    this.root.name = `section-proxy:${path}`;
    // TransformControls edits position/quaternion/scale — keep auto-update on.
    this.root.matrixAutoUpdate = true;
    this.planeHost = new THREE.Group();
    this.planeHost.name = "section-pose-frame";
    this.planeHost.matrixAutoUpdate = false;
    this.profiles.name = "section-profiles";
    this.planeHost.add(this.profiles);
    this.root.add(this.planeHost);
    tagSectionProxy(this.root, path);
    this.root.traverse((c) => {
      if (c.userData.sectionProfile) return;
      tagSectionProxy(c, path);
    });
  }

  /**
   * Drawable objects for highlight — profile wires only (no plane mesh).
   */
  highlightObjects(path: string): THREE.Object3D[] {
    if (path === this.path) {
      return [...this.profileByPath.values()];
    }
    if (path.startsWith(`${this.path}.`)) {
      const objects: THREE.Object3D[] = [];
      for (const [p, profile] of this.profileByPath) {
        if (p === path || p.startsWith(`${path}.`)) objects.push(profile);
      }
      return objects;
    }
    return [];
  }

  /** Profile wires stay full opacity; plane rectangle was removed. */
  setDrillDim(_dimmed: boolean): void {
    // no-op — no section plane fill to dim
  }

  /** Place under `parent` using section attrs from the document. */
  syncFromDocument(
    content: string,
    parent: THREE.Object3D,
    evalToken?: SectionTransformEvalToken
  ): void {
    this.evalToken = evalToken;
    const attrs = readAttrsAtPath(content, this.path) ?? {};
    const parentKind =
      parentTreePath(this.path) != null
        ? nodeKindAtPath(content, parentTreePath(this.path)!)?.kind ?? null
        : null;
    // Class-scoped vars in s3dx:transform (same cascade as profile wires).
    const params = paramValuesAtPath(content, this.path);
    const T = sectionTransformMatrix(attrs, parentKind, (tok) =>
      resolveSectionToken(tok, evalToken, params)
    );

    // Must decompose: TransformControls / updateMatrix() read TRS, not raw .matrix.
    // Pose is only s3dx:transform (frame-first); XY plane sits at section local identity.
    T.decompose(this.root.position, this.root.quaternion, this.root.scale);
    this.root.updateMatrix();
    this.planeHost.matrix.identity();
    this.syncProfiles(content, parent);
    this.planeHost.updateMatrixWorld(true);
    this.root.updateMatrixWorld(true);

    if (this.root.parent !== parent) {
      parent.add(this.root);
    }
  }

  /**
   * Editor-only wires for SVG shape children (core folds them into the solid —
   * they never become scene instructions on their own).
   * Fixed red — distinct from selection orange highlight.
   */
  private syncProfiles(content: string, _parent: THREE.Object3D): void {
    this.clearProfiles();
    const children = listChildOpensAtPath(content, this.path);
    // Section-scoped params (incl. class / inline) for path `d` expressions.
    const params = paramValuesAtPath(content, this.path);
    for (let i = 0; i < children.length; i++) {
      const open = children[i]!;
      if (!SECTION_SHAPE_TAGS.has(open.local)) continue;
      const shapePath = `${this.path}.${i}`;
      // Prefer the open we already scanned — path re-walk can miss attrs if
      // tree indexing disagrees; fall back to path lookup.
      const shapeAttrs =
        parseOpenAttrMap(open.attrs) ||
        readAttrsAtPath(content, shapePath) ||
        {};
      const shape = shapeValueFromOpen(
        open.local,
        shapeAttrs,
        this.evalToken,
        params
      );
      if (open.local === "text") {
        const xml = readElementXmlAtPath(content, shapePath);
        if (xml) {
          const doc = new DOMParser().parseFromString(
            `<svg xmlns="http://www.w3.org/2000/svg">${xml}</svg>`,
            "image/svg+xml"
          );
          shape.text = doc.documentElement.textContent ?? "";
        }
      }
      const parsedAll = parseSectionShapes2D({ shapes: [shape] }, 48);
      for (let r = 0; r < parsedAll.length; r++) {
        const parsed = parsedAll[r]!;
        if (parsed.ring.length < 2) continue;

        const pts = parsed.ring.map((p) => new THREE.Vector3(p.x, p.y, 0));
        if (parsed.closed && pts.length >= 2) {
          pts.push(pts[0]!.clone());
        }
        const geom = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineBasicMaterial({
          color: SECTION_PROFILE_COLOR,
          toneMapped: false,
          // Editor overlay: always on top of the construct solid / section fill.
          depthTest: false,
          depthWrite: false,
        });
        const line = new THREE.Line(geom, mat);
        line.name = `section-profile:${shapePath}:${r}`;
        line.renderOrder = 10;
        // Nudge off the XOY fill to avoid coplanar fighting when depthTest is on elsewhere.
        line.position.z = 1e-3;
        tagSectionProxy(line, shapePath, { sectionProfile: true });
        this.profiles.add(line);
        if (r === 0) this.profileByPath.set(shapePath, line);
      }
    }
  }

  private clearProfiles(): void {
    for (const child of [...this.profiles.children]) {
      this.profiles.remove(child);
      const line = child as THREE.Line;
      line.geometry?.dispose();
      const mat = line.material;
      if (mat && !Array.isArray(mat)) mat.dispose();
    }
    this.profileByPath.clear();
  }

  /** `s3dx:transform` attr from the current local matrix (pose stays on planeHost). */
  commitTransformAttr(form: TransformForm = "matrix"): string {
    this.root.updateMatrix();
    const m = matrix4ToMat4x3(this.root.matrix);
    return matrix12ToTransformAttr(m, form);
  }

  dispose(): void {
    this.clearProfiles();
    this.root.removeFromParent();
  }
}

export function createSectionProxy(
  content: string,
  path: string,
  parent: THREE.Object3D,
  evalToken?: SectionTransformEvalToken
): SectionProxy {
  const proxy = new SectionProxy(path);
  proxy.syncFromDocument(content, parent, evalToken);
  return proxy;
}
