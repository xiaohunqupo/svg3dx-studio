<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type Component,
} from "vue";
import SvgCanvas from "@svgedit/svgcanvas";
import {
  CutIcon,
  DeleteIcon,
  FileCopyIcon,
  FilePasteIcon,
  LayersIcon,
  MoreIcon,
} from "tdesign-icons-vue-next";
import { type DropdownOption, type TreeNodeModel } from "tdesign-vue-next";
import { useI18n, locale, attrValueLabel } from "@/i18n";
import {
  DOMINANT_BASELINE_VALUES,
  TEXT_ANCHOR_VALUES,
  dominantBaselineSelectValue,
} from "@/i18n/vocab";
import ExprAttrInput from "@/components/ExprAttrInput.vue";
import { documentFontDescs, fontFamilyChoices } from "@/utils/documentFonts";
import TipIconButton from "@/components/TipIconButton.vue";
import VecRgbInput from "@/components/VecRgbInput.vue";
import SmartNodeToolbar from "@/components/SmartNodeToolbar.vue";
import type { SmartToolbarSpec } from "@/components/NodeTreePanel.vue";
import {
  FrameHighlightIcon,
  PathIcon,
  SvgCircleIcon,
  SvgEllipseIcon,
  SvgPolygonIcon,
  SvgRectIcon,
} from "@/components/icons/lucideIcons";
import {
  markLastDivider,
  menuContentWithShortcut,
  menuPrefixIcon,
} from "@/utils/menuIcon";
import {
  copyShortcut,
  cutShortcut,
  deleteShortcut,
  pasteShortcut,
} from "@/utils/menuShortcuts";
import {
  SECTION_SHAPE_MENU,
  SECTION_SHAPE_SNIPPETS,
  type PathInsertMenuItem,
} from "@/utils/svgEdit";
import {
  applySectionTextUprightDisplay,
  bakeSectionTextCanvasPose,
  SECTION_TEXT_OUTLINE_ATTR,
  boundsFromShapeEl,
  boundsFromShapeXml,
  buildEditorFrame,
  buildShapeXml,
  extractShapesFromSvg,
  bakeLiveResizePreview,
  geomAttrsForTag,
  isPlainNumberAttr,
  liveGeomAttrsFromElement,
  mergeShapeXmlPreservingExprs,
  parseElementAttrs,
  parseSectionShapeDrafts,
  readGeomAttrsFromElement,
  SECTION_AXES_GROUP_ID,
  SECTION_SHAPE_EDIT_TAGS,
  sectionAxesMarkupForFrame,
  serializeSectionShapeDrafts,
  shapeXmlForCanvas,
  unionBounds,
  writeGeomAttrsToElement,
  type Bounds2D,
  type EditorFrame,
  type SectionShapeDraft,
  wrapShapesInSvg,
} from "@/utils/shapeSvgEditor";
import { previewExprResult } from "@/utils/exprEval";
import {
  collectParamSourceGroups,
  effectiveBareParamNames,
} from "@/utils/paramScope";

const SHAPE_ID_ATTR = "data-svg3dx-shape-id";
import {
  applyPathSegXyPairs,
  parsePathD,
  pathSegXyPairs,
  serializePathD,
  type PathSeg,
} from "@/utils/pathDEdit";
import {
  addPathNodeAtPoint,
  findNearestPathSegment,
  type PathObjLike,
} from "@/utils/pathNodeInsert";
import { DEFAULT_FILL_HEX } from "@/utils/fillColor";
import { ensureDefaultFont, syncDocumentFonts } from "svg3dx-viewer";
import {
  followSectionTextOutlines,
  paintSectionTextOutlines,
} from "@/utils/sectionTextOutlines";

const props = withDefaults(
  defineProps<{
    visible: boolean;
    /** Full `<s3dx:section>…</s3dx:section>` markup. */
    sectionXml: string;
    /** Full document — param scope for expression fields. */
    documentContent?: string;
    /** Tree path of the section being edited. */
    sectionPath?: string;
    /** Follow Edit page View → Smart toolbar. */
    showSmartToolbar?: boolean;
    documentBaseUrl?: string;
    documentAssetUrls?: Record<string, string>;
  }>(),
  {
    documentContent: "",
    sectionPath: "",
    showSmartToolbar: true,
    documentBaseUrl: undefined,
    documentAssetUrls: undefined,
  }
);

const emit = defineEmits<{
  "update:visible": [value: boolean];
  confirm: [childrenXml: string];
  "hide-smart-toolbar": [];
}>();

const { t, elementLabel, attrLabel } = useI18n();
const hostRef = ref<HTMLElement | null>(null);
const textRef = ref<HTMLInputElement | null>(null);
/** True while SvgCanvas is in path node-edit (`pathedit`) mode. */
const pathEditActive = ref(false);
const error = ref("");
const ready = ref(false);
const drafts = ref<SectionShapeDraft[]>([]);
const actived = ref<string[]>(["__section__"]);
const selectedId = ref<string>("__section__");
const canvasSize = ref({ w: 640, h: 480 });
/** Skip canvas→draft sync while remounting from property edits. */
let suppressCanvasSync = false;
let shapeSeq = 0;
let resizeObs: ResizeObserver | null = null;
/** True after t-dialog `@opened` — host exists under destroy-on-close. */
const dialogOpened = ref(false);
/**
 * Camera: section viewBox + pan/zoom. Path numbers stay SVG user space;
 * Y-up is CSS on `#svgroot` only (no coordinate rewrite on store).
 */
let editorFrame: EditorFrame | null = null;
let navZoom = 1;
let navPanX = 0;
let navPanY = 0;
let panActive = false;
let panStartClient: { x: number; y: number } | null = null;
let panStartPan: { x: number; y: number } | null = null;
let navBoundHost: HTMLElement | null = null;

const ZOOM_MIN = 0.05;
const ZOOM_MAX = 64;
/** Orbit-like wheel factor (~same feel as Three OrbitControls dolly). */
const ZOOM_WHEEL_FACTOR = 1.08;
/** On-screen length target for the corner scale bar (px). */
const SCALE_BAR_TARGET_PX = 96;

/** Live scale-bar overlay (HTML, outside Y-up flip). */
const scaleBar = ref<{ px: number; label: string } | null>(null);
/** Same idea as InteractHost: auto pan/zoom to the selected shape. */
const frameOnHighlight = ref(true);
/**
 * Tree→canvas `selectOnly` also fires `selected` — skip a second frame there.
 * Canvas picks defer framing until pointerup so drag deltas stay correct.
 */
let ignoreCanvasSelectionFrame = false;
let pendingCanvasFrame = false;
let frameGestureStart: { x: number; y: number } | null = null;
let frameGestureMoved = false;
const FRAME_GESTURE_SLOP_PX = 5;

/** Nice 1/2/5×10^n length in SVG user units for ~targetPx at current zoom. */
function niceScaleUnits(rough: number): number {
  if (!(rough > 0) || !Number.isFinite(rough)) return 1;
  const exp = 10 ** Math.floor(Math.log10(rough));
  const n = rough / exp;
  const nice = n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10;
  return nice * exp;
}

function formatScaleLabel(units: number): string {
  if (units >= 100) return String(Math.round(units));
  if (units >= 1) {
    const r = Math.round(units * 100) / 100;
    return String(r);
  }
  return String(Number(units.toPrecision(2)));
}

function updateScaleBar(): void {
  const z = navZoom;
  if (!(z > 0) || !Number.isFinite(z)) {
    scaleBar.value = null;
    return;
  }
  // navZoom = screen px per SVG user unit (contentW·z px for contentW units).
  const units = niceScaleUnits(SCALE_BAR_TARGET_PX / z);
  const px = units * z;
  scaleBar.value = {
    px: Math.max(28, Math.min(px, 220)),
    label: formatScaleLabel(units),
  };
}

type SvgCanvasHost = InstanceType<typeof SvgCanvas> & {
  updateCanvas?: (cw: number, ch: number) => {
    x: number;
    y: number;
  } | void;
  setBackground?: (color: string, url?: string) => void;
  getZoom?: () => number;
  setZoom?: (z: number) => void;
  setCurrentZoom?: (z: number) => void;
  getSelectedElements?: () => Array<Element | null>;
  selectorManager?: {
    requestSelector: (el: Element) => { resize: () => void } | null;
    selectorParentGroup?: SVGGElement | null;
  };
  contentW?: number;
  contentH?: number;
  getPathObj?: () => PathObjLike | { elem?: Element } | null;
  pathActions?: {
    clonePathNode?: () => void;
    deletePathNode?: () => void;
    toEditMode?: (element: Element) => void;
    select?: (target: Element) => void;
    toSelectMode?: (elem?: Element) => void;
  };
};

let canvas: SvgCanvasHost | null = null;
/**
 * Path currently in SvgCanvas `pathedit` (grips). Cleared when mode leaves.
 * `lastPathEditEl` survives brief mode flickers during dblclick.
 *
 * Click policy (Studio):
 * - select: click = select shape; double-click = enter node edit
 * - node edit: click edge = highlight edge; dblclick edge = add node;
 *   dblclick grip = toggle straight/curve; click blank = leave edit
 * - never leave edit merely because the click was not on a grip
 */
let pathEditSessionEl: Element | null = null;
let lastPathEditEl: Element | null = null;
/** Latest pointer position (for edge hit-test after SvgCanvas mouseUp). */
let lastPointerClient = { x: 0, y: 0 };
/**
 * True if a recent pointerdown happened while already in `pathedit`.
 * Kept across the first mouseUp of a double-click so dblclick means “add”.
 */
let addNodeFromPatheditArmed = false;
let addNodeArmedAtMs = 0;
const ADD_NODE_ARM_MS = 500;

type TreeRow = {
  value: string;
  label: string;
  children?: TreeRow[];
};

function sectionShapeLabel(tag: string): string {
  const item = SECTION_SHAPE_MENU.find((p) => p.kind === `svg-${tag}`);
  if (item) return locale.value === "zh" ? item.labelZh : item.labelEn;
  if (tag === "polyline") return locale.value === "zh" ? "折线" : "Polyline";
  return tag;
}

const treeData = computed<TreeRow[]>(() => [
  {
    value: "__section__",
    label: elementLabel("section"),
    children: drafts.value.map((d) => ({
      value: d.id,
      label: sectionShapeLabel(d.tag),
    })),
  },
]);

const selectedDraft = computed(
  () => drafts.value.find((d) => d.id === selectedId.value) ?? null
);

/** Local attr draft for the selected shape — commit on blur to remount canvas. */
const attrDraft = ref<Record<string, string>>({});
const pathSegDraft = ref<PathSeg[]>([]);

const simpleAttrNames = computed(() => {
  const d = selectedDraft.value;
  if (!d) return [] as string[];
  if (d.tag === "path") return [] as string[];
  return geomAttrsForTag(d.tag);
});

/** Scalar attrs that are naturally an xy pair (circle cx/cy, rect x/y). */
const xyAttrGroups = computed(() => {
  const d = selectedDraft.value;
  if (!d) return [] as Array<{ key: string; names: [string, string] }>;
  if (d.tag === "circle" || d.tag === "ellipse") {
    return [{ key: "cxy", names: ["cx", "cy"] as [string, string] }];
  }
  if (d.tag === "rect") {
    return [{ key: "xy", names: ["x", "y"] as [string, string] }];
  }
  return [];
});

const scalarAttrNames = computed(() => {
  const paired = new Set(
    xyAttrGroups.value.flatMap((g) => g.names)
  );
  return simpleAttrNames.value.filter((n) => !paired.has(n));
});

const fontFamilySelectOptions = computed(() =>
  fontFamilyChoices(
    props.documentContent ?? "",
    attrDraft.value["font-family"] ?? ""
  ).map((family) => ({ label: family, value: family }))
);

function onFontFamilyChange(value: unknown): void {
  const next =
    value == null || value === ""
      ? ""
      : typeof value === "string" || typeof value === "number"
        ? String(value)
        : null;
  if (next == null) return;
  setAttrDraft("font-family", next);
  commitSelectedAttrs();
}

function textEnumOptions(name: string): Array<{ label: string; value: string }> {
  const values =
    name === "text-anchor" ? TEXT_ANCHOR_VALUES : DOMINANT_BASELINE_VALUES;
  return values.map((value) => ({
    label: attrValueLabel(name, value),
    value,
  }));
}

function textEnumPlaceholder(name: string): string {
  return attrValueLabel(
    name,
    name === "text-anchor" ? "start" : "alphabetic"
  );
}

function textEnumValue(name: string, raw: string | undefined): string | undefined {
  if (name === "dominant-baseline") return dominantBaselineSelectValue(raw);
  const value = (raw ?? "").trim();
  if (!value) return undefined;
  return value;
}

