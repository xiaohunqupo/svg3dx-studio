import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import {
  applyWorldUp,
  browseFitClipPlanes,
  createViewer,
  getPickData,
  materialLibraryFromResult,
  matchesHighlight,
  pickPathFromObject,
  SVG3DX_ANNOTATION_PICK,
  SVG3DX_ANNOTATION_DRAG,
  SVG3DX_ANNOTATION_VALUE,
  type AnnotationPickDetail,
  type AnnotationDragDetail,
  type AnnotationValueDetail,
  refreshConstructSectionTransform,
  SelectionHighlight,
  SVG3DX_CONSTRUCT_LIVE,
  type CreateViewerOptions,
  type EmbedViewer,
  type EvaluationResult,
  type GeometryInstruction,
  type ParamMap,
} from "svg3dx-viewer";
import {
  detectTransformForm,
  matrix4ToMat4x3,
  matrix12ToTransformAttr,
} from "@/utils/nodeSchema";
import { nodeKindAtPath, readAttrsAtPath } from "@/utils/nodeXmlEdit";
import {
  documentChain,
  isDrillLeafPath,
  modelUseGroupId,
  withModelCrumb,
  type DocStep,
} from "./documentChain";
import {
  emptyClickAction,
  levelAfterSelect,
  mergeLocationChain,
  sectionPathsToShow as sectionPathsForOverlay,
  trajectoryPathsToShow as trajectoryPathsForOverlay,
} from "./drillNav";
import {
  createSectionProxy,
  isConstructSection,
  isSectionPath,
  listSectionChildPaths,
  parentTreePath,
  sectionAncestorPath,
  SectionProxy,
} from "./sectionProxy";
import {
  createTrajectoryProxy,
  isPathElementPath,
  TrajectoryProxy,
} from "./trajectoryProxy";
import { attachPointBillboard } from "./pointMarker";
import { attachLocatorAxes } from "./locatorMarker";

/** Latest document text for scene build hooks (locator overlays). */
let interactBuildDocument = "";

// Match viewer: Z-up before any studio Object3D / raycast helpers.
applyWorldUp();

const PICK_DRAG_PX = 5;
const DBLCLICK_MS = 500;
const DBLCLICK_PX = 8;
/** Opacity for skipped `if` / `if-not` branch geometry when revealed. */
const CONDITION_INACTIVE_OPACITY = 0.28;
/** Bool operand role colors while the bool is the isolation scope. */
const BOOL_OPERAND_PRIMARY = 0x3ecf6a;
const BOOL_OPERAND_SECONDARY = 0xf04343;

function isConditionKind(kind: string | null | undefined): boolean {
  return kind === "if" || kind === "if-not";
}

/** True while drilled into `boolPath` or one of its descendants. */
function isEditingBool(scope: string | null, boolPath: string): boolean {
  if (!scope) return false;
  return scope === boolPath || scope.startsWith(`${boolPath}.`);
}

function boolOperandColor(
  op: string | undefined,
  index: number
): number {
  // Union: every operand contributes equally → all primary (green).
  // Subtract / intersect: index 0 is the main body; the rest are cutters.
  if (op === "union" || index === 0) return BOOL_OPERAND_PRIMARY;
  return BOOL_OPERAND_SECONDARY;
}

function isConditionPath(content: string, path: string | null | undefined): boolean {
  if (!path || !content) return false;
  return isConditionKind(nodeKindAtPath(content, path)?.kind);
}

/** True when this object or an ancestor is a skipped if/if-not branch. */
function isConditionInactive(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (cur.userData?.conditionInactive) return true;
    cur = cur.parent;
  }
  return false;
}

/** Studio: tag skipped if/if-not geometry for ghost reveal. */
function stampConditionInactive(obj: THREE.Object3D, hideRoot = false): void {
  if (hideRoot) obj.visible = false;
  obj.userData.conditionInactive = true;
  obj.traverse((child) => {
    child.userData.conditionInactive = true;
  });
}

/** Tag retained inactive branches for Studio ghost reveal. */
function studioSceneBuildHooks(viewport: {
  camera: THREE.Camera;
  renderer: { domElement: HTMLElement };
}) {
  return {
    afterObjectBuilt: (obj: THREE.Object3D, inst: GeometryInstruction) => {
      // Viewer already stamps `conditionInactive` + hides inactive groups;
      // glTF under those placeholders is tagged in `afterGltfHydrated`.
      // Viewer leaves point hosts empty; editor draws billboard circles only.
      if (inst.type === "primitive" && inst.kind === "point") {
        attachPointBillboard(obj, {
          getCamera: () => viewport.camera,
          getViewHeight: () => viewport.renderer.domElement.clientHeight || 1,
        });
      }
      if (inst.type === "group" && inst.id && interactBuildDocument) {
        const attrs =
          readAttrsAtPath(interactBuildDocument, `defs:${inst.id}`) ?? {};
        if (attrs.role === "locator") attachLocatorAxes(obj);
      }
    },
    afterGltfHydrated: (
      placeholder: THREE.Object3D,
      instance: THREE.Object3D
    ) => {
      if (isConditionInactive(placeholder)) stampConditionInactive(instance);
    },
  };
}

export type TransformMode = "translate" | "rotate" | "scale";

/** One step of the drill breadcrumb. `path` walks the scene; `nodePath` is the document node. */
export type DrillCrumb = {
  path: string;
  nodePath: string;
  /** Entered the previous level and nothing inside it is selected. */
  pending?: boolean;
};

export type TransformCommitPayload = {
  path: string;
  /** `s3dx:transform` attr value (`matrix(...)` or `""` to clear). */
  transform: string;
  /**
   * Extra attribute writes in the same commit (e.g. positioning points fold
   * pose into `at` and clear `s3dx:transform` so eval does not double-apply).
   */
  attrs?: Record<string, string>;
};

/**
 * Studio-internal viewport interaction layer on top of `svg3dx-viewer`.
 *
 * Owns click-pick / highlight / TransformControls. World axes live in the
 * viewer. It does **not** own document editing — tree, inspector, and save
 * stay in studio UI.
 *
 * Browse page should keep using `createViewer` / `ViewerHost` directly.
 */
export type CreateInteractOptions = Omit<CreateViewerOptions, "viewHelperClick"> & {
  /** Fired when the user clicks geometry (not orbit-drag / ViewHelper / gizmo). */
  onPick?: (path: string | null) => void;
  /**
   * Live gizmo values while dragging (rAF-coalesced). Inspector-only —
   * do **not** write the document or push undo from this callback.
   */
  onTransformPreview?: (payload: TransformCommitPayload) => void;
  /** Fired after a TransformControls drag commits a new local matrix. */
  onTransformCommit?: (payload: TransformCommitPayload) => void;
  /**
   * Fired when transform mode changes (toolbar click or W/E/R), including
   * coercion to translate for point selections.
   */
  onTransformModeChange?: (mode: TransformMode) => void;
  /**
   * Breadcrumb for the current selection, including the entered level.
   * Empty when nothing is selected and the view is not drilled in.
   */
  onDrillChange?: (crumbs: DrillCrumb[]) => void;
  /**
   * Double-click on a `<s3dx:section>` — open the profile editor instead of
   * drilling into SVG shape children (same as the tree leaf).
   */
  onEditSection?: (path: string) => void;
  /** Double-click a dimension value plate. */
  onAnnotationValue?: (detail: AnnotationValueDetail) => void;
};

export async function createInteract(
  container: HTMLElement,
  options: CreateInteractOptions = {}
): Promise<InteractViewport> {
  const {
    onPick,
    onTransformPreview,
    onTransformCommit,
    onTransformModeChange,
    onDrillChange,
    onEditSection,
    onAnnotationValue,
    ...viewerOptions
  } = options;
  // Param animation soft-reloads replace Object3Ds inside the viewer; Interact
  // must rebind outline/gizmo on every result, including those it did not drive.
  let viewport: InteractViewport | null = null;
  const userOnResult = viewerOptions.onResult;
  const viewer = await createViewer(container, {
    // Params overlay on by default (settings can hide) — Browse ViewerHost matches.
    paramsBar: true,
    // Edit-only: keep skipped if/if-not branches for ghost reveal (Browse omits them).
    retainInactive: true,
    ...viewerOptions,
    // Interact owns left-click routing (ViewHelper + pick).
    viewHelperClick: false,
    // Short hold so RMB click / double-click drill-up still work alongside walk.
    firstPersonWalkHoldMs: 180,
    onResult: (result) => {
      viewport?.afterViewerResult();
      userOnResult?.(result);
    },
  });
  viewport = new InteractViewport(viewer, {
    onPick,
    onTransformPreview,
    onTransformCommit,
    onTransformModeChange,
    onDrillChange,
    onEditSection,
    onAnnotationValue,
  });
  return viewport;
}

function isTransformablePath(path: string | null | undefined): boolean {
  if (!path) return false;
  if (path.startsWith("defs:")) return true;
  if (path.startsWith("model:")) {
    // `model:id.N` is a `<s3dx:use>`; bare `model:id` has no single Object3D.
    const rest = path.slice("model:".length);
    return rest.includes(".");
  }
  return false;
}

/** `model:id` / `model:id.N` → `id`; other tree paths → null. */
function modelIdFromTreePath(path: string): string | null {
  if (!path.startsWith("model:")) return null;
  const id = path.slice("model:".length).split(".")[0];
  return id || null;
}

/** Named defs group root (`defs:id`) — not a nested `defs:id.N` child. */
function isBareDefsGroupPath(path: string | null | undefined): boolean {
  if (!path?.startsWith("defs:")) return false;
  return !path.slice("defs:".length).includes(".");
}

/** svg3dx 12-vector → THREE.Matrix4 (same layout as viewer `mat4x3ToMatrix4`). */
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

/**
 * Model-use clones are built as `matrix = use × group` (group applyMatrix4,
 * then use applyMatrix4 on the same Object3D). Persist only the defs-local
 * group matrix onto `s3dx:transform`.
 */
function groupMatrixFromUseClone(
  objMatrix: THREE.Matrix4,
  useMatrix: THREE.Matrix4
): THREE.Matrix4 {
  return useMatrix.clone().invert().multiply(objMatrix);
}

/**
 * Prefer the shallowest object whose pick data exactly matches `path`
 * (`treePath` or `defsPath`). Under a model use, remapped meshes share the
 * use path — shallowest is the use root.
 */
function findTransformTarget(
  root: THREE.Object3D,
  path: string
): THREE.Object3D | null {
  let best: THREE.Object3D | null = null;
  let bestDepth = Infinity;
  root.traverse((obj) => {
    const data = getPickData(obj);
    if (!data) return;
    if (data.treePath !== path && data.defsPath !== path) return;
    let depth = 0;
    for (let p = obj.parent; p; p = p.parent) depth += 1;
    if (depth < bestDepth) {
      bestDepth = depth;
      best = obj;
    }
  });
  return best;
}

function isShown(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function isPointBillboard(obj: THREE.Object3D): boolean {
  return Boolean(obj.userData?.pointBillboard);
}

/** Loop copies drawn faded are marked so picks pass through them. */
function isGhost(obj: THREE.Object3D): boolean {
  // Profile / trajectory wires stay pickable even when the parent solid is ghosted.
  if (obj.userData?.sectionProfile) return false;
  if (obj.userData?.trajectoryProxy) return false;
  // Ghosted section plane: pass through so empty / profile picks work.
  if (obj.userData?.sectionProxy && obj.userData?.drillGhost) return true;
  // Solid section plane under a ghosted construct: still pickable.
  if (obj.userData?.sectionProxy) return false;
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    // Revealed inactive if/if-not branch stays pickable (select + double-click enter).
    if (cur.userData?.conditionInactive) return false;
    if (cur.userData?.drillGhost) return true;
    cur = cur.parent;
  }
  return false;
}

function modelPathOf(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const path = getPickData(cur)?.treePath;
    if (path?.startsWith("model:") && path.includes(".")) return path;
    cur = cur.parent;
  }
  return null;
}

/** Group id of a definition placed at its own transform, not under a model use. */
function defsWorldGroupId(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const id = cur.userData?.defsWorld;
    if (typeof id === "string" && id) return id;
    cur = cur.parent;
  }
  return null;
}

function longestNodeId(obj: THREE.Object3D): string | null {
  let best: string | null = null;
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const id = getPickData(cur)?.nodeId;
    if (id && (!best || id.length > best.length)) best = id;
    cur = cur.parent;
  }
  return best;
}

