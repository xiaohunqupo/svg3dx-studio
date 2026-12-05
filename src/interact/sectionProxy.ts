import * as THREE from "three";
import {
  PlaneHelper,
  parseSectionShapes2D,
  setPickData,
  REVOLVE_DEFAULT_SECTION_XF,
  type Value,
} from "svg3dx-viewer";
import {
  evaluateTransformToMatrix12,
  matrix4ToMat4x3,
  matrix12ToTransformAttr,
  type TransformForm,
} from "@/utils/nodeSchema";
import {
  listChildOpensAtPath,
  nodeKindAtPath,
  readAttrsAtPath,
} from "@/utils/nodeXmlEdit";

/** Light green fill for section XOY (distinct from selection gold / world blue-gray). */
const SECTION_PLANE_COLOR = 0x86efac;
/** Fallback when the parent construct has no sampleable color. */
const SECTION_PROFILE_FALLBACK = 0xff6b4a;

const SECTION_SHAPE_TAGS = new Set([
  "path",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "rect",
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

/** First mesh/line color on the construct (revolve etc.) for profile contrast. */
function sampleParentColor(parent: THREE.Object3D): THREE.Color | null {
  let found: THREE.Color | null = null;
  parent.traverse((obj) => {
    if (found || obj.userData?.sectionProxy) return;
    const mesh = obj as THREE.Mesh;
    const line = obj as THREE.Line;
    const mat = (mesh.isMesh ? mesh.material : line.isLine ? line.material : null) as
      | THREE.Material
      | THREE.Material[]
      | null;
    if (!mat) return;
    const m = (Array.isArray(mat) ? mat[0] : mat) as THREE.Material & {
      color?: THREE.Color;
    };
    if (m?.color) found = m.color.clone();
  });
  return found;
}

/**
 * Inverse of the parent solid color, pushed toward a saturated mid-lightness
 * so section child paths stay readable on both the ghosted solid and dark bg.
 * Path fill color is meaningless here — contrast is the only job.
 */
function profileColorAgainstParent(parent: THREE.Object3D): THREE.Color {
  const src = sampleParentColor(parent) ?? new THREE.Color(SECTION_PROFILE_FALLBACK);
  const inv = new THREE.Color(1 - src.r, 1 - src.g, 1 - src.b);
  const hsl = { h: 0, s: 0, l: 0 };
  inv.getHSL(hsl);
  // Near-gray solids → warm accent; otherwise keep inverted hue.
  if (hsl.s < 0.12) {
    inv.setHSL(0.03, 0.85, 0.58);
  } else {
    inv.setHSL(hsl.h, Math.max(0.7, hsl.s), Math.min(0.62, Math.max(0.48, hsl.l)));
  }
  return inv;
}

function planeSizeFor(parent: THREE.Object3D): number {
  const box = new THREE.Box3().setFromObject(parent);
  if (box.isEmpty()) return 120;
  const s = box.getSize(new THREE.Vector3());
  const m = Math.max(s.x, s.y, s.z, 40);
  return Math.min(Math.max(m * 1.15, 80), 400);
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

function shapeValueFromOpen(
  local: string,
  attrs: Record<string, string>,
  evalToken?: SectionTransformEvalToken
): Record<string, Value> {
  const out: Record<string, Value> = { tag: local };
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "d" || k === "points") {
      out[k] = v;
      continue;
    }
    const n = Number(v);
    if (Number.isFinite(n)) {
      out[k] = n;
      continue;
    }
    // Resolve `r="var(--topR)"` etc. — otherwise parseSectionShapes2D falls
    // back to r=1 and the editor wire is tiny vs the evaluated solid.
    if (evalToken) {
      const resolved = evalToken(v.trim());
      if (resolved != null && Number.isFinite(resolved)) {
        out[k] = resolved;
        continue;
      }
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
 * Proxy Object3D for a `<s3dx:section>`: carries `s3dx:transform`, with a light-green
 * XOY plane (pose frame) as child, plus editor-only profile wires for 2D shapes.
 * Parent under the construct solid so the gizmo edits section-local transform.
 */
export class SectionProxy {
  readonly root: THREE.Group;
  readonly path: string;
  private readonly planeHost: THREE.Group;
  private plane: PlaneHelper;
  private readonly profiles = new THREE.Group();
  private readonly profileByPath = new Map<string, THREE.Object3D>();
  /** Live attr resolver for transform + profile numbers (`var` / `calc`). */
  private evalToken: SectionTransformEvalToken | undefined;

  /**
   * Section XY plane helper in the section's transform frame.
   * Used for viewer AxesHelper + PlaneHelper while inside the section.
   */
  get helperFrame(): THREE.Object3D {
    return this.planeHost;
  }

  constructor(path: string, size: number) {
    this.path = path;
    this.root = new THREE.Group();
    this.root.name = `section-proxy:${path}`;
    // TransformControls edits position/quaternion/scale — keep auto-update on.
    this.root.matrixAutoUpdate = true;
    this.planeHost = new THREE.Group();
    this.planeHost.name = "section-pose-frame";
    this.planeHost.matrixAutoUpdate = false;
    // Section pose frame only — world scale lives on the viewer PlaneHelper.
    this.plane = new PlaneHelper(size, SECTION_PLANE_COLOR, {
      showScaleBar: false,
    });
    this.plane.name = "section-xoy-plane";
    // Soft fill — readable but not confused with selection gold.
    const fill = this.plane.children.find(
      (c) => (c as THREE.Mesh).isMesh
    ) as THREE.Mesh | undefined;
    if (fill?.material && !Array.isArray(fill.material)) {
      (fill.material as THREE.MeshBasicMaterial).opacity = 0.2;
    }
    this.profiles.name = "section-profiles";
    this.planeHost.add(this.plane);
    this.planeHost.add(this.profiles);
    this.root.add(this.planeHost);
    tagSectionProxy(this.root, path);
    this.root.traverse((c) => {
      if (c.userData.sectionProfile) return;
      tagSectionProxy(c, path);
    });
  }

  /**
   * Drawable objects for highlight — same as other nodes: selecting the section
   * includes its children (profile wires); selecting a child is just that wire.
   */
  highlightObjects(path: string): THREE.Object3D[] {
    if (path === this.path) {
      const objects: THREE.Object3D[] = [];
      this.plane.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) objects.push(mesh);
        const line = obj as THREE.Line;
        if (line.isLine) objects.push(line);
      });
      for (const profile of this.profileByPath.values()) objects.push(profile);
      return objects;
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

  /**
   * Dim the XOY plane when drilled into this section or a child.
   * (Fill is already ~0.2 — generic ghost min() cannot make it fainter.)
   */
  setDrillDim(dimmed: boolean): void {
    this.plane.traverse((obj) => {
      obj.userData.drillGhost = dimmed;
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material && !Array.isArray(mesh.material)) {
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.transparent = true;
        mat.opacity = dimmed ? 0.05 : 0.2;
        mat.needsUpdate = true;
      }
      const line = obj as THREE.Line;
      if (line.isLine && line.material && !Array.isArray(line.material)) {
        const mat = line.material as THREE.LineBasicMaterial;
        mat.transparent = true;
        mat.opacity = dimmed ? 0.28 : 0.95;
        mat.needsUpdate = true;
      }
    });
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
    const T = sectionTransformMatrix(attrs, parentKind, evalToken);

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
   * Color = inverse of the parent construct so paths read against the solid.
   */
  private syncProfiles(content: string, parent: THREE.Object3D): void {
    this.clearProfiles();
    const profileColor = profileColorAgainstParent(parent);
    const children = listChildOpensAtPath(content, this.path);
    for (let i = 0; i < children.length; i++) {
      const open = children[i]!;
      if (!SECTION_SHAPE_TAGS.has(open.local)) continue;
      const shapePath = `${this.path}.${i}`;
      const shapeAttrs = readAttrsAtPath(content, shapePath) ?? {};
      const parsed = parseSectionShapes2D(
        { shapes: [shapeValueFromOpen(open.local, shapeAttrs, this.evalToken)] },
        48
      )[0];
      if (!parsed || parsed.ring.length < 2) continue;

      const pts = parsed.ring.map((p) => new THREE.Vector3(p.x, p.y, 0));
      if (parsed.closed && pts.length >= 2) {
        pts.push(pts[0]!.clone());
      }
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: profileColor,
        toneMapped: false,
        // Editor overlay: always on top of the construct solid / section fill.
        depthTest: false,
        depthWrite: false,
      });
      const line = new THREE.Line(geom, mat);
      line.name = `section-profile:${shapePath}`;
      line.renderOrder = 10;
      // Nudge off the XOY fill to avoid coplanar fighting when depthTest is on elsewhere.
      line.position.z = 1e-3;
      tagSectionProxy(line, shapePath, { sectionProfile: true });
      this.profiles.add(line);
      this.profileByPath.set(shapePath, line);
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
    this.plane.dispose();
  }
}

export function createSectionProxy(
  content: string,
  path: string,
  parent: THREE.Object3D,
  evalToken?: SectionTransformEvalToken
): SectionProxy {
  const proxy = new SectionProxy(path, planeSizeFor(parent));
  proxy.syncFromDocument(content, parent, evalToken);
  return proxy;
}