function onTextEnumChange(name: string, value: unknown): void {
  const next =
    value == null || value === ""
      ? ""
      : typeof value === "string" || typeof value === "number"
        ? String(value)
        : null;
  if (next == null) return;
  setAttrDraft(name, next);
  commitSelectedAttrs();
}

/** Document :root / class / section-inline params visible to this section. */
const paramSourceGroups = computed(() => {
  const content = props.documentContent;
  const path = props.sectionPath;
  if (!content || !path) return [];
  return collectParamSourceGroups(content, path);
});

const effectiveParamNames = computed(() =>
  effectiveBareParamNames(paramSourceGroups.value)
);

const effectiveParamValues = computed(() => {
  const map = new Map<string, string>();
  for (const g of paramSourceGroups.value) {
    for (const it of g.items) {
      if (!it.overridden) map.set(it.bare, it.value);
    }
  }
  return map;
});

/** Avoid re-running Function() for the same expression during drag/sync. */
const evalTokenCache = new Map<string, string | null>();

watch(
  () => [props.documentContent, props.sectionPath] as const,
  () => evalTokenCache.clear()
);

function evalAttrToken(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (isPlainNumberAttr(s)) return s;
  if (evalTokenCache.has(s)) return evalTokenCache.get(s)!;
  const v = previewExprResult(s, effectiveParamValues.value);
  evalTokenCache.set(s, v);
  return v;
}

function draftXmlForCanvas(xml: string): string {
  return shapeXmlForCanvas(xml, evalAttrToken);
}

function seedAttrDraft(d: SectionShapeDraft | null): void {
  if (!d) {
    attrDraft.value = {};
    pathSegDraft.value = [];
    return;
  }
  attrDraft.value = parseElementAttrs(d.xml);
  pathSegDraft.value =
    d.tag === "path" ? parsePathD(attrDraft.value.d ?? "") : [];
}

/** Ignore draft-object churn while we rewrite drafts during commit/sync. */
let suppressAttrSeed = false;

watch(selectedDraft, (d) => {
  if (suppressAttrSeed) return;
  seedAttrDraft(d);
}, { immediate: true });

function close(): void {
  emit("update:visible", false);
}

function syncPathEditActive(): void {
  const inEdit = canvasMode() === "pathedit";
  const wasEdit = pathEditActive.value;
  pathEditActive.value = inEdit;
  if (inEdit) {
    pathEditSessionEl = editingPathElement() ?? pathEditSessionEl;
    if (pathEditSessionEl) lastPathEditEl = pathEditSessionEl;
  } else {
    pathEditSessionEl = null;
    // Flush deferred geometry sync when leaving node edit.
    if (wasEdit) flushPathEditGeometrySync();
  }
}

function editingPathElement(): Element | null {
  const obj = canvas?.getPathObj?.();
  if (obj?.elem) return obj.elem;
  return pathEditSessionEl ?? lastPathEditEl;
}

/** Sync drafts after leaving pathedit (avoid getSvgString while grips are live). */
function flushPathEditGeometrySync(): void {
  if (suppressCanvasSync || !canvas) return;
  applyProfilePresentation();
  syncDraftsFromCanvas();
  if (editorFrame) {
    const root = canvas.getSvgContent?.() as Element | null;
    if (root) ensureSectionAxes(root, editorFrame, navZoom);
  }
  resizeSelectors();
}

/** Map a client click to SVG / section user space (includes CSS Y-up flip). */
function clientToSvgUser(
  clientX: number,
  clientY: number
): { x: number; y: number } | null {
  const root = canvas?.getSvgContent?.() as SVGSVGElement | null;
  if (!root?.createSVGPoint || !root.getScreenCTM) return null;
  const ctm = root.getScreenCTM();
  if (!ctm) return null;
  const pt = root.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const user = pt.matrixTransform(ctm.inverse());
  if (!Number.isFinite(user.x) || !Number.isFinite(user.y)) return null;
  return { x: user.x, y: user.y };
}

function isPathEditChrome(el: Element | null | undefined): boolean {
  if (!el) return false;
  const id = el.id || "";
  if (
    id.startsWith("pathpointgrip_") ||
    id.startsWith("ctrlpointgrip_") ||
    id.startsWith("segline_")
  ) {
    return true;
  }
  if ((el.localName || "").toLowerCase() === "path") {
    return !el.closest?.(`#${SECTION_AXES_GROUP_ID}`);
  }
  return false;
}

function isBlankCanvasTarget(el: Element | null | undefined): boolean {
  if (!el) return true;
  if (isPathEditChrome(el)) return false;
  if (el.closest?.(`#${SECTION_AXES_GROUP_ID}`)) return true;
  const id = el.id || "";
  if (
    id === "svgroot" ||
    id === "svgcontent" ||
    id === "canvasBackground" ||
    id.startsWith("canvasBackground")
  ) {
    return true;
  }
  if (
    (el.localName || "").toLowerCase() === "rect" &&
    el.parentElement?.id === "canvasBackground"
  ) {
    return true;
  }
  return false;
}

/**
 * Disable SvgCanvas “second click → pathedit”, and stop leaving node-edit
 * when the click is on the path / edge / grips (only blank exits).
 */
/**
 * SvgCanvas free-resize scales via transform (stroke scales, circles look
 * elliptical) then mouseup remaps attrs. Keep a geom baseline so each move can
 * restore → let SvgCanvas scale → bake remapped attrs for a live preview.
 */
let resizePreviewHost: HTMLElement | null = null;
let resizeGeomBase: {
  el: Element;
  attrs: Record<string, string>;
} | null = null;

function forceCircleResizeAspect(ev: Event): void {
  if (!(ev instanceof MouseEvent) || ev.shiftKey) return;
  if (canvasMode() !== "resize") return;
  const sel = (canvas?.getSelectedElements?.() ?? []).find(
    (e): e is Element => !!e && e.nodeType === 1
  );
  if (!sel || (sel.localName || "").toLowerCase() !== "circle") return;
  try {
    Object.defineProperty(ev, "shiftKey", {
      configurable: true,
      get: () => true,
    });
  } catch {
    /* ignore — older engines may reject redefine */
  }
}

function restoreResizeGeomBase(): void {
  if (!resizeGeomBase) return;
  const { el, attrs } = resizeGeomBase;
  if (!el.isConnected) {
    resizeGeomBase = null;
    return;
  }
  writeGeomAttrsToElement(el, attrs);
}

function clearResizeGeomBase(): void {
  resizeGeomBase = null;
}

function onResizePreviewMouseMove(ev: Event): void {
  forceCircleResizeAspect(ev);
  if (canvasMode() !== "resize") return;
  // Restore pre-gesture geometry so SvgCanvas scale applies once per frame.
  restoreResizeGeomBase();
}

function onResizePreviewMouseUp(): void {
  clearResizeGeomBase();
}

function bakeResizePreviewFromSelection(): void {
  if (canvasMode() !== "resize") {
    clearResizeGeomBase();
    return;
  }
  const sel = (canvas?.getSelectedElements?.() ?? []).find(
    (e): e is Element => !!e && e.nodeType === 1
  );
  const el = resolveShapeElement(sel ?? null);
  if (!el) return;
  const tag = (el.localName || "").toLowerCase();
  if (!SECTION_SHAPE_EDIT_TAGS.has(tag)) return;

  if (!resizeGeomBase || resizeGeomBase.el !== el) {
    // First transition of the gesture — attrs are still the pre-scale base.
    resizeGeomBase = { el, attrs: readGeomAttrsFromElement(el) };
  }
  // Capture-phase mousemove already restored the baseline before SvgCanvas
  // applied this frame's scale — avoid a second DOM write here.

  if (bakeLiveResizePreview(el)) {
    canvas?.selectorManager?.requestSelector(el)?.resize();
  }
}

function bindResizeLivePreview(host: HTMLElement): void {
  unbindResizeLivePreview();
  resizePreviewHost = host;
  // Capture before SvgCanvas bubble listeners on the same container.
  host.addEventListener("mousemove", onResizePreviewMouseMove, true);
  host.addEventListener("mouseup", onResizePreviewMouseUp, true);
}

function unbindResizeLivePreview(): void {
  const host = resizePreviewHost;
  if (!host) return;
  host.removeEventListener("mousemove", onResizePreviewMouseMove, true);
  host.removeEventListener("mouseup", onResizePreviewMouseUp, true);
  resizePreviewHost = null;
  clearResizeGeomBase();
}

function installClickSelectPolicy(c: SvgCanvasHost): void {
  const pa = c.pathActions as
    | (NonNullable<SvgCanvasHost["pathActions"]> & {
        __svg3dxClickPolicy?: boolean;
        __svg3dxOrigToSelectMode?: (elem?: Element) => void;
      })
    | undefined;
  if (!pa || pa.__svg3dxClickPolicy) return;
  pa.__svg3dxClickPolicy = true;
  pa.select = () => {
    /* no-op: Studio enters node edit via double-click only */
  };
  pa.__svg3dxOrigToSelectMode = pa.toSelectMode?.bind(pa);
  pa.toSelectMode = (elem?: Element) => {
    const inSession =
      pathEditActive.value ||
      canvasMode() === "pathedit" ||
      !!pathEditSessionEl ||
      !!lastPathEditEl;
    // Keep edit when interacting with path chrome (grips / edges / path).
    if (inSession && elem && isPathEditChrome(elem)) {
      const pathEl =
        resolvePathElement(elem) ??
        (canvas?.getPathObj?.()?.elem as Element | undefined) ??
        lastPathEditEl;
      if (pathEl && canvasMode() !== "pathedit") {
        pa.toEditMode?.(pathEl);
        lastPathEditEl = pathEl;
        pathEditSessionEl = pathEl;
        pathEditActive.value = true;
      }
      // Click on edge / path body → highlight nearest segment (not leave).
      if (
        pathEl &&
        ((elem.id || "").startsWith("segline_") ||
          (elem.localName || "").toLowerCase() === "path")
      ) {
        highlightEdgeNearPointer(pathEl, elem);
      }
      return;
    }
    // Blank / programmatic clear → leave edit.
    const wasEdit = pathEditActive.value || canvasMode() === "pathedit";
    pa.__svg3dxOrigToSelectMode?.(elem);
    pathEditActive.value = false;
    pathEditSessionEl = null;
    if (isBlankCanvasTarget(elem) || !elem) {
      lastPathEditEl = null;
      addNodeFromPatheditArmed = false;
      addNodeArmedAtMs = 0;
    }
    if (wasEdit) flushPathEditGeometrySync();
  };
}

function resolvePathElement(t: Element | null): Element | null {
  if (!t) return null;
  if ((t.localName || "").toLowerCase() === "path") {
    if (t.closest?.(`#${SECTION_AXES_GROUP_ID}`)) return null;
    return t;
  }
  const id = t.id || "";
  if (id.startsWith("segline_")) {
    return (
      (canvasMode() === "pathedit" ? canvas?.getPathObj?.()?.elem : null) ??
      lastPathEditEl
    );
  }
  return null;
}

/** Highlight the segment under the pointer (or the clicked segline_N). */
function highlightEdgeNearPointer(
  pathEl: Element,
  target?: Element | null
): void {
  const pathObj = canvas?.getPathObj?.() as PathObjLike | null | undefined;
  if (!pathObj || pathObj.elem !== pathEl) return;
  const segId = target?.id || "";
  if (segId.startsWith("segline_")) {
    const idx = Number.parseInt(segId.slice("segline_".length), 10);
    if (Number.isFinite(idx)) {
      pathObj.selectPt(idx);
      return;
    }
  }
  const user = clientToSvgUser(lastPointerClient.x, lastPointerClient.y);
  if (!user) return;
  const vb = editorFrame?.section;
  const diag = vb ? Math.hypot(vb.width, vb.height) : 200;
  const maxDist = Math.max(8, diag * 0.05);
  const hit = findNearestPathSegment(pathObj, user.x, user.y);
  if (hit && hit.dist2 <= maxDist * maxDist) {
    pathObj.selectPt(hit.segIndex);
  }
}

/** Enter node-edit (grips) for a path. */
function enterPathEdit(pathEl: Element): void {
  if (!canvas?.pathActions?.toEditMode) return;
  if ((pathEl.localName || "").toLowerCase() !== "path") return;
  canvas.pathActions.toEditMode(pathEl);
  lastPathEditEl = pathEl;
  pathEditSessionEl = pathEl;
  pathEditActive.value = true;
  // Consumed: this dblclick entered edit; don't treat it as add.
  addNodeFromPatheditArmed = false;
  addNodeArmedAtMs = 0;
  const id = draftIdFromShape(pathEl);
  if (id) activateDraft(id);
}