export class InteractViewport {
  /** Underlying display viewer; prefer InteractViewport APIs when available. */
  readonly viewer: EmbedViewer;

  private onPick?: (path: string | null) => void;
  private onTransformPreview?: (payload: TransformCommitPayload) => void;
  private onTransformCommit?: (payload: TransformCommitPayload) => void;
  private onTransformModeChange?: (mode: TransformMode) => void;
  private onDrillChange?: (crumbs: DrillCrumb[]) => void;
  private onEditSection?: (path: string) => void;
  private onAnnotationValueEdit?: (detail: AnnotationValueDetail) => void;
  /** Isolated node. Null = whole model, axes at the world origin. */
  private scopePath: string | null = null;
  /** Document node currently selected. May equal `scopePath` after a double-click. */
  private selection: string | null = null;
  /**
   * Full document chain of the last viewport hit, root → leaf.
   * Breadcrumbs show the prefix through the selection or the entered level.
   */
  private locationChain: DocStep[] = [];
  /** Latest svg text, used to walk uses / loops that the scene flattens. */
  private document = "";
  private chainCache = new Map<string, DocStep[]>();
  /**
   * Tree selection echoes the viewport pick. Ignore that echo so it does not
   * replace the hit chain with a shorter ancestor list.
   */
  private echoSelection: string | null = null;
  /** Outermost node entered by the first double-click. Esc selects this. */
  private entryPath: string | null = null;
  /**
   * When true, selecting / rebinding a highlight frames the camera on it.
   * On by default; toggle off in the viewer chrome to keep the current view.
   */
  private frameOnHighlight = true;
  /** Generation for on-demand extra-def reloads (stale-guard). */
  private extraDefGen = 0;
  private ghostBackups: {
    object: THREE.Mesh | THREE.Line;
    material: THREE.Material | THREE.Material[];
    clones: THREE.Material[];
  }[] = [];
  /** Role-tint materials for bool operands while editing a bool. */
  private operandTintBackups: {
    object: THREE.Mesh | THREE.Line;
    material: THREE.Material | THREE.Material[];
    clones: THREE.Material[];
  }[] = [];
  private lastClickAt = 0;
  private lastClickX = 0;
  private lastClickY = 0;
  private lastRightClickAt = 0;
  private lastRightClickX = 0;
  private lastRightClickY = 0;
  private highlight: SelectionHighlight;
  private highlightPath: string | null = null;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private pointerDown: { x: number; y: number; button: number } | null = null;
  private onPointerDown: (event: PointerEvent) => void;
  private onPointerUp: (event: PointerEvent) => void;
  private onContextMenu: (event: Event) => void;
  private onKeyDown: (event: KeyboardEvent) => void;
  private onAnnotationPick: (event: Event) => void;
  private onAnnotationDrag: (event: Event) => void;
  private onAnnotationValue: (event: Event) => void;

  private transform: TransformControls;
  private transformHelper: THREE.Object3D;
  /** Separate from main scene so OutlinePass does not outline the gizmo. */
  private overlayScene: THREE.Scene;
  /** Remember animation play state across a gizmo drag. */
  private animWasPlaying = false;
  private transformDirty = false;
  /** Coalesce objectChange → inspector preview to one emit per frame. */
  private transformPreviewRaf = 0;
  /** True while TransformControls owns the current left-button gesture. */
  private gizmoGesture = false;
  private transformMode: TransformMode = "translate";
  /** Light-green XOY plane proxies for visible `<s3dx:section>` nodes. */
  private sectionProxies = new Map<string, SectionProxy>();
  private trajectoryProxies = new Map<string, TrajectoryProxy>();

