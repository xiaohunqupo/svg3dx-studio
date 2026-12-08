<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import SvgCanvas from "@svgedit/svgcanvas";
import {
  CursorIcon,
  DeleteIcon,
  LayersIcon,
  MoreIcon,
} from "tdesign-icons-vue-next";
import { type DropdownOption, type TreeNodeModel } from "tdesign-vue-next";
import { useI18n, locale } from "@/i18n";
import ExprAttrInput from "@/components/ExprAttrInput.vue";
import VecRgbInput from "@/components/VecRgbInput.vue";
import { PathIcon } from "@/components/icons/lucideIcons";
import { menuPrefixIcon } from "@/utils/menuIcon";
import {
  SECTION_SHAPE_MENU,
  SECTION_SHAPE_SNIPPETS,
  type PathInsertMenuItem,
} from "@/utils/svgEdit";
import {
  buildEditorFrame,
  buildShapeXml,
  extractShapesFromSvg,
  geomAttrsForTag,
  parseElementAttrs,
  parseSectionShapeDrafts,
  SECTION_AXES_GROUP_ID,
  SECTION_SHAPE_EDIT_TAGS,
  sectionAxesMarkupForFrame,
  serializeSectionShapeDrafts,
  type EditorFrame,
  type SectionShapeDraft,
  wrapShapesInSvg,
} from "@/utils/shapeSvgEditor";

const SHAPE_ID_ATTR = "data-svg3dx-shape-id";
import {
  applyPathSegXyPairs,
  parsePathD,
  pathSegXyPairs,
  serializePathD,
  type PathSeg,
} from "@/utils/pathDEdit";
import { DEFAULT_FILL_HEX } from "@/utils/fillColor";

const props = defineProps<{
  visible: boolean;
  /** Full `<s3dx:section>…</s3dx:section>` markup. */
  sectionXml: string;
}>();

const emit = defineEmits<{
  "update:visible": [value: boolean];
  confirm: [childrenXml: string];
}>();

const { t, elementLabel } = useI18n();
const hostRef = ref<HTMLElement | null>(null);
const textRef = ref<HTMLInputElement | null>(null);
const mode = ref("select");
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
 * SvgCanvas-native camera: viewBox stays `0 0 contentW contentH` so grips
 * (user×zoom) align. Zoom/pan adjust zoom level + content x/y offset.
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
};

let canvas: SvgCanvasHost | null = null;

type TreeRow = {
  value: string;
  label: string;
  children?: TreeRow[];
};