/**
 * Remember whether the gesture started in node-edit.
 * Keep the arm across the second down of a double-click.
 */
function onPathEditPointerDownArm(ev: PointerEvent): void {
  if (ev.button !== 0) return;
  lastPointerClient = { x: ev.clientX, y: ev.clientY };
  if (canvasMode() === "pathedit" || pathEditActive.value) {
    addNodeFromPatheditArmed = true;
    addNodeArmedAtMs = performance.now();
    return;
  }
  if (
    addNodeFromPatheditArmed &&
    performance.now() - addNodeArmedAtMs <= ADD_NODE_ARM_MS
  ) {
    return;
  }
  addNodeFromPatheditArmed = false;
}

/** Mirror canvas selection → left tree (select mode and after mouseUp). */
function syncTreeFromCanvasSelection(): void {
  if (suppressCanvasSync || !canvas) return;
  if (canvasMode() === "pathedit" || pathEditActive.value) {
    const el = editingPathElement();
    const id = el ? draftIdFromShape(el) : null;
    if (id) activateDraft(id);
    return;
  }
  const live = (canvas.getSelectedElements?.() ?? []).filter(
    (e): e is Element => !!e && e.nodeType === 1
  );
  const id = draftIdFromSelectedElements(live);
  if (id) activateDraft(id);
  else if (!live.length) activateDraft("__section__");
}

/**
 * SvgCanvas leaves pathedit on non-grip mouseUp. After that runs, restore
 * node-edit when the click was on the path / edge / grips; blank stays out.
 * In select mode, keep the left tree in sync with the dashed selection.
 */
function onPathEditMouseUpKeep(ev: MouseEvent): void {
  if (ev.button !== 0) return;
  lastPointerClient = { x: ev.clientX, y: ev.clientY };
  const { clientX, clientY } = ev;
  const eventTarget = ev.target as Element | null;
  const hadEditSession =
    pathEditActive.value || !!pathEditSessionEl || !!lastPathEditEl;
  // After SvgCanvas mouseUp (select or pathedit).
  window.setTimeout(() => {
    if (hadEditSession) {
      const hit =
        document.elementFromPoint(clientX, clientY) || eventTarget;
      if (!isBlankCanvasTarget(hit)) {
        const onChrome =
          isPathEditChrome(hit) || !!resolvePathElement(hit);
        if (onChrome) {
          const pathEl =
            resolvePathElement(hit) ??
            (canvas?.getPathObj?.()?.elem as Element | undefined) ??
            lastPathEditEl;
          if (pathEl && canvas?.pathActions?.toEditMode) {
            if (canvasMode() !== "pathedit") {
              canvas.pathActions.toEditMode(pathEl);
            }
            lastPathEditEl = pathEl;
            pathEditSessionEl = pathEl;
            pathEditActive.value = true;
            const id = hit?.id || "";
            if (
              id.startsWith("segline_") ||
              (hit?.localName || "").toLowerCase() === "path"
            ) {
              highlightEdgeNearPointer(pathEl, hit);
            }
            syncTreeFromCanvasSelection();
            return;
          }
        }
      }
    }
    syncTreeFromCanvasSelection();
  }, 0);
}

/**
 * Double-click:
 * - from select → enter node edit (never add)
 * - from node edit on edge → add node at click
 * - on grip → SvgCanvas toggles straight/curve (stay in edit)
 */
function onPathEditDblClick(ev: MouseEvent): void {
  const armed =
    addNodeFromPatheditArmed &&
    performance.now() - addNodeArmedAtMs <= ADD_NODE_ARM_MS;
  addNodeFromPatheditArmed = false;
  addNodeArmedAtMs = 0;

  const t = ev.target as Element | null;
  if (!t) return;
  const id = t.id || "";
  // Grip dblclick: let SvgCanvas setSegType run; keep node-edit mode.
  if (id.startsWith("pathpointgrip_") || id.startsWith("ctrlpointgrip_")) {
    const pathEl =
      (canvas?.getPathObj?.()?.elem as Element | undefined) ?? lastPathEditEl;
    if (pathEl && canvasMode() !== "pathedit") {
      canvas?.pathActions?.toEditMode?.(pathEl);
      pathEditActive.value = true;
      pathEditSessionEl = pathEl;
      lastPathEditEl = pathEl;
    }
    return;
  }

  // Only add when the gesture started in node-edit — select dblclick enters.
  if (!armed) {
    const pathEl =
      resolvePathElement(t) ??
      canvas?.getSelectedElements?.()?.find(
        (el) => el && (el.localName || "").toLowerCase() === "path"
      ) ??
      null;
    if (!pathEl) return;
    ev.preventDefault();
    ev.stopPropagation();
    enterPathEdit(pathEl);
    return;
  }

  // Already in node-edit → add node on the clicked edge.
  const clickPath = resolvePathElement(t);
  const editPath =
    clickPath ??
    (canvas?.getPathObj?.()?.elem as Element | undefined) ??
    lastPathEditEl;
  if (!editPath) return;
  const onPath =
    id.startsWith("segline_") ||
    t === editPath ||
    editPath.contains(t) ||
    (t.localName || "").toLowerCase() === "path";
  if (!onPath) return;
  ev.preventDefault();
  ev.stopPropagation();
  lastPathEditEl = editPath;
  addPathNodeAtClick(editPath, ev.clientX, ev.clientY);
}

/**
 * Activate the edge under the click and insert a node at that position
 * (not SvgCanvas clonePathNode mid-point of the previously selected segment).
 */
function addPathNodeAtClick(
  pathEl: Element,
  clientX: number,
  clientY: number
): void {
  if (!canvas?.pathActions?.toEditMode) return;
  canvas.pathActions.toEditMode(pathEl);
  lastPathEditEl = pathEl;
  pathEditSessionEl = pathEl;
  pathEditActive.value = true;

  const pathObj = canvas.getPathObj?.() as PathObjLike | null | undefined;
  const user = clientToSvgUser(clientX, clientY);
  if (pathObj?.elem === pathEl && user) {
    // ~5% of the view diagonal, or at least 8 user units.
    const vb = editorFrame?.section;
    const diag = vb ? Math.hypot(vb.width, vb.height) : 200;
    const maxDist = Math.max(8, diag * 0.05);
    const added = addPathNodeAtPoint(pathObj, user.x, user.y, maxDist);
    if (added == null) {
      // Click too far from any edge — keep edit mode, no insert.
      return;
    }
  } else {
    // Fallback: mid-segment clone if hit-test unavailable.
    canvas.pathActions.clonePathNode?.();
    canvas.pathActions.toEditMode(pathEl);
  }

  // addPathNodeAtPoint already init()+selectPt; avoid toEditMode (it
  // re-selects first_seg and would drop the new node highlight).
  if (canvasMode() !== "pathedit") {
    canvas.pathActions.toEditMode(pathEl);
  }
  lastPathEditEl = pathEl;
  pathEditSessionEl = pathEl;
  pathEditActive.value = true;
  const id = draftIdFromShape(pathEl);
  if (id) activateDraft(id);
}

/** Remove the selected path node(s). */
function deletePathNode(): void {
  if (canvasMode() !== "pathedit") return;
  const el = editingPathElement();
  if (!el || !canvas?.pathActions) return;
  canvas.pathActions.deletePathNode?.();
  if (el.isConnected && canvasMode() === "pathedit") {
    canvas.pathActions.toEditMode?.(el);
    lastPathEditEl = el;
    pathEditSessionEl = el;
    pathEditActive.value = true;
    const id = draftIdFromShape(el);
    if (id) activateDraft(id);
  } else {
    syncPathEditActive();
  }
}

function nextShapeId(): string {
  return `shape-${++shapeSeq}`;
}

function destroyCanvas(opts?: { preserveView?: boolean }): void {
  unbindCanvasNavigation();
  unbindResizeLivePreview();
  if (propsRefreshRaf) {
    window.cancelAnimationFrame(propsRefreshRaf);
    propsRefreshRaf = 0;
  }
  if (liveAttrApplyRaf) {
    window.cancelAnimationFrame(liveAttrApplyRaf);
    liveAttrApplyRaf = 0;
  }
  canvas = null;
  ready.value = false;
  pathEditActive.value = false;
  pathEditSessionEl = null;
  lastPathEditEl = null;
  addNodeFromPatheditArmed = false;
  if (!opts?.preserveView) {
    editorFrame = null;
    navZoom = 1;
    navPanX = 0;
    navPanY = 0;
  }
  panActive = false;
  panStartClient = null;
  panStartPan = null;
  scaleBar.value = null;
  if (hostRef.value) {
    hostRef.value.classList.remove("is-panning");
    hostRef.value.innerHTML = "";
  }
}

function measureStage(): HTMLElement | null {
  const host = hostRef.value;
  if (!host) return null;
  return (
    (host.closest(".canvas-stage") as HTMLElement | null) ??
    host.parentElement
  );
}

function measureHost(): { w: number; h: number } {
  const el = measureStage() ?? hostRef.value;
  if (!el) return canvasSize.value;
  const w = Math.max(120, Math.floor(el.clientWidth));
  const h = Math.max(120, Math.floor(el.clientHeight));
  return { w, h };
}

/** Wait until destroy-on-close has mounted the dialog body and host has size. */
async function waitForHost(): Promise<HTMLElement | null> {
  for (let i = 0; i < 12; i++) {
    await nextTick();
    const host = hostRef.value;
    if (host) {
      const { w, h } = measureHost();
      if (w > 0 && h > 0) {
        canvasSize.value = { w, h };
        return host;
      }
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return hostRef.value;
}

function ensureSectionAxes(
  root: Element,
  frame: EditorFrame,
  zoomPxPerUnit: number
): void {
  root.querySelector(`#${SECTION_AXES_GROUP_ID}`)?.remove();
  const doc = root.ownerDocument;
  if (!doc) return;
  const tmp = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  // Origin fill radius is user-space; pass zoom so it stays fixed in CSS px.
  tmp.innerHTML = sectionAxesMarkupForFrame(frame, zoomPxPerUnit);
  const axes = tmp.firstElementChild;
  if (!axes) return;
  root.insertBefore(axes, root.firstChild);
}

function resizeSelectors(): void {
  if (!canvas?.selectorManager) return;
  for (const el of canvas.getSelectedElements?.() ?? []) {
    if (!el) continue;
    try {
      canvas.selectorManager.requestSelector(el)?.resize();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Camera over **unchanged SVG / section coordinates**.
 * - viewBox = section frame (minX minY w h) — numbers in the file stay as-is
 * - SvgCanvas grips assume (user×zoom) with viewBox origin 0; compensate with
 *   translate(-minX×z, -minY×z) on the selector layer
 * - Y-up is CSS on `#svgroot` (display only), flipping content + selectors together
 */
function applyCamera(hostW: number, hostH: number): void {
  if (!canvas || !editorFrame) return;
  const root = canvas.getSvgContent?.() as SVGSVGElement | null;
  if (!root) return;

  const { minX, minY, width, height } = editorFrame.section;
  const contentW = width;
  const contentH = height;
  canvas.contentW = contentW;
  canvas.contentH = contentH;

  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, navZoom));
  navZoom = z;
  // Rebuild axes after zoom clamp so the origin disk stays ~constant CSS px.
  ensureSectionAxes(root, editorFrame, z);
  canvas.setZoom?.(z);

  const laid = canvas.updateCanvas?.(hostW, hostH);
  const baseX =
    typeof laid === "object" && laid
      ? laid.x
      : (hostW - contentW * z) / 2;
  const baseY =
    typeof laid === "object" && laid
      ? laid.y
      : (hostH - contentH * z) / 2;
  const x = baseX + navPanX;
  const y = baseY + navPanY;
  const pw = contentW * z;
  const ph = contentH * z;

  root.setAttribute("x", String(x));
  root.setAttribute("y", String(y));
  root.setAttribute("width", String(pw));
  root.setAttribute("height", String(ph));
  // Keep section/SVG user space — do not rewrite path numbers.
  root.setAttribute("viewBox", `${minX} ${minY} ${width} ${height}`);
  root.removeAttribute("transform");

  // Grips use (ux·z, uy·z); with viewBox origin (minX,minY) the shape sits at
  // ((ux-minX)·z, …) — shift the selector layer by the same origin.
  const sel = canvas.selectorManager?.selectorParentGroup;
  sel?.setAttribute(
    "transform",
    `translate(${x},${y}) translate(${-minX * z},${-minY * z})`
  );

  const bg = root.ownerDocument?.getElementById("canvasBackground");
  if (bg) {
    bg.setAttribute("x", String(x));
    bg.setAttribute("y", String(y));
    bg.setAttribute("width", String(pw));
    bg.setAttribute("height", String(ph));
    bg.removeAttribute("transform");
  }

  resizeSelectors();
  updateScaleBar();
}

function resetCameraToFit(hostW: number, hostH: number): void {
  if (!editorFrame) return;
  const { contentW, contentH } = editorFrame;
  // Fit content into host with a little margin (like setBBoxZoom 0.85).
  const fit = Math.min(hostW / contentW, hostH / contentH) * 0.92;
  navZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, fit));
  navPanX = 0;
  navPanY = 0;
  applyCamera(hostW, hostH);
}

/** Live geometry bounds for one stamped shape element. */
function boundsFromLiveShape(el: Element): Bounds2D | null {
  const attrs = liveGeomAttrsFromElement(el);
  const tag = (el.localName || "").toLowerCase();
  const fromLive = boundsFromShapeXml(buildShapeXml(tag, attrs));
  if (fromLive) return fromLive;
  return boundsFromShapeEl(el);
}

/** Bounds for the current tree selection (one shape, or all under section). */
function boundsForSelection(id: string): Bounds2D | null {
  const root = canvas?.getSvgContent?.() as Element | null;
  if (id === "__section__") {
    if (root) {
      const liveBoxes = listContentShapes(root)
        .map((el) => boundsFromLiveShape(el))
        .filter((b): b is Bounds2D => !!b);
      const united = unionBounds(liveBoxes);
      if (united) return united;
    }
    const boxes = drafts.value
      .map((d) => boundsFromShapeXml(d.xml))
      .filter((b): b is Bounds2D => !!b);
    return unionBounds(boxes);
  }
  // Prefer live DOM (attrs may include baked pose); fall back to draft xml.
  const live = root
    ? listContentShapes(root).find(
        (n) => n.getAttribute(SHAPE_ID_ATTR) === id
      )
    : null;
  if (live) {
    const box = boundsFromLiveShape(live);
    if (box) return box;
  }
  const draft = drafts.value.find((d) => d.id === id);
  return draft ? boundsFromShapeXml(draft.xml) : null;
}

/**
 * Grow the session viewBox so `box` is not clipped (shapes may have moved
 * outside the open-time frame). Keeps existing coverage; only expands.
 */
function ensureFrameContains(box: Bounds2D): void {
  if (!editorFrame) return;
  const s = editorFrame.section;
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1);
  const pad = span * 0.08;
  const minX = Math.min(s.minX, box.minX - pad);
  const minY = Math.min(s.minY, box.minY - pad);
  const maxX = Math.max(s.minX + s.width, box.maxX + pad);
  const maxY = Math.max(s.minY + s.height, box.maxY + pad);
  const width = Math.max(maxX - minX, 1);
  const height = Math.max(maxY - minY, 1);
  if (
    minX === s.minX &&
    minY === s.minY &&
    width === s.width &&
    height === s.height
  ) {
    return;
  }
  editorFrame = {
    section: { minX, minY, width, height },
    contentW: width,
    contentH: height,
  };
}