  constructor(
    viewer: EmbedViewer,
    options: {
      onPick?: (path: string | null) => void;
      onTransformPreview?: (payload: TransformCommitPayload) => void;
      onTransformCommit?: (payload: TransformCommitPayload) => void;
      onTransformModeChange?: (mode: TransformMode) => void;
      onDrillChange?: (crumbs: DrillCrumb[]) => void;
      onEditSection?: (path: string) => void;
      onAnnotationValue?: (detail: AnnotationValueDetail) => void;
    } = {}
  ) {
    this.viewer = viewer;
    this.viewer.viewer.includeDefsWorld = true;
    this.viewer.viewer.buildHooks = studioSceneBuildHooks(this.viewer);
    this.onPick = options.onPick;
    this.onTransformPreview = options.onTransformPreview;
    this.onTransformCommit = options.onTransformCommit;
    this.onTransformModeChange = options.onTransformModeChange;
    this.onDrillChange = options.onDrillChange;
    this.onEditSection = options.onEditSection;
    this.onAnnotationValueEdit = options.onAnnotationValue;
    // Meshes → OutlinePass; curve wires (line/arc/path) get color highlight inside SelectionHighlight.
    this.highlight = new SelectionHighlight((objects) => {
      this.viewer.setSelectedObjects(objects);
    });
    // Thin THREE.Line wires need a wider pick band than the default (1 world unit).
    this.raycaster.params.Line = { threshold: 4 };

    this.transform = new TransformControls(
      this.viewer.camera,
      this.viewer.renderer.domElement
    );
    this.transform.setMode(this.transformMode);
    // Local axes so the gizmo matches the entity pose (s3dx:transform).
    this.transform.setSpace("local");
    // Default size 1 reads large in CAD views; keep handles usable but less dominant.
    this.transform.setSize(0.65);
    this.transform.enabled = false;
    this.transformHelper = this.transform.getHelper();
    this.transformHelper.name = "studio-transform-controls";
    // Keep gizmo out of the composer scene — OutlinePass would otherwise treat
    // its depth as part of the selection silhouette ("gizmo gets highlighted").
    this.overlayScene = new THREE.Scene();
    this.overlayScene.add(this.transformHelper);
    this.viewer.addOverlayScene(this.overlayScene);
    this.transform.detach();

    this.transform.addEventListener("dragging-changed", (event) => {
      const dragging = Boolean((event as { value?: boolean }).value);
      this.viewer.controls.enabled = !dragging;
      // Pause document animation while the gizmo owns the transform (avoids fighting
      // s3dx:animateTransform). Resume when the drag ends if the document has animations.
      if (dragging) {
        this.animWasPlaying = this.viewer.getAnimationPlaying();
        this.viewer.setAnimationPlaying(false);
      } else if (this.animWasPlaying) {
        this.viewer.setAnimationPlaying(true);
        this.animWasPlaying = false;
      }
      this.viewer.invalidate();
    });
    this.transform.addEventListener("mouseDown", () => {
      // Click on a gizmo handle (even without a drag) must not clear selection.
      this.gizmoGesture = true;
      this.viewer.invalidate();
    });
    // Hover highlight + drag both dispatch `change`; keep on-demand paint alive.
    this.transform.addEventListener("change", () => {
      this.viewer.invalidate();
    });
    this.transform.addEventListener("objectChange", () => {
      this.transformDirty = true;
      this.scheduleTransformPreview();
      this.viewer.invalidate();
    });
    this.transform.addEventListener("mouseUp", () => {
      this.cancelTransformPreview();
      if (this.transformDirty) {
        this.transformDirty = false;
        this.commitTransform();
      }
      // Keep gizmoGesture through our pick pointerup (same event turn).
      queueMicrotask(() => {
        this.gizmoGesture = false;
      });
      this.viewer.invalidate();
    });

    this.onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.button !== 2) return;
      this.pointerDown = {
        x: event.clientX,
        y: event.clientY,
        button: event.button,
      };
    };
    this.onPointerUp = (event: PointerEvent) => {
      const down = this.pointerDown;
      this.pointerDown = null;
      if (!down || down.button !== event.button) return;
      if (this.gizmoGesture || this.transform.dragging) return;
      const dx = event.clientX - down.x;
      const dy = event.clientY - down.y;
      if (dx * dx + dy * dy > PICK_DRAG_PX * PICK_DRAG_PX) return;

      // Right double-click → go up one drill / selection level.
      if (event.button === 2) {
        const now = performance.now();
        const ddx = event.clientX - this.lastRightClickX;
        const ddy = event.clientY - this.lastRightClickY;
        const isDouble =
          this.lastRightClickAt > 0 &&
          now - this.lastRightClickAt <= DBLCLICK_MS &&
          ddx * ddx + ddy * ddy <= DBLCLICK_PX * DBLCLICK_PX;
        this.lastRightClickAt = now;
        this.lastRightClickX = event.clientX;
        this.lastRightClickY = event.clientY;
        if (isDouble) {
          this.lastRightClickAt = 0;
          this.exitOneLevel();
        }
        return;
      }

      if (event.button !== 0) return;
      if (
        this.viewer.viewHelperVisible &&
        this.viewer.viewHelper.handleClick(event)
      ) {
        this.lastClickAt = 0;
        this.viewer.invalidate();
        return;
      }
      const now = performance.now();
      const ddx = event.clientX - this.lastClickX;
      const ddy = event.clientY - this.lastClickY;
      const isDouble =
        this.lastClickAt > 0 &&
        now - this.lastClickAt <= DBLCLICK_MS &&
        ddx * ddx + ddy * ddy <= DBLCLICK_PX * DBLCLICK_PX;
      this.lastClickAt = now;
      this.lastClickX = event.clientX;
      this.lastClickY = event.clientY;
      if (isDouble) {
        this.lastClickAt = 0;
        this.handleDrill(event);
      } else {
        this.handlePick(event);
      }
    };
    this.onContextMenu = (event: Event) => {
      event.preventDefault();
    };
    this.onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        const dialog = document.querySelector<HTMLElement>(".t-dialog");
        if (dialog && dialog.getClientRects().length > 0) return;
        if (this.transform.dragging) return;
        const hasDrill =
          !!this.scopePath ||
          !!this.selection ||
          !!this.highlightPath ||
          this.locationChain.length > 0;
        if (hasDrill) {
          event.preventDefault();
          // Esc always leaves every drill level and clears the pick.
          this.exitDrill({ select: null });
          return;
        }
      }
      // While walking, W/A/S/D belong to first-person — not gizmo mode.
      if (this.viewer.firstPersonActive) return;
      if (!this.transform.object) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "w") {
        this.setTransformMode("translate");
        event.preventDefault();
      } else if (key === "e") {
        this.setTransformMode("rotate");
        event.preventDefault();
      } else if (key === "r") {
        this.setTransformMode("scale");
        event.preventDefault();
      }
    };

    this.onAnnotationPick = (event: Event) => {
      const path = (event as CustomEvent<AnnotationPickDetail>).detail?.path;
      if (!path) return;
      this.selectLevel(path, [{ path }]);
    };
    this.onAnnotationDrag = (event: Event) => {
      const detail = (event as CustomEvent<AnnotationDragDetail>).detail;
      if (!detail?.path || !this.onTransformCommit) return;
      const current = readAttrsAtPath(this.document, detail.path) ?? {};
      const form = detectTransformForm(current["s3dx:transform"] ?? "");
      const raw = detail.transform ?? current["s3dx:transform"] ?? "";
      const nums = raw
        .replace(/^matrix\(/, "")
        .replace(/\)$/, "")
        .trim()
        .split(/\s+/)
        .map(Number);
      const transform =
        nums.length === 12 && nums.every((n) => Number.isFinite(n))
          ? matrix12ToTransformAttr(nums, form)
          : raw;
      this.onTransformCommit({
        path: detail.path,
        transform,
        attrs: detail.offset ? { offset: detail.offset } : undefined,
      });
    };
    this.onAnnotationValue = (event: Event) => {
      const detail = (event as CustomEvent<AnnotationValueDetail>).detail;
      if (!detail?.path || !this.onAnnotationValueEdit) return;
      this.onAnnotationValueEdit(detail);
    };

    const el = this.viewer.renderer.domElement;
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    const wrap = el.parentElement;
    wrap?.addEventListener(SVG3DX_ANNOTATION_PICK, this.onAnnotationPick);
    wrap?.addEventListener(SVG3DX_ANNOTATION_DRAG, this.onAnnotationDrag);
    wrap?.addEventListener(SVG3DX_ANNOTATION_VALUE, this.onAnnotationValue);
  }

  /** Keep the svg used to map picks onto document nodes (uses, loops, groups). */
  setDocument(content: string): void {
    if (content === this.document) return;
    this.document = content;
    interactBuildDocument = content;
    this.chainCache.clear();
  }

  async loadSvg(
    svgText: string,
    options: {
      fitCamera?: boolean;
      documentBaseUrl?: string;
      documentAssetUrls?: Record<string, string>;
      /** Drop on-demand defs extras (file switch / remount). Default false. */
      resetExtraDefs?: boolean;
    } = {}
  ): Promise<EvaluationResult> {
    this.transform.detach();
    this.clearSectionProxies();
    this.clearTrajectoryProxies();
    this.restoreGhosts();
    this.setDocument(svgText);
    this.viewer.setHelperFrame(null);
    if (options.resetExtraDefs) {
      await this.viewer.setExtraDefs([], { reload: false });
    } else {
      // Keep 定义集 soft-view extras across transform / attr rebinds — wiping
      // them here made the solid vanish until the tree was clicked again.
      await this.syncExtraDefsForView({ reload: false });
    }
    const result = await this.viewer.loadSvg(svgText, options);
    // Highlight / drill rebind via onResult → afterViewerResult.
    await this.ensureExtraDefForCurrentView();
    return result;
  }

  async applySvg(
    svgText: string,
    options: {
      fitCamera?: boolean;
      documentBaseUrl?: string;
      documentAssetUrls?: Record<string, string>;
    } = {}
  ): Promise<EvaluationResult> {
    this.transform.detach();
    this.clearSectionProxies();
    this.clearTrajectoryProxies();
    this.restoreGhosts();
    this.setDocument(svgText);
    this.viewer.setHelperFrame(null);
    await this.syncExtraDefsForView({ reload: false });
    const result = await this.viewer.applySvg(svgText, options);
    // Highlight / drill rebind via onResult → afterViewerResult.
    await this.ensureExtraDefForCurrentView();
    return result;
  }

  async setParams(params: ParamMap): Promise<EvaluationResult | null> {
    this.transform.detach();
    this.clearSectionProxies();
    this.clearTrajectoryProxies();
    this.restoreGhosts();
    this.viewer.setHelperFrame(null);
    await this.syncExtraDefsForView({ reload: false });
    const result = await this.viewer.setParams(params);
    // Highlight / drill rebind via onResult → afterViewerResult.
    await this.ensureExtraDefForCurrentView();
    return result;
  }

  getParams(): ParamMap {
    return this.viewer.getParams();
  }

  /** Host metadata expression resolve (document-root param scope). */
  resolveAttr(
    raw: string
  ): { ok: true; value: unknown } | { ok: false; warning: string } | null {
    return this.viewer.resolveAttr(raw);
  }

  async setModel(
    model: string | undefined,
    options: { fitCamera?: boolean } = {}
  ): Promise<EvaluationResult | null> {
    this.clearSectionProxies();
    this.clearTrajectoryProxies();
    this.restoreGhosts();
    this.scopePath = null;
    this.entryPath = null;
    this.selection = null;
    this.highlightPath = null;
    this.echoSelection = null;
    this.locationChain = [];
    this.viewer.setHelperFrame(null);
    const result = await this.viewer.setModel(model, options);
    // Drop extras tied to the previous model/selection; callers that need a
    // defs-world restore via applyHighlightSelection → ensureExtraDefForPath.
    await this.syncExtraDefsForView({ reload: true });
    this.reapplyDrill();
    this.reapplyHighlight();
    return result;
  }

  getResult(): EvaluationResult | null {
    return this.viewer.getResult();
  }

  setBackground(color: number | string): void {
    this.viewer.setBackground(color);
    // Outline + curve colors track background luminance — refresh active pick.
    this.reapplyHighlight();
  }

  /**
   * Highlight from the node tree (or pick echo).
   * Still on the model-entry branch (path ancestors, defs root / siblings under
   * that root): keep `locationChain` prefix, only move the tip.
   * True branch switch (other defs group / 定义集): defs-only chain.
   * Selecting `model:other` (or a use under it) switches the active model first
   * so locate/frame can find objects that are not in the current evaluation.
   */
  setHighlight(path: string | null | undefined): void {
    const next = path || null;
    if (next && next === this.echoSelection) {
      this.echoSelection = null;
      // Viewport pick already applied visibility via selectLevel; still ensure
      // off-model 定义集 are evaluated (echo must not skip that).
      void this.ensureExtraDefForPath(next);
      return;
    }

    const wantModel = next ? modelIdFromTreePath(next) : null;
    const active =
      this.viewer.getModel() ??
      this.getResult()?.active_model ??
      null;
    if (wantModel && wantModel !== active) {
      void this.setModel(wantModel, { fitCamera: true }).then(() => {
        // setModel clears selection/chain/highlight — restore intended tip.
        this.applyHighlightSelection(next);
      });
      return;
    }

    this.applyHighlightSelection(next);
  }

  /** Core highlight/location update after the active model is correct. */
  private applyHighlightSelection(next: string | null): void {
    this.echoSelection = null;
    this.highlightPath = next;
    this.selection = next;
    if (!next) {
      if (!this.scopePath) this.locationChain = [];
      this.applyVisibility();
      this.applyHighlight();
      this.syncTransformTarget();
      this.emitDrill();
      return;
    }
    if (this.staysOnEntryBranch(next)) {
      // `setModel` clears the chain — seed the active model/use so soft-select
      // keeps the live clone instead of flipping to defs-only view.
      const prior =
        this.locationChain.length > 0
          ? this.locationChain
          : this.activeModelEntryPrior(next);
      this.locationChain = mergeLocationChain(next, prior, prior);
    } else {
      this.scopePath = null;
      this.entryPath = null;
      this.locationChain = mergeLocationChain(next, [], []);
    }
    this.ensureLevelForSelection(next);
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.frameHighlightIfEnabled();
    void this.ensureExtraDefForPath(next);
  }

  /** Toggle auto-frame when the highlight changes (tree pick, gizmo commit). */
  setFrameOnHighlight(on: boolean): void {
    this.frameOnHighlight = on;
    if (on) this.frameHighlightIfEnabled(true);
  }

  /** Defs group ids needed for the current drill/selection (replaces prior set). */
  private extrasNeededForView(): string[] {
    const ids = new Set<string>();
    const consider = (path: string | null | undefined) => {
      if (!path?.startsWith("defs:")) return;
      const id = path.slice("defs:".length).split(".")[0];
      if (id) ids.add(id);
    };
    consider(this.highlightPath);
    consider(this.selection);
    consider(this.scopePath);
    for (const step of this.locationChain) consider(step.path);
    const viewing = this.viewingDef();
    if (viewing) ids.add(viewing);
    return [...ids];
  }

  /** Sync viewer extras to exactly what the current view needs. */
  private async syncExtraDefsForView(options: {
    reload?: boolean;
  } = {}): Promise<void> {
    const needed = this.extrasNeededForView();
    const current = this.viewer.getExtraDefs();
    const same =
      needed.length === current.length &&
      needed.every((id) => current.includes(id));
    if (same) return;
    await this.viewer.setExtraDefs(needed, {
      reload: options.reload === true,
      fitCamera: false,
    });
  }

  /** After a rebind, bring back a missing defs-world for the open selection. */
  private async ensureExtraDefForCurrentView(): Promise<void> {
    const path =
      this.highlightPath ??
      this.locationChain.find((s) => s.path.startsWith("defs:"))?.path ??
      null;
    if (!path) return;
    await this.ensureExtraDefForPath(path);
  }

  /**
   * If the tree selected a defs group that is not in the active model (no
   * defs-world object yet), ask the viewer to evaluate that group and rebind.
   */
  private async ensureExtraDefForPath(path: string): Promise<void> {
    if (!path.startsWith("defs:")) return;
    const id = path.slice("defs:".length).split(".")[0];
    if (!id) return;
    const hasWorld = this.viewer.viewer.root.children.some(
      (child) => child.userData?.defsWorld === id
    );
    if (hasWorld) return;
    const current = this.viewer.getExtraDefs();
    const gen = ++this.extraDefGen;
    const next = current.includes(id) ? [...current] : [...current, id];
    // Same id list can still be missing from the scene after a wiped reload —
    // force a re-eval when the defs-world clone is absent.
    await this.viewer.setExtraDefs(next, {
      reload: true,
      fitCamera: false,
      force: current.includes(id),
    });
    if (gen !== this.extraDefGen || this.highlightPath !== path) return;
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.frameHighlightIfEnabled();
  }

  /**
   * Tree pick stays on the current entry when `next` is on the breadcrumb, an
   * ancestor/descendant of the formal scope, or still under the same defs root
   * reached via the model use (incl. other children of `main`).
   */
  private staysOnEntryBranch(path: string): boolean {
    if (this.pathInScope(path)) return true;
    if (!path.startsWith("defs:")) return false;
    const head = this.locationChain[0]?.path;
    if (head?.startsWith("model:")) return this.onModelEntryDefsBranch(path);
    // Empty chain after setModel — still soft-select when the active model uses it.
    if (!head) return this.activeModelEntryPrior(path).length > 0;
    return false;
  }

  /** `model:id` + `model:id.N` for the active model use that targets `defs:…`. */
  private activeModelEntryPrior(defsPath: string): DocStep[] {
    if (!defsPath.startsWith("defs:")) return [];
    const result = this.getResult();
    const modelId = result?.active_model ?? result?.models[0]?.id;
    if (!modelId) return [];
    const model = result?.models.find((m) => m.id === modelId);
    if (!model?.uses.length) return [];
    const want = defsPath.slice("defs:".length).split(".")[0];
    if (!want) return [];
    const useIdx = model.uses.findIndex((u) => u.group_id === want);
    if (useIdx < 0) return [];
    return [
      { path: `model:${modelId}` },
      { path: `model:${modelId}.${useIdx}` },
    ];
  }

  /** Same href-target definition subtree as the active model-entry chain. */
  private onModelEntryDefsBranch(path: string): boolean {
    if (!path.startsWith("defs:")) return false;
    const defsRoot = this.locationChain.find((s) => s.path.startsWith("defs:"));
    if (defsRoot) {
      const root = defsRoot.path;
      return (
        path === root ||
        path.startsWith(`${root}.`) ||
        root.startsWith(`${path}.`)
      );
    }
    if (!this.document) return false;
    const useStep = [...this.locationChain]
      .reverse()
      .find((s) => s.path.startsWith("model:") && s.path.includes("."));
    if (useStep) {
      const gid = modelUseGroupId(this.document, useStep.path);
      if (!gid) return false;
      const root = `defs:${gid}`;
      return (
        path === root ||
        path.startsWith(`${root}.`) ||
        root.startsWith(`${path}.`)
      );
    }
    // Breadcrumb may be bare `model:id` (no use index yet) — match against the
    // active evaluation model's uses so 定义集 picks stay on the live clone.
    return this.activeModelEntryPrior(path).length > 0;
  }

  /**
   * Leave isolation.
   * No argument selects the node the drill started from.
   * `{ select: null }` clears the highlight. `{ select: path }` selects `path`.
   */
  exitDrill(options?: { select?: string | null }): void {
    const explicit = options !== undefined && "select" in options;
    const select = explicit ? options.select : this.entryPath;
    this.scopePath = null;
    this.entryPath = null;
    if (select) {
      this.highlightPath = select;
      this.selection = select;
      this.locationChain = this.chainToPath(select);
      this.echoSelection = select;
    } else {
      this.highlightPath = null;
      this.selection = null;
      this.locationChain = [];
      this.echoSelection = null;
    }
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.onPick?.(select ?? null);
  }

  /** Breadcrumb: enter `path` without selecting a child. The top crumb leaves isolation. */
  focusDrill(path: string): void {
    if (!path) return;
    const crumbs = this.visibleCrumbs();
    const idx = crumbs.findIndex((c) => c.path === path);
    if (idx < 0 || crumbs[idx]?.pending) return;
    if (this.scopePath === path && !this.selection) return;
    if (idx === 0) {
      this.exitDrill({ select: path });
      return;
    }
    this.enterLevel(path, this.locationChain);
  }

  /**
   * Empty click: clear entity pick.
   * Formal drill (`enterLevel`) leaves `selection == null` and keeps `scopePath`.
   * Soft pick can set `scopePath === selection` (e.g. model use, so refs stay
   * solid) — clearing that pick must drop the soft level too, or empty click
   * becomes `model/引用/?`.
   */
  private clearCurrentSelection(): void {
    const sel = this.selection ?? this.highlightPath;
    const action = emptyClickAction(sel);
    if (action.type === "noop") {
      this.applyHighlight();
      this.syncTransformTarget();
      this.emitDrill();
      this.onPick?.(null);
      return;
    }
    const softLevel = !!sel && sel === this.scopePath;
    this.selection = null;
    this.highlightPath = null;
    this.echoSelection = null;
    if (softLevel) {
      // Drop the soft tip only — keep a formal parent (e.g. use under model).
      const idx = this.locationChain.findIndex((s) => s.path === sel);
      const parentStep = idx > 0 ? this.locationChain[idx - 1]!.path : null;
      if (parentStep && !(parentStep.startsWith("model:") && !parentStep.includes("."))) {
        this.scopePath = parentStep;
        this.locationChain = this.locationChain.slice(0, idx);
      } else {
        // Top soft pick (model use under bare model) → back to model/?
        this.scopePath = null;
        this.entryPath = null;
        this.locationChain = [];
      }
    } else if (!this.scopePath) {
      this.locationChain = [];
    }
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.onPick?.(null);
  }

  /** After a pick, ensure `scopePath` is the level empty-click should keep. */
  private ensureLevelForSelection(path: string): void {
    // if / if-not: soft-enter the container so its children stay solid (true)
    // or ghost-revealable (false), instead of hiding as grandchildren of parent.
    if (this.document && isConditionPath(this.document, path)) {
      this.scopePath = path;
    } else if (this.document && this.conditionAncestor(path)) {
      // Child under if/if-not: stay on the condition level (or a drilled child
      // scope) so a false branch stays ghost-visible while its child is selected.
      const cond = this.conditionAncestor(path)!;
      if (!this.scopePath || !path.startsWith(`${this.scopePath}.`)) {
        this.scopePath = cond;
      } else {
        this.scopePath = levelAfterSelect(path, this.scopePath);
      }
    } else {
      this.scopePath = levelAfterSelect(path, this.scopePath);
    }
    if (!this.entryPath) this.entryPath = path;
  }

  /** Nearest `if` / `if-not` ancestor path (or the path itself), if any. */
  private conditionAncestor(path: string): string | null {
    if (!this.document) return null;
    let p: string | null = path;
    while (p) {
      if (isConditionPath(this.document, p)) return p;
      p = parentTreePath(p);
    }
    return null;
  }

  /**
   * Go up one level (right double-click):
   * - child selected under a formal drill → stay at the entered level, clear pick
   * - otherwise focus the parent crumb (top crumb leaves isolation)
   */
  exitOneLevel(): void {
    if (this.transform.dragging) return;
    const crumbs = this.visibleCrumbs().filter((c) => !c.pending && c.path);
    if (
      this.scopePath &&
      this.selection &&
      this.selection !== this.scopePath
    ) {
      this.enterLevel(this.scopePath, this.locationChain);
      return;
    }
    const current =
      this.scopePath ?? this.selection ?? this.highlightPath ?? null;
    if (!current) return;
    const idx = crumbs.findIndex((c) => c.path === current);
    if (idx > 0) {
      this.focusDrill(crumbs[idx - 1]!.path);
      return;
    }
    if (this.scopePath) {
      // Top crumb while drilled, or current missing from crumbs — leave isolation.
      this.exitDrill({ select: crumbs[0]?.path ?? this.entryPath ?? null });
      return;
    }
    // Top of breadcrumb, not entered — clear pick.
    this.highlightPath = null;
    this.selection = null;
    this.echoSelection = null;
    this.locationChain = [];
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.onPick?.(null);
  }

  getHighlight(): string | null {
    return this.highlightPath;
  }

  /** Whether TransformControls is currently attached to a selection. */
  hasTransformGizmo(): boolean {
    return Boolean(this.transform.object);
  }

  getTransformMode(): TransformMode {
    return this.transformMode;
  }

  setTransformMode(mode: TransformMode): void {
    // Positioning-point markers are billboards — only translation is meaningful.
    if (this.isPointSelection() && mode !== "translate") {
      mode = "translate";
    }
    const changed = mode !== this.transformMode;
    this.transformMode = mode;
    this.transform.setMode(mode);
    if (changed) this.onTransformModeChange?.(mode);
  }

  /** True when the current highlight is an `<s3dx:point>`. */
  isPointSelection(): boolean {
    const path = this.highlightPath;
    if (!path || !this.document) return false;
    return nodeKindAtPath(this.document, path)?.kind === "point";
  }

  dispose(): void {
    this.cancelTransformPreview();
    const el = this.viewer.renderer.domElement;
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
    const wrap = el.parentElement;
    wrap?.removeEventListener(SVG3DX_ANNOTATION_PICK, this.onAnnotationPick);
    wrap?.removeEventListener(SVG3DX_ANNOTATION_DRAG, this.onAnnotationDrag);
    wrap?.removeEventListener(SVG3DX_ANNOTATION_VALUE, this.onAnnotationValue);
    this.clearSectionProxies();
    this.clearTrajectoryProxies();
    this.transform.detach();
    this.transform.dispose();
    this.overlayScene.remove(this.transformHelper);
    this.viewer.removeOverlayScene(this.overlayScene);
    this.restoreGhosts();
    this.highlight.clear();
    this.viewer.setSelectedObjects([]);
    this.viewer.controls.enabled = true;
    this.viewer.dispose();
  }

  private clearSectionProxies(): void {
    for (const proxy of this.sectionProxies.values()) {
      if (this.transform.object === proxy.root) this.transform.detach();
      this.restoreGhostsUnder(proxy.root);
      proxy.setDrillDim(false);
      proxy.dispose();
    }
    this.sectionProxies.clear();
  }

  private clearTrajectoryProxies(): void {
    for (const proxy of this.trajectoryProxies.values()) {
      if (this.transform.object === proxy.root) this.transform.detach();
      this.restoreGhostsUnder(proxy.root);
      proxy.dispose();
    }
    this.trajectoryProxies.clear();
  }

  private resolveSectionParent(parentPath: string): THREE.Object3D | null {
    let parent = this.objectFor(parentPath);
    if (!parent) {
      parent = findTransformTarget(this.viewer.viewer.root, parentPath);
    }
    return parent;
  }

  /**
   * Resolve one `s3dx:transform` component for section overlays
   * (`0`, `var(--H)`, `calc(...)`). Uses the live eval session when present.
   */
  private evalSectionTransformToken = (tok: string): number | null => {
    const t = tok.trim();
    if (!t) return null;
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) {
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    }
    try {
      const r = this.resolveAttr(t);
      if (!r?.ok) return null;
      const n = typeof r.value === "number" ? r.value : Number(r.value);
      return Number.isFinite(n) ? n : null;
    } catch {
      // Nested calc/math that the session rejects — callers may JS-fallback.
      return null;
    }
  };

  /**
   * @param refresh when true (default), rebuild pose/profiles from the document.
   *   Pass false after highlight — rebuilding would dispose the highlighted lines.
   */
  private ensureSectionProxy(path: string, refresh = true): THREE.Object3D | null {
    if (!this.document || !isSectionPath(this.document, path)) return null;
    const parentPath = parentTreePath(path);
    if (!parentPath) return null;
    const parent = this.resolveSectionParent(parentPath);
    if (!parent) return null;
    let proxy = this.sectionProxies.get(path);
    if (proxy && proxy.root.parent === parent) {
      if (refresh) {
        // Mid-drag: TransformControls owns pose — syncFromDocument would snap
        // back to XML and make the gizmo / axes fly away for a frame.
        if (this.transform.dragging && this.transform.object === proxy.root) {
          return proxy.root;
        }
        // Profiles are rebuilt — drop ghost backups first or restore hits disposed lines.
        this.restoreGhostsUnder(proxy.root);
        proxy.syncFromDocument(
          this.document,
          parent,
          this.evalSectionTransformToken
        );
      }
    } else {
      if (proxy) {
        this.restoreGhostsUnder(proxy.root);
        proxy.setDrillDim(false);
        proxy.dispose();
      }
      proxy = createSectionProxy(
        this.document,
        path,
        parent,
        this.evalSectionTransformToken
      );
      this.sectionProxies.set(path, proxy);
    }
    return proxy.root;
  }

  /** Create / refresh / prune section planes for the current drill or selection. */
  private syncSectionProxies(): void {
    if (!this.document) {
      this.clearSectionProxies();
      return;
    }
    const want = new Set(
      sectionPathsForOverlay(
        this.document,
        this.scopePath,
        this.highlightPath ?? this.selection,
        this.isolationScope()
      )
    );
    for (const [path, proxy] of [...this.sectionProxies]) {
      if (!want.has(path)) {
        if (this.transform.object === proxy.root) this.transform.detach();
        this.restoreGhostsUnder(proxy.root);
        proxy.setDrillDim(false);
        proxy.dispose();
        this.sectionProxies.delete(path);
      }
    }
    for (const path of want) this.ensureSectionProxy(path, true);
  }

  private ensureTrajectoryProxy(
    path: string,
    refresh = true
  ): THREE.Object3D | null {
    if (!this.document || !isPathElementPath(this.document, path)) return null;
    const parentPath = parentTreePath(path);
    if (!parentPath) return null;
    const parent = this.resolveSectionParent(parentPath);
    if (!parent) return null;
    let proxy = this.trajectoryProxies.get(path);
    if (proxy && proxy.root.parent === parent) {
      if (refresh) {
        this.restoreGhostsUnder(proxy.root);
        proxy.syncFromDocument(
          this.document,
          parent,
          this.evalSectionTransformToken
        );
      }
    } else {
      if (proxy) {
        this.restoreGhostsUnder(proxy.root);
        proxy.dispose();
      }
      proxy = createTrajectoryProxy(
        this.document,
        path,
        parent,
        this.evalSectionTransformToken
      );
      this.trajectoryProxies.set(path, proxy);
    }
    return proxy.root;
  }

  /** Create / refresh / prune sweep/pipe path wires for the current drill. */
  private syncTrajectoryProxies(): void {
    if (!this.document) {
      this.clearTrajectoryProxies();
      return;
    }
    const want = new Set(
      trajectoryPathsForOverlay(
        this.document,
        this.scopePath,
        this.highlightPath ?? this.selection,
        this.isolationScope()
      )
    );
    for (const [path, proxy] of [...this.trajectoryProxies]) {
      if (!want.has(path)) {
        if (this.transform.object === proxy.root) this.transform.detach();
        this.restoreGhostsUnder(proxy.root);
        proxy.dispose();
        this.trajectoryProxies.delete(path);
      }
    }
    for (const path of want) this.ensureTrajectoryProxy(path, true);
  }

  /**
   * Attach TransformControls to the node's local-frame origin.
   * Pose feedback must match `s3dx:transform`, not the mesh bbox center.
   */
  private attachTransformTarget(target: THREE.Object3D): void {
    this.transform.attach(target);
  }

  /** Local matrix of the edited node under its document parent. */
  private matrixForTransformCommit(obj: THREE.Object3D): THREE.Matrix4 {
    obj.updateMatrix();
    return obj.matrix.clone();
  }

  private syncTransformTarget(): void {
    const path = this.highlightPath;
    // Do not syncSectionProxies here — that rebuilds profile Lines and clears
    // SelectionHighlight colors. applyVisibility already refreshed overlays.
    const finish = (): void => {
      // Keep plane/axes on the parent even when only the gizmo target changes.
      this.syncHelperFrame();
      this.viewer.invalidate();
    };
    if (!isTransformablePath(path)) {
      this.transform.detach();
      this.transform.enabled = false;
      finish();
      return;
    }

    // Construct section has no evaluated mesh — attach gizmo to its pose proxy.
    // Standalone assembly section is a planar face mesh (same as box / extrude).
    if (path && isConstructSection(this.document, path)) {
      const proxy =
        this.sectionProxies.get(path)?.root ??
        this.ensureSectionProxy(path, false);
      if (!proxy) {
        this.transform.detach();
        this.transform.enabled = false;
        finish();
        return;
      }
      // Local space so gizmo axes match inspector xdir/ydir/zdir (section frame).
      this.transform.setSpace("local");
      this.transform.enabled = true;
      this.transform.attach(proxy);
      finish();
      return;
    }

    // Sweep/pipe path is folded into the solid — attach gizmo to trajectory wire.
    if (isPathElementPath(this.document, path)) {
      const proxy =
        this.trajectoryProxies.get(path!)?.root ??
        this.ensureTrajectoryProxy(path!, false);
      if (!proxy) {
        this.transform.detach();
        this.transform.enabled = false;
        finish();
        return;
      }
      this.transform.setSpace("local");
      this.transform.enabled = true;
      this.transform.attach(proxy);
      finish();
      return;
    }

    // Construct-section 2D children are attr-driven overlays — no Object3D gizmo.
    // Standalone section itself falls through to its evaluated face mesh.
    {
      const sectionPath = sectionAncestorPath(this.document, path);
      if (
        sectionPath &&
        path !== sectionPath &&
        isConstructSection(this.document, sectionPath)
      ) {
        this.transform.detach();
        this.transform.enabled = false;
        finish();
        return;
      }
    }

    let target: THREE.Object3D | null = null;
    // Defs-only view: edit the defs-world copy (group-local matrix, no use bake).
    const defId = this.viewingDef();
    if (
      path &&
      isBareDefsGroupPath(path) &&
      defId &&
      path === `defs:${defId}`
    ) {
      target =
        this.viewer.viewer.root.children.find(
          (child) => child.userData?.defsWorld === defId
        ) ?? null;
    }
    if (!target) {
      target = this.objectFor(path!);
    }
    if (
      !target &&
      !this.locationChain.some((step) => step.path === path)
    ) {
      target = findTransformTarget(this.viewer.viewer.root, path!);
      // Never attach the gizmo to a hidden defs-world clone while the model
      // use is what the user sees.
      if (target && !isShown(target)) target = null;
    }
    if (!target) {
      this.transform.detach();
      this.transform.enabled = false;
      finish();
      return;
    }
    // Local space: RGB handles follow the node's own axes after rotate/scale.
    this.transform.setSpace("local");
    this.transform.enabled = true;
    // Points: translate only — scale would compound with the billboard size.
    if (path && nodeKindAtPath(this.document, path)?.kind === "point") {
      this.setTransformMode("translate");
    }
    this.attachTransformTarget(target);
    finish();
  }

  /** Serialize the current gizmo target as `s3dx:transform` (or null if none). */
  private readTransformPayload(): TransformCommitPayload | null {
    const path = this.highlightPath;
    const obj = this.transform.object;
    if (!path || !obj) return null;
    const form = detectTransformForm(
      this.document
        ? (readAttrsAtPath(this.document, path)?.["s3dx:transform"] ?? "")
        : ""
    );
    const section = this.sectionProxies.get(path);
    if (section && obj === section.root) {
      return { path, transform: section.commitTransformAttr(form) };
    }
    const trajectory = this.trajectoryProxies.get(path);
    if (trajectory && obj === trajectory.root) {
      return { path, transform: trajectory.commitTransformAttr(form) };
    }
    let matrix = this.matrixForTransformCommit(obj);
    // Soft-selecting `defs:id` while the model use is still showing attaches
    // the gizmo to the use clone (`matrix ≈ use × group`). Strip the use
    // placement before writing the named group's `s3dx:transform`, or the
    // next bind applies use again and the solid flies away / vanishes.
    const pick = getPickData(obj);
    if (
      isBareDefsGroupPath(path) &&
      pick?.treePath?.startsWith("model:") &&
      pick.treePath.includes(".")
    ) {
      const useMat = this.useTransformMatrix(pick.treePath);
      if (useMat) {
        matrix = groupMatrixFromUseClone(matrix, useMat);
      }
    }
    // Positioning point: scene matrix is already `xf · T(at)`. Persist pose as
    // `at` only and clear `s3dx:transform`, or the next eval stacks them again.
    if (nodeKindAtPath(this.document, path)?.kind === "point") {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      matrix.decompose(pos, quat, scl);
      const fmt = (n: number) => {
        const t = Math.round(n * 1e6) / 1e6;
        return Object.is(t, -0) ? "0" : String(t);
      };
      return {
        path,
        transform: "",
        attrs: { at: `${fmt(pos.x)} ${fmt(pos.y)} ${fmt(pos.z)}` },
      };
    }
    return {
      path,
      transform: matrix12ToTransformAttr(matrix4ToMat4x3(matrix), form),
    };
  }

  private scheduleTransformPreview(): void {
    if (this.transformPreviewRaf) return;
    this.transformPreviewRaf = requestAnimationFrame(() => {
      this.transformPreviewRaf = 0;
      // Construct section drag: rebuild parent solid in place (no document write).
      this.refreshConstructSolidLive();
      if (!this.onTransformPreview) return;
      const payload = this.readTransformPayload();
      if (payload) this.onTransformPreview(payload);
    });
  }

  /**
   * While dragging a construct `<s3dx:section>`, swap the parent solid's
   * geometry to match the live proxy pose (extrude/revolve/loft/sweep).
   */
  private refreshConstructSolidLive(): void {
    const path = this.highlightPath;
    if (!path || !this.document) return;
    if (!isConstructSection(this.document, path)) return;
    const proxy = this.sectionProxies.get(path);
    if (!proxy || this.transform.object !== proxy.root) return;

    const parentPath = parentTreePath(path);
    if (!parentPath) return;
    // Loft `params.sections` is section-only order (skips path siblings).
    const sectionOrdinal = listSectionChildPaths(this.document, parentPath).indexOf(
      path
    );
    if (sectionOrdinal < 0) return;

    proxy.root.updateMatrix();
    const transformM = matrix4ToMat4x3(proxy.root.matrix);
    const solid = this.findConstructLiveRoot(parentPath);
    if (!solid) return;
    const library = materialLibraryFromResult(
      this.viewer.getResult()?.materials
    );
    if (
      refreshConstructSectionTransform(
        solid,
        sectionOrdinal,
        transformM,
        library
      )
    ) {
      this.viewer.invalidate();
    }
  }

  /** Shallowest scene object for `parentPath` tagged with construct live data. */
  private findConstructLiveRoot(parentPath: string): THREE.Object3D | null {
    const root = this.viewer.viewer.root;
    let best: THREE.Object3D | null = null;
    let bestDepth = Infinity;
    root.traverse((obj) => {
      if (!obj.userData?.[SVG3DX_CONSTRUCT_LIVE]) return;
      const chain = this.chainFor(obj);
      if (!this.inCurrentView(chain)) return;
      const last = chain[chain.length - 1]?.path;
      if (last !== parentPath) return;
      let depth = 0;
      for (let p = obj.parent; p; p = p.parent) depth += 1;
      if (depth < bestDepth) {
        bestDepth = depth;
        best = obj;
      }
    });
    return best;
  }

  private cancelTransformPreview(): void {
    if (!this.transformPreviewRaf) return;
    cancelAnimationFrame(this.transformPreviewRaf);
    this.transformPreviewRaf = 0;
  }

  private commitTransform(): void {
    if (!this.onTransformCommit) return;
    const payload = this.readTransformPayload();
    if (payload) this.onTransformCommit(payload);
  }

  /** Evaluated `<s3dx:use>` transform for `model:id.N`, or identity if unset. */
  private useTransformMatrix(usePath: string): THREE.Matrix4 | null {
    const matched = /^model:([^.]+)\.(\d+)$/.exec(usePath);
    if (!matched) return null;
    const model = this.getResult()?.models.find((m) => m.id === matched[1]);
    const use = model?.uses[Number(matched[2])];
    if (!use) return null;
    const nums = use.transform?.m;
    if (!nums || nums.length !== 12) return new THREE.Matrix4();
    return mat4From12(nums);
  }

  private handlePick(event: PointerEvent): void {
    if (this.viewer.annotationHitPath(event.clientX, event.clientY)) return;
    const hit = this.pickHit(event);
    if (!hit) {
      // Empty click: deselect only — never unwind the drill stack (Esc / right-dbl).
      this.clearCurrentSelection();
      // Avoid empty-click + quick object-click being treated as a double-drill.
      this.lastClickAt = 0;
      return;
    }
    const chain = this.chainFromHit(hit);
    if (!chain.length) {
      this.clearCurrentSelection();
      this.lastClickAt = 0;
      return;
    }
    // Always one document step under the current level (section = solid).
    const node = this.stepUnder(chain);
    if (!node) {
      const path = pickPathFromObject(hit);
      if (!path) return;
      this.selectLevel(path, [{ path }]);
      return;
    }
    if (node.path === this.scopePath) {
      this.clearCurrentSelection();
      this.lastClickAt = 0;
      return;
    }
    this.selectLevel(node.path, chain);
  }

  /**
   * Enter one level. Click1 of a double already ran `handlePick`:
   * - Soft pick may set `scopePath === selection` (model use). Formalize that
   *   level (tip `?`) — do not `stepUnder` again or we skip into `main`.
   * - Otherwise enter the selected direct child, or one step under the hit.
   * - Leaf kinds (`gltf`, basic solids/curves) are not enterable.
   * - `<s3dx:section>` opens the profile editor (tree leaf) — no drill-in.
   */
  private handleDrill(event: PointerEvent): void {
    if (this.viewer.annotationHitPath(event.clientX, event.clientY)) return;
    // Already inside a section: double-click opens the editor, never children.
    if (this.scopePath && isSectionPath(this.document, this.scopePath)) {
      this.onEditSection?.(this.scopePath);
      return;
    }
    if (this.selection && this.selection === this.scopePath) {
      if (this.openSectionEditor(this.selection)) return;
      if (isDrillLeafPath(this.document, this.selection)) return;
      if (!this.entryPath) this.entryPath = this.selection;
      this.enterLevel(this.selection, this.locationChain);
      return;
    }
    if (
      this.selection &&
      this.scopePath &&
      (parentTreePath(this.selection) === this.scopePath ||
        this.isUseContentSelection(this.selection, this.scopePath))
    ) {
      if (this.openSectionEditor(this.selection)) return;
      if (isDrillLeafPath(this.document, this.selection)) return;
      if (!this.entryPath) this.entryPath = this.selection;
      this.enterLevel(
        this.selection,
        mergeLocationChain(
          this.selection,
          this.locationChain,
          this.locationChain
        )
      );
      return;
    }

    const hit = this.pickHit(event);
    if (!hit) return;
    const chain = this.chainFromHit(hit);
    if (!chain.length) return;
    const node = this.stepUnder(chain);
    if (!node || node.path === this.scopePath) return;
    if (this.openSectionEditor(node.path)) return;
    if (isDrillLeafPath(this.document, node.path)) return;
    if (!this.entryPath) this.entryPath = node.path;
    this.enterLevel(node.path, chain);
  }

  /** Section = profile editor, not a drill level. Returns true when handled. */
  private openSectionEditor(path: string): boolean {
    if (!isSectionPath(this.document, path)) return false;
    this.onEditSection?.(path);
    return true;
  }

  /** `defs:group` tip while scope is the model use that references it. */
  private isUseContentSelection(
    selection: string,
    scopePath: string | null
  ): boolean {
    if (!scopePath?.startsWith("model:") || !scopePath.includes(".")) {
      return false;
    }
    if (!selection.startsWith("defs:")) return false;
    const rest = selection.slice("defs:".length);
    return !rest.includes(".");
  }

  private chainFromHit(hit: THREE.Object3D): DocStep[] {
    if (hit.userData?.sectionProxy) {
      let path = pickPathFromObject(hit);
      if (!path) return [];
      // Profile wires are not main-tree leaves — select the owning section.
      if (hit.userData?.sectionProfile && this.document) {
        path =
          sectionAncestorPath(this.document, path) ??
          parentTreePath(path) ??
          path;
      }
      return mergeLocationChain(path, this.locationChain, []);
    }
    if (hit.userData?.trajectoryProxy) {
      const path = pickPathFromObject(hit);
      if (!path) return [];
      return mergeLocationChain(path, this.locationChain, []);
    }
    return this.chainFor(hit);
  }

  private pickHit(event: PointerEvent): THREE.Object3D | null {
    const el = this.viewer.renderer.domElement;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.viewer.camera);
    // Do not raycast TransformControls here: its drag plane fills the view and
    // would swallow empty-space clicks. Handle hits are gated by gizmoGesture.
    const hits = this.raycaster.intersectObjects(
      this.viewer.viewer.root.children,
      true
    );
    let profile: THREE.Object3D | null = null;
    let sectionPlane: THREE.Object3D | null = null;
    let fallback: { obj: THREE.Object3D; dist: number } | null = null;
    let billboard: { obj: THREE.Object3D; dist: number } | null = null;
    for (const hit of hits) {
      if (!isShown(hit.object) || isGhost(hit.object)) continue;
      // Prefer 2D profile / trajectory wires over the large section fill plane.
      if (
        hit.object.userData?.sectionProfile ||
        hit.object.userData?.trajectoryProxy
      ) {
        profile = hit.object;
        break;
      }
      if (hit.object.userData?.sectionProxy) {
        if (!sectionPlane) sectionPlane = hit.object;
        continue;
      }
      // Screen-sized point markers often sit on solid endpoints. Keep them
      // pickable when clearly in front; otherwise prefer the solid/curve so
      // gizmo positioning of normal nodes is not stolen by the marker.
      if (isPointBillboard(hit.object)) {
        if (!billboard) billboard = { obj: hit.object, dist: hit.distance };
        continue;
      }
      if (!fallback) fallback = { obj: hit.object, dist: hit.distance };
    }
    if (profile || sectionPlane) return profile ?? sectionPlane;
    if (billboard && fallback) {
      const POINT_AHEAD = 1;
      if (billboard.dist + POINT_AHEAD < fallback.dist) return billboard.obj;
      return fallback.obj;
    }
    return fallback?.obj ?? billboard?.obj ?? null;
  }

  private showAll(): void {
    this.viewer.viewer.root.traverse((obj) => {
      obj.visible = true;
    });
  }

  /** Node a click selects: one document step below the entered level. */
  private stepUnder(chain: DocStep[]): DocStep | null {
    if (!chain.length) return null;
    if (!this.scopePath) return chain[0]!;
    const idx = chain.findIndex((step) => step.path === this.scopePath);
    if (idx < 0) return null;
    return chain[idx + 1] ?? chain[idx]!;
  }

  private selectLevel(path: string, chain: DocStep[]): void {
    this.locationChain = mergeLocationChain(path, this.locationChain, chain);
    this.selection = path;
    this.highlightPath = path;
    this.echoSelection = path;
    this.ensureLevelForSelection(path);
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.frameHighlightIfEnabled();
    void this.ensureExtraDefForPath(path);
    this.onPick?.(path);
  }

  /** Isolate `path` and leave the selection empty, so the breadcrumb ends with “?”. */
  private enterLevel(path: string, chain: DocStep[]): void {
    this.scopePath = path;
    this.locationChain = mergeLocationChain(path, this.locationChain, chain);
    this.selection = null;
    this.highlightPath = null;
    this.echoSelection = null;
    this.applyVisibility();
    this.applyHighlight();
    this.syncTransformTarget();
    this.emitDrill();
    this.onPick?.(null);
  }

  /** Defs-only or model-only chain when not extending an active entry. */
  private chainToPath(path: string): DocStep[] {
    return mergeLocationChain(path, [], []);
  }

  private visibleCrumbs(): DocStep[] {
    let steps: DocStep[] = [];
    if (this.selection) {
      const at = this.locationChain.findIndex((step) => step.path === this.selection);
      if (at >= 0) {
        steps = this.locationChain.slice(0, at + 1);
      } else {
        steps = this.chainToPath(this.selection);
      }
    } else if (this.scopePath) {
      const at = this.locationChain.findIndex((step) => step.path === this.scopePath);
      steps =
        at >= 0
          ? this.locationChain.slice(0, at + 1)
          : this.chainToPath(this.scopePath);
    }
    // If the visible tip is under defs, drop any model/use prefix — defs branch
    // is a peer of the model, not nested under the active use.
    steps = this.defsBranchOnly(steps);
    steps = withModelCrumb(steps);
    if (!steps.length) {
      // Non-scene tree picks (material / texture / style / …) must not invent a
      // model crumb — that used to yank the Studio tree back to 图形.
      const tip = this.selection ?? this.scopePath;
      if (
        tip &&
        !tip.startsWith("model:") &&
        !tip.startsWith("defs:")
      ) {
        return steps;
      }
      const modelPath = this.currentModelPath();
      if (modelPath) steps = [{ path: modelPath }];
    }
    if (!this.selection && steps.length && !steps[steps.length - 1]?.pending) {
      steps = [...steps, { path: "", pending: true }];
    }
    return steps;
  }

  /**
   * Defs tree / defs-world crumbs stay on the defs branch (定义集/…).
   * Keep a model/use prefix only when `locationChain` itself came from a
   * model-use viewport hit that still contains the selection.
   */
  private defsBranchOnly(steps: DocStep[]): DocStep[] {
    const tip = this.selection ?? this.scopePath;
    if (!tip?.startsWith("defs:")) return steps;
    const viaModelUse =
      !!this.locationChain[0]?.path.startsWith("model:") &&
      this.locationChain.some((s) => s.path === tip);
    if (viaModelUse) return steps;
    const defsAt = steps.findIndex((s) => s.path.startsWith("defs:"));
    if (defsAt <= 0) return steps;
    return steps.slice(defsAt);
  }

  private currentModelPath(): string | null {
    const result = this.viewer.getResult();
    const id = result?.active_model ?? result?.models[0]?.id;
    return id ? `model:${id}` : null;
  }

  private emitDrill(): void {
    const crumbs = this.visibleCrumbs().map((step) => ({
      path: step.path,
      nodePath: step.pending ? "" : step.path,
      pending: step.pending,
    }));
    this.onDrillChange?.(crumbs);
  }

  private pathInScope(path: string): boolean {
    if (this.locationChain.some((step) => step.path === path)) return true;
    if (!this.scopePath) return false;
    if (path === this.scopePath || path.startsWith(`${this.scopePath}.`)) {
      return true;
    }
    // Ancestor of the formal level (e.g. click `main` while inside 路径/?)
    if (this.scopePath.startsWith(`${path}.`)) return true;
    const idx = this.locationChain.findIndex(
      (step) => step.path === this.scopePath
    );
    if (idx < 0) return false;
    return this.locationChain
      .slice(idx)
      .some(
        (step) => step.path === path || path.startsWith(`${step.path}.`)
      );
  }

  private chainFor(obj: THREE.Object3D): DocStep[] {
    if (!this.document) return [];
    const worldGroup = defsWorldGroupId(obj);
    const modelPath = worldGroup ? null : modelPathOf(obj);
    const nodeId = longestNodeId(obj);
    if (!modelPath && !worldGroup) return [];
    const key = `${worldGroup ? `def:${worldGroup}` : modelPath}|${nodeId ?? ""}`;
    const cached = this.chainCache.get(key);
    if (cached) return cached;
    const chain = documentChain(this.document, modelPath, nodeId, worldGroup);
    this.chainCache.set(key, chain);
    return chain;
  }

  /** Defs group on display. Null while a model use chain is showing. */
  private viewingDef(): string | null {
    const head = this.locationChain[0]?.path;
    if (!head?.startsWith("defs:")) return null;
    const id = head.slice("defs:".length).split(".")[0];
    return id || null;
  }

  /** Model instances and definition copies of the same group must not mix. */
  private inCurrentView(chain: DocStep[]): boolean {
    if (!chain.length) return false;
    const defId = this.viewingDef();
    if (defId) return chain[0]?.path === `defs:${defId}`;
    return chain[0]?.path.startsWith("model:") === true;
  }

  /**
   * Canonical loop copy is the one that stays solid.
   * Other copies stay in the scene, but this returns false once the scope has
   * reached that loop so they can be drawn faded instead of hidden.
   */
  private iterationVisible(chain: DocStep[], scope: string | null): boolean {
    if (!scope) return true;
    const scopeIdx = chain.findIndex((step) => step.path === scope);
    for (let i = 0; i < chain.length; i++) {
      const step = chain[i]!;
      if (step.loopIndex === undefined) continue;
      if (scopeIdx >= 0 && i < scopeIdx && step.loopIndex !== 0) return false;
    }
    return true;
  }

  /** Highlight stays on the canonical copy once a loop has been entered. */
  private includeInHighlight(chain: DocStep[], path: string): boolean {
    if (!this.inCurrentView(chain)) return false;
    // Bare `model:id` should light up every use under that model.
    if (path.startsWith("model:") && !path.includes(".")) {
      if (!chain[0]?.path.startsWith(`${path}.`) && chain[0]?.path !== path) {
        return false;
      }
    } else if (!chain.some((step) => step.path === path)) {
      return false;
    }
    const root = this.locationChain[0]?.path;
    if (root?.startsWith("model:") && !root.includes(".")) {
      if (!chain[0]?.path.startsWith(`${root}.`) && chain[0]?.path !== root) {
        return false;
      }
    } else if (root?.startsWith("model:") && chain[0]?.path !== root) {
      return false;
    }
    if (!this.iterationVisible(chain, this.scopePath)) return false;
    if (!this.scopePath) return true;
    const scopeIdx = this.locationChain.findIndex(
      (step) => step.path === this.scopePath
    );
    if (scopeIdx < 0) return true;
    for (const step of chain) {
      if (step.loopIndex === undefined || step.loopIndex === 0) continue;
      const loopIdx = this.locationChain.findIndex((item) => item.path === step.path);
      if (loopIdx >= 0 && scopeIdx >= loopIdx) return false;
    }
    return true;
  }

  /**
   * Current isolation level: formal `scopePath`, or a nested defs selection
   * (same for every kind — section is not special).
   * Never isolate bare `model:id` — use chains are `model:id.N`, so that scope
   * matches nothing and hides every mesh. `model:id.N` soft-level is kept so
   * referenced geometry stays solid under the use.
   */
  private isolationScope(): string | null {
    if (this.scopePath) {
      if (
        this.scopePath.startsWith("model:") &&
        !this.scopePath.includes(".")
      ) {
        return null;
      }
      return this.scopePath;
    }
    const sel = this.highlightPath ?? this.selection;
    if (!sel?.startsWith("defs:")) return null;
    // `defs:groupId.child…` only — bare `defs:groupId` stays unisolated.
    const rest = sel.slice("defs:".length);
    if (!rest.includes(".")) return null;
    return sel;
  }

  private applyVisibility(): void {
    this.restoreGhosts();
    this.showAll();
    // Rebuild section planes before the visibility pass so they can be picked
    // while drilled into / soft-selecting a revolve.
    this.syncSectionProxies();
    this.syncTrajectoryProxies();
    if (
      this.scopePath &&
      this.document &&
      !nodeKindAtPath(this.document, this.scopePath)
    ) {
      this.scopePath = null;
      this.entryPath = null;
    }
    const scope = this.isolationScope();
    const root = this.viewer.viewer.root;
    if (!scope) {
      this.viewer.setHelperFrame(null);
      // Live view: keep skipped if/if-not branches hidden.
      root.traverse((obj) => {
        if (obj === root) return;
        if (isConditionInactive(obj)) obj.visible = false;
        else this.applyBoolEditVisibility(obj, null);
      });
    } else {
      root.traverse((obj) => {
        if (obj === root) return;
        // Section / trajectory editor overlays: keep under the current branch.
        if (obj.userData?.sectionProxy || obj.userData?.trajectoryProxy) {
          // Visibility for overlays is finalized in reveal*Overlays
          // (empty-chain parents must not stay hidden or guides disappear).
          return;
        }
        const chain = this.chainFor(obj);
        // Skipped if/if-not geometry (incl. glTF hydrated under a flagged
        // ancestor): hidden unless this selection reveals it as a ghost.
        if (isConditionInactive(obj)) {
          if (chain.length && this.shouldRevealInactive(chain)) {
            obj.visible = true;
            this.ghostOne(obj, CONDITION_INACTIVE_OPACITY);
          } else {
            obj.visible = false;
          }
          return;
        }
        if (!chain.length) {
          // Keep structural groups visible so section overlays parented under
          // them still render; only hide empty-chain leaves.
          if (obj.children.length === 0) obj.visible = false;
          // Bool CSG result inherits wrapper pick; still apply edit visibility.
          this.applyBoolEditVisibility(obj, scope);
          return;
        }
        const role = this.drillRole(chain, scope);
        if (role.kind === "hidden") {
          obj.visible = false;
          return;
        }
        obj.visible = true;
        if (role.kind === "ghost") {
          // Bool result: hide instead of ghost while editing its operands.
          if (this.applyBoolEditVisibility(obj, scope)) return;
          this.ghostOne(obj, this.ancestorGhostOpacity(role.depth));
          return;
        }
        this.applyBoolEditVisibility(obj, scope);
      });
      // Other loop iterations stay on screen (faded) once that loop is entered,
      // including after a child of the loop body is edited and the view refreshes.
      if (this.scopePath) this.ghostIterations(this.scopePath);
    }
    this.revealSectionOverlays(scope);
    this.revealTrajectoryOverlays(scope);
    this.applySectionProxyDims(scope);
    this.applyDefView();
    // After def/model visibility settles: plane/axes follow the parent frame.
    this.syncHelperFrame();
  }

  /**
   * Bool drill view: hide the CSG result, show operands with role colors.
   * Returns true when this object was handled as a bool result/operand root.
   */
  private applyBoolEditVisibility(
    obj: THREE.Object3D,
    scope: string | null
  ): boolean {
    if (obj.userData?.svg3dxBoolResult) {
      const boolPath = pickPathFromObject(obj);
      if (boolPath && isEditingBool(scope, boolPath)) {
        obj.visible = false;
        return true;
      }
      return false;
    }

    const index = obj.userData?.svg3dxBoolOperandIndex;
    if (typeof index !== "number") return false;

    const treePath = getPickData(obj)?.treePath ?? pickPathFromObject(obj);
    const boolPath = treePath ? parentTreePath(treePath) : null;
    if (!boolPath) return false;

    const hideUnlessEditing = !!obj.userData?.svg3dxBoolHasResult;
    const editing = isEditingBool(scope, boolPath);
    if (hideUnlessEditing && !editing) {
      obj.visible = false;
      return true;
    }
    if (editing && obj.visible) {
      const op = obj.userData?.svg3dxBoolOp as string | undefined;
      this.tintBoolOperand(obj, boolOperandColor(op, index));
    }
    return true;
  }

  /** Solid Lambert role tint for bool operand meshes/lines. */
  private tintBoolOperand(root: THREE.Object3D, color: number): void {
    root.traverse((c) => {
      const drawable = c as THREE.Mesh & THREE.Line;
      if (!drawable.isMesh && !drawable.isLine) return;
      if (drawable.userData.boolOperandTint) return;
      if (drawable.userData?.sectionProxy || drawable.userData?.trajectoryProxy) {
        return;
      }
      const source = drawable.material;
      if (!source) return;
      const list = Array.isArray(source) ? source : [source];
      const clones = list.map((mat) =>
        this.makeOperandTintMaterial(mat, color, !!drawable.isMesh)
      );
      this.operandTintBackups.push({ object: drawable, material: source, clones });
      drawable.material = Array.isArray(source) ? clones : clones[0]!;
      drawable.userData.boolOperandTint = true;
    });
  }

  private makeOperandTintMaterial(
    _source: THREE.Material,
    color: number,
    asMesh: boolean
  ): THREE.Material {
    if (asMesh) {
      return new THREE.MeshLambertMaterial({
        color,
        side: THREE.DoubleSide,
      });
    }
    return new THREE.LineBasicMaterial({ color });
  }

  private releaseOperandTintBackup(
    backup: (typeof this.operandTintBackups)[number]
  ): void {
    backup.object.material = backup.material;
    backup.object.userData.boolOperandTint = false;
    for (const clone of backup.clones) clone.dispose();
  }

  private restoreOperandTints(): void {
    for (const backup of this.operandTintBackups) {
      this.releaseOperandTintBackup(backup);
    }
    this.operandTintBackups = [];
  }

  /** PlaneHelper + AxesHelper → parent of selection; gizmo stays on the node. */
  private syncHelperFrame(): void {
    this.viewer.setHelperFrame(this.helperFrameSource());
  }

  /**
   * World frame for PlaneHelper + AxesHelper.
   * Always the **parent** of the current selection (gizmo stays on the node).
   * Soft-selecting a 定义集 direct child (`defs:id`) roots at the **world**
   * origin — never treat that group as its own helper origin.
   * After formal enter with no selection, helpers follow the entered level.
   */
  private helperFrameSource(): THREE.Object3D | null {
    const sel = this.highlightPath ?? this.selection;
    const root = this.viewer.viewer.root;

    if (sel) {
      // 定义集 direct child: hierarchy starts at world (parent of the named group).
      if (sel.startsWith("defs:") && !parentTreePath(sel)) return null;

      // Construct section / its 2D: section XOY (not the revolve/extrude body).
      // Standalone assembly section: parent frame, same as any other solid.
      if (this.document) {
        const sectionPath = sectionAncestorPath(this.document, sel);
        if (sectionPath && isConstructSection(this.document, sectionPath)) {
          this.ensureSectionProxy(sectionPath, false);
          const frame = this.sectionProxies.get(sectionPath)?.helperFrame;
          if (frame) return frame;
          return this.frameFor(sectionPath);
        }
      }

      // Prefer the live scene-graph parent of the gizmo target.
      const target =
        this.objectFor(sel) ?? findTransformTarget(root, sel);
      const frameParent = target?.parent ?? null;
      if (frameParent && frameParent !== root) {
        return frameParent;
      }

      const parent = parentTreePath(sel);
      if (!parent) return null;
      return this.frameFor(parent);
    }

    const scope = this.isolationScope();
    if (!scope) return null;
    // Formal enter into `defs:id` → that group's frame (parent for its children).
    // Soft-select of a bare defs group no longer sets scope (see levelAfterSelect).
    if (this.document && isConstructSection(this.document, scope)) {
      this.ensureSectionProxy(scope, false);
      return (
        this.sectionProxies.get(scope)?.helperFrame ?? this.frameFor(scope)
      );
    }
    return this.frameFor(scope);
  }

  /**
   * Section profile wires are editor overlays (not eval meshes).
   * While the section overlay is shown, **all** profile paths stay opaque —
   * never ghost them with the construct solid. Selection / highlight picks
   * which path is active; visibility stays shared.
   */
  private revealSectionOverlays(scope: string | null): void {
    if (!scope) return;
    for (const [path, proxy] of this.sectionProxies) {
      const sectionKeep =
        path === scope ||
        path.startsWith(`${scope}.`) ||
        scope.startsWith(`${path}.`) ||
        parentTreePath(path) === scope ||
        parentTreePath(scope) === path;
      if (!sectionKeep) {
        proxy.root.visible = false;
        continue;
      }
      for (
        let p: THREE.Object3D | null = proxy.root;
        p && p !== this.viewer.viewer.root;
        p = p.parent
      ) {
        p.visible = true;
      }
      // Whole overlay subtree on — paths share display with the section.
      proxy.root.traverse((obj) => {
        obj.visible = true;
      });
    }
  }

  private revealTrajectoryOverlays(scope: string | null): void {
    if (!scope) return;
    for (const [path, proxy] of this.trajectoryProxies) {
      const keep =
        path === scope ||
        path.startsWith(`${scope}.`) ||
        scope.startsWith(`${path}.`) ||
        parentTreePath(path) === scope ||
        parentTreePath(scope) === path;
      if (!keep) {
        proxy.root.visible = false;
        continue;
      }
      for (
        let p: THREE.Object3D | null = proxy.root;
        p && p !== this.viewer.viewer.root;
        p = p.parent
      ) {
        p.visible = true;
      }
      proxy.root.traverse((obj) => {
        obj.visible = true;
      });
    }
  }

  /**
   * Fade the section XOY plane when formally entered, or when the isolation
   * scope is a child under that section (selected 2D shape).
   */
  private applySectionProxyDims(scope: string | null): void {
    for (const [path, proxy] of this.sectionProxies) {
      const under =
        !!scope && (scope === path || scope.startsWith(`${path}.`));
      const dimmed =
        under &&
        (!!this.scopePath || (!!scope && scope.startsWith(`${path}.`)));
      proxy.setDrillDim(dimmed);
    }
  }

  /** Show the definition in world space, or the model uses when no def is open. */
  private applyDefView(): void {
    const defId = this.viewingDef();
    const root = this.viewer.viewer.root;
    for (const child of root.children) {
      const id = child.userData?.defsWorld;
      const worldId = typeof id === "string" ? id : "";
      if (defId) {
        child.visible = worldId === defId;
      } else {
        // Model view: always show uses; only defs-world clones stay hidden.
        child.visible = !worldId;
      }
    }
  }

  /**
   * Frame the current highlight when auto-frame is enabled.
   * Pans the orbit (target + eye) so the current view direction is preserved —
   * never calls fitCamera iso reset (that rotated the viewport after gizmo moves).
   */
  private frameHighlightIfEnabled(force = false): void {
    if (!this.frameOnHighlight) return;
    const path = this.highlightPath;
    if (!path) return;
    // Bare `model:id` is not a gizmo target — still frame the active use body.
    const framePath =
      path.startsWith("model:") && !path.includes(".")
        ? this.locationChain.find(
            (s) => s.path.startsWith(`${path}.`) || s.path === path
          )?.path ??
          (() => {
            const id = path.slice("model:".length);
            return id ? `model:${id}.0` : null;
          })()
        : path;
    if (!framePath || !isTransformablePath(framePath)) return;
    const defId = this.viewingDef();
    let target: THREE.Object3D | null = null;
    if (isBareDefsGroupPath(framePath) && defId && framePath === `defs:${defId}`) {
      target =
        this.viewer.viewer.root.children.find(
          (child) => child.userData?.defsWorld === defId
        ) ?? null;
    }
    if (!target) {
      target =
        this.objectFor(framePath) ??
        findTransformTarget(this.viewer.viewer.root, framePath) ??
        this.frameFor(framePath);
    }
    if (!target || !isShown(target)) return;
    target.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(target);
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // Bad mesh verts must not poison the orbit camera (NaN is sticky).
    if (
      ![center.x, center.y, center.z, size.x, size.y, size.z].every(
        Number.isFinite
      )
    ) {
      return;
    }
    // Already framed enough after a small gizmo nudge — leave the view alone.
    if (!force && this.objectCenterInView(target)) return;
    const radius = Math.max(size.length() * 0.5, 1e-3);
    this.panOrbitTo(center, true, radius);
  }

  /**
   * Move orbit target to `center`, shifting the camera by the same delta so the
   * view direction stays unchanged. Optionally pull/push distance to fit `radius`.
   */
  private panOrbitTo(
    center: THREE.Vector3,
    adjustDistance: boolean,
    radius = 0
  ): void {
    if (![center.x, center.y, center.z].every(Number.isFinite)) return;
    const camera = this.viewer.camera;
    const controls = this.viewer.controls;
    // Recover from a previously poisoned camera before applying the pan.
    if (
      ![camera.position.x, camera.position.y, camera.position.z].every(
        Number.isFinite
      ) ||
      ![controls.target.x, controls.target.y, controls.target.z].every(
        Number.isFinite
      )
    ) {
      this.viewer.viewer.fitCamera(camera, controls, {
        object: this.viewer.viewer.root,
      });
    }
    const delta = center.clone().sub(controls.target);
    if (![delta.x, delta.y, delta.z].every(Number.isFinite)) return;
    controls.target.copy(center);
    camera.position.add(delta);
    if (adjustDistance && radius > 0 && Number.isFinite(radius)) {
      const offset = camera.position.clone().sub(controls.target);
      const dist = offset.length();
      if (dist > 1e-6 && Number.isFinite(dist)) {
        const fov = THREE.MathUtils.degToRad(camera.fov);
        const aspect = Math.max(camera.aspect || 1, 1e-4);
        const fitH = radius / Math.tan(fov / 2);
        const fitW = radius / (Math.tan(fov / 2) * aspect);
        const need = Math.max(fitH, fitW) * 1.35;
        if (!Number.isFinite(need)) return;
        offset.multiplyScalar(need / dist);
        camera.position.copy(controls.target).add(offset);
        const clip = browseFitClipPlanes(need);
        camera.near = clip.near;
        camera.far = clip.far;
        camera.updateProjectionMatrix();
      }
    }
    controls.update();
    this.viewer.invalidate();
  }

  /** True when the object's bounds center projects near the view center. */
  private objectCenterInView(obj: THREE.Object3D): boolean {
    this.viewer.camera.updateMatrixWorld();
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return false;
    const center = box.getCenter(new THREE.Vector3());
    const ndc = center.project(this.viewer.camera);
    if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || !Number.isFinite(ndc.z)) {
      return false;
    }
    // Outside NDC cube, or behind camera / clipped.
    if (ndc.z < -1 || ndc.z > 1) return false;
    return Math.abs(ndc.x) <= 0.85 && Math.abs(ndc.y) <= 0.85;
  }

  private ghostIterations(scope: string): void {
    this.viewer.viewer.root.traverse((obj) => {
      // Section / trajectory editor overlays must stay opaque guide colors.
      if (obj.userData?.sectionProxy || obj.userData?.trajectoryProxy) return;
      const chain = this.chainFor(obj);
      if (!this.inCurrentView(chain)) return;
      if (this.iterationVisible(chain, scope)) return;
      if (!chain.some((step) => step.path === scope)) return;
      this.ghostOne(obj, this.ancestorGhostOpacity(1));
    });
  }

  /**
   * Opacity for an ancestor ghost by distance above the entered level.
   * depth 1 = entered node / parent of current children; higher = farther up.
   */
  private ancestorGhostOpacity(depth: number): number {
    const d = Math.max(1, depth);
    return Math.max(0.14, 0.32 * Math.pow(0.65, d - 1));
  }

  /**
   * Reveal skipped if/if-not geometry when the drill tip (selection or formal
   * scope) sits on that condition node or anywhere under it — including when
   * a child is selected (ancestors must stay visible) or after double-click enter.
   */
  private shouldRevealInactive(chain: DocStep[]): boolean {
    const tip =
      this.highlightPath ?? this.selection ?? this.scopePath;
    if (!tip || !this.document) return false;
    const condStep = chain.find((step) =>
      isConditionPath(this.document!, step.path)
    );
    if (!condStep) return false;
    return tip === condStep.path || tip.startsWith(`${condStep.path}.`);
  }

  /**
   * Classify a scene object while drilled into `scope`:
   * - solid: current-level content (or everything under a model use)
   * - ghost: the entered node itself or a proper ancestor that has real mesh/line
   * - hidden: everything else
   * Shapeless groups never produce a mesh here — no invented outline.
   */
  private drillRole(
    chain: DocStep[],
    scope: string
  ): { kind: "solid" } | { kind: "ghost"; depth: number } | { kind: "hidden" } {
    if (!chain.length || !this.inCurrentView(chain)) return { kind: "hidden" };
    const last = chain[chain.length - 1]?.path;
    if (!last) return { kind: "hidden" };

    const scopeIdx = chain.findIndex((step) => step.path === scope);
    if (scopeIdx >= 0) {
      // Object lies on / under the entered node in the document chain.
      if (scopeIdx === chain.length - 1) {
        // Selected entity at this level stays solid; empty level ghosts it.
        if (this.highlightPath === scope || this.selection === scope) {
          return { kind: "solid" };
        }
        return { kind: "ghost", depth: 1 };
      }
      // Whole subtree under the entered / soft-level node stays solid —
      // nested groups (e.g. transform wrappers) are siblings of A/B/C and
      // must not vanish as "grandchildren".
      return { kind: "solid" };
    }

    // Scope missing from the mesh chain (remapped uses / section overlays):
    // still treat path descendants of scope as current-level content.
    if (last.startsWith(`${scope}.`) || parentTreePath(last) === scope) {
      return { kind: "solid" };
    }

    // Entered node’s own drawable when chains use matching defs paths.
    if (last === scope) {
      if (this.highlightPath === scope || this.selection === scope) {
        return { kind: "solid" };
      }
      return { kind: "ghost", depth: 1 };
    }

    // Proper ancestor of scope (revolve while inside section / 2D shape).
    if (scope.startsWith(`${last}.`)) {
      const depth = scope.slice(last.length).split(".").filter(Boolean).length;
      return { kind: "ghost", depth: Math.max(1, depth) };
    }

    return { kind: "hidden" };
  }

  private ghostOne(obj: THREE.Object3D, opacity: number): void {
    // Never fade editor overlays — they would pick up the construct ghost look.
    if (obj.userData?.sectionProxy || obj.userData?.trajectoryProxy) return;
    const drawable = obj as THREE.Mesh & THREE.Line;
    // Groups / empties have no drawable — do not invent a silhouette.
    if (!drawable.isMesh && !drawable.isLine) return;
    if (obj.userData.drillGhost) return;
    const source = drawable.material;
    const list = Array.isArray(source) ? source : [source];
    const clones = list.map((mat) =>
      this.makeGhostMaterial(mat, opacity, !!drawable.isMesh)
    );
    this.ghostBackups.push({ object: drawable, material: source, clones });
    drawable.material = Array.isArray(source) ? clones : clones[0]!;
    obj.userData.drillGhost = true;
  }

  /**
   * Lit translucent shell for drill ghosts.
   * Lambert = diffuse only (form from scene lights, no specular / IBL).
   * Do not opacity-fade MeshPhysical: RoomEnvironment makes that vanish or solid.
   */
  private makeGhostMaterial(
    source: THREE.Material,
    opacity: number,
    asMesh: boolean
  ): THREE.Material {
    const src = source as THREE.Material & {
      color?: THREE.Color;
      opacity?: number;
    };
    const base =
      typeof src.opacity === "number" && Number.isFinite(src.opacity)
        ? src.opacity
        : 1;
    const alpha = Math.min(base, opacity);
    if (asMesh) {
      const color = (src.color?.clone?.() ?? new THREE.Color(0x87abcc)).lerp(
        new THREE.Color(0xb8d0e4),
        0.35
      );
      return new THREE.MeshLambertMaterial({
        color,
        transparent: true,
        opacity: alpha,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    }
    const clone = source.clone();
    const faded = clone as THREE.Material & {
      opacity?: number;
      transparent?: boolean;
      depthWrite?: boolean;
    };
    faded.transparent = true;
    faded.opacity = alpha;
    faded.depthWrite = false;
    faded.needsUpdate = true;
    return clone;
  }

  private releaseGhostBackup(backup: (typeof this.ghostBackups)[number]): void {
    backup.object.material = backup.material;
    backup.object.userData.drillGhost = false;
    for (const clone of backup.clones) clone.dispose();
  }

  private restoreGhosts(): void {
    for (const backup of this.ghostBackups) this.releaseGhostBackup(backup);
    this.ghostBackups = [];
    this.restoreOperandTints();
  }

  /** Restore ghost materials for drawables under `root` before disposing/rebuilding them. */
  private restoreGhostsUnder(root: THREE.Object3D): void {
    const under = new Set<THREE.Object3D>();
    root.traverse((obj) => under.add(obj));
    const kept: typeof this.ghostBackups = [];
    for (const backup of this.ghostBackups) {
      if (!under.has(backup.object)) {
        kept.push(backup);
        continue;
      }
      this.releaseGhostBackup(backup);
    }
    this.ghostBackups = kept;
    const tintKept: typeof this.operandTintBackups = [];
    for (const backup of this.operandTintBackups) {
      if (!under.has(backup.object)) {
        tintKept.push(backup);
        continue;
      }
      this.releaseOperandTintBackup(backup);
    }
    this.operandTintBackups = tintKept;
  }

  private frameFor(path: string): THREE.Object3D | null {
    // Construct section pose (parent of 2D profiles). Standalone section = mesh.
    if (isConstructSection(this.document, path)) {
      this.ensureSectionProxy(path, false);
      const frame = this.sectionProxies.get(path)?.helperFrame;
      if (frame) return frame;
    }

    // Prefer the node's own Object3D (group / if wrapper / primitive).
    const own =
      this.objectFor(path) ??
      findTransformTarget(this.viewer.viewer.root, path);
    if (own) return own;

    const root = this.viewer.viewer.root;
    let best: THREE.Object3D | null = null;
    let bestDepth = Infinity;
    root.traverse((obj) => {
      if (obj.userData?.sectionProxy || obj.userData?.trajectoryProxy) return;
      const chain = this.chainFor(obj);
      if (!this.inCurrentView(chain)) return;
      if (!chain.some((step) => step.path === path)) return;
      const loop = chain.find((step) => step.path === path);
      if (loop?.loopIndex !== undefined && loop.loopIndex !== 0) return;
      if (!this.iterationVisible(chain, path)) return;
      let depth = 0;
      for (let parent = obj.parent; parent; parent = parent.parent) depth += 1;
      if (depth < bestDepth) {
        best = obj;
        bestDepth = depth;
      }
    });
    if (!best) return null;
    const last = this.chainFor(best)[this.chainFor(best).length - 1]?.path;
    const parent = (best as THREE.Object3D).parent;
    if (last !== path && parent && parent !== root) return parent;
    return best;
  }

  /** Shallowest object whose chain ends on `path` (the node the gizmo should edit). */
  private objectFor(path: string): THREE.Object3D | null {
    const root = this.viewer.viewer.root;
    let best: THREE.Object3D | null = null;
    let bestDepth = Infinity;
    root.traverse((obj) => {
      const chain = this.chainFor(obj);
      if (!chain.length || !this.includeInHighlight(chain, path)) return;
      const last = chain[chain.length - 1]?.path;
      const modelUseRoot =
        path.startsWith("model:") && chain[0]?.path === path && chain.length <= 2;
      if (last !== path && !modelUseRoot) return;
      let depth = 0;
      for (let parent = obj.parent; parent; parent = parent.parent) depth += 1;
      if (depth < bestDepth) {
        best = obj;
        bestDepth = depth;
      }
    });
    return best;
  }

  private applyHighlight(): void {
    const path = this.highlightPath;
    if (!path) {
      this.highlight.clear();
      return;
    }
    // Construct section / its 2D: overlay profile wires (no eval mesh).
    // Standalone section highlights its planar face like other solids.
    const sectionPath = sectionAncestorPath(this.document, path);
    if (sectionPath && isConstructSection(this.document, sectionPath)) {
      // refresh=false: keep existing profile Lines so line-color highlight sticks.
      this.ensureSectionProxy(sectionPath, false);
      const objects =
        this.sectionProxies.get(sectionPath)?.highlightObjects(path) ?? [];
      if (objects.length) {
        this.highlight.setObjects(objects, path);
        return;
      }
    }
    // Sweep/pipe trajectory wire (folded path — no eval Line).
    if (isPathElementPath(this.document, path)) {
      this.ensureTrajectoryProxy(path, false);
      const objects =
        this.trajectoryProxies.get(path)?.highlightObjects(path) ?? [];
      if (objects.length) {
        this.highlight.setObjects(objects, path);
        return;
      }
    }
    const objects: THREE.Object3D[] = [];
    this.viewer.viewer.root.traverse((obj) => {
      if (obj.userData?.sectionProxy || obj.userData?.trajectoryProxy) return;
      // Faded drill copies (other loop iterations) must not outline.
      if (isGhost(obj)) return;
      // Hidden bool operands (CSG kept them for drill-in) must not outline
      // when the parent bool result is selected.
      if (!isShown(obj)) return;
      const chain = this.chainFor(obj);
      const pick = getPickData(obj);
      // A resolved document chain is authoritative. defsPath prefix matching
      // collides when flattened siblings share a node id, so byPick is only
      // the fallback for remapped / missing node ids (empty chain).
      if (chain.length) {
        if (!this.includeInHighlight(chain, path)) return;
      } else if (!pick || !matchesHighlight(pick, path)) {
        return;
      }
      // Inactive if branch: outline only while revealed (selected ghost).
      if (
        isConditionInactive(obj) &&
        !this.shouldRevealInactive(chain.length ? chain : [{ path }])
      ) {
        return;
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) objects.push(mesh);
      const line = obj as THREE.Line & { isLineSegments?: boolean };
      if (line.isLine && !line.isLineSegments) objects.push(line);
    });
    if (objects.length) {
      this.highlight.setObjects(objects, path);
      return;
    }
    const defId = this.viewingDef();
    if (defId) {
      const root = this.viewer.viewer.root.children.find(
        (child) => child.userData?.defsWorld === defId
      );
      if (root) this.highlight.set(root, path);
      else this.highlight.clear();
      return;
    }
    this.highlight.set(this.viewer.viewer.root, path);
  }

  private reapplyDrill(): void {
    if (
      this.scopePath &&
      this.document &&
      !nodeKindAtPath(this.document, this.scopePath)
    ) {
      this.scopePath = null;
      this.entryPath = null;
    }
    this.applyVisibility();
    this.frameHighlightIfEnabled();
    this.emitDrill();
  }

  private reapplyHighlight(): void {
    this.applyHighlight();
    this.syncTransformTarget();
  }

  /**
   * Viewer soft-rebinds (param animation, setParams, …) dispose and rebuild
   * meshes. OutlinePass / TransformControls still hold the old Object3Ds until
   * we re-resolve from `highlightPath`. Skip auto-frame — playback must not
   * steal the camera every sample.
   */
  afterViewerResult(): void {
    // Soft rebind during a section/trajectory drag would dispose the attached
    // Object3D and reset pose from XML — gizmo flies then snaps. Defer.
    if (this.transform.dragging) return;
    this.applyVisibility();
    this.reapplyHighlight();
  }
}
