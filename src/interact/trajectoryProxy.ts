import * as THREE from "three";
import { pathToPoints, setPickData, type Value } from "svg3dx-viewer";
import {
  evaluateTransformToMatrix12,
  matrix4ToMat4x3,
  matrix12ToTransformAttr,
  splitVecTokens,
  type TransformForm,
} from "@/utils/nodeSchema";
import {
  listChildOpensAtPath,
  nodeKindAtPath,
  readAttrsAtPath,
} from "@/utils/nodeXmlEdit";
import { pathDForCanvas, pointsForCanvas } from "@/utils/pathDEdit";
import {
  EDITOR_GUIDE_LINE_COLOR,
  paramValuesAtPath,
  parentTreePath,
  resolveSectionToken,
  type SectionTransformEvalToken,
} from "./sectionProxy";

const PATH_HOST_KINDS = new Set(["sweep", "pipe", "loft"]);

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

export function isPathElementPath(
  content: string,
  path: string | null | undefined
): boolean {
  if (!path || !content) return false;
  return nodeKindAtPath(content, path)?.kind === "path";
}

/** Nearest ancestor that is sweep/pipe/loft (hosts a trajectory). */
export function trajectoryHostPath(
  content: string,
  path: string | null | undefined
): string | null {
  let p = path ?? null;
  while (p) {
    const kind = nodeKindAtPath(content, p)?.kind;
    if (kind && PATH_HOST_KINDS.has(kind)) return p;
    p = parentTreePath(p);
  }
  return null;
}

/** Direct child `<s3dx:path>` tree paths under a sweep/pipe/loft. */
export function listPathChildPaths(
  content: string,
  parentPath: string
): string[] {
  return listChildOpensAtPath(content, parentPath)
    .map((c, i) => (c.local === "path" ? `${parentPath}.${i}` : null))
    .filter((p): p is string => !!p);
}

function asStringEvalToken(
  evalToken: SectionTransformEvalToken | undefined,
  params: ReadonlyMap<string, string>
): (tok: string) => string | null {
  return (tok: string) => {
    const n = resolveSectionToken(tok, evalToken, params);
    return n != null && Number.isFinite(n) ? String(n) : null;
  };
}

/** Flatten `points="…"` with `var` / `calc` resolution into a number list. */
function resolvePointsAttr(
  raw: string | undefined,
  evalToken: SectionTransformEvalToken | undefined,
  params: ReadonlyMap<string, string>
): number[] {
  if (!raw?.trim()) return [];
  const numeric = pointsForCanvas(raw, asStringEvalToken(evalToken, params));
  const out: number[] = [];
  for (const tok of splitVecTokens(numeric)) {
    const n = Number(tok);
    if (!Number.isFinite(n)) return [];
    out.push(n);
  }
  return out;
}

/** Vector attrs on line/arc path children (need per-token var/calc). */
const PATH_VEC_ATTRS = new Set([
  "center",
  "from",
  "mid",
  "to",
  "dir",
  "normal",
  "xDir",
  "refDir",
]);

/**
 * Resolve `0 0 var(--R)` / `calc(a + b) 0 var(--R)` → number[] for
 * pathToPoints / sampleArc. Must use `splitVecTokens` so spaces inside
 * `calc(...)` do not split the vector (else only the first segment draws).
 */
function resolveVecAttr(
  raw: string,
  evalToken: SectionTransformEvalToken | undefined,
  params: ReadonlyMap<string, string>
): number[] | null {
  const toks = splitVecTokens(raw);
  if (toks.length < 3) return null;
  const out: number[] = [];
  for (const tok of toks) {
    const n = resolveSectionToken(tok, evalToken, params);
    if (n == null || !Number.isFinite(n)) return null;
    out.push(n);
  }
  return out;
}

function attrMapAsValue(
  local: string,
  attrs: Record<string, string>,
  evalToken: SectionTransformEvalToken | undefined,
  params: ReadonlyMap<string, string>
): Record<string, Value> {
  const out: Record<string, Value> = { tag: local };
  const strEval = asStringEvalToken(evalToken, params);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "d") {
      out[k] = pathDForCanvas(v, strEval);
      continue;
    }
    if (k === "points") {
      out[k] = pointsForCanvas(v, strEval);
      continue;
    }
    if (PATH_VEC_ATTRS.has(k)) {
      const vec = resolveVecAttr(v, evalToken, params);
      if (vec) {
        out[k] = vec;
        continue;
      }
    }
    const n = resolveSectionToken(v, evalToken, params);
    if (n != null) {
      out[k] = n;
      continue;
    }
    out[k] = v;
  }
  return out;
}

/**
 * Build the same path Value shape core eval folds into sweep/pipe/loft params.
 */