/**
 * Like InteractHost `objectCenterInView`: true when the bounds center already
 * projects near the host center (NDC-ish ±0.85). Skip auto-frame in that case.
 */
function boundsCenterInView(box: Bounds2D): boolean {
  const host = hostRef.value;
  const root = canvas?.getSvgContent?.() as SVGSVGElement | null;
  const ctm = root?.getScreenCTM?.();
  if (!host || !root || !ctm) return false;
  const hr = host.getBoundingClientRect();
  if (hr.width <= 1 || hr.height <= 1) return false;

  const pt = root.createSVGPoint();
  pt.x = (box.minX + box.maxX) / 2;
  pt.y = (box.minY + box.maxY) / 2;
  const screen = pt.matrixTransform(ctm);
  if (![screen.x, screen.y].every(Number.isFinite)) return false;

  const nx = ((screen.x - hr.left) / hr.width) * 2 - 1;
  const ny = ((screen.y - hr.top) / hr.height) * 2 - 1;
  if (![nx, ny].every(Number.isFinite)) return false;
  return Math.abs(nx) <= 0.85 && Math.abs(ny) <= 0.85;
}

/**
 * Fit `box` into the host (margin) and center it. Uses getScreenCTM so CSS
 * Y-up flip is accounted for when correcting pan.
 */
function frameCameraToBounds(box: Bounds2D): void {
  if (!canvas || !editorFrame || !ready.value) return;
  const host = hostRef.value;
  const { w: hostW, h: hostH } = measureHost();
  if (!host || hostW <= 0 || hostH <= 0) return;

  ensureFrameContains(box);

  const bw = Math.max(box.maxX - box.minX, 1e-3);
  const bh = Math.max(box.maxY - box.minY, 1e-3);
  const fit = Math.min(hostW / bw, hostH / bh) * 0.85;
  navZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, fit));
  navPanX = 0;
  navPanY = 0;
  applyCamera(hostW, hostH);

  const root = canvas.getSvgContent?.() as SVGSVGElement | null;
  const ctm = root?.getScreenCTM?.();
  if (!root || !ctm) return;

  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const pt = root.createSVGPoint();
  pt.x = cx;
  pt.y = cy;
  const screen = pt.matrixTransform(ctm);
  const hr = host.getBoundingClientRect();
  const wantX = hr.left + hr.width / 2;
  const wantY = hr.top + hr.height / 2;
  // Match wheel-zoom / mid-button pan: CSS scaleY(-1) inverts attr-y vs screen-y.
  navPanX += wantX - screen.x;
  navPanY -= wantY - screen.y;
  applyCamera(hostW, hostH);
}

function frameSelectedIfEnabled(force = false): void {
  if (!force && !frameOnHighlight.value) return;
  // Flush live poses so union / single-shape bounds match what is on canvas.
  if (canvas) syncDraftsFromCanvas();
  const id = selectedId.value;
  const box = boundsForSelection(id);
  if (box) {
    // Already on-screen enough — leave the camera alone (same as 3D editor).
    if (!force && boundsCenterInView(box)) return;
    frameCameraToBounds(box);
    return;
  }
  // Empty section — fall back to the session paper.
  if (force) {
    const { w, h } = measureHost();
    resetCameraToFit(w, h);
  }
}

function onFrameOnHighlightToggle(): void {
  frameOnHighlight.value = !frameOnHighlight.value;
  if (frameOnHighlight.value) frameSelectedIfEnabled(true);
}

function onFrameGesturePointerDown(ev: PointerEvent): void {
  if (ev.button !== 0) return;
  frameGestureStart = { x: ev.clientX, y: ev.clientY };
  frameGestureMoved = false;
}

function onFrameGesturePointerMove(ev: PointerEvent): void {
  if (!frameGestureStart || (ev.buttons & 1) === 0) return;
  const dx = ev.clientX - frameGestureStart.x;
  const dy = ev.clientY - frameGestureStart.y;
  if (dx * dx + dy * dy > FRAME_GESTURE_SLOP_PX * FRAME_GESTURE_SLOP_PX) {
    frameGestureMoved = true;
    // Dragging / resizing — do not frame on release.
    pendingCanvasFrame = false;
  }
}

function onFrameGesturePointerUp(ev: PointerEvent): void {
  if (ev.button !== 0) return;
  const shouldFrame = pendingCanvasFrame && !frameGestureMoved;
  pendingCanvasFrame = false;
  frameGestureStart = null;
  frameGestureMoved = false;
  if (shouldFrame) frameSelectedIfEnabled();
}

function onFrameGesturePointerCancel(): void {
  pendingCanvasFrame = false;
  frameGestureStart = null;
  frameGestureMoved = false;
}

function onCanvasWheel(ev: WheelEvent): void {
  if (!canvas || !ready.value || !editorFrame) return;
  ev.preventDefault();
  ev.stopPropagation();
  const goingIn = ev.deltaY < 0;
  const factor = goingIn ? ZOOM_WHEEL_FACTOR : 1 / ZOOM_WHEEL_FACTOR;
  const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, navZoom * factor));
  if (next === navZoom) return;

  // Zoom about cursor: keep the editor-user point under the pointer fixed.
  const root = canvas.getSvgContent?.() as SVGSVGElement | null;
  if (!root) {
    navZoom = next;
    applyCamera(canvasSize.value.w, canvasSize.value.h);
    return;
  }
  const ctm = root.getScreenCTM();
  if (!ctm) {
    navZoom = next;
    applyCamera(canvasSize.value.w, canvasSize.value.h);
    return;
  }
  const pt = root.createSVGPoint();
  pt.x = ev.clientX;
  pt.y = ev.clientY;
  const user = pt.matrixTransform(ctm.inverse());
  navZoom = next;
  const { w: hostW, h: hostH } = canvasSize.value;
  // Apply zoom first, then correct pan so the same user point stays under the
  // cursor — works with CSS Y-up flip on `#svgroot` (getScreenCTM includes it).
  applyCamera(hostW, hostH);
  const ctm2 = root.getScreenCTM?.();
  if (ctm2) {
    const pt2 = root.createSVGPoint();
    pt2.x = user.x;
    pt2.y = user.y;
    const screen = pt2.matrixTransform(ctm2);
    // `#svgroot` CSS scaleY(-1): +navPanY moves content visually up.
    navPanX += ev.clientX - screen.x;
    navPanY -= ev.clientY - screen.y;
    applyCamera(hostW, hostH);
  }
}

function onCanvasPointerDown(ev: PointerEvent): void {
  if (!canvas || !ready.value) return;
  if (ev.button !== 1) return;
  ev.preventDefault();
  ev.stopPropagation();
  panActive = true;
  panStartClient = { x: ev.clientX, y: ev.clientY };
  panStartPan = { x: navPanX, y: navPanY };
  hostRef.value?.classList.add("is-panning");
  try {
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  } catch {
    /* ignore */
  }
}

function onCanvasPointerMove(ev: PointerEvent): void {
  if (panActive && panStartClient && panStartPan) {
    ev.preventDefault();
    navPanX = panStartPan.x + (ev.clientX - panStartClient.x);
    // CSS Y-up flip inverts attribute-y vs screen-y — invert pan delta.
    navPanY = panStartPan.y - (ev.clientY - panStartClient.y);
    applyCamera(canvasSize.value.w, canvasSize.value.h);
    return;
  }
  // Path-node drag does not emit `changed` until mouseUp — refresh attrs live.
  if (
    ev.buttons === 1 &&
    (pathEditActive.value || canvasMode() === "pathedit")
  ) {
    schedulePropsRefreshFromLive();
  }
}

function endCanvasPan(ev: PointerEvent): void {
  if (!panActive) return;
  if (ev.button !== 1 && ev.type !== "pointercancel") return;
  panActive = false;
  panStartClient = null;
  panStartPan = null;
  hostRef.value?.classList.remove("is-panning");
  try {
    (ev.currentTarget as HTMLElement).releasePointerCapture(ev.pointerId);
  } catch {
    /* ignore */
  }
}

function onCanvasAuxClick(ev: MouseEvent): void {
  // Block middle-click autoscroll / default.
  if (ev.button === 1) {
    ev.preventDefault();
    ev.stopPropagation();
  }
}

function bindCanvasNavigation(host: HTMLElement): void {
  unbindCanvasNavigation();
  navBoundHost = host;
  host.addEventListener("wheel", onCanvasWheel, { passive: false });
  host.addEventListener("pointerdown", onCanvasPointerDown);
  host.addEventListener("pointermove", onCanvasPointerMove);
  host.addEventListener("pointerup", endCanvasPan);
  host.addEventListener("pointercancel", endCanvasPan);
  host.addEventListener("auxclick", onCanvasAuxClick);
  host.addEventListener("pointerdown", onPathEditPointerDownArm, true);
  host.addEventListener("mouseup", onPathEditMouseUpKeep, false);
  host.addEventListener("dblclick", onPathEditDblClick, true);
  // Capture before SvgCanvas so we know a press is in progress when `selected` fires.
  host.addEventListener("pointerdown", onFrameGesturePointerDown, true);
  host.addEventListener("pointermove", onFrameGesturePointerMove, true);
  host.addEventListener("pointerup", onFrameGesturePointerUp, true);
  host.addEventListener("pointercancel", onFrameGesturePointerCancel, true);
}