const treeData = computed<TreeRow[]>(() => [
  {
    value: "__section__",
    label: elementLabel("section"),
    children: drafts.value.map((d) => ({
      value: d.id,
      label: d.tag,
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

watch(selectedDraft, (d) => seedAttrDraft(d), { immediate: true });

function close(): void {
  emit("update:visible", false);
}

function setMode(next: string): void {
  mode.value = next;
  canvas?.setMode(next);
}

function nextShapeId(): string {
  return `shape-${++shapeSeq}`;
}

function destroyCanvas(): void {
  unbindCanvasNavigation();
  canvas = null;
  ready.value = false;
  editorFrame = null;
  navZoom = 1;
  navPanX = 0;
  navPanY = 0;
  panActive = false;
  panStartClient = null;
  panStartPan = null;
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

function ensureSectionAxes(root: Element, frame: EditorFrame): void {
  root.querySelector(`#${SECTION_AXES_GROUP_ID}`)?.remove();
  const doc = root.ownerDocument;
  if (!doc) return;
  const tmp = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  tmp.innerHTML = sectionAxesMarkupForFrame(frame);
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
 * Apply zoom + pan with SvgCanvas-native viewBox `0 0 contentW contentH`.
 * Grips use user×zoom in the same space — stay glued to geometry.
 */
function applyCamera(hostW: number, hostH: number): void {
  if (!canvas || !editorFrame) return;
  const root = canvas.getSvgContent?.() as SVGSVGElement | null;
  if (!root) return;

  const { contentW, contentH } = editorFrame;
  canvas.contentW = contentW;
  canvas.contentH = contentH;
  root.setAttribute("width", String(contentW));
  root.setAttribute("height", String(contentH));
  root.setAttribute("viewBox", `0 0 ${contentW} ${contentH}`);

  ensureSectionAxes(root, editorFrame);

  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, navZoom));
  navZoom = z;
  // setZoom only stores the factor (grips use user×zoom). Avoid setCurrentZoom —
  // it rewrites viewBox to 0 0 W/z H/z and breaks alignment.
  canvas.setZoom?.(z);

  const laid = canvas.updateCanvas?.(hostW, hostH);
  // updateCanvas centers content; add user pan in screen pixels.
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
  root.setAttribute("width", String(pw));
  root.setAttribute("height", String(ph));
  root.setAttribute("viewBox", `0 0 ${contentW} ${contentH}`);
  // Requirement: profile editor is CAD-like — X right, Y up.
  // Apply the *same* parent-space transform to #svgcontent and
  // #selectorParentGroup (do not mix svg x/y with a partial flip — that
  // desyncs the selection box from the shape).
  const placeAndYUp = `translate(${x} ${y}) translate(0 ${ph}) scale(1 -1)`;
  root.setAttribute("x", "0");
  root.setAttribute("y", "0");
  root.setAttribute("transform", placeAndYUp);

  const sel = canvas.selectorManager?.selectorParentGroup;
  sel?.setAttribute("transform", placeAndYUp);

  // Background stays upright under the flipped drawing.
  const bg = root.ownerDocument?.getElementById("canvasBackground");
  if (bg) {
    bg.setAttribute("x", String(x));
    bg.setAttribute("y", String(y));
    bg.setAttribute("width", String(pw));
    bg.setAttribute("height", String(ph));
    bg.removeAttribute("transform");
  }

  resizeSelectors();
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
  const oldZ = navZoom;
  navZoom = next;
  // After zoom, content pixel size changes; adjust pan so `user` stays under cursor.
  const ox = Number(root.getAttribute("x")) || 0;
  const oy = Number(root.getAttribute("y")) || 0;
  const newOx = ev.clientX - user.x * next;
  const newOy = ev.clientY - user.y * next;
  // convert absolute content x/y into pan offsets relative to centered layout
  const { contentW, contentH } = editorFrame;
  const { w: hostW, h: hostH } = canvasSize.value;
  const baseX = (hostW - contentW * next) / 2;
  const baseY = (hostH - contentH * next) / 2;
  navPanX = newOx - baseX;
  navPanY = newOy - baseY;
  void oldZ;
  void ox;
  void oy;
  applyCamera(hostW, hostH);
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
  if (!panActive || !panStartClient || !panStartPan) return;
  ev.preventDefault();
  navPanX = panStartPan.x + (ev.clientX - panStartClient.x);
  navPanY = panStartPan.y + (ev.clientY - panStartClient.y);
  applyCamera(canvasSize.value.w, canvasSize.value.h);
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
  navBoundHost = null;
}

async function mountCanvas(): Promise<void> {
  destroyCanvas();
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
    const joined =
      drafts.value.map((d) => d.xml).join("\n") ||
      '<rect x="0" y="0" width="100" height="100"/>';
    editorFrame = buildEditorFrame(joined, w / Math.max(h, 1));
    const svg = wrapShapesInSvg(
      drafts.value.map((d) => d.xml),
      [w, h],
      { frame: editorFrame }
    );
    const ok = canvas.setSvgString(svg, true);
    if (!ok) {
      error.value = t("app.shapeEditorLoadFailed");
      destroyCanvas();
      return;
    }
    canvas.setBackground?.(themeCanvasBg());
    resetCameraToFit(w, h);
    applyProfilePresentation();
    canvas.setMode(mode.value || "select");
    canvas.bind("changed", onCanvasChanged);
    canvas.bind("selected", onCanvasSelected);
    bindCanvasNavigation(host);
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
    root.querySelectorAll("path,circle,ellipse,rect,polygon,polyline")
  ).filter((n) => {
    const node = n as Element;
    return (
      node.parentElement?.localName !== "defs" &&
      !node.closest(`#${SECTION_AXES_GROUP_ID}`)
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
    el.setAttribute("fill", "none");
    el.setAttribute("fill-opacity", "0");
    el.setAttribute("stroke", DEFAULT_FILL_HEX);
    el.setAttribute("stroke-width", "2");
    el.setAttribute("stroke-opacity", "1");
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

/** Walk up (or map grips) to a stamped section shape element. */
function resolveShapeElement(el: Element | null | undefined): Element | null {
  if (!el) return null;
  if (el.closest?.(`#${SECTION_AXES_GROUP_ID}`)) return null;
  let cur: Element | null = el;
  while (cur) {
    const tag = (cur.localName || "").toLowerCase();
    if (SECTION_SHAPE_EDIT_TAGS.has(tag) && !cur.closest(`#${SECTION_AXES_GROUP_ID}`)) {
      return cur;
    }
    const stamped = cur.getAttribute?.(SHAPE_ID_ATTR);
    if (stamped) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function draftIdFromShape(el: Element | null): string | null {
  if (!el) return null;
  const stamped = el.getAttribute(SHAPE_ID_ATTR);
  if (stamped && drafts.value.some((d) => d.id === stamped)) return stamped;
  const root = canvas?.getSvgContent?.() as Element | null;
  if (!root) return null;
  const idx = listContentShapes(root).indexOf(el);
  return idx >= 0 ? drafts.value[idx]?.id ?? null : null;
}

function themeCanvasBg(): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--td-bg-color-container")
    .trim();
  return raw || "#ffffff";
}

function onCanvasChanged(): void {
  if (suppressCanvasSync) return;
  applyProfilePresentation();
  syncDraftsFromCanvas();
  if (editorFrame) {
    const root = canvas?.getSvgContent?.() as Element | null;
    if (root) ensureSectionAxes(root, editorFrame);
  }
  resizeSelectors();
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

  for (const raw of list) {
    const shape = resolveShapeElement(raw);
    const id = draftIdFromShape(shape);
    if (id) {
      activateDraft(id);
      return;
    }
  }

  const mode = canvasMode();
  if (mode === "pathedit") {
    // Keep the last path draft highlighted while node grips are active.
    if (
      selectedId.value !== "__section__" &&
      drafts.value.some((d) => d.id === selectedId.value)
    ) {
      actived.value = [selectedId.value];
      return;
    }
    const pathDraft = drafts.value.find((d) => d.tag === "path");
    if (pathDraft) {
      activateDraft(pathDraft.id);
      return;
    }
  }

  activateDraft("__section__");
}

function syncDraftsFromCanvas(): void {
  if (!canvas) return;
  const next = extractShapesFromSvg(canvas.getSvgString(), editorFrame);
  const prev = drafts.value;
  drafts.value = next.map((s, i) => ({
    ...s,
    id: prev[i]?.id ?? nextShapeId(),
  }));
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

async function remountFromDrafts(): Promise<void> {
  suppressCanvasSync = true;
  await mountCanvas();
  suppressCanvasSync = false;
}

function onTreeActive(vals: Array<string | number | bigint>): void {
  const id = String(vals[0] ?? "__section__");
  activateDraft(id);
  // Mirror tree → canvas selection when possible.
  if (!canvas || id === "__section__") return;
  const root = canvas.getSvgContent?.() as Element | null;
  if (!root) return;
  const el = listContentShapes(root).find(
    (n) => n.getAttribute(SHAPE_ID_ATTR) === id
  );
  if (!el) return;
  try {
    const c = canvas as SvgCanvasHost & {
      clearSelection?: () => void;
      addToSelection?: (els: Element[], showGrips?: boolean) => void;
      selectOnly?: (els: Element[], showGrips?: boolean) => void;
    };
    if (c.selectOnly) c.selectOnly([el], true);
    else {
      c.clearSelection?.();
      c.addToSelection?.([el], true);
    }
  } catch {
    /* ignore */
  }
}

function addShape(kind: string): void {
  const snippet =
    SECTION_SHAPE_SNIPPETS[kind as keyof typeof SECTION_SHAPE_SNIPPETS];
  if (!snippet) return;
  const tag = kind.replace(/^svg-/, "");
  const id = nextShapeId();
  drafts.value = [...drafts.value, { id, tag, xml: snippet.trim() }];
  selectedId.value = id;
  actived.value = [id];
  void remountFromDrafts();
}

function removeShape(id: string): void {
  drafts.value = drafts.value.filter((d) => d.id !== id);
  selectedId.value = "__section__";
  actived.value = ["__section__"];
  void remountFromDrafts();
}

function pathInsertMenuOptions(items: PathInsertMenuItem[]): DropdownOption[] {
  return items.map((p) => ({
    content: locale.value === "zh" ? p.labelZh : p.labelEn,
    value: p.kind,
    prefixIcon: menuPrefixIcon(PathIcon),
  }));
}

const DRAW_MODE_VALUES = new Set(["select", "path", "circle", "rect"]);

const sectionRootMoreOptions = computed<DropdownOption[]>(() => [
  {
    content: t("app.shapeEditorSelect"),
    value: "select",
    prefixIcon: menuPrefixIcon(CursorIcon),
  },
  {
    content: t("app.shapeEditorPath"),
    value: "path",
    prefixIcon: menuPrefixIcon(PathIcon),
  },
  {
    content: t("app.shapeEditorCircle"),
    value: "circle",
    prefixIcon: menuPrefixIcon(PathIcon),
  },
  {
    content: t("app.shapeEditorRect"),
    value: "rect",
    prefixIcon: menuPrefixIcon(PathIcon),
    divider: true,
  },
  {
    content: t("app.addSectionShape"),
    value: "__add-section-shape",
    prefixIcon: menuPrefixIcon(PathIcon),
    children: pathInsertMenuOptions(SECTION_SHAPE_MENU),
  },
]);

const shapeMoreOptions = computed<DropdownOption[]>(() => [
  {
    content: t("app.deleteNode"),
    value: "delete",
    theme: "error",
    prefixIcon: menuPrefixIcon(DeleteIcon),
  },
]);

function onRootMoreClick(item: { value?: string | number | object }): void {
  const value = item?.value;
  if (typeof value !== "string") return;
  if (value === "__add-section-shape") return;
  if (DRAW_MODE_VALUES.has(value)) {
    setMode(value);
    return;
  }
  if (value.startsWith("svg-")) addShape(value);
}

function onShapeMoreClick(
  shapeId: string,
  item: { value?: string | number | object }
): void {
  if (item?.value === "delete") removeShape(shapeId);
}

function commitSelectedAttrs(): void {
  const d = selectedDraft.value;
  if (!d) return;
  const attrs = { ...attrDraft.value };
  if (d.tag === "path") {
    attrs.d = serializePathD(pathSegDraft.value);
  }
  const xml = buildShapeXml(d.tag, attrs);
  if (xml === d.xml) return;
  drafts.value = drafts.value.map((row) =>
    row.id === d.id ? { ...row, xml } : row
  );
  void remountFromDrafts();
}

function setAttrDraft(name: string, value: string): void {
  attrDraft.value = { ...attrDraft.value, [name]: value };
}

function xyAttrValue(names: [string, string]): string {
  const x = attrDraft.value[names[0]] ?? "";
  const y = attrDraft.value[names[1]] ?? "";
  return `${x} ${y}`.trim();
}

function setXyAttrValue(names: [string, string], raw: string): void {
  const parts = raw.trim().split(/[\s,]+/);
  setAttrDraft(names[0], parts[0] ?? "");
  setAttrDraft(names[1], parts[1] ?? "");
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
  mode.value = "select";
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

function onDialogOpened(): void {
  dialogOpened.value = true;
  void (async () => {
    await remountFromDrafts();
    bindResizeObserver();
  })();
}

watch(
  () => props.visible,
  (open) => {
    if (open) {
      loadFromProps();
      // Mount happens on t-dialog `@opened` so hostRef exists with destroy-on-close.
    } else {
      dialogOpened.value = false;
      resizeObs?.disconnect();
      resizeObs = null;
      destroyCanvas();
      drafts.value = [];
      error.value = "";
    }
  }
);

onBeforeUnmount(() => {
  resizeObs?.disconnect();
  destroyCanvas();
});
</script>

<template>
  <t-dialog
    :visible="visible"
    :header="t('app.sectionProfileTitle')"
    :width="1080"
    :footer="false"
    destroy-on-close
    placement="center"
    @opened="onDialogOpened"
    @update:visible="emit('update:visible', $event)"
  >
    <div class="section-profile">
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
                <t-button
                  class="tree-action"
                  theme="default"
                  shape="square"
                  variant="text"
                  size="small"
                  :title="t('app.moreActions')"
                  @mousedown.stop
                  @click.stop
                >
                  <template #icon><MoreIcon /></template>
                </t-button>
              </t-dropdown>
              <t-dropdown
                v-else
                :options="shapeMoreOptions"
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
                <t-button
                  class="tree-action"
                  theme="default"
                  shape="square"
                  variant="text"
                  size="small"
                  :title="t('app.moreActions')"
                  @mousedown.stop
                  @click.stop
                >
                  <template #icon><MoreIcon /></template>
                </t-button>
              </t-dropdown>
            </div>
          </template>
        </t-tree>
      </aside>

      <section class="panel panel--canvas">
        <p v-if="error" class="error">{{ error }}</p>
        <div class="canvas-stage">
          <div ref="hostRef" class="canvas-host" />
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
                        :show-result="false"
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
                      :show-result="false"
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
                <span class="name">{{ name }}</span>
                <div class="value-cell">
                  <ExprAttrInput
                    :model-value="attrDraft[name] ?? ''"
                    class="value-input"
                    :show-result="false"
                    :placeholder="t('app.unsetHint')"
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
.section-profile {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) 260px;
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
  width: 100%;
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
.tree-action {
  flex-shrink: 0;
  margin-left: auto;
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
/* SvgCanvas paints a white #canvasBackground rect — keep it on theme. */
.canvas-host :deep(#canvasBackground > rect) {
  fill: var(--td-bg-color-container) !important;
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
  grid-template-columns: minmax(0, 3.5rem) minmax(0, 1fr);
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
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
</style>