export function pathValueFromDocument(
  content: string,
  pathPath: string,
  evalToken?: SectionTransformEvalToken
): Value | null {
  const attrs = readAttrsAtPath(content, pathPath) ?? {};
  const params = paramValuesAtPath(content, pathPath);
  let form = (attrs.form ?? "").trim();
  // Match documentChain / nsdef: omitted form + line/arc children → segments.
  if (!form) {
    const kids = listChildOpensAtPath(content, pathPath);
    form = kids.some((k) => k.local === "line" || k.local === "arc")
      ? "segments"
      : "polyline";
  }

  if (form === "segments") {
    const children = listChildOpensAtPath(content, pathPath);
    const segments: Record<string, Value>[] = [];
    for (let i = 0; i < children.length; i++) {
      const open = children[i]!;
      if (open.local !== "line" && open.local !== "arc") continue;
      const segAttrs = readAttrsAtPath(content, `${pathPath}.${i}`) ?? {};
      segments.push(attrMapAsValue(open.local, segAttrs, evalToken, params));
    }
    if (!segments.length) return null;
    return { segments };
  }

  const points = resolvePointsAttr(attrs.points, evalToken, params);
  if (points.length < 6) return null;
  return { points };
}

function pathLocalTransform(
  attrs: Record<string, string>,
  evalToken?: SectionTransformEvalToken
): THREE.Matrix4 {
  const raw = (attrs["s3dx:transform"] ?? attrs.transform ?? "").trim();
  if (!raw) return new THREE.Matrix4();
  const token =
    evalToken ??
    ((tok: string) => {
      const n = Number(tok.trim());
      return Number.isFinite(n) ? n : null;
    });
  const nums = evaluateTransformToMatrix12(raw, token);
  return nums ? mat4From12(nums) : new THREE.Matrix4();
}

function tagTrajectoryProxy(obj: THREE.Object3D, path: string): void {
  setPickData(obj, {
    treePath: path,
    defsPath: path.startsWith("defs:") ? path : undefined,
  });
  obj.userData.trajectoryProxy = true;
}

/**
 * Editor-only wire for a folded `<s3dx:path>` under sweep/pipe/loft.
 * Same red guide color as section profiles.
 */
export class TrajectoryProxy {
  readonly root: THREE.Group;
  readonly path: string;
  private line: THREE.Line | null = null;
  private evalToken: SectionTransformEvalToken | undefined;

  constructor(path: string) {
    this.path = path;
    this.root = new THREE.Group();
    this.root.name = `trajectory-proxy:${path}`;
    this.root.matrixAutoUpdate = true;
    tagTrajectoryProxy(this.root, path);
  }

  highlightObjects(path: string): THREE.Object3D[] {
    if (!this.line) return [];
    if (path === this.path || path.startsWith(`${this.path}.`)) {
      return [this.line];
    }
    return [];
  }

  syncFromDocument(
    content: string,
    parent: THREE.Object3D,
    evalToken?: SectionTransformEvalToken
  ): void {
    this.evalToken = evalToken;
    const attrs = readAttrsAtPath(content, this.path) ?? {};
    const params = paramValuesAtPath(content, this.path);
    const T = pathLocalTransform(attrs, (tok) =>
      resolveSectionToken(tok, evalToken, params)
    );
    T.decompose(this.root.position, this.root.quaternion, this.root.scale);
    this.root.updateMatrix();
    this.syncLine(content);
    this.root.updateMatrixWorld(true);
    if (this.root.parent !== parent) parent.add(this.root);
  }

  private syncLine(content: string): void {
    this.clearLine();
    const pathVal = pathValueFromDocument(content, this.path, this.evalToken);
    const pts = pathToPoints(pathVal ?? undefined);
    if (pts.length < 2) return;

    const geom = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: EDITOR_GUIDE_LINE_COLOR,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.name = `trajectory:${this.path}`;
    line.renderOrder = 10;
    tagTrajectoryProxy(line, this.path);
    this.root.add(line);
    this.line = line;
  }

  private clearLine(): void {
    if (!this.line) return;
    this.root.remove(this.line);
    this.line.geometry.dispose();
    const mat = this.line.material;
    if (!Array.isArray(mat)) mat.dispose();
    this.line = null;
  }

  commitTransformAttr(form: TransformForm = "matrix"): string {
    this.root.updateMatrix();
    return matrix12ToTransformAttr(matrix4ToMat4x3(this.root.matrix), form);
  }

  dispose(): void {
    this.clearLine();
    this.root.removeFromParent();
  }
}

export function createTrajectoryProxy(
  content: string,
  path: string,
  parent: THREE.Object3D,
  evalToken?: SectionTransformEvalToken
): TrajectoryProxy {
  const proxy = new TrajectoryProxy(path);
  proxy.syncFromDocument(content, parent, evalToken);
  return proxy;
}