function unbindCanvasNavigation(): void {
  const host = navBoundHost;
  if (!host) return;
  host.removeEventListener("wheel", onCanvasWheel);
  host.removeEventListener("pointerdown", onCanvasPointerDown);
  host.removeEventListener("pointermove", onCanvasPointerMove);
  host.removeEventListener("pointerup", endCanvasPan);
  host.removeEventListener("pointercancel", endCanvasPan);
  host.removeEventListener("auxclick", onCanvasAuxClick);
  host.removeEventListener("pointerdown", onPathEditPointerDownArm, true);
  host.removeEventListener("mouseup", onPathEditMouseUpKeep, false);
  host.removeEventListener("dblclick", onPathEditDblClick, true);
  host.removeEventListener("pointerdown", onFrameGesturePointerDown, true);
  host.removeEventListener("pointermove", onFrameGesturePointerMove, true);
  host.removeEventListener("pointerup", onFrameGesturePointerUp, true);
  host.removeEventListener("pointercancel", onFrameGesturePointerCancel, true);
  pendingCanvasFrame = false;
  frameGestureStart = null;
  frameGestureMoved = false;
  navBoundHost = null;
}

async function mountCanvas(opts?: { preserveView?: boolean }): Promise<void> {
  const preserveView = opts?.preserveView === true;
  const keptZoom = navZoom;
  const keptPanX = navPanX;
  const keptPanY = navPanY;
  destroyCanvas({ preserveView });
  error.value = "";
  const host = await waitForHost();
  if (!host) {
    error.value = t("app.shapeEditorLoadFailed");
    return;
  }
  const { w, h } = measureHost();
  canvasSize.value = { w, h };
  // Explicit pixel host so SvgCanvas layout is not fought by CSS % stretch.
  host.style.width = `${w}px`;
  host.style.height = `${h}px`;
  try {
    // Stroke = default solid fill blue; fill none — profiles are contours.
    const strokeHex = DEFAULT_FILL_HEX.replace(/^#/, "");
    canvas = new SvgCanvas(host, {
      initFill: { color: "FFFFFF", opacity: 0 },
      initStroke: { color: strokeHex, opacity: 1, width: 2 },
      initOpacity: 1,
      dimensions: [w, h],
      baseUnit: "px",
    }) as SvgCanvasHost;
    if (textRef.value) {
      canvas.textActions?.setInputElem?.(textRef.value);
    }
    // Keep one view frame for the session so remount / property edits don't
    // jump the camera (coordinates themselves are never rewritten).
    const canvasXmls = drafts.value.map((d) => draftXmlForCanvas(d.xml));
    if (!editorFrame) {
      const joined =
        canvasXmls.join("\n") ||
        '<rect x="0" y="0" width="100" height="100"/>';
      editorFrame = buildEditorFrame(joined, w / Math.max(h, 1));
    }
    const svg = wrapShapesInSvg(canvasXmls, [w, h], { frame: editorFrame });
    const ok = canvas.setSvgString(svg, true);
    if (!ok) {
      error.value = t("app.shapeEditorLoadFailed");
      destroyCanvas();
      return;
    }
    canvas.setBackground?.(themeCanvasBg());
    if (preserveView) {
      navZoom = keptZoom;
      navPanX = keptPanX;
      navPanY = keptPanY;
      applyCamera(w, h);
    } else {
      resetCameraToFit(w, h);
    }
    applyProfilePresentation();
    installClickSelectPolicy(canvas);
    canvas.setMode("select");
    canvas.bind("changed", onCanvasChanged);
    canvas.bind("selected", onCanvasSelected);
    canvas.bind("transition", onCanvasTransition);
    bindCanvasNavigation(host);
    bindResizeLivePreview(host);
    ready.value = true;
  } catch (e) {
    console.error(e);
    error.value = t("app.shapeEditorLoadFailed");
    destroyCanvas();
  }
}

/** Live content shapes in document order (excludes axes chrome). */
function listContentShapes(root: Element): Element[] {
  return Array.from(
    root.querySelectorAll("path,circle,ellipse,rect,polygon,polyline,text")
  ).filter((n) => {
    const node = n as Element;
    return (
      node.parentElement?.localName !== "defs" &&
      !node.closest(`#${SECTION_AXES_GROUP_ID}`) &&
      !node.closest(`[${SECTION_TEXT_OUTLINE_ATTR}]`)
    );
  }) as Element[];
}

/** Stamp draft ids onto live DOM so selection survives pathedit / grips. */
function stampShapeIds(): void {
  const root = canvas?.getSvgContent?.() as Element | null;
  if (!root) return;
  const shapes = listContentShapes(root);
  for (let i = 0; i < shapes.length; i++) {
    const draft = drafts.value[i];
    const el = shapes[i]!;
    if (draft) el.setAttribute(SHAPE_ID_ATTR, draft.id);
    else el.removeAttribute(SHAPE_ID_ATTR);
  }
}

function activateDraft(id: string): void {
  selectedId.value = id;
  actived.value = [id];
}

/** Match Studio / viewer default solid color; no fill (contour only). */
function applyProfilePresentation(): void {
  const root = canvas?.getSvgContent?.();
  if (!root) return;
  for (const el of listContentShapes(root)) {
    const tag = (el.localName || "").toLowerCase();
    if (tag === "text") {
      // Bake drag / display flip into x,y before the upright transform is rewritten.
      bakeSectionTextCanvasPose(el);
      el.setAttribute("fill", DEFAULT_FILL_HEX);
      el.setAttribute("stroke", "none");
      if (paintSectionTextOutlines(el)) {
        el.removeAttribute("transform");
        continue;
      }
      el.setAttribute("fill-opacity", "1");
      applySectionTextUprightDisplay(el);
      continue;
    }
    el.setAttribute("fill", "none");
    el.setAttribute("fill-opacity", "0");
    el.setAttribute("stroke", DEFAULT_FILL_HEX);
    el.setAttribute("stroke-width", "2");
    el.setAttribute("stroke-opacity", "1");
    // Cosmetic outline only — keep ~2 CSS px regardless of pan/zoom.
    el.setAttribute("vector-effect", "non-scaling-stroke");
  }
  stampShapeIds();
}

function canvasMode(): string {
  const c = canvas as SvgCanvasHost & {
    getMode?: () => string;
    getCurrentMode?: () => string;
  };
  return c?.getMode?.() ?? c?.getCurrentMode?.() ?? "";
}

/** Walk up / down (or map grips) to a stamped section shape element. */
function resolveShapeElement(el: Element | null | undefined): Element | null {
  if (!el) return null;
  if (el.closest?.(`#${SECTION_AXES_GROUP_ID}`)) return null;
  let cur: Element | null = el;
  while (cur) {
    const tag = (cur.localName || "").toLowerCase();
    if (
      SECTION_SHAPE_EDIT_TAGS.has(tag) &&
      !cur.closest(`#${SECTION_AXES_GROUP_ID}`)
    ) {
      return cur;
    }
    const stamped = cur.getAttribute?.(SHAPE_ID_ATTR);
    if (stamped) return cur;
    cur = cur.parentElement;
  }
  // Selection may target a wrapper / content root — look for a child shape.
  const stampedChild = el.querySelector?.(`[${SHAPE_ID_ATTR}]`);
  if (stampedChild) return stampedChild;
  for (const tag of SECTION_SHAPE_EDIT_TAGS) {
    const found = el.querySelector?.(tag);
    if (found && !found.closest(`#${SECTION_AXES_GROUP_ID}`)) return found;
  }
  return null;
}

function draftIdFromShape(el: Element | null): string | null {
  if (!el) return null;
  let stamped = el.getAttribute(SHAPE_ID_ATTR);
  if (stamped && drafts.value.some((d) => d.id === stamped)) return stamped;
  // Stamps can be missing after SvgCanvas rewrites nodes — refresh and retry.
  stampShapeIds();
  stamped = el.getAttribute(SHAPE_ID_ATTR);
  if (stamped && drafts.value.some((d) => d.id === stamped)) return stamped;
  const root = canvas?.getSvgContent?.() as Element | null;
  if (!root) return null;
  const shapes = listContentShapes(root);
  let idx = shapes.indexOf(el);
  if (idx < 0) {
    // Identity may differ after canvas clones; match by stamp or tag+index.
    idx = shapes.findIndex(
      (s) => s.getAttribute(SHAPE_ID_ATTR) && s === el
    );
  }
  if (idx < 0 && shapes.length === 1) idx = 0;
  return idx >= 0 ? drafts.value[idx]?.id ?? null : null;
}

function themeCanvasBg(): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--td-bg-color-container")
    .trim();
  return raw || "#ffffff";
}

/** rAF id for live attribute panel refresh while dragging. */
let propsRefreshRaf = 0;

/**
 * Push live canvas geometry into the right-hand attribute panel without
 * calling getSvgString (safe during pathedit grips).
 */
function refreshPropsFromLiveShape(): void {
  if (suppressCanvasSync || !canvas) return;
  const id = selectedId.value;
  if (!id || id === "__section__") return;

  const root = canvas.getSvgContent?.() as Element | null;
  let el =
    (root &&
      listContentShapes(root).find(
        (n) => n.getAttribute(SHAPE_ID_ATTR) === id
      )) ||
    null;
  if (!el && (pathEditActive.value || canvasMode() === "pathedit")) {
    el = editingPathElement();
  }
  if (!el) {
    const live = (canvas.getSelectedElements?.() ?? []).find(
      (e): e is Element => !!e && e.nodeType === 1
    );
    el = resolveShapeElement(live ?? null);
  }
  if (!el) return;

  const tag = (el.localName || "").toLowerCase();
  if (!SECTION_SHAPE_EDIT_TAGS.has(tag)) return;
  // Include ephemeral move/resize transforms so the panel tracks grip drags.
  const live = liveGeomAttrsFromElement(el);
  if (tag === "path") {
    const d = live.d ?? "";
    if (serializePathD(pathSegDraft.value) === d && attrDraft.value.d === d) {
      return;
    }
    attrDraft.value = { ...attrDraft.value, ...live, d };
    pathSegDraft.value = parsePathD(d);
    return;
  }
  let changed = false;
  const next = { ...attrDraft.value };
  // While resizing, always mirror live numbers (skip expr re-eval cost).
  const resizing = canvasMode() === "resize";
  for (const name of geomAttrsForTag(tag)) {
    const v = live[name];
    if (v == null) continue;
    if (!resizing) {
      const cur = next[name];
      // Keep authored expressions that still resolve to the live number.
      if (cur && !isPlainNumberAttr(cur)) {
        const ev = evalAttrToken(cur);
        if (
          ev != null &&
          Number.isFinite(Number(ev)) &&
          Number.isFinite(Number(v)) &&
          Math.abs(Number(ev) - Number(v)) <=
            1e-6 * Math.max(1, Math.abs(Number(ev)), Math.abs(Number(v)))
        ) {
          continue;
        }
      }
    }
    if (next[name] !== v) {
      next[name] = v;
      changed = true;
    }
  }
  if (changed) attrDraft.value = next;
}

function schedulePropsRefreshFromLive(): void {
  if (propsRefreshRaf) return;
  propsRefreshRaf = window.requestAnimationFrame(() => {
    propsRefreshRaf = 0;
    refreshPropsFromLiveShape();
  });
}

function onCanvasChanged(): void {
  if (suppressCanvasSync) return;
  // Defer draft sync while grips are live — getSvgString/stamp mid-edit
  // desyncs display from pathedit and caused “ghost add-node” mixed state.
  // Still refresh the attribute panel from the live path `d`.
  if (canvasMode() === "pathedit") {
    pathEditActive.value = true;
    pathEditSessionEl = editingPathElement() ?? pathEditSessionEl;
    if (pathEditSessionEl) lastPathEditEl = pathEditSessionEl;
    const id = pathEditSessionEl
      ? draftIdFromShape(pathEditSessionEl)
      : null;
    if (id) activateDraft(id);
    schedulePropsRefreshFromLive();
    return;
  }
  applyProfilePresentation();
  // Pull editor geometry back to section-space drafts (fixed session frame).
  syncDraftsFromCanvas();
  if (editorFrame) {
    const root = canvas?.getSvgContent?.() as Element | null;
    if (root) ensureSectionAxes(root, editorFrame, navZoom);
  }
  resizeSelectors();
  syncPathEditActive();
  schedulePropsRefreshFromLive();
}

/** Select-mode drag/resize: attrs bake on mouseUp; refresh during transition too. */
function onCanvasTransition(): void {
  if (suppressCanvasSync) return;
  // Any live transform means this was not a click — cancel deferred frame.
  pendingCanvasFrame = false;
  frameGestureMoved = true;
  // Remap resize transform → geom attrs each frame (stroke stays stable).
  bakeResizePreviewFromSelection();
  const root = canvas?.getSvgContent?.() as Element | null;
  if (root) followSectionTextOutlines(root);
  schedulePropsRefreshFromLive();
}

function draftIdFromSelectedElements(
  elems: Array<Element | null | undefined>
): string | null {
  for (const raw of elems) {
    if (!raw || raw.nodeType !== 1) continue;
    const shape = resolveShapeElement(raw);
    const id = draftIdFromShape(shape);
    if (id) return id;
  }
  return null;
}

function onCanvasSelected(elems: Element[] | Element | null | undefined): void {
  if (suppressCanvasSync) return;
  // SvgCanvas may pass a sparse array; pathedit often passes path grips instead
  // of the path, and clearSelection passes [] when entering pathedit.
  const list = Array.isArray(elems)
    ? elems.filter((e): e is Element => !!e && e.nodeType === 1)
    : elems && (elems as Element).nodeType === 1
      ? [elems as Element]
      : [];

  const wasPathedit = pathEditActive.value;
  syncPathEditActive();

  // toEditMode clearSelection: keep the path draft selected in the tree.
  if (canvasMode() === "pathedit" || (wasPathedit && !list.length)) {
    const el = editingPathElement();
    const sessionId =
      (el ? draftIdFromShape(el) : null) ??
      (selectedId.value !== "__section__" ? selectedId.value : null) ??
      drafts.value.find((d) => d.tag === "path")?.id ??
      null;
    if (sessionId && drafts.value.some((d) => d.id === sessionId)) {
      activateDraft(sessionId);
      return;
    }
  }

  // Prefer event payload; fall back to live canvas selection (event can be
  // empty/non-shape while the dashed selector is still on a path).
  const live = (canvas?.getSelectedElements?.() ?? []).filter(
    (e): e is Element => !!e && e.nodeType === 1
  );
  const id =
    draftIdFromSelectedElements(list) ?? draftIdFromSelectedElements(live);
  if (id) {
    const shape =
      resolveShapeElement(list[0]) ?? resolveShapeElement(live[0]) ?? null;
    if (lastPathEditEl && shape && shape !== lastPathEditEl) {
      lastPathEditEl = null;
    }
    activateDraft(id);
    if (ignoreCanvasSelectionFrame) return;
    // While primary button is down, wait for click (pointerup without drag).
    // Framing on mousedown stacks with move/resize and breaks drag deltas.
    if (frameGestureStart) pendingCanvasFrame = true;
    else frameSelectedIfEnabled();
    return;
  }

  // Only clear tree selection when the canvas selection is truly empty.
  if (!list.length && !live.length) {
    activateDraft("__section__");
    pendingCanvasFrame = false;
  }
}

function syncDraftsFromCanvas(): void {
  if (!canvas) return;
  const next = extractShapesFromSvg(canvas.getSvgString());
  const prev = drafts.value;
  drafts.value = next.map((s, i) => {
    const prior = prev[i];
    const id = prior?.id ?? nextShapeId();
    if (!prior) return { ...s, id };
    return {
      id,
      tag: s.tag,
      xml: mergeShapeXmlPreservingExprs(prior.xml, s.xml, evalAttrToken),
    };
  });
  stampShapeIds();
  if (
    selectedId.value !== "__section__" &&
    !drafts.value.some((d) => d.id === selectedId.value)
  ) {
    activateDraft("__section__");
  } else if (selectedId.value !== "__section__") {
    actived.value = [selectedId.value];
  }
}

/** Mirror tree selection onto the SvgCanvas dashed selector / grips. */
function syncCanvasSelectionToDraft(id: string): void {
  if (!canvas) return;
  const c = canvas as SvgCanvasHost & {
    clearSelection?: () => void;
    addToSelection?: (els: Element[], showGrips?: boolean) => void;
    selectOnly?: (els: Element[], showGrips?: boolean) => void;
    setMode?: (mode: string) => void;
  };
  if (id === "__section__") {
    try {
      if (canvasMode() === "pathedit") {
        c.pathActions?.toSelectMode?.();
        c.setMode?.("select");
        syncPathEditActive();
      }
      c.clearSelection?.();
    } catch {
      /* ignore */
    }
    return;
  }
  const root = canvas.getSvgContent?.() as Element | null;
  if (!root) return;
  const el = listContentShapes(root).find(
    (n) => n.getAttribute(SHAPE_ID_ATTR) === id
  );
  if (!el) return;
  ignoreCanvasSelectionFrame = true;
  try {
    if (c.selectOnly) c.selectOnly([el], true);
    else {
      c.clearSelection?.();
      c.addToSelection?.([el], true);
    }
  } catch {
    /* ignore */
  } finally {
    ignoreCanvasSelectionFrame = false;
  }
}

async function remountFromDrafts(): Promise<void> {
  suppressCanvasSync = true;
  await mountCanvas({ preserveView: true });
  suppressCanvasSync = false;
  // Remount clears SvgCanvas selection — restore to match the tree.
  syncCanvasSelectionToDraft(selectedId.value);
}

/** Push authored shape attrs onto the live canvas element (no full remount). */
function applyAuthoredXmlToCanvasShape(
  id: string,
  authoredXml: string
): boolean {
  if (!canvas) return false;
  const root = canvas.getSvgContent?.() as Element | null;
  if (!root) return false;
  const el = listContentShapes(root).find(
    (n) => n.getAttribute(SHAPE_ID_ATTR) === id
  );
  if (!el) return false;
  const tag = (el.localName || "").toLowerCase();
  const evaluated = parseElementAttrs(draftXmlForCanvas(authoredXml));
  for (const name of geomAttrsForTag(tag)) {
    const v = evaluated[name];
    if (v != null && v !== "") el.setAttribute(name, v);
    else el.removeAttribute(name);
  }
  if (tag === "text") {
    el.textContent = evaluated.__textBody ?? "";
  }
  // Drop the canvas transform before rewriting y. The text display flip is
  // built from the previous baseline; baking it after y changes mirrors the pose.
  el.removeAttribute("transform");
  el.setAttribute(SHAPE_ID_ATTR, id);
  applyProfilePresentation();
  try {
    canvas.selectorManager?.requestSelector(el)?.resize();
  } catch {
    /* ignore */
  }
  return true;
}

function onTreeActive(vals: Array<string | number | bigint>): void {
  const id = String(vals[0] ?? "__section__");
  activateDraft(id);
  syncCanvasSelectionToDraft(id);
  frameSelectedIfEnabled();
}

function addShape(kind: string): void {
  const snippet =
    SECTION_SHAPE_SNIPPETS[kind as keyof typeof SECTION_SHAPE_SNIPPETS];
  if (!snippet) return;
  // Flush live canvas poses (incl. unbaked drag transforms) before remount.
  syncDraftsFromCanvas();
  const tag = kind.replace(/^svg-/, "");
  const id = nextShapeId();
  drafts.value = [...drafts.value, { id, tag, xml: snippet.trim() }];
  selectedId.value = id;
  actived.value = [id];
  void remountFromDrafts().then(() => frameSelectedIfEnabled());
}

function removeShape(id: string): void {
  syncDraftsFromCanvas();
  drafts.value = drafts.value.filter((d) => d.id !== id);
  selectedId.value = "__section__";
  actived.value = ["__section__"];
  void remountFromDrafts();
}

/** In-dialog clipboard for section profile shapes (session-local). */
type ShapeClipboard = { tag: string; xml: string };
let shapeClipboard: ShapeClipboard | null = null;
const shapeClipboardEpoch = ref(0);

function copySelectedShape(): boolean {
  const id = selectedId.value;
  if (!id || id === "__section__") return false;
  syncDraftsFromCanvas();
  const d = drafts.value.find((row) => row.id === id);
  if (!d) return false;
  shapeClipboard = { tag: d.tag, xml: d.xml };
  shapeClipboardEpoch.value += 1;
  return true;
}

function cutSelectedShape(): boolean {
  const id = selectedId.value;
  if (!copySelectedShape()) return false;
  removeShape(id);
  return true;
}

function pasteShape(): boolean {
  if (!shapeClipboard) return false;
  syncDraftsFromCanvas();
  const id = nextShapeId();
  // Flat section tree: always append under the section root (last child).
  drafts.value = [
    ...drafts.value,
    { id, tag: shapeClipboard.tag, xml: shapeClipboard.xml },
  ];
  selectedId.value = id;
  actived.value = [id];
  void remountFromDrafts().then(() => frameSelectedIfEnabled());
  return true;
}

function sectionShapeIcon(kind: string): Component {
  switch (kind) {
    case "svg-circle":
      return SvgCircleIcon;
    case "svg-rect":
      return SvgRectIcon;
    case "svg-ellipse":
      return SvgEllipseIcon;
    case "svg-polygon":
      return SvgPolygonIcon;
    case "svg-path":
    default:
      return PathIcon;
  }
}

function pathInsertMenuOptions(items: PathInsertMenuItem[]): DropdownOption[] {
  return items.map((p) => ({
    content: locale.value === "zh" ? p.labelZh : p.labelEn,
    value: p.kind,
    prefixIcon: menuPrefixIcon(sectionShapeIcon(p.kind)),
  }));
}

function pasteMenuOption(): DropdownOption {
  void shapeClipboardEpoch.value;
  const label = t("app.paste");
  return {
    content: menuContentWithShortcut(label, pasteShortcut),
    label,
    value: "paste",
    disabled: !shapeClipboard,
    prefixIcon: menuPrefixIcon(FilePasteIcon),
  };
}

/** Flat insert menu — no nested “2D shapes” group; modes belong on the canvas. */
const sectionRootMoreOptions = computed<DropdownOption[]>(() => {
  const opts = pathInsertMenuOptions(SECTION_SHAPE_MENU);
  markLastDivider(opts);
  opts.push(pasteMenuOption());
  return opts;
});

const shapeMoreOptions = computed<DropdownOption[]>(() => {
  void shapeClipboardEpoch.value;
  const copyLabel = t("app.copy");
  const cutLabel = t("app.cut");
  const deleteLabel = t("app.deleteNode");
  const clip: DropdownOption[] = [
    {
      content: menuContentWithShortcut(copyLabel, copyShortcut),
      label: copyLabel,
      value: "copy",
      prefixIcon: menuPrefixIcon(FileCopyIcon),
    },
    {
      content: menuContentWithShortcut(cutLabel, cutShortcut),
      label: cutLabel,
      value: "cut",
      prefixIcon: menuPrefixIcon(CutIcon),
    },
    pasteMenuOption(),
  ];
  markLastDivider(clip);
  return [
    ...clip,
    {
      content: menuContentWithShortcut(deleteLabel, deleteShortcut),
      label: deleteLabel,
      value: "delete",
      theme: "error",
      prefixIcon: menuPrefixIcon(DeleteIcon),
    },
  ];
});

function onRootMoreClick(item: { value?: string | number | object }): void {
  const value = item?.value;
  if (typeof value !== "string") return;
  if (value === "paste") {
    pasteShape();
    return;
  }
  if (value.startsWith("svg-")) addShape(value);
}

function onShapeMoreClick(
  shapeId: string,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (value === "delete") {
    removeShape(shapeId);
    return;
  }
  // Menu is on a shape row — ensure that shape is active for clipboard ops.
  if (selectedId.value !== shapeId) {
    activateDraft(shapeId);
  }
  if (value === "copy") copySelectedShape();
  else if (value === "cut") cutSelectedShape();
  else if (value === "paste") pasteShape();
}

/** Header smart toolbar: same actions as the tree row “…” menus. */
const smartToolbarRevision = computed(
  () =>
    `${selectedId.value}|${drafts.value.length}|${shapeClipboardEpoch.value}|${locale.value}`
);

function resolveProfileSmartToolbar(
  path: string | null
): SmartToolbarSpec {
  const id = path ?? selectedId.value;
  if (id === "__section__") {
    return {
      mode: "menu",
      options: sectionRootMoreOptions.value,
      onClick: onRootMoreClick,
    };
  }
  if (id && drafts.value.some((d) => d.id === id)) {
    return {
      mode: "menu",
      options: shapeMoreOptions.value,
      onClick: (item) => onShapeMoreClick(id, item),
    };
  }
  return { mode: "none" };
}

function isProfileShortcutFieldTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el?.closest?.(
    "input, textarea, select, [contenteditable='true']"
  );
}

/** Steal C/X/V/Del from EditView while this dialog is open. */
function onProfileKeydown(e: KeyboardEvent): void {
  if (!props.visible) return;
  if (isProfileShortcutFieldTarget(e.target)) return;

  const mod = e.ctrlKey || e.metaKey;
  if (!mod && !e.altKey && !e.shiftKey && e.key === "Delete") {
    e.preventDefault();
    e.stopImmediatePropagation();
    // Path node-edit: Del removes the highlighted grip, not the whole contour.
    if (pathEditActive.value || canvasMode() === "pathedit") {
      deletePathNode();
      return;
    }
    if (selectedId.value === "__section__") return;
    removeShape(selectedId.value);
    return;
  }

  if (!mod || e.altKey || e.shiftKey) return;
  const key = e.key.toLowerCase();
  if (key === "c") {
    if (selectedId.value === "__section__") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    copySelectedShape();
  } else if (key === "x") {
    if (selectedId.value === "__section__") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cutSelectedShape();
  } else if (key === "v") {
    if (!shapeClipboard) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pasteShape();
  }
}

function buildSelectedAttrsXml(): { id: string; xml: string } | null {
  const d = selectedDraft.value;
  if (!d) return null;
  const attrs = { ...attrDraft.value };
  if (d.tag === "path") {
    attrs.d = serializePathD(pathSegDraft.value);
  }
  return { id: d.id, xml: buildShapeXml(d.tag, attrs) };
}

/** Live canvas paint from the attr panel (no draft sync / remount). */
let liveAttrApplyRaf = 0;
function scheduleLiveCanvasFromAttrs(): void {
  if (liveAttrApplyRaf) return;
  liveAttrApplyRaf = window.requestAnimationFrame(() => {
    liveAttrApplyRaf = 0;
    if (!canvas || suppressCanvasSync) return;
    const built = buildSelectedAttrsXml();
    if (!built) return;
    applyAuthoredXmlToCanvasShape(built.id, built.xml);
  });
}

function commitSelectedAttrs(): void {
  const d = selectedDraft.value;
  if (!d) return;
  const built = buildSelectedAttrsXml();
  if (!built) return;
  const { id, xml } = built;
  if (xml === d.xml) {
    // Still push to canvas — live draft may already match while DOM lags.
    applyAuthoredXmlToCanvasShape(id, xml);
    return;
  }
  // Keep sibling poses that still sit on canvas drag transforms.
  suppressAttrSeed = true;
  try {
    syncDraftsFromCanvas();
    drafts.value = drafts.value.map((row) =>
      row.id === id ? { ...row, xml } : row
    );
  } finally {
    suppressAttrSeed = false;
  }
  // Prefer in-place update — full remount after every blur made grip drags janky.
  if (!applyAuthoredXmlToCanvasShape(id, xml)) {
    void remountFromDrafts();
  }
}

function setAttrDraft(name: string, value: string): void {
  attrDraft.value = { ...attrDraft.value, [name]: value };
  scheduleLiveCanvasFromAttrs();
}

function xyAttrValue(names: [string, string]): string {
  const x = attrDraft.value[names[0]] ?? "";
  const y = attrDraft.value[names[1]] ?? "";
  return `${x} ${y}`.trim();
}

function setXyAttrValue(names: [string, string], raw: string): void {
  const parts = raw.trim().split(/[\s,]+/);
  attrDraft.value = {
    ...attrDraft.value,
    [names[0]]: parts[0] ?? "",
    [names[1]]: parts[1] ?? "",
  };
  scheduleLiveCanvasFromAttrs();
}

function pathPairValue(segIndex: number, pairIndex: number): string {
  const seg = pathSegDraft.value[segIndex];
  if (!seg) return "";
  const { pairs } = pathSegXyPairs(seg);
  const pair = pairs[pairIndex];
  if (!pair) return "";
  return `${pair[0]} ${pair[1]}`.trim();
}

function setPathPairValue(
  segIndex: number,
  pairIndex: number,
  raw: string
): void {
  const segs = pathSegDraft.value.map((s) => ({
    cmd: s.cmd,
    values: [...s.values],
  }));
  const seg = segs[segIndex];
  if (!seg) return;
  const grouped = pathSegXyPairs(seg);
  const parts = raw.trim().split(/[\s,]+/);
  grouped.pairs[pairIndex] = [parts[0] ?? "", parts[1] ?? ""];
  segs[segIndex] = applyPathSegXyPairs(seg, grouped.pairs, grouped.scalars);
  pathSegDraft.value = segs;
  scheduleLiveCanvasFromAttrs();
}

function pathScalarValue(segIndex: number, scalarIndex: number): string {
  const seg = pathSegDraft.value[segIndex];
  if (!seg) return "";
  return pathSegXyPairs(seg).scalars[scalarIndex] ?? "";
}

function setPathScalarValue(
  segIndex: number,
  scalarIndex: number,
  value: string
): void {
  const segs = pathSegDraft.value.map((s) => ({
    cmd: s.cmd,
    values: [...s.values],
  }));
  const seg = segs[segIndex];
  if (!seg) return;
  const grouped = pathSegXyPairs(seg);
  const scalars = [...grouped.scalars];
  scalars[scalarIndex] = value;
  segs[segIndex] = applyPathSegXyPairs(seg, grouped.pairs, scalars);
  pathSegDraft.value = segs;
  scheduleLiveCanvasFromAttrs();
}

function pathArcScalarLabel(index: number): string {
  return ["rot", "large", "sweep"][index] ?? String(index);
}

function onConfirm(): void {
  if (canvas) {
    suppressCanvasSync = true;
    syncDraftsFromCanvas();
    suppressCanvasSync = false;
  }
  if (!drafts.value.length) {
    error.value = t("app.sectionProfileEmpty");
    return;
  }
  emit("confirm", serializeSectionShapeDrafts(drafts.value));
  close();
}

function loadFromProps(): void {
  const parsed = parseSectionShapeDrafts(props.sectionXml);
  shapeSeq = 0;
  drafts.value = parsed.map((p) => ({
    ...p,
    id: nextShapeId(),
  }));
  selectedId.value = "__section__";
  actived.value = ["__section__"];
  // New open → new frame from the document section (matches 3D).
  editorFrame = null;
  navZoom = 1;
  navPanX = 0;
  navPanY = 0;
}

function bindResizeObserver(): void {
  resizeObs?.disconnect();
  resizeObs = null;
  const target = measureStage() ?? hostRef.value;
  if (!target || typeof ResizeObserver === "undefined") return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  resizeObs = new ResizeObserver(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (!props.visible || !dialogOpened.value || !canvas || !hostRef.value) {
        return;
      }
      const { w, h } = measureHost();
      if (w === canvasSize.value.w && h === canvasSize.value.h) return;
      canvasSize.value = { w, h };
      hostRef.value.style.width = `${w}px`;
      hostRef.value.style.height = `${h}px`;
      applyCamera(w, h);
    }, 80);
  });
  resizeObs.observe(target);
}

async function loadEditorFonts(): Promise<void> {
  await ensureDefaultFont();
  const fonts = documentFontDescs(props.documentContent ?? "");
  await syncDocumentFonts(
    fonts,
    props.documentBaseUrl,
    props.documentAssetUrls
  );
}

function onDialogOpened(): void {
  dialogOpened.value = true;
  // `@opened` can race HMR / re-open; always re-seed drafts before mount.
  if (!drafts.value.length && props.sectionXml) {
    loadFromProps();
  }
  void (async () => {
    await loadEditorFonts();
    await remountFromDrafts();
    bindResizeObserver();
  })();
}

async function openAndMount(): Promise<void> {
  loadFromProps();
  // Prefer `@opened` (host exists). If dialog never closed, remount here.
  await nextTick();
  if (hostRef.value || dialogOpened.value) {
    dialogOpened.value = true;
    await loadEditorFonts();
    await remountFromDrafts();
    bindResizeObserver();
  }
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      window.addEventListener("keydown", onProfileKeydown, true);
      void openAndMount();
    } else {
      window.removeEventListener("keydown", onProfileKeydown, true);
      dialogOpened.value = false;
      resizeObs?.disconnect();
      resizeObs = null;
      destroyCanvas();
      drafts.value = [];
      error.value = "";
    }
  }
);

onMounted(() => {
  if (props.visible) {
    window.addEventListener("keydown", onProfileKeydown, true);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onProfileKeydown, true);
  resizeObs?.disconnect();
  destroyCanvas();
});
</script>

<template>
  <t-dialog
    :visible="visible"
    :width="1080"
    :footer="false"
    destroy-on-close
    placement="center"
    @opened="onDialogOpened"
    @update:visible="emit('update:visible', $event)"
  >
    <template #header>
      <div class="profile-dialog-header">
        <span class="profile-dialog-title">{{
          t("app.sectionProfileTitle")
        }}</span>
        <div
          v-if="showSmartToolbar"
          class="profile-dialog-toolbar"
        >
          <SmartNodeToolbar
            :key="selectedId"
            :path="selectedId"
            :revision="smartToolbarRevision"
            :resolve="resolveProfileSmartToolbar"
            @hide="emit('hide-smart-toolbar')"
          />
        </div>
      </div>
    </template>
    <div class="section-profile" @contextmenu.prevent>
      <aside class="panel panel--tree">
        <t-tree
          :data="treeData"
          :actived="actived"
          activable
          hover
          expand-all
          :transition="false"
          line
          @active="onTreeActive"
        >
          <template #label="{ node }">
            <div class="tree-label">
              <span class="tree-label__icon">
                <LayersIcon
                  v-if="(node as TreeNodeModel).value === '__section__'"
                  size="14px"
                />
                <PathIcon v-else :size="14" :stroke-width="1.75" />
              </span>
              <span class="tree-label__text">{{
                (node as TreeNodeModel).label
              }}</span>
            </div>
          </template>
          <template #operations="{ node }">
            <t-dropdown
              v-if="(node as TreeNodeModel).value === '__section__'"
              :options="sectionRootMoreOptions"
              :max-column-width="200"
              :min-column-width="120"
              :max-height="420"
              trigger="click"
              placement="bottom-right"
              @click="onRootMoreClick"
            >
              <TipIconButton
                class="tree-action"
                theme="default"
                shape="square"
                variant="text"
                size="small"
                :tip="t('app.moreActions')"
                @mousedown.stop
                @click.stop
              >
                <template #icon><MoreIcon /></template>
              </TipIconButton>
            </t-dropdown>
            <t-dropdown
              v-else
              :options="shapeMoreOptions"
              :max-column-width="200"
              :min-column-width="120"
              trigger="click"
              placement="bottom-right"
              @click="
                (item) =>
                  onShapeMoreClick(
                    String((node as TreeNodeModel).value),
                    item
                  )
              "
            >
              <TipIconButton
                class="tree-action"
                theme="default"
                shape="square"
                variant="text"
                size="small"
                :tip="t('app.moreActions')"
                @mousedown.stop
                @click.stop
              >
                <template #icon><MoreIcon /></template>
              </TipIconButton>
            </t-dropdown>
          </template>
        </t-tree>
      </aside>

      <section class="panel panel--canvas">
        <p v-if="error" class="error">{{ error }}</p>
        <div class="canvas-stage">
          <!--
            Y-up is display-only (CSS on #svgroot). Path numbers stay SVG user
            space — never rewritten for storage.
          -->
          <div ref="hostRef" class="canvas-host canvas-host--y-up" />
          <div
            v-if="scaleBar"
            class="canvas-scale"
            aria-hidden="true"
          >
            <span class="canvas-scale__label">{{ scaleBar.label }}</span>
            <div
              class="canvas-scale__bar"
              :style="{ width: `${scaleBar.px}px` }"
            />
          </div>
          <!--
            Anchor on a plain absolute host — TipIconButton's t-tooltip wrapper
            sits in the flex-centered stage and would otherwise pin the control
            to the canvas middle (right of origin).
          -->
          <div class="frame-toggle">
            <TipIconButton
              class="frame-toggle__btn"
              variant="base"
              shape="square"
              size="small"
              :theme="frameOnHighlight ? 'primary' : 'default'"
              :aria-pressed="frameOnHighlight"
              :tip="t('app.frameOnHighlight')"
              @click="onFrameOnHighlightToggle"
            >
              <FrameHighlightIcon :size="16" />
            </TipIconButton>
          </div>
        </div>
        <input ref="textRef" class="hidden-text" aria-hidden="true" />
      </section>

      <aside class="panel panel--props">
        <div class="props-header">{{ t("app.attributes") }}</div>
        <template v-if="selectedDraft">
          <div class="param-list">
            <template v-if="selectedDraft.tag === 'path'">
              <div
                v-for="(seg, si) in pathSegDraft"
                :key="`seg-${si}`"
                class="param-row"
              >
                <span class="name" :title="seg.cmd">{{ seg.cmd }}</span>
                <div class="value-cell">
                  <template v-if="seg.cmd.toUpperCase() === 'Z'">
                    <span class="muted-value">Z</span>
                  </template>
                  <template v-else-if="seg.cmd.toUpperCase() === 'A'">
                    <VecRgbInput
                      :model-value="pathPairValue(si, 0)"
                      :max-components="2"
                      class="value-input"
                      placeholder="rx ry"
                      :param-groups="paramSourceGroups"
                      :effective-names="effectiveParamNames"
                      :param-values="effectiveParamValues"
                      @update:model-value="setPathPairValue(si, 0, $event)"
                      @blur="commitSelectedAttrs"
                      @enter="commitSelectedAttrs"
                    />
                    <div
                      v-for="(_, sci) in 3"
                      :key="`arc-s-${si}-${sci}`"
                      class="arc-scalar"
                    >
                      <span class="arc-scalar__label">{{
                        pathArcScalarLabel(sci)
                      }}</span>
                      <ExprAttrInput
                        :model-value="pathScalarValue(si, sci)"
                        class="value-input"
                        :param-groups="paramSourceGroups"
                        :effective-names="effectiveParamNames"
                        :param-values="effectiveParamValues"
                        @update:model-value="
                          setPathScalarValue(si, sci, $event)
                        "
                        @blur="commitSelectedAttrs"
                        @enter="commitSelectedAttrs"
                      />
                    </div>
                    <VecRgbInput
                      :model-value="pathPairValue(si, 1)"
                      :max-components="2"
                      class="value-input"
                      placeholder="x y"
                      :param-groups="paramSourceGroups"
                      :effective-names="effectiveParamNames"
                      :param-values="effectiveParamValues"
                      @update:model-value="setPathPairValue(si, 1, $event)"
                      @blur="commitSelectedAttrs"
                      @enter="commitSelectedAttrs"
                    />
                  </template>
                  <template
                    v-else-if="
                      seg.cmd.toUpperCase() === 'H' ||
                      seg.cmd.toUpperCase() === 'V'
                    "
                  >
                    <ExprAttrInput
                      v-for="(_, sci) in pathSegXyPairs(seg).scalars"
                      :key="`sc-${si}-${sci}`"
                      :model-value="pathScalarValue(si, sci)"
                      class="value-input"
                      :param-groups="paramSourceGroups"
                      :effective-names="effectiveParamNames"
                      :param-values="effectiveParamValues"
                      @update:model-value="setPathScalarValue(si, sci, $event)"
                      @blur="commitSelectedAttrs"
                      @enter="commitSelectedAttrs"
                    />
                  </template>
                  <template v-else>
                    <VecRgbInput
                      v-for="(_, pi) in pathSegXyPairs(seg).pairs"
                      :key="`pair-${si}-${pi}`"
                      :model-value="pathPairValue(si, pi)"
                      :max-components="2"
                      class="value-input"
                      placeholder="x y"
                      :param-groups="paramSourceGroups"
                      :effective-names="effectiveParamNames"
                      :param-values="effectiveParamValues"
                      @update:model-value="setPathPairValue(si, pi, $event)"
                      @blur="commitSelectedAttrs"
                      @enter="commitSelectedAttrs"
                    />
                  </template>
                </div>
              </div>
              <p v-if="!pathSegDraft.length" class="props-empty">
                {{ t("app.unsetHint") }}
              </p>
            </template>
            <template v-else>
              <div
                v-if="selectedDraft.tag === 'text'"
                class="param-row"
              >
                <span class="name">{{ elementLabel("text") }}</span>
                <div class="value-cell">
                  <t-input
                    :model-value="attrDraft.__textBody ?? ''"
                    class="value-input"
                    @update:model-value="setAttrDraft('__textBody', String($event ?? ''))"
                    @blur="commitSelectedAttrs"
                    @enter="commitSelectedAttrs"
                  />
                </div>
              </div>
              <div
                v-for="group in xyAttrGroups"
                :key="group.key"
                class="param-row"
              >
                <span class="name">{{ group.names.join(",") }}</span>
                <div class="value-cell">
                  <VecRgbInput
                    :model-value="xyAttrValue(group.names)"
                    :max-components="2"
                    class="value-input"
                    :placeholder="`${group.names[0]} ${group.names[1]}`"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @update:model-value="setXyAttrValue(group.names, $event)"
                    @blur="commitSelectedAttrs"
                    @enter="commitSelectedAttrs"
                  />
                </div>
              </div>
              <div
                v-for="name in scalarAttrNames"
                :key="name"
                class="param-row"
              >
                <span class="name" :title="name">{{ attrLabel(name) }}</span>
                <div class="value-cell">
                  <t-select
                    v-if="name === 'font-family'"
                    :value="attrDraft[name] || undefined"
                    :options="fontFamilySelectOptions"
                    clearable
                    filterable
                    size="small"
                    :placeholder="t('app.unsetHint')"
                    class="value-input"
                    @change="onFontFamilyChange"
                    @clear="onFontFamilyChange('')"
                  />
                  <t-select
                    v-else-if="
                      name === 'text-anchor' || name === 'dominant-baseline'
                    "
                    :value="textEnumValue(name, attrDraft[name])"
                    :options="textEnumOptions(name)"
                    clearable
                    size="small"
                    :placeholder="textEnumPlaceholder(name)"
                    class="value-input"
                    @change="(v: unknown) => onTextEnumChange(name, v)"
                    @clear="() => onTextEnumChange(name, '')"
                  />
                  <ExprAttrInput
                    v-else
                    :model-value="attrDraft[name] ?? ''"
                    class="value-input"
                    :placeholder="t('app.unsetHint')"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @update:model-value="setAttrDraft(name, $event)"
                    @blur="commitSelectedAttrs"
                    @enter="commitSelectedAttrs"
                  />
                </div>
              </div>
            </template>
          </div>
        </template>
        <p v-else class="props-empty">{{ t("app.sectionProfilePickShape") }}</p>
      </aside>
    </div>

    <div class="actions">
      <div class="actions-spacer">
        <t-button
          v-if="pathEditActive"
          size="small"
          variant="outline"
          theme="danger"
          @click="deletePathNode"
        >
          {{ t("app.sectionProfileDeleteNode") }}
        </t-button>
      </div>
      <t-button variant="outline" @click="close">{{ t("app.cancel") }}</t-button>
      <t-button
        theme="primary"
        :disabled="!!error || !ready"
        @click="onConfirm"
        >{{ t("app.shapeEditorApply") }}</t-button
      >
    </div>
  </t-dialog>
</template>

<style scoped>
.profile-dialog-header {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 28px;
  padding-right: 8px;
  box-sizing: border-box;
}
.profile-dialog-title {
  flex-shrink: 0;
  font: inherit;
  color: inherit;
}
.profile-dialog-toolbar {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  max-width: min(520px, 55%);
  z-index: 1;
}
.section-profile {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) 300px;
  gap: 12px;
  height: min(70vh, 640px);
  min-height: 480px;
}
.panel {
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-medium);
  background: var(--td-bg-color-container);
  min-height: 0;
  overflow: auto;
}
.panel--tree {
  padding: 8px 4px;
}
.panel--canvas {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  background: var(--td-bg-color-container);
  position: relative;
}
.panel--props {
  padding: 8px 10px;
}
.tree-label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.tree-label__icon {
  display: inline-flex;
  flex-shrink: 0;
  color: var(--td-text-color-secondary);
}
.tree-label__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Match NodeTreePanel: actions live in t-tree #operations. */
:deep(.t-tree__label) {
  display: flex;
  align-items: center;
  align-self: stretch;
  min-width: 0;
}
:deep(.t-tree__operations) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  user-select: none;
}
:deep(.t-tree__operations .tree-action.t-button .t-icon) {
  color: inherit;
}
:deep(.t-tree__operations .t-dropdown),
:deep(.t-tree__operations .t-popup__reference) {
  display: inline-flex;
  align-items: center;
}
.tree-action {
  flex-shrink: 0;
}
.canvas-stage {
  flex: 1;
  min-height: 0;
  width: 100%;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--td-bg-color-container);
}
.canvas-scale {
  position: absolute;
  left: 10px;
  bottom: 10px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  user-select: none;
}
.canvas-scale__bar {
  box-sizing: border-box;
  height: 6px;
  border-bottom: 2px solid var(--td-text-color-secondary);
  border-left: 2px solid var(--td-text-color-secondary);
  border-right: 2px solid var(--td-text-color-secondary);
}
.canvas-scale__label {
  font-size: 11px;
  line-height: 1;
  color: var(--td-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
/* Bottom-right of the stage (not the flex-centered tooltip reference). */
.frame-toggle {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 2;
  width: 28px;
  height: 28px;
}
.frame-toggle__btn {
  box-sizing: border-box;
  width: 28px !important;
  height: 28px !important;
  min-width: 28px !important;
  padding: 0 !important;
}
.frame-toggle__btn :deep(svg) {
  display: block;
  width: 16px;
  height: 16px;
}
.canvas-host {
  background: var(--td-bg-color-container);
  overflow: hidden;
  /* Pixel size set in mountCanvas — do not stretch inner SVGs with %. */
  touch-action: none;
  cursor: default;
}
.canvas-host.is-panning {
  cursor: grabbing;
}
.canvas-host :deep(#svgroot) {
  display: block;
  overflow: hidden;
}
/* Interaction Y-up: flip the whole SvgCanvas (content + selectors together). */
.canvas-host--y-up :deep(#svgroot) {
  transform: scaleY(-1);
  transform-origin: center center;
}
/*
 * scaleY(-1) swaps north/south on screen; SvgCanvas still assigns Y-down
 * cursors (nw at SVG-min-y, etc.). Remap so corner/edge cursors match what
 * the user sees. Inline style from SvgCanvas needs !important.
 */
.canvas-host--y-up :deep(#selectorGrip_resize_nw) {
  cursor: sw-resize !important;
}
.canvas-host--y-up :deep(#selectorGrip_resize_n) {
  cursor: s-resize !important;
}
.canvas-host--y-up :deep(#selectorGrip_resize_ne) {
  cursor: se-resize !important;
}
.canvas-host--y-up :deep(#selectorGrip_resize_se) {
  cursor: ne-resize !important;
}
.canvas-host--y-up :deep(#selectorGrip_resize_s) {
  cursor: n-resize !important;
}
.canvas-host--y-up :deep(#selectorGrip_resize_sw) {
  cursor: nw-resize !important;
}
/*
 * SvgCanvas sets `cursor:url(imgPath/rotate.svg)`, but @svgedit/svgcanvas
 * does not ship that asset — URL fails and falls back to plain auto.
 */
.canvas-host :deep(#selectorGrip_rotate) {
  cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='%231a1a1a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M21 12a9 9 0 1 1-2.6-6.3'/%3E%3Cpolyline points='21 3 21 9 15 9'/%3E%3C/svg%3E")
      12 12,
    grab !important;
}
/*
 * SvgCanvas “paper” (#canvasBackground): match the host and drop the default
 * black stroke — shapes may extend past the initial viewBox; the border is
 * not a hard clip and only looked like a special forbidden region.
 */
.canvas-host :deep(#canvasBackground > rect) {
  fill: var(--td-bg-color-container) !important;
  stroke: none !important;
}
.canvas-host :deep(#canvasBackground) {
  fill: var(--td-bg-color-container);
}
.canvas-host :deep(#svg3dx-section-axes) {
  pointer-events: none;
}
.canvas-host :deep(#svg3dx-section-axes .axis-x) {
  stroke: #ff0000;
}
.canvas-host :deep(#svg3dx-section-axes .axis-y) {
  stroke: #00aa00;
}
.canvas-host :deep(#svg3dx-section-axes .axis-origin) {
  fill: #888888;
}
.hidden-text {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}
.error {
  margin: 0;
  padding: 8px;
  color: var(--td-error-color);
  font-size: 13px;
}
.props-header {
  font-size: 13px;
  font-weight: 600;
  color: var(--td-text-color-primary);
  margin-bottom: 8px;
}
.props-empty {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--td-text-color-placeholder);
}
.param-list {
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-medium);
  overflow: hidden;
  background: var(--td-bg-color-container);
}
.param-row {
  display: grid;
  grid-template-columns: minmax(7.8rem, 46%) minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  width: 100%;
  font-size: 13px;
  box-sizing: border-box;
  padding: 8px 10px;
  border-bottom: 1px solid var(--td-component-border);
}
.param-row:last-child {
  border-bottom: none;
}
.name {
  color: var(--td-text-color-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  font-weight: 600;
  line-height: 28px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.value-cell {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.value-input {
  min-width: 0;
}
.muted-value {
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 28px;
}
.arc-scalar {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  gap: 6px;
  align-items: center;
}
.arc-scalar__label {
  font-size: 11px;
  color: var(--td-text-color-placeholder);
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.actions-spacer {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}
</style>
