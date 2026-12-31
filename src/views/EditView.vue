<script setup lang="ts">
import {
  computed,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { onBeforeRouteLeave } from "vue-router";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CloseIcon,
  LayoutIcon,
  MoreIcon,
} from "tdesign-icons-vue-next";
import {
  Button as TButton,
  DialogPlugin,
  Input as TInput,
  MessagePlugin,
  type DropdownOption,
} from "tdesign-vue-next";
import {
  clearGltfCache,
  currentParamNumber,
  dimensionDriveParam,
  emptyEvaluationResult,
  formatParamNumber,
  parseDimensionMeasure,
  scaledParamValue,
  type AnnotationValueDetail,
  type EvaluationResult,
} from "svg3dx-viewer";
import AppMenus from "@/components/AppMenus.vue";
import AiChatHeaderButton from "@/components/AiChatHeaderButton.vue";
import AboutMenu from "@/components/AboutMenu.vue";
import SettingsMenu from "@/components/SettingsMenu.vue";
import NodeInspectorPanel from "@/components/NodeInspectorPanel.vue";
import NodeTreePanel, {
  type SmartToolbarSpec,
  type TreeSelectPayload,
} from "@/components/NodeTreePanel.vue";
import SmartNodeToolbar from "@/components/SmartNodeToolbar.vue";
import OptimizeDialog from "@/components/OptimizeDialog.vue";
import SectionProfileEditorDialog from "@/components/SectionProfileEditorDialog.vue";
import SourceEditorPanel from "@/components/SourceEditorPanel.vue";
import EditPageSkeleton from "@/components/skeletons/EditPageSkeleton.vue";
import PanelSkeleton from "@/components/skeletons/PanelSkeleton.vue";
import ViewportSkeleton from "@/components/skeletons/ViewportSkeleton.vue";
import InteractHost from "@/components/InteractHost.vue";
import AnimationTimelineBar from "@/components/AnimationTimelineBar.vue";
import TipIconButton from "@/components/TipIconButton.vue";
import {
  registerStudioEditBridge,
  type StudioEditToolResult,
} from "@/chat/editBridge";
import { useDocumentAssets } from "@/composables/useDocumentAssets";
import { useStudioAiAssistantEnabled } from "@/composables/useStudioAiAssistant";
import { useStudioNavigation } from "@/composables/useStudioNavigation";
import type { DrillCrumb, InteractViewport } from "@/interact";
import type { EmbedViewer } from "svg3dx-viewer";
import { asGltfViewer } from "@/utils/gltfViewerApi";
import { useI18n } from "@/i18n";
import type { RegistryEntry } from "@/standards/types";
import { useChatStore } from "@/stores/chat";
import { FileNameConflictError, useFilesStore } from "@/stores/files";
import { documentDraftGate } from "@/nsdef/documentDraft";
import {
  collectHandleAttrErrors,
  type HandleAttrError,
} from "@/utils/sourceDiagnostics";
import { nextCopyFileName } from "@/utils/emptyDocument";
import {
  pickDropdownSubmenuDirection,
  type DropdownSubmenuDirection,
} from "@/utils/dropdownSubmenuDirection";
import { menuPrefixIcon } from "@/utils/menuIcon";
import { useStandardsStore } from "@/stores/standards";
import { STUDIO_PAGE_ISLAND_CLASS, syncIslandTheme } from "@/theme";
import type { AddChildKind } from "@/types/file";
import {
  introduceVendorStandard,
  listRootNamespaceBindings,
  removeVendorStandard,
  resolveStandardPrefix,
} from "@/utils/documentStandards";
import {
  insertDocumentMetadataChild,
  insertHostMetadataChild,
  removeHostMetadataChild,
} from "@/utils/metadataEdit";
import { buildVendorElementSnippet } from "@/nsdef/vendorInsert";
import { downloadBlob, downloadText } from "@/utils/storage";
import {
  bytesToBlob,
  packageDownloadName,
  writeSvg3dxzBytes,
} from "@/utils/svg3dxz";
import {
  ensureSnippetId,
  gltfSnippet,
  insertChildIntoGroup,
  insertEmptyGroup,
  insertEmptyMaterial,
  insertEmptyTexture,
  insertEmptyModel,
  insertRootAnimate,
  insertUseIntoModel,
  collectElementIds,
  removeGroupById,
  removeModelById,
  rewriteGroupHrefRefs,
  snippetForPathInsert,
} from "@/utils/svgEdit";
import {
  contextualAnnotationSnippet,
  snippetForAnnotationInsert,
} from "@/utils/annotationInsert";
import {
  defaultOptimizeOptions,
  optimizeSvg3dxContent,
  totalOptimizeRemoved,
  type OptimizeOptions,
} from "@/utils/optimizeContent";
import {
  insertEmptyStyleCategory,
  removeStyleCategory,
  renameStyleCategory,
  extractRootProps,
  setClassRuleProps,
  setRootRuleProps,
} from "@/utils/styleClasses";
import { rewriteMaterialIdRefs } from "@/utils/documentMaterials";
import { rewriteTextureIdRefs } from "@/utils/documentTextures";
import { formatXml, type FormatXmlMode } from "@/utils/formatXml";
import {
  applyAttrsAtPath,
  findRangeForTreePath,
  insertXmlAtPath,
  nodeKindAtPath,
  normalizeXmlNewlines,
  parseTreePath,
  readAttrsAtPath,
  removeElementAtPath,
  replaceChildrenAtPath,
  replaceElementTextAtPath,
} from "@/utils/nodeXmlEdit";
import {
  canDuplicateAt,
  canPasteAt,
  clipboardParentPath,
  copyNodeFromPath,
  copyNodesFromPaths,
  duplicateNodeAt,
  duplicateNodesAt,
  getClipboard,
  getClipboardEpoch,
  pasteClipboardAt,
  slotFromPath,
  wrapNodesAtPaths,
  type WrapSelectionKind,
} from "@/utils/nodeClipboard";
import {
  defaultAssetHref,
  isGltfFileName,
  listDocumentAssetEntries,
  mimeForAssetPath,
  putDocumentAsset,
} from "@/utils/documentAssets";
import { applyDocumentEdits, type DocumentOp } from "@/chat/documentEdits";
import {
  applyAttrAndTextAtPath,
  applyAttrsToSnippet,
  applyNodeUpdates,
  assignMissingNodeIds,
  classifyRenderWarning,
  findNodeById,
  HANDLE_LIFETIME,
  lastChildHandle,
  listDocumentNodes,
  materialView,
  readNodeTextBody,
  resolveNodeHandle,
  RUNTIME_WARNING_SCOPE,
  splitAttrAndTextUpdates,
  validateDocument,
  validateNodeAttrs,
} from "@/chat/documentQuery";
import {
  captureViewerFrame,
  type PreviewView,
} from "@/chat/capturePreview";
import {
  isSectionEditable,
  readSectionElementXml,
} from "@/utils/shapeSvgEditor";

const props = withDefaults(
  defineProps<{
    id: string;
    showAboutMenu?: boolean;
    showSettingsMenu?: boolean;
    /** Hide built-in AI chrome on this page. Install `showAiAssistant: false` disables globally. */
    showAiAssistant?: boolean;
  }>(),
  {
    showAboutMenu: true,
    showSettingsMenu: true,
    showAiAssistant: true,
  }
);

const store = useFilesStore();
const standardsStore = useStandardsStore();
const chatStore = useChatStore();
const showAiAssistant = useStudioAiAssistantEnabled(() => props.showAiAssistant);
const nav = useStudioNavigation();
const { t } = useI18n();

const TREE_W_KEY = "svg3dx.studio.treeWidth";
const INSPECTOR_W_KEY = "svg3dx.studio.inspectorWidth";
const SOURCE_W_KEY = "svg3dx.studio.sourceWidth";
const SOURCE_H_KEY = "svg3dx.studio.sourceHeight";
const SHOW_MODEL_KEY = "svg3dx.studio.showModel";
const SHOW_SOURCE_KEY = "svg3dx.studio.showSource";
const SOURCE_DOCK_KEY = "svg3dx.studio.sourceDock";
/** Legacy key — migrated into SOURCE_DOCK_KEY. */
const SOURCE_SIDE_KEY_LEGACY = "svg3dx.studio.sourceSide";
const SHOW_ANIM_TOOLS_KEY = "svg3dx.studio.showAnimTools";
const SHOW_SMART_TOOLBAR_KEY = "svg3dx.studio.showSmartToolbar";
const SHOW_NODE_PARAMS_KEY = "svg3dx.studio.showNodeParams";
const NODE_PARAMS_DOCK_KEY = "svg3dx.studio.nodeParamsDock";
/** Legacy key — migrated into NODE_PARAMS_DOCK_KEY. */
const NODE_PARAMS_SIDE_KEY_LEGACY = "svg3dx.studio.nodeParamsSide";
const TREE_W_MIN = 180;
const TREE_W_MAX = 480;
const INSPECTOR_W_MIN = 220;
const INSPECTOR_W_MAX = 520;
const INSPECTOR_H_KEY = "svg3dx.studio.inspectorHeight";
const INSPECTOR_H_MIN = 140;
const INSPECTOR_H_DEFAULT = 280;
/** Keep at least this much for the tree when inspector docks under it. */
const TREE_H_MIN = 120;
const SOURCE_W_MIN = 240;
const SOURCE_W_MAX = 720;
const SOURCE_H_MIN = 120;
const SOURCE_H_DEFAULT = 280;

type DockEdge = "left" | "right" | "top" | "bottom";

function readStoredDockWithLegacy(
  key: string,
  legacyKey: string,
  fallback: DockEdge
): DockEdge {
  try {
    const raw = localStorage.getItem(key);
    if (
      raw === "left" ||
      raw === "right" ||
      raw === "top" ||
      raw === "bottom"
    ) {
      return raw;
    }
    const legacy = localStorage.getItem(legacyKey);
    if (legacy === "left" || legacy === "right") return legacy;
  } catch {
    /* ignore */
  }
  return fallback;
}
/** Mid pane (source+viewport) narrower than this → stack vertically. */
const MID_STACK_BREAKPOINT = 680;
const TREE_W_DEFAULT = 260;
const INSPECTOR_W_DEFAULT = 280;
const SOURCE_W_DEFAULT = 360;

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isFinite(n)) return Math.min(max, Math.max(min, n));
  } catch {
    /* ignore */
  }
  return fallback;
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
  } catch {
    /* ignore */
  }
  return fallback;
}

const result = ref<EvaluationResult | null>(null);
const selected = ref<TreeSelectPayload | null>(null);
/** Sibling multi-select paths from the node tree (includes primary). */
const selectedPaths = ref<string[]>([]);
watch(selected, (s) => {
  if (!s) selectedPaths.value = [];
  refreshGltfClipNames();
});
const draftContent = ref("");
/**
 * Path → attribute errors from validateDocument (debounced with source gutter).
 * Tree / inspector mark matching nodes and param names in error color.
 */
const handleAttrErrors = ref(new Map<string, HandleAttrError[]>());
let handleErrorTimer: ReturnType<typeof setTimeout> | null = null;
function refreshHandleAttrErrors(content: string): void {
  handleAttrErrors.value = collectHandleAttrErrors(content);
}
function scheduleHandleAttrErrors(content: string): void {
  if (handleErrorTimer != null) clearTimeout(handleErrorTimer);
  handleErrorTimer = setTimeout(() => {
    handleErrorTimer = null;
    refreshHandleAttrErrors(content);
  }, 400);
}
watch(
  draftContent,
  (c) => {
    scheduleHandleAttrErrors(c);
  },
  { immediate: true }
);
const selectedAttrErrors = computed(() => {
  const path = selected.value && "path" in selected.value ? selected.value.path : "";
  if (!path) return [] as HandleAttrError[];
  return handleAttrErrors.value.get(path) ?? [];
});
/** Document-level undo / redo stacks (snapshots of draftContent). */
const undoStack = ref<string[]>([]);
const redoStack = ref<string[]>([]);
const canUndo = computed(() => undoStack.value.length > 0);
const canRedo = computed(() => redoStack.value.length > 0);
/** Bumps when the in-memory node clipboard changes (menus re-read canPaste). */
const clipboardEpoch = ref(0);
const canCopySelection = computed(() => {
  const paths = selectedPaths.value;
  if (paths.length > 1) return paths.every((p) => !!slotFromPath(p));
  const path = selected.value?.path;
  return !!path && !!slotFromPath(path);
});
const canDuplicateSelection = computed(() => {
  const paths = selectedPaths.value;
  if (paths.length > 1) {
    return paths.every((p) => canDuplicateAt(p, draftContent.value));
  }
  const path = selected.value?.path;
  return !!path && canDuplicateAt(path, draftContent.value);
});
const canPasteSelection = computed(() => {
  void clipboardEpoch.value;
  if (selectedPaths.value.length > 1) {
    const parent = clipboardParentPath(selectedPaths.value[0] ?? "");
    return !!parent && canPasteAt(parent, undefined, draftContent.value);
  }
  const path = selected.value?.path;
  return !!path && canPasteAt(path, undefined, draftContent.value);
});
/** Paths the Del / Edit→Delete actions can remove (clipboard slots + style cats). */
const canDeleteSelection = computed(() => {
  const paths = selectedPaths.value;
  if (paths.length > 1) {
    return paths.every((p) => !!slotFromPath(p));
  }
  const path = selected.value?.path ?? paths[0];
  if (!path) return false;
  if (path.startsWith("style:")) return true;
  return !!slotFromPath(path);
});
function canPasteAtPath(path: string): boolean {
  void clipboardEpoch.value;
  return canPasteAt(path, undefined, draftContent.value);
}
const HISTORY_MAX = 100;
/** Skip recording while applying undo/redo or hydrating from store. */
let applyingHistory = false;
let historyReady = false;
/** Currently displayed `s3dx:model` id. */
const activeModelId = ref("");
const showModel = ref(readStoredBool(SHOW_MODEL_KEY, true));
const showSource = ref(readStoredBool(SHOW_SOURCE_KEY, false));
const sourceDock = ref<DockEdge>(
  readStoredDockWithLegacy(SOURCE_DOCK_KEY, SOURCE_SIDE_KEY_LEGACY, "left")
);
const showAnimTools = ref(readStoredBool(SHOW_ANIM_TOOLS_KEY, true));
const showSmartToolbar = ref(readStoredBool(SHOW_SMART_TOOLBAR_KEY, true));
const showNodeParams = ref(readStoredBool(SHOW_NODE_PARAMS_KEY, true));
const nodeParamsDock = ref<DockEdge>(
  readStoredDockWithLegacy(
    NODE_PARAMS_DOCK_KEY,
    NODE_PARAMS_SIDE_KEY_LEGACY,
    "right"
  )
);

const nodeParamsMoreOptions = computed<DropdownOption[]>(() => [
  {
    content: t("app.dock"),
    value: "dock",
    prefixIcon: menuPrefixIcon(LayoutIcon),
    children: [
      {
        content: t("app.dockLeft"),
        value: "dock-left",
        active: nodeParamsDock.value === "left",
        prefixIcon: menuPrefixIcon(ArrowLeftIcon),
      },
      {
        content: t("app.dockRight"),
        value: "dock-right",
        active: nodeParamsDock.value === "right",
        prefixIcon: menuPrefixIcon(ArrowRightIcon),
      },
      {
        content: t("app.dockTop"),
        value: "dock-top",
        active: nodeParamsDock.value === "top",
        prefixIcon: menuPrefixIcon(ArrowUpIcon),
      },
      {
        content: t("app.dockBottom"),
        value: "dock-bottom",
        active: nodeParamsDock.value === "bottom",
        prefixIcon: menuPrefixIcon(ArrowDownIcon),
      },
    ],
    divider: true,
  },
  {
    content: t("app.hide"),
    value: "hide",
    prefixIcon: menuPrefixIcon(CloseIcon),
  },
]);

function onNodeParamsMoreClick(item: DropdownOption): void {
  if (item.value === "dock-left") setNodeParamsDock("left");
  else if (item.value === "dock-right") setNodeParamsDock("right");
  else if (item.value === "dock-top") setNodeParamsDock("top");
  else if (item.value === "dock-bottom") setNodeParamsDock("bottom");
  else if (item.value === "hide") setShowNodeParams(false);
}

/** Nested「停靠」opens right unless the trigger is too close to the viewport edge. */
const nodeParamsMoreDirection = ref<DropdownSubmenuDirection>("right");
const nodeParamsMoreBtn = ref<{ $el?: HTMLElement } | null>(null);

function updateNodeParamsMoreDirection(): void {
  const el = nodeParamsMoreBtn.value?.$el ?? null;
  nodeParamsMoreDirection.value = pickDropdownSubmenuDirection(el, 140);
}

const treeWidth = ref(readStoredWidth(TREE_W_KEY, TREE_W_DEFAULT, TREE_W_MIN, TREE_W_MAX));
const inspectorWidth = ref(
  readStoredWidth(INSPECTOR_W_KEY, INSPECTOR_W_DEFAULT, INSPECTOR_W_MIN, INSPECTOR_W_MAX)
);
const inspectorHeight = ref(
  readStoredWidth(INSPECTOR_H_KEY, INSPECTOR_H_DEFAULT, INSPECTOR_H_MIN, 800)
);
const sourceWidth = ref(
  readStoredWidth(SOURCE_W_KEY, SOURCE_W_DEFAULT, SOURCE_W_MIN, SOURCE_W_MAX)
);
const sourceHeight = ref(
  readStoredWidth(SOURCE_H_KEY, SOURCE_H_DEFAULT, SOURCE_H_MIN, 800)
);
const resizing = ref<
  "tree" | "inspector" | "inspector-row" | "source" | "ai" | null
>(null);
const aiMountEl = ref<HTMLElement | null>(null);
const midEl = ref<HTMLElement | null>(null);
const leftRailEl = ref<HTMLElement | null>(null);
const inspectorMountLeft = ref<HTMLElement | null>(null);
const inspectorMountRight = ref<HTMLElement | null>(null);

const inspectorOnRight = computed(
  () => showNodeParams.value && nodeParamsDock.value === "right"
);
/** Left-rail docks: left / top / bottom (right is its own column). */
const inspectorOnLeft = computed(
  () => showNodeParams.value && nodeParamsDock.value !== "right"
);
const inspectorAboveTree = computed(() => nodeParamsDock.value === "top");

const inspectorMountEl = computed(() => {
  if (!showNodeParams.value) return null;
  return inspectorOnLeft.value
    ? inspectorMountLeft.value
    : inspectorMountRight.value;
});

const leftRailStyle = computed(() => {
  if (!inspectorOnLeft.value) return undefined;
  if (inspectorAboveTree.value) {
    return {
      gridTemplateRows: `${inspectorHeight.value}px 0px minmax(0, 1fr)`,
      gridTemplateAreas: `"inspector" "handle" "tree"`,
    };
  }
  return {
    gridTemplateRows: `minmax(0, 1fr) 0px ${inspectorHeight.value}px`,
    gridTemplateAreas: `"tree" "handle" "inspector"`,
  };
});

/** Mid pane too narrow → auto-stack when source dock is left/right. */
const midNarrow = ref(false);
const treePanel = ref<{
  syncAfterEdit: (
    parentPath?: string,
    opts?: { select?: "last-child" | "self" }
  ) => void;
  selectPath: (path: string | null | undefined) => void;
  scrollPathIntoView: (path: string | null | undefined) => void;
  resyncAfterHistory: (path?: string | null) => boolean;
  smartToolbarForPath: (path: string | null | undefined) => SmartToolbarSpec;
  smartToolbarForPaths: (paths: string[]) => SmartToolbarSpec;
  jumpSelectedHref: () => boolean;
} | null>(null);

/** Refresh smart toolbar menus when selection or document structure changes. */
const smartToolbarRevision = computed(
  () =>
    `${selectedPaths.value.join(",")}|${selected.value?.path ?? ""}|${draftContent.value.length}|${result.value ? 1 : 0}|${clipboardEpoch.value}`
);

function resolveSmartToolbar(path: string | null): SmartToolbarSpec {
  const paths = selectedPaths.value;
  if (paths.length > 1) {
    return treePanel.value?.smartToolbarForPaths(paths) ?? { mode: "none" };
  }
  return treePanel.value?.smartToolbarForPath(path) ?? { mode: "none" };
}
const drillMarks = ref<{ path: string; n: number }[]>([]);
const sectionEditorOpen = ref(false);
const sectionEditorPath = ref("");
const sectionEditorXml = ref("");
const interactHost = ref<{
  setHighlight: (path: string | null | undefined) => void;
  exitDrill: (options?: { select?: string | null }) => void;
  getInteract: () => InteractViewport | null;
} | null>(null);

/** Bumps when live params / session change so metadata resolve refresh. */
const paramEpoch = ref(0);

function resolveMetadataAttr(
  raw: string
): { ok: true; value: unknown } | { ok: false; warning: string } | null {
  return interactHost.value?.getInteract()?.resolveAttr(raw) ?? null;
}

function getAnimViewer(): EmbedViewer | null {
  return interactHost.value?.getInteract()?.viewer ?? null;
}

const gltfClipNames = ref<string[]>([]);

function refreshGltfClipNames(): void {
  const path =
    selected.value?.kind === "geometry" ? selected.value.path : undefined;
  gltfClipNames.value = asGltfViewer(getAnimViewer())?.listGltfClips?.(path) ?? [];
}
const inspectorPanel = ref<{
  applyTransformPreview: (
    path: string,
    transform: string,
    attrs?: Record<string, string>
  ) => void;
} | null>(null);
const sourcePanel = ref<{
  revealPath: (
    path: string | null | undefined,
    options?: { scroll?: boolean }
  ) => void;
  applyFormat: (text: string, mode?: FormatXmlMode) => Promise<string>;
  measureEditorPrintWidth: () => number;
  flushPending: () => void;
  focus: () => void;
} | null>(null);
/** True while applying a caret→tree selection (skip source re-reveal scroll). */
let syncingFromSource = false;

/** Explicit format only (menu / toolbar click) — never auto-run on edits. */
async function formatSourceContent(
  content: string,
  mode: FormatXmlMode = "pretty"
): Promise<string> {
  if (sourcePanel.value) {
    return sourcePanel.value.applyFormat(content, mode);
  }
  const printWidth =
    mode === "pretty"
      ? Math.max(40, Math.floor((sourceWidth.value - 48) / 8))
      : undefined;
  const result = await formatXml(content, { mode, printWidth });
  return result.ok ? result.content : content;
}

const workspaceEl = ref<HTMLElement | null>(null);
const workspaceStyle = computed(() => {
  const cols = [
    `${treeWidth.value}px`,
    "0px",
    "minmax(0, 1fr)",
  ];
  if (inspectorOnRight.value) {
    cols.push("0px", `${inspectorWidth.value}px`);
  }
  return { gridTemplateColumns: cols.join(" ") };
});

const aiDockOpen = computed(
  () => showAiAssistant.value && chatStore.open
);

/** AI column is page-level: right of topbar + body (cross-route chrome). */
const editPageStyle = computed(() => {
  if (!aiDockOpen.value) return undefined;
  return {
    gridTemplateColumns: `minmax(0, 1fr) 0px ${chatStore.width}px`,
  };
});

const editPageEl = ref<HTMLElement | null>(null);

watch(
  [aiMountEl, aiDockOpen],
  ([el, open]) => {
    chatStore.setMountEl(open && el ? el : null);
  },
  { flush: "post" }
);

const midBoth = computed(() => showSource.value && showModel.value);

/** Explicit top/bottom, or auto-stack when left/right and mid is narrow. */
const midStacked = computed(() => {
  if (!midBoth.value) return false;
  const dock = sourceDock.value;
  if (dock === "top" || dock === "bottom") return true;
  return midNarrow.value;
});

/** Source comes before the model in reading order (left/top). */
const sourceFirst = computed(() => {
  const dock = sourceDock.value;
  if (midStacked.value) {
    return dock === "top" || dock === "left";
  }
  return dock === "left" || dock === "top";
});

const midStyle = computed(() => {
  if (!midBoth.value) return undefined;
  if (midStacked.value) {
    // Cap source row so it cannot shove the viewport (and outer inspector) away.
    return sourceFirst.value
      ? {
          gridTemplateColumns: "minmax(0, 1fr)",
          gridTemplateRows: `minmax(0, ${sourceHeight.value}px) 0px minmax(0, 1fr)`,
          gridTemplateAreas: `"source" "handle" "viewport"`,
        }
      : {
          gridTemplateColumns: "minmax(0, 1fr)",
          gridTemplateRows: `minmax(0, 1fr) 0px minmax(0, ${sourceHeight.value}px)`,
          gridTemplateAreas: `"viewport" "handle" "source"`,
        };
  }
  // minmax(0, Npx): source may shrink — fixed Npx was expanding mid and
  // pushing the inspector off-screen when the window was only moderately wide.
  return sourceFirst.value
    ? {
        gridTemplateColumns: `minmax(0, ${sourceWidth.value}px) 0px minmax(0, 1fr)`,
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateAreas: `"source handle viewport"`,
      }
    : {
        gridTemplateColumns: `minmax(0, 1fr) 0px minmax(0, ${sourceWidth.value}px)`,
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateAreas: `"viewport handle source"`,
      };
});

function updateMidStack(): void {
  const el = midEl.value;
  if (!el || !midBoth.value) {
    midNarrow.value = false;
    return;
  }
  midNarrow.value = el.clientWidth < MID_STACK_BREAKPOINT;
}

function persistViewFlags(): void {
  try {
    localStorage.setItem(SHOW_MODEL_KEY, showModel.value ? "1" : "0");
    localStorage.setItem(SHOW_SOURCE_KEY, showSource.value ? "1" : "0");
    localStorage.setItem(SOURCE_DOCK_KEY, sourceDock.value);
    localStorage.setItem(SHOW_ANIM_TOOLS_KEY, showAnimTools.value ? "1" : "0");
    localStorage.setItem(
      SHOW_SMART_TOOLBAR_KEY,
      showSmartToolbar.value ? "1" : "0"
    );
    localStorage.setItem(SHOW_NODE_PARAMS_KEY, showNodeParams.value ? "1" : "0");
    localStorage.setItem(NODE_PARAMS_DOCK_KEY, nodeParamsDock.value);
  } catch {
    /* ignore */
  }
}

function setShowModel(next: boolean): void {
  if (!next && !showSource.value) return;
  showModel.value = next;
  persistViewFlags();
}

function setShowSource(next: boolean): void {
  if (!next && !showModel.value) return;
  showSource.value = next;
  persistViewFlags();
}

function setSourceDock(dock: DockEdge): void {
  if (sourceDock.value === dock) return;
  sourceDock.value = dock;
  persistViewFlags();
}

function setShowAnimTools(next: boolean): void {
  showAnimTools.value = next;
  persistViewFlags();
}

function setShowSmartToolbar(next: boolean): void {
  showSmartToolbar.value = next;
  persistViewFlags();
}

function setShowNodeParams(next: boolean): void {
  showNodeParams.value = next;
  persistViewFlags();
}

function setNodeParamsDock(dock: DockEdge): void {
  if (nodeParamsDock.value === dock) return;
  nodeParamsDock.value = dock;
  persistViewFlags();
}

/**
 * Keep source reveal marks in sync with `selected`.
 * Caret-driven updates pass `scroll: false` so the view does not jump.
 */
function revealSelectedInSource(options: { scroll?: boolean } = {}): void {
  if (!showSource.value || !sourcePanel.value) return;
  sourcePanel.value.revealPath(selected.value?.path, options);
}

async function onSourceCursorPath(path: string | null): Promise<void> {
  // Blank / non-node caret → clear selection (same as empty viewport click).
  if (!path) {
    if (!selected.value) {
      revealSelectedInSource({ scroll: false });
      return;
    }
    syncingFromSource = true;
    try {
      selected.value = null;
      treePanel.value?.selectPath(null);
      interactHost.value?.setHighlight(null);
      await nextTick();
    } finally {
      syncingFromSource = false;
    }
    revealSelectedInSource({ scroll: false });
    return;
  }
  if (selected.value?.path === path) {
    interactHost.value?.setHighlight(path);
    treePanel.value?.scrollPathIntoView(path);
    revealSelectedInSource({ scroll: false });
    return;
  }
  // selectPath emits select on a nested nextTick — keep the guard until then
  // so watch(selected) does not scroll the source under the caret.
  syncingFromSource = true;
  try {
    treePanel.value?.selectPath(path);
    interactHost.value?.setHighlight(path);
    await nextTick();
    await nextTick();
  } finally {
    syncingFromSource = false;
  }
  revealSelectedInSource({ scroll: false });
}

const bootstrapping = ref(true);

const file = computed(() => store.getById(props.id) ?? null);
// Compare LF forms: syncFromStore / CodeMirror always normalize CRLF, so raw
// stored `\r\n` must not count as an unsaved edit.
const dirty = computed(
  () =>
    !!file.value?.dirty ||
    draftContent.value !== normalizeXmlNewlines(file.value?.content ?? "")
);
const pageReady = computed(() => store.ready && !!file.value && !bootstrapping.value);
/** Draft 0.2 nsdef drives insert/inspector; 0.1 (and other) show an explicit hint. */
const draftGate = computed(() => documentDraftGate(draftContent.value));
const draftHint = computed(() => {
  const key = draftGate.value.hintKey;
  return key ? t(`app.${key}`) : "";
});
const activeFileId = computed(() => file.value?.id ?? null);
const {
  documentAssetUrls,
  documentAssetEntries,
  refreshDocumentAssetUrls,
  pickAndAttachGltf,
  listReferencedAssets,
} = useDocumentAssets(activeFileId, {
  content: () => draftContent.value,
  files: () => store.files,
});
const isPackageDocument = computed(() =>
  /\.svg3dxz$/i.test(file.value?.name ?? "")
);
const contentLoading = computed(
  () =>
    pageReady.value &&
    showModel.value &&
    !!draftContent.value &&
    !result.value
);
/** Viewport overlay only — cleared once Three.js / interact is mounted. */
const viewportSpaceReady = ref(false);
const showViewportSkeleton = computed(
  () =>
    pageReady.value &&
    showModel.value &&
    !!draftContent.value &&
    !viewportSpaceReady.value
);

function editOk(
  message: string,
  data?: unknown
): StudioEditToolResult {
  return data === undefined ? { ok: true, message } : { ok: true, message, data };
}

function editFail(message: string, data?: unknown): StudioEditToolResult {
  return data === undefined ? { ok: false, message } : { ok: false, message, data };
}

const AI_TOOL_HINTS = [
  "Handles come from list_nodes or find_node_by_id. Prefer the xml id once the node has one. Index handles such as defs:main.7 expire after an insert, delete, or move of an earlier sibling; a stale index returns handle.stale instead of editing another node.",
  "assign_material writes built-ins as material=\"steel\" and document materials as material=\"url(#id)\". get_material reports fallback. validate_document lists every issue. Its outer ok means the call ran; documentValid means the document passed. repairs is an edit_document ops list and is not applied.",
  "New nodes receive an id. ensure_node_ids fills ids that are still missing. edit_document submits insert, update, delete, move, assign_material, and ensure_ids as one commit: any error writes nothing and one success is one undo. Pass validate_document.repairs to fix every mechanical error in that one undo. Set attrs.id when a later op in the same transaction must refer to a new node.",
  "get_node_schema returns type, required, insertDefault (editor snippet), whenOmitted (evaluator), and onInvalid. kind=shared or kind=s3dx:transform returns placement attributes. label and dimension carry a text body; write it with updates.text. capture_preview returns a JPEG, evaluator runtimeWarnings, and the same documentValid / repairs as validate_document.",
  "add_texture creates a document texture (mirror of add_material). list_nodes scope materials includes textures; scope textures is textures only. rename_node_id (or update_node_attrs id) rewrites material/texture/group href refs — do not rename those ids via update_nodes or edit_document.",
  "Sidecar assets: attach_document_asset puts a chat upload (glb/gltf/bin/png/jpg/webp/ktx2) next to the document; list_document_assets lists path+origin. For fn=image textures set href to that path. duplicate_node clones with remapped ids; copy_node/cut_node/paste_node use the Studio node clipboard.",
];

function getEditSnapshot() {
  const sel = selected.value;
  return {
    fileId: file.value?.id ?? null,
    fileName: file.value?.name ?? null,
    dirty: dirty.value,
    canUndo: canUndo.value,
    canRedo: canRedo.value,
    selectedPath: sel?.path ?? null,
    selectedKind: sel?.kind ?? null,
    activeModelId: activeModelId.value,
    sourceLength: draftContent.value.length,
    panels: {
      model: showModel.value,
      source: showSource.value,
      animTools: showAnimTools.value,
      smartToolbar: showSmartToolbar.value,
      nodeParams: showNodeParams.value,
    },
    toolHints: AI_TOOL_HINTS,
  };
}

async function commitAiContent(
  next: string,
  message: string,
  data: unknown,
  syncPath?: string
): Promise<StudioEditToolResult> {
  if (!file.value) return editFail("no active file");
  const formatted = normalizeXmlNewlines(next);
  if (formatted === draftContent.value) return editOk(message, data);
  draftContent.value = formatted;
  await store.updateContent(file.value.id, formatted, true);
  await nextTick();
  if (syncPath) treePanel.value?.syncAfterEdit(syncPath);
  else revealSelectedInSource({ scroll: false });
  return editOk(message, data);
}

function parentGroupFromPath(path: string): string {
  const info = nodeKindAtPath(draftContent.value, path);
  if (info?.kind === "group" && info.id) return info.id;
  return "";
}

async function applyBridgeSource(
  next: string,
  message: string
): Promise<StudioEditToolResult> {
  if (!file.value) return editFail("no active file");
  const normalized = normalizeXmlNewlines(next);
  if (normalized === draftContent.value) return editOk("unchanged");
  draftContent.value = normalized;
  selected.value = null;
  interactHost.value?.setHighlight(null);
  await store.updateContent(file.value.id, normalized, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("models", { select: "self" });
  return editOk(message, { length: normalized.length });
}

onMounted(async () => {
  syncIslandTheme(editPageEl.value);
  window.addEventListener("pointermove", onResizeMove);
  window.addEventListener("pointerup", stopResize);
  window.addEventListener("pointercancel", stopResize);
  // Capture so source Ctrl+Z/Y never reaches a private editor history.
  window.addEventListener("keydown", onEditKeydown, true);
  bootstrapping.value = true;
  if (!store.ready) await store.hydrate();
  await syncFromStore();
  await refreshDocumentAssetUrls();
  bootstrapping.value = false;

  registerStudioEditBridge({
    getSnapshot: getEditSnapshot,
    getSource: (opts = {}) => {
      const full = draftContent.value;
      const offset = Math.max(0, Math.floor(opts.offset ?? 0));
      const maxChars = Math.max(1, Math.floor(opts.maxChars ?? 120_000));
      const slice = full.slice(offset, offset + maxChars);
      return {
        content: slice,
        truncated: offset + slice.length < full.length || offset > 0,
        length: full.length,
        offset,
      };
    },
    setSource: (content) => applyBridgeSource(content, "source updated"),
    replaceInSource: async ({ find, replace, all }) => {
      const before = draftContent.value;
      if (!before.includes(find)) return editFail("find string not found");
      const parts = before.split(find);
      const count = all ? parts.length - 1 : 1;
      const next = all ? parts.join(replace) : before.replace(find, replace);
      const result = await applyBridgeSource(next, "source replaced");
      if (!result.ok) return result;
      return editOk(result.message, {
        ...(result.data as object),
        replacements: count,
      });
    },
    save: async () => {
      if (!file.value) return editFail("no active file");
      await onSave();
      return editOk("saved", { id: file.value.id });
    },
    undo: async () => {
      if (!canUndo.value) return editFail("nothing to undo");
      await onUndo();
      return editOk("undone", getEditSnapshot());
    },
    redo: async () => {
      if (!canRedo.value) return editFail("nothing to redo");
      await onRedo();
      return editOk("redone", getEditSnapshot());
    },
    format: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onFormatMenu();
      if (draftContent.value === before) return editOk("format unchanged");
      return editOk("formatted", { length: draftContent.value.length });
    },
    optimize: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      // AI / tools skip the dialog and run every pass.
      await runOptimize(defaultOptimizeOptions());
      if (draftContent.value === before) return editOk("optimize unchanged");
      return editOk("optimized", { length: draftContent.value.length });
    },
    exportDocument: async () => {
      if (!file.value) return editFail("no active file");
      onDownload();
      return editOk("exported svg3dx", { name: file.value.name });
    },
    exportPackage: async () => {
      if (!file.value) return editFail("no active file");
      await onDownloadPackage();
      return editOk("exported package", {
        name: packageDownloadName(file.value.name),
      });
    },
    getSelection: () => {
      const sel = selected.value;
      if (!sel) return editOk("no selection", null);
      return editOk("selection", {
        kind: sel.kind,
        path: sel.path,
        ...(sel.kind === "geometry"
          ? { className: sel.className }
          : sel.kind === "model"
            ? { modelId: sel.modelId }
            : sel.kind === "material"
              ? { materialId: sel.materialId }
              : sel.kind === "texture"
                ? { textureId: sel.textureId, fn: sel.fn }
                : sel.kind === "style"
                  ? {
                      name: sel.name,
                      groupId: sel.groupId,
                      scope: sel.scope,
                    }
                  : {}),
      });
    },
    selectPath: async (path) => {
      if (!path) {
        selected.value = null;
        interactHost.value?.setHighlight(null);
        treePanel.value?.selectPath(null);
        return editOk("cleared selection", null);
      }
      treePanel.value?.selectPath(path);
      await nextTick();
      const sel = selected.value;
      if (!sel || sel.path !== path) {
        interactHost.value?.setHighlight(path);
      }
      return editOk("selected", { path, kind: selected.value?.kind ?? null });
    },
    readNodeAttrs: (path) => {
      const attrs = readAttrsAtPath(draftContent.value, path);
      if (!attrs) return editFail(`path not found: ${path}`);
      const kind = nodeKindAtPath(draftContent.value, path);
      const text = readNodeTextBody(draftContent.value, path);
      return editOk("attrs", { path, kind, attrs, ...(text != null ? { text } : {}) });
    },
    updateNodeAttrs: async (path, updates) => {
      if (!file.value) return editFail("no active file");
      const resolved = resolveNodeHandle(draftContent.value, path);
      if (!resolved.ok) return editFail(resolved.message, resolved.candidates);
      const valid = validateNodeAttrs(
        draftContent.value,
        resolved.node.kind,
        resolved.handle,
        updates,
        { allowIdentityRename: true }
      );
      if (!valid.ok) return editFail(valid.message);
      const before = draftContent.value;
      await onNodeAttrsChange({ path: resolved.handle, updates: valid.updates });
      if (draftContent.value === before) {
        return editFail("attrs unchanged or path not found");
      }
      const renamed = valid.updates.id?.trim();
      const readPath =
        renamed && resolved.node.kind === "material"
          ? `material:${renamed}`
          : renamed && resolved.node.kind === "model" && !resolved.handle.includes(".")
            ? `model:${renamed}`
            : resolved.handle;
      const text = readNodeTextBody(draftContent.value, readPath);
      return editOk("attrs updated", {
        path: readPath,
        ...(resolved.resolvedFromId
          ? { resolvedFromId: resolved.resolvedFromId }
          : {}),
        ...(valid.notes.length ? { notes: valid.notes } : {}),
        attrs: readAttrsAtPath(draftContent.value, readPath),
        ...(text != null ? { text } : {}),
      });
    },
    addGroup: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onAddGroup();
      if (draftContent.value === before) return editFail("add group failed");
      return editOk("group added");
    },
    addModel: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onAddModel();
      if (draftContent.value === before) return editFail("add model failed");
      return editOk("model added");
    },
    addMaterial: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onAddMaterial();
      if (draftContent.value === before) return editFail("add material failed");
      return editOk("material added");
    },
    addTexture: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      const id = await onAddTexture();
      if (!id || draftContent.value === before) {
        return editFail("add texture failed");
      }
      return editOk("texture added", { id, handle: `texture:${id}` });
    },
    addRootAnimate: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onAddRootAnimate();
      if (draftContent.value === before) return editFail("add animate failed");
      return editOk("root animate added");
    },
    addStyleCategory: async () => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      await onAddStyleCategory();
      if (draftContent.value === before) {
        return editFail("add style category failed");
      }
      return editOk("style category added");
    },
    addChild: async (opts) => {
      if (!file.value) return editFail("no active file");
      let parentPath = opts.parentPath?.trim() || "";
      let parentGroupId = opts.parentGroupId?.trim() || "";
      if (!parentPath && parentGroupId) parentPath = `defs:${parentGroupId}`;
      if (!parentGroupId && parentPath) parentGroupId = parentGroupFromPath(parentPath);
      if (!parentGroupId || !parentPath) {
        return editFail("missing parent group handle");
      }
      const attrs = { ...(opts.attrs ?? {}) };
      const href = (attrs.href || opts.href || "").trim();
      if (href) attrs.href = href;
      if (opts.kind === "gltf" && !href) {
        return editFail("gltf add_child requires href");
      }
      const kindName = opts.kind === "group" ? "group" : opts.kind;
      if (Object.keys(attrs).length) {
        const valid = validateNodeAttrs(
          draftContent.value,
          kindName,
          null,
          attrs
        );
        if (!valid.ok) return editFail(valid.message);
      }
      const selectedPath =
        selected.value && "path" in selected.value ? selected.value.path : null;
      const snippet =
        opts.kind === "gltf" && href
          ? gltfSnippet(href)
          : opts.kind === "label" || opts.kind === "dimension"
            ? snippetForAnnotationInsert(
                opts.kind,
                "group",
                attrs,
                draftContent.value,
                selectedPath
              ) ?? undefined
            : undefined;
      const inserted = insertChildIntoGroup(
        draftContent.value,
        parentGroupId,
        opts.kind,
        snippet ? { snippet } : undefined
      );
      if (inserted.content === draftContent.value) {
        return editFail("add child failed");
      }
      let content = inserted.content;
      const handle = lastChildHandle(content, parentPath);
      if (!handle) return editFail("add child failed");
      let notes: string[] = [];
      if (Object.keys(attrs).length) {
        const valid = validateNodeAttrs(
          content,
          nodeKindAtPath(content, handle)?.kind ?? kindName,
          handle,
          attrs
        );
        if (!valid.ok) return editFail(valid.message);
        const patched = applyAttrAndTextAtPath(content, handle, valid.updates);
        if (!patched) return editFail("failed to apply attrs");
        content = patched;
        notes = valid.notes;
      }
      const id = nodeKindAtPath(content, handle)?.id || inserted.childId || null;
      const text = readNodeTextBody(content, handle);
      return commitAiContent(
        content,
        "child added",
        {
          handle,
          kind: opts.kind,
          id,
          ...(text != null ? { text } : {}),
          ...(notes.length ? { notes } : {}),
        },
        parentPath
      );
    },
    addUse: async (opts) => {
      if (!file.value) return editFail("no active file");
      const modelId = opts.modelId || activeModelId.value;
      if (!modelId) return editFail("no active model");
      const before = draftContent.value;
      await onAddUse({
        modelId,
        path: `model:${modelId}`,
        href: opts.href,
      });
      if (draftContent.value === before) return editFail("add use failed");
      return editOk("use added", { modelId, href: opts.href ?? "" });
    },
    insertAtPath: async (opts) => {
      if (!file.value) return editFail("no active file");
      const parentPath = opts.parentPath.trim();
      const attrs = { ...(opts.attrs ?? {}) };
      const href = (attrs.href || opts.href || "").trim();
      if (href) attrs.href = href;
      if (opts.kind === "gltf" && !href) {
        return editFail("gltf insert_at_path requires href");
      }
      const parentKind = nodeKindAtPath(draftContent.value, parentPath)?.kind;
      const selectedPath =
        selected.value && "path" in selected.value ? selected.value.path : null;
      let snippet =
        opts.kind === "gltf" && href
          ? gltfSnippet(href)
          : snippetForAnnotationInsert(
              opts.kind,
              parentKind,
              attrs,
              draftContent.value,
              selectedPath
            );
      if (!snippet) return editFail(`unknown kind: ${opts.kind}`);
      let notes: string[] = [];
      let bodyText: string | undefined;
      if (Object.keys(attrs).length) {
        const valid = validateNodeAttrs(
          draftContent.value,
          opts.kind,
          null,
          attrs
        );
        if (!valid.ok) return editFail(valid.message);
        const split = splitAttrAndTextUpdates(valid.updates);
        snippet = applyAttrsToSnippet(snippet, split.attrs);
        bodyText = split.text;
        notes = valid.notes;
      }
      const stamped = ensureSnippetId(snippet, draftContent.value, opts.kind);
      snippet = stamped.snippet;
      let content = insertXmlAtPath(
        draftContent.value,
        parentPath,
        `      ${snippet}`
      );
      if (!content) return editFail("insert failed");
      const handle = lastChildHandle(content, parentPath);
      if (!handle) return editFail("insert failed");
      if (bodyText !== undefined) {
        const withBody = applyAttrAndTextAtPath(content, handle, {
          __textBody: bodyText,
        });
        if (!withBody) return editFail("failed to write body text");
        content = withBody;
      }
      const text = readNodeTextBody(content, handle);
      return commitAiContent(
        content,
        "inserted",
        {
          handle,
          kind: opts.kind,
          id: nodeKindAtPath(content, handle)?.id || null,
          ...(text != null ? { text } : {}),
          ...(notes.length ? { notes } : {}),
        },
        parentPath
      );
    },
    listNodes: (opts = {}) => {
      const scope = opts.scope ?? "all";
      if (
        scope !== "all" &&
        scope !== "definitions" &&
        scope !== "instances" &&
        scope !== "materials" &&
        scope !== "textures"
      ) {
        return editFail(
          "scope must be all|definitions|instances|materials|textures"
        );
      }
      const data = listDocumentNodes(draftContent.value, {
        scope,
        kind: opts.kind,
        limit: opts.limit,
      });
      return editOk(`nodes:${data.nodes.length}`, {
        ...data,
        handleLifetime: HANDLE_LIFETIME,
      });
    },
    findNodeById: (id) => {
      const matches = findNodeById(draftContent.value, id);
      if (!matches.length) {
        return editFail(
          `no element with id '${id}'. Use list_nodes. Geometry ids are not tree handles.`
        );
      }
      return editOk(`found:${matches.length}`, {
        id,
        matches,
        handleLifetime: HANDLE_LIFETIME,
      });
    },
    getMaterial: (handle) => {
      const resolved = resolveNodeHandle(draftContent.value, handle);
      if (!resolved.ok) {
        return editFail(resolved.message, resolved.candidates);
      }
      const view = materialView(draftContent.value, resolved.handle);
      if (!view) return editFail(`path not found: ${resolved.handle}`);
      return editOk(view.effective.fellBack ? "material fallback" : "material", {
        ...view,
        ...(resolved.resolvedFromId
          ? { resolvedFromId: resolved.resolvedFromId }
          : {}),
      });
    },
    assignMaterial: async (handle, materialId) => {
      if (!file.value) return editFail("no active file");
      const resolved = resolveNodeHandle(draftContent.value, handle);
      if (!resolved.ok) {
        return editFail(resolved.message, resolved.candidates);
      }
      const valid = validateNodeAttrs(
        draftContent.value,
        resolved.node.kind,
        resolved.handle,
        { material: materialId }
      );
      if (!valid.ok) return editFail(valid.message);
      const next = applyAttrsAtPath(
        draftContent.value,
        resolved.handle,
        valid.updates
      );
      if (!next) return editFail(`path not found: ${resolved.handle}`);
      const view = materialView(next, resolved.handle);
      const overridden = view?.overridden === true;
      return commitAiContent(
        next,
        overridden
          ? "material assigned; a class or inline style still overrides it"
          : "material assigned",
        {
          ...view,
          ...(valid.notes.length ? { notes: valid.notes } : {}),
          ...(resolved.resolvedFromId
            ? { resolvedFromId: resolved.resolvedFromId }
            : {}),
        }
      );
    },
    updateNodes: async (edits) => {
      if (!file.value) return editFail("no active file");
      const result = applyNodeUpdates(draftContent.value, edits);
      if (!result.ok) return editFail(result.message, { errors: result.errors });
      return commitAiContent(result.content, "nodes updated", {
        count: result.results.length,
        undo: "single",
        results: result.results,
        handleLifetime: HANDLE_LIFETIME,
      });
    },
    renameNodeId: async (handle, newId) => {
      if (!file.value) return editFail("no active file");
      const id = newId.trim();
      if (!id) return editFail("missing newId");
      const resolved = resolveNodeHandle(draftContent.value, handle);
      if (!resolved.ok) return editFail(resolved.message, resolved.candidates);
      const oldId = resolved.node.id ?? "";
      if (oldId === id) {
        return editOk("id unchanged", {
          handle: resolved.handle,
          id,
        });
      }
      const valid = validateNodeAttrs(
        draftContent.value,
        resolved.node.kind,
        resolved.handle,
        { id },
        { allowIdentityRename: true }
      );
      if (!valid.ok) return editFail(valid.message);
      const before = draftContent.value;
      await onNodeAttrsChange({
        path: resolved.handle,
        updates: valid.updates,
      });
      if (draftContent.value === before) {
        return editFail("rename failed or path not found");
      }
      const renamed = valid.updates.id?.trim() || id;
      const readPath =
        resolved.node.kind === "material"
          ? `material:${renamed}`
          : resolved.node.kind === "texture"
            ? `texture:${renamed}`
            : resolved.node.kind === "model" && !resolved.handle.includes(".")
              ? `model:${renamed}`
              : resolved.node.kind === "group" &&
                  resolved.handle.startsWith("defs:") &&
                  !resolved.handle.includes(".")
                ? `defs:${renamed}`
                : resolved.handle;
      return editOk("id renamed", {
        oldId,
        id: renamed,
        path: readPath,
        kind: resolved.node.kind,
        refsRewritten:
          resolved.node.kind === "material" ||
          resolved.node.kind === "texture" ||
          (resolved.node.kind === "group" &&
            resolved.handle.startsWith("defs:") &&
            !resolved.handle.includes(".")),
        ...(resolved.resolvedFromId
          ? { resolvedFromId: resolved.resolvedFromId }
          : {}),
      });
    },
    duplicateNode: async (path) => {
      if (!file.value) return editFail("no active file");
      if (!canDuplicateAt(path, draftContent.value)) {
        return editFail(`cannot duplicate: ${path}`);
      }
      const before = draftContent.value;
      const result = duplicateNodeAt(draftContent.value, path);
      if (!result || result.content === before) {
        return editFail(`duplicate failed: ${path}`);
      }
      draftContent.value = result.content;
      await store.updateContent(file.value.id, result.content, true);
      await nextTick();
      treePanel.value?.syncAfterEdit(result.selectPath, { select: "self" });
      return editOk("node duplicated", {
        path: result.selectPath,
        from: path,
      });
    },
    copyNode: (path) => {
      if (!file.value) return editFail("no active file");
      if (!copyNodeFromPath(draftContent.value, path)) {
        return editFail(`cannot copy: ${path}`);
      }
      bumpClipboardEpoch();
      const payload = getClipboard();
      return editOk("copied", {
        path,
        kind: payload?.kind ?? null,
        slot: payload?.slot ?? null,
      });
    },
    cutNode: async (path) => {
      if (!file.value) return editFail("no active file");
      if (!copyNodeFromPath(draftContent.value, path)) {
        return editFail(`cannot cut: ${path}`);
      }
      bumpClipboardEpoch();
      const content = removePathForCut(draftContent.value, path);
      if (!content) return editFail(`cut failed: ${path}`);
      const selectPath = path.startsWith("material:")
        ? "materials"
        : path.startsWith("texture:")
          ? "textures"
          : path.startsWith("anim:")
            ? "animations"
            : path.startsWith("model:") && !path.includes(".", 6)
              ? "models"
              : treeParentPath(path);
      draftContent.value = content;
      if (selected.value?.path === path) {
        selected.value = null;
        interactHost.value?.setHighlight(null);
      }
      await store.updateContent(file.value.id, content, true);
      await nextTick();
      treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
      const payload = getClipboard();
      return editOk("cut", {
        path,
        kind: payload?.kind ?? null,
        slot: payload?.slot ?? null,
      });
    },
    pasteNode: async (path) => {
      if (!file.value) return editFail("no active file");
      const target = (path ?? selected.value?.path ?? "").trim();
      if (!target) return editFail("missing paste path (pass path or select a node)");
      if (!canPasteAt(target, undefined, draftContent.value)) {
        return editFail(`cannot paste at: ${target}`);
      }
      const result = pasteClipboardAt(draftContent.value, target);
      if (!result) return editFail(`paste failed at: ${target}`);
      draftContent.value = result.content;
      await store.updateContent(file.value.id, result.content, true);
      await nextTick();
      bumpClipboardEpoch();
      const selectPath = result.selectPath;
      if (
        selectPath === "defs" ||
        selectPath === "models" ||
        selectPath === "materials" ||
        selectPath === "textures" ||
        selectPath === "animations"
      ) {
        treePanel.value?.syncAfterEdit(selectPath);
      } else {
        treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
      }
      return editOk("pasted", { path: selectPath, at: target });
    },
    listDocumentAssets: async () => {
      if (!file.value) return editFail("no active file");
      const entries = await listDocumentAssetEntries(file.value.id);
      return editOk(`assets:${entries.length}`, { assets: entries });
    },
    attachDocumentAsset: async (opts) => {
      if (!file.value) return editFail("no active file");
      const name = opts.name.trim();
      if (!name) return editFail("missing asset name");
      const href = (opts.path?.trim() || defaultAssetHref(name)).trim();
      if (!href) return editFail("invalid asset path");
      const mime =
        opts.mime?.trim() ||
        mimeForAssetPath(href) ||
        "application/octet-stream";
      try {
        const path = await putDocumentAsset(
          file.value.id,
          href,
          new Blob([opts.bytes], { type: mime }),
          mime,
          "external"
        );
        await refreshDocumentAssetUrls();
        return editOk("asset attached", { path, mime, name });
      } catch (e) {
        return editFail(e instanceof Error ? e.message : String(e));
      }
    },
    validateDocument: () => {
      const report = validateDocument(draftContent.value);
      return editOk(
        `validate documentValid:${report.documentValid} errors:${report.errorCount} repairs:${report.repairs.length}`,
        report
      );
    },
    ensureNodeIds: async () => {
      if (!file.value) return editFail("no active file");
      const result = assignMissingNodeIds(draftContent.value);
      if (!result.assigned.length) {
        return editOk("ids already present", { assigned: [] });
      }
      return commitAiContent(result.content, "ids assigned", {
        undo: "single",
        assigned: result.assigned,
        handleLifetime: HANDLE_LIFETIME,
      });
    },
    editDocument: async (ops: DocumentOp[]) => {
      if (!file.value) return editFail("no active file");
      const result = applyDocumentEdits(draftContent.value, ops, {
        selectedPath:
          selected.value && "path" in selected.value ? selected.value.path : null,
      });
      if (!result.ok) {
        return editFail(result.message, {
          code: result.code,
          ...(result.handle ? { handle: result.handle } : {}),
          ...(result.fix ? { fix: result.fix } : {}),
        });
      }
      return commitAiContent(
        result.content,
        "document edited",
        {
          undo: result.undo,
          results: result.results,
          handleLifetime: result.handleLifetime,
        },
        result.syncPath
      );
    },
    capturePreview: async (view) => {
      const doc = validateDocument(draftContent.value);
      const errors = doc.issues.filter((issue) => issue.severity === "error");
      const infos = doc.issues.filter((issue) => issue.severity === "info");
      const documentIssues = [...errors.slice(0, 40), ...infos.slice(0, 20)];
      const documentIssuesTruncated = errors.length > 40 || infos.length > 20;
      const interact = interactHost.value?.getInteract() ?? null;
      if (!interact) return editFail("viewport not ready");
      let warnings: string[] = [];
      try {
        const result = await interact.applySvg(draftContent.value, {
          fitCamera: false,
        });
        warnings = result.warnings ?? [];
      } catch (err) {
        return editFail(err instanceof Error ? err.message : "preview evaluate failed", {
          runtimeScope: RUNTIME_WARNING_SCOPE,
          documentIssues,
          documentErrors: doc.errorCount,
          documentInfos: doc.infoCount,
          documentValid: doc.documentValid,
          repairs: doc.repairs,
          documentIssuesTruncated,
        });
      }
      const shot = await captureViewerFrame(interact.viewer, view as PreviewView);
      if (!shot.ok) return editFail(shot.message);
      const runtimeWarnings = warnings.map((message) => ({
        message,
        category: classifyRenderWarning(message),
      }));
      return editOk(
        `preview:${shot.view} runtimeWarnings:${runtimeWarnings.length} documentValid:${doc.documentValid} documentErrors:${doc.errorCount} repairs:${doc.repairs.length}`,
        {
          view: shot.view,
          width: shot.width,
          height: shot.height,
          framed: shot.framed,
          mime: "image/jpeg",
          dataUrl: shot.dataUrl,
          runtimeWarnings,
          runtimeScope: RUNTIME_WARNING_SCOPE,
          documentIssues,
          documentErrors: doc.errorCount,
          documentInfos: doc.infoCount,
          documentValid: doc.documentValid,
          repairs: doc.repairs,
          documentIssuesTruncated,
        }
      );
    },
    deleteAtPath: async (path) => {
      if (!file.value) return editFail("no active file");
      const before = draftContent.value;
      if (path.startsWith("style:")) {
        const name = path.slice("style:".length).replace(/^\./, "");
        await onDeleteStyleCategory({ path, name });
      } else if (path.startsWith("model:") && !path.includes(".")) {
        await onDeleteModel({
          path,
          modelId: path.slice("model:".length),
        });
      } else if (path.startsWith("material:") || path.startsWith("texture:")) {
        const content = removeElementAtPath(draftContent.value, path);
        if (!content || content === before) {
          return editFail(`delete failed: ${path}`);
        }
        draftContent.value = content;
        if (selected.value?.path === path) {
          selected.value = null;
          interactHost.value?.setHighlight(null);
        }
        await store.updateContent(file.value.id, content, true);
        await nextTick();
        treePanel.value?.syncAfterEdit(
          path.startsWith("texture:") ? "textures" : "materials",
          { select: "self" }
        );
      } else {
        const info = nodeKindAtPath(draftContent.value, path);
        if (info?.kind === "group" && info.id) {
          await onDeleteNode({ path, groupId: info.id });
        } else {
          await onDeleteUse({ path });
        }
      }
      if (draftContent.value === before) {
        return editFail(`delete failed: ${path}`);
      }
      return editOk("deleted", { path });
    },
    setPanel: (panel, visible) => {
      if (panel === "model") setShowModel(visible);
      else if (panel === "source") setShowSource(visible);
      else if (panel === "animTools") setShowAnimTools(visible);
      else if (panel === "smartToolbar") setShowSmartToolbar(visible);
      else setShowNodeParams(visible);
      const snap = getEditSnapshot();
      if (panel === "model" && snap.panels.model !== visible && !visible) {
        return editFail("cannot hide model while source is hidden");
      }
      if (panel === "source" && snap.panels.source !== visible && !visible) {
        return editFail("cannot hide source while model is hidden");
      }
      return editOk("panel updated", snap.panels);
    },
  });
});

// `props.id` is bound from the route (`props: true`); useDocumentAssets
// already clears/refreshes the sidecar map when `activeFileId` changes.
watch(
  () => props.id,
  () => {
    // InteractHost remount (`:key="file.id"`) → loadSvg clears glTF cache.
    void syncFromStore();
  }
);

watch(selected, () => {
  // Tree / viewport selection: scroll source to the node.
  // Caret→path sets syncingFromSource and reveals itself without scroll.
  if (syncingFromSource) return;
  revealSelectedInSource({ scroll: true });
});

watch(showSource, async (visible) => {
  if (!visible) return;
  await nextTick();
  revealSelectedInSource({ scroll: true });
});

function resetHistory(): void {
  undoStack.value = [];
  redoStack.value = [];
}

function recordHistory(prev: string): void {
  if (!historyReady || applyingHistory) return;
  const last = undoStack.value[undoStack.value.length - 1];
  if (last === prev) return;
  undoStack.value.push(prev);
  if (undoStack.value.length > HISTORY_MAX) undoStack.value.shift();
  redoStack.value = [];
}

watch(draftContent, (next, prev) => {
  if (prev === undefined || next === prev) return;
  recordHistory(prev);
  // Model panel may be hidden (no InteractHost onResult). Still clear the
  // left tree when the source is emptied so nodes do not linger.
  if (!next.trim() && result.value) {
    result.value = emptyEvaluationResult();
    syncActiveModelFromResult(result.value);
  }
});

async function applyHistoryContent(
  next: string,
  options: { focusSource?: boolean } = {}
): Promise<void> {
  if (!file.value) return;
  const keepPath = selected.value?.path ?? null;
  applyingHistory = true;
  draftContent.value = next;
  await store.updateContent(file.value.id, next, true);
  applyingHistory = false;
  await nextTick();
  // syncAfterEdit() defaults to defs/last-child — that hijacks selection and
  // scrolls the source reveal to the wrong node after undo/redo.
  const restored = treePanel.value?.resyncAfterHistory(keepPath) ?? false;
  if (keepPath && !restored) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  await nextTick();
  revealSelectedInSource();
  if (options.focusSource && showSource.value) {
    sourcePanel.value?.focus();
  }
}

/** Commit any in-flight source typing so document undo sees the latest text. */
function flushSourcePending(): void {
  sourcePanel.value?.flushPending();
}

async function onUndo(options: { focusSource?: boolean } = {}): Promise<void> {
  flushSourcePending();
  if (!undoStack.value.length || !file.value) return;
  const prev = undoStack.value.pop()!;
  redoStack.value.push(draftContent.value);
  await applyHistoryContent(prev, options);
}

async function onRedo(options: { focusSource?: boolean } = {}): Promise<void> {
  flushSourcePending();
  if (!redoStack.value.length || !file.value) return;
  const next = redoStack.value.pop()!;
  undoStack.value.push(draftContent.value);
  await applyHistoryContent(next, options);
}

async function onFormatMenu(): Promise<void> {
  if (!file.value) return;
  const formatted = await formatSourceContent(draftContent.value, "pretty");
  if (formatted === draftContent.value) return;
  draftContent.value = formatted;
  await store.updateContent(file.value.id, formatted, true);
}

function onEditKeydown(e: KeyboardEvent): void {
  // Modal editors (section profile, …) own C/X/V/Del — don't steal them here.
  // Only Save remains page-level while a dialog is open.
  if (sectionEditorOpen.value || optimizeDialogVisible.value) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.shiftKey) void onSaveAs();
      else void onSave();
    }
    return;
  }

  const target = e.target as HTMLElement | null;
  const inField =
    !!target?.closest?.(
      "input, textarea, select, [contenteditable='true']"
    ) && !target.closest(".cm-editor");
  const inSource = !!target?.closest?.(".cm-editor");

  // Delete selected nodes (Del). Skip text fields and the source editor.
  if (
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.shiftKey &&
    e.key === "Delete"
  ) {
    if (inField || inSource) return;
    if (!canDeleteSelection.value) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void onDeleteSelection();
    return;
  }

  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return;
  const key = e.key.toLowerCase();

  // Save / Save As always win (including inspector fields).
  if (key === "s") {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.shiftKey) void onSaveAs();
    else void onSave();
    return;
  }

  // Keep native undo in inspector / dialog fields; CM is contenteditable and
  // must use the document stack instead.
  if (inField) return;
  if (key === "z" && !e.shiftKey) {
    e.preventDefault();
    e.stopImmediatePropagation();
    void onUndo();
  } else if (key === "y" || (key === "z" && e.shiftKey)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    void onRedo();
  } else if (!e.shiftKey && key === "d") {
    if (inSource) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void onDuplicateNode();
  } else if (!e.shiftKey && (key === "c" || key === "x" || key === "v")) {
    // Source editor keeps native text clipboard; node clipboard is for the tree.
    if (inSource) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (key === "c") onCopyNode();
    else if (key === "x") void onCutNode();
    else void onPasteNode();
  } else if (
    !e.shiftKey &&
    (key === "1" || key === "2" || key === "3" || key === "4" || key === "5")
  ) {
    // View toggles: 1 node params / 2 model / 3 source / 4 anim / 5 smart toolbar.
    e.preventDefault();
    e.stopImmediatePropagation();
    if (key === "1") setShowNodeParams(!showNodeParams.value);
    else if (key === "2") setShowModel(!showModel.value);
    else if (key === "3") setShowSource(!showSource.value);
    else if (key === "4") setShowAnimTools(!showAnimTools.value);
    else setShowSmartToolbar(!showSmartToolbar.value);
  } else if (!e.shiftKey && key === "g") {
    // Jump from selected <s3dx:use> / reference to its href target.
    // Source opens find with Mod-f; do not steal Mod-g from CM search inputs.
    if (target?.closest?.("input, textarea, select")) return;
    if (!treePanel.value?.jumpSelectedHref()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

async function syncFromStore(): Promise<void> {
  const f = store.getById(props.id);
  if (!f) {
    MessagePlugin.warning(t("app.fileMissing"));
    nav.goBrowse();
    return;
  }
  if (isGltfFileName(f.name)) {
    MessagePlugin.warning(t("browse.gltfPreviewNoEdit"));
    nav.goBrowse();
    return;
  }
  store.select(f.id);
  historyReady = false;
  applyingHistory = true;
  // Keep LF so source offsets match CodeMirror (which always normalizes CRLF).
  const normalized = normalizeXmlNewlines(f.content);
  draftContent.value = normalized;
  // Persist LF quietly so the next open matches draft without marking dirty.
  if (f.content !== normalized) {
    await store.updateContent(f.id, normalized, false);
  }
  applyingHistory = false;
  resetHistory();
  selected.value = null;
  result.value = null;
  viewportSpaceReady.value = false;
  activeModelId.value = "";
  interactHost.value?.exitDrill({ select: null });
  void nextTick(() => {
    historyReady = true;
  });
}

type LeaveUnsavedChoice = "save" | "discard" | "cancel";

function askLeaveUnsaved(fileName: string): Promise<LeaveUnsavedChoice> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: LeaveUnsavedChoice) => {
      if (settled) return;
      settled = true;
      dialog.hide();
      dialog.destroy();
      resolve(choice);
    };
    const dialog = DialogPlugin({
      header: t("app.unsavedLeaveHeader"),
      body: t("app.unsavedLeaveBody", { name: fileName }),
      theme: "warning",
      closeOnOverlayClick: false,
      closeOnEscKeydown: true,
      // Custom 3-button footer; hide default confirm/cancel.
      confirmBtn: null,
      cancelBtn: null,
      footer: () =>
        h(
          "div",
          {
            style: {
              display: "flex",
              justifyContent: "flex-end",
              gap: "8px",
              flexWrap: "wrap",
            },
          },
          [
            h(
              TButton,
              {
                theme: "primary",
                onClick: () => finish("save"),
              },
              () => t("app.save")
            ),
            h(
              TButton,
              {
                variant: "outline",
                onClick: () => finish("discard"),
              },
              () => t("app.unsavedLeaveDiscard")
            ),
            h(
              TButton,
              {
                variant: "outline",
                onClick: () => finish("cancel"),
              },
              () => t("app.cancel")
            ),
          ]
        ),
      onClose: () => finish("cancel"),
    });
  });
}

/** Returns true when navigation may proceed. */
async function confirmLeaveIfDirty(): Promise<boolean> {
  flushSourcePending();
  await nextTick();
  if (!dirty.value || !file.value) return true;
  const choice = await askLeaveUnsaved(file.value.name);
  if (choice === "cancel") return false;
  if (choice === "save") {
    flushSourcePending();
    await nextTick();
    try {
      await onSave();
    } catch {
      MessagePlugin.error(t("app.saveFailed"));
      return false;
    }
    return true;
  }
  const restored = await store.discardChanges(file.value.id);
  if (restored) {
    applyingHistory = true;
    // Keep draft in sync with persisted body so dirty clears before leave.
    const normalized = normalizeXmlNewlines(restored.content);
    draftContent.value = normalized;
    if (restored.content !== normalized) {
      await store.updateContent(restored.id, normalized, false);
    }
    applyingHistory = false;
  }
  return true;
}

/**
 * Confirm once here, then skip the route-leave guard so Save/Discard
 * cannot be blocked by a second dirty check mid-navigation.
 */
async function goBrowse(): Promise<void> {
  if (!(await confirmLeaveIfDirty())) return;
  skipLeaveConfirm = true;
  nav.goBrowse();
}

/** Skip leave prompt after goBrowse handled it, or when Save As switches files. */
let skipLeaveConfirm = false;

onBeforeRouteLeave(async () => {
  if (skipLeaveConfirm) {
    skipLeaveConfirm = false;
    return true;
  }
  return confirmLeaveIfDirty();
});

function syncActiveModelFromResult(r: EvaluationResult | null): void {
  if (!r?.models?.length) {
    activeModelId.value = "";
    return;
  }
  const ids = new Set(r.models.map((m) => m.id));
  // Prefer evaluator active model so viewport Model bar stays the source of truth.
  if (r.active_model && ids.has(r.active_model)) {
    activeModelId.value = r.active_model;
    return;
  }
  if (activeModelId.value && ids.has(activeModelId.value)) return;
  activeModelId.value =
    r.models.find((m) => m.active)?.id ?? r.models[0]!.id;
}

function onResult(r: EvaluationResult): void {
  refreshGltfClipNames();
  result.value = r;
  syncActiveModelFromResult(r);
  paramEpoch.value += 1;
}

async function onAddGroup(): Promise<void> {
  if (!file.value) return;
  const { content, id } = insertEmptyGroup(draftContent.value);
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("defs");
  MessagePlugin.success(`${t("app.addedGroup")} ${id}`);
}

async function onAddModel(): Promise<void> {
  if (!file.value) return;
  const { content, id } = insertEmptyModel(draftContent.value);
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("models");
  MessagePlugin.success(`${t("app.addedModel")} ${id}`);
}

async function onAddMaterial(): Promise<void> {
  if (!file.value) return;
  const { content, id } = insertEmptyMaterial(draftContent.value);
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("materials");
  MessagePlugin.success(`${t("app.addedMaterial")} ${id}`);
}

async function onAddTexture(): Promise<string | null> {
  if (!file.value) return null;
  const { content, id } = insertEmptyTexture(draftContent.value);
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("textures");
  MessagePlugin.success(`${t("app.addedTexture")} ${id}`);
  return id;
}

async function onIntroduceStandards(entries: RegistryEntry[]): Promise<void> {
  if (!file.value || !entries.length) return;
  let content = draftContent.value;
  let patched = 0;
  for (const entry of entries) {
    const next = introduceVendorStandard(content, entry);
    if (next !== content) {
      content = next;
      patched += 1;
    }
    // Remember metadata for labels; tree membership follows document xmlns
    // so undo/redo of draftContent stays consistent.
    standardsStore.addFromCatalog(entry);
  }
  if (patched === 0) return;
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("standards");
  MessagePlugin.success(t("app.standardsAdded", { n: patched }));
}

async function onRemoveStandard(payload: {
  entry: RegistryEntry;
  stripNodes: boolean;
}): Promise<void> {
  if (!file.value) return;
  const content = removeVendorStandard(
    draftContent.value,
    payload.entry,
    { stripNodes: payload.stripNodes }
  );
  // Do not touch standardsStore here — undo must restore tree from xmlns alone.
  if (content === draftContent.value) return;
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("standards");
  MessagePlugin.success(t("app.standardsRemoved"));
}

async function onAddRootAnimate(): Promise<void> {
  if (!file.value) return;
  const { content, attributeName } = insertRootAnimate(draftContent.value);
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("animations");
  MessagePlugin.success(
    `${t("app.addedRootAnimate")} ${attributeName}`
  );
}

async function onAddStyleCategory(): Promise<void> {
  if (!file.value) return;
  const { content, name } = insertEmptyStyleCategory(draftContent.value);
  const next = normalizeXmlNewlines(content);
  draftContent.value = next;
  await store.updateContent(file.value.id, next, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(`style:.${name}`, { select: "self" });
  MessagePlugin.success(`${t("app.addedStyleCategory")} ${name}`);
}

async function onAddUse(payload: {
  modelId?: string;
  path: string;
  href?: string;
}): Promise<void> {
  if (!file.value) return;
  const modelId = payload.modelId || activeModelId.value;
  if (!modelId) {
    MessagePlugin.warning(t("app.noActiveModel"));
    return;
  }
  const modelPath = `model:${modelId}`;
  const { content } = insertUseIntoModel(
    draftContent.value,
    modelId,
    payload.href ?? ""
  );
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(modelPath);
  MessagePlugin.success(t("app.addedUse"));
}

async function onAddVendorChild(payload: {
  parentPath: string | null;
  mode: "document-metadata" | "host-metadata" | "structural";
  namespace: string;
  localName: string;
}): Promise<void> {
  if (!file.value) return;
  const nsdef = standardsStore.nsdefByNamespace[payload.namespace];
  if (!nsdef) {
    MessagePlugin.warning(t("app.standardsAddLoadFailed", { detail: payload.namespace }));
    return;
  }
  const binding = listRootNamespaceBindings(draftContent.value).find(
    (b) => b.namespace === payload.namespace
  );
  const prefix =
    binding?.prefix ||
    nsdef.prefix ||
    resolveStandardPrefix({
      namespace: payload.namespace,
      vendor: "",
      title: "",
      status: "draft",
      spec: "",
      prefix: nsdef.prefix,
    });
  const snippet = buildVendorElementSnippet(nsdef, prefix, payload.localName);
  if (!snippet) {
    MessagePlugin.warning(t("app.fileMissing"));
    return;
  }

  let content: string | null = null;
  if (payload.mode === "document-metadata") {
    content = insertDocumentMetadataChild(draftContent.value, snippet);
  } else if (payload.mode === "host-metadata") {
    if (!payload.parentPath) return;
    content = insertHostMetadataChild(
      draftContent.value,
      payload.parentPath,
      snippet
    );
  } else {
    if (!payload.parentPath) return;
    content = insertXmlAtPath(
      draftContent.value,
      payload.parentPath,
      `      ${snippet}`
    );
  }
  if (!content || content === draftContent.value) {
    MessagePlugin.warning(t("app.fileMissing"));
    return;
  }
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  const syncPath =
    payload.mode === "document-metadata"
      ? "standards"
      : payload.parentPath ?? undefined;
  treePanel.value?.syncAfterEdit(syncPath);
  MessagePlugin.success(
    `${t("app.addedVendorNode")} ${prefix}:${payload.localName}`
  );
}

async function onDeleteMetadataEntry(payload: {
  hostPath: string;
  childIndex: number;
}): Promise<void> {
  if (!file.value) return;
  const content = removeHostMetadataChild(
    draftContent.value,
    payload.hostPath,
    payload.childIndex
  );
  if (!content || content === draftContent.value) return;
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(payload.hostPath);
  MessagePlugin.success(t("app.deletedMetadata"));
}

async function onAddChild(payload: {
  parentPath: string;
  parentGroupId: string;
  kind: AddChildKind;
  /** When set (e.g. AI tools), skip the file picker for gltf. */
  href?: string;
  snippet?: string;
}): Promise<void> {
  if (!file.value) return;
  let snippet: string | undefined = payload.snippet;
  if (payload.kind === "gltf") {
    const href = payload.href?.trim() || (await pickAndAttachGltf());
    if (!href) return;
    snippet = gltfSnippet(href);
  } else if (payload.kind === "label" || payload.kind === "dimension") {
    snippet = contextualAnnotationSnippet(
      snippet ?? undefined,
      draftContent.value,
      selected.value && "path" in selected.value ? selected.value.path : null
    );
  }
  const { content, childId, kind } = insertChildIntoGroup(
    draftContent.value,
    payload.parentGroupId,
    payload.kind,
    snippet ? { snippet } : undefined
  );
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(payload.parentPath);
  const name = childId ?? kind;
  MessagePlugin.success(`${t("app.addedChild")} ${name}`);
}

async function onInsertChildAtPath(payload: {
  parentPath: string;
  kind: string;
  href?: string;
}): Promise<void> {
  if (!file.value) return;
  const parentKind = nodeKindAtPath(draftContent.value, payload.parentPath)?.kind;
  let snippet = snippetForPathInsert(payload.kind, parentKind);
  if (payload.kind === "gltf") {
    const href = payload.href?.trim() || (await pickAndAttachGltf());
    if (!href) return;
    snippet = gltfSnippet(href);
  } else if (payload.kind === "label" || payload.kind === "dimension") {
    snippet =
      contextualAnnotationSnippet(
        snippet ?? undefined,
        draftContent.value,
        selected.value && "path" in selected.value ? selected.value.path : null
      ) ?? snippet;
  }
  if (!snippet) return;
  const stamped = ensureSnippetId(snippet, draftContent.value, payload.kind);
  snippet = stamped.snippet;
  const content = insertXmlAtPath(
    draftContent.value,
    payload.parentPath,
    `      ${snippet}`
  );
  if (!content) {
    MessagePlugin.warning(t("app.fileMissing"));
    return;
  }
  draftContent.value = content;
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(payload.parentPath);
  MessagePlugin.success(`${t("app.addedChild")} ${payload.kind}`);
}

function treeParentPath(path: string): string {
  if (path.includes(".")) return path.replace(/\.[^.]+$/, "");
  if (path.startsWith("defs:")) return "defs";
  return "defs";
}

function bumpClipboardEpoch(): void {
  clipboardEpoch.value = getClipboardEpoch();
}

/** Duplicate the node at `path` (or multi/single selection) as the next sibling. */
async function onDuplicateNode(path?: string): Promise<void> {
  if (!file.value) return;
  if (!path && selectedPaths.value.length > 1) {
    await onDuplicateNodes(selectedPaths.value);
    return;
  }
  const target = path ?? selected.value?.path;
  if (!target) return;
  const result = duplicateNodeAt(draftContent.value, target);
  if (!result) return;
  draftContent.value = result.content;
  await store.updateContent(file.value.id, result.content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(result.selectPath, { select: "self" });
  MessagePlugin.success(t("app.duplicatedNode"));
}

async function onDuplicateNodes(paths: string[]): Promise<void> {
  if (!file.value || paths.length < 1) return;
  const result = duplicateNodesAt(draftContent.value, paths);
  if (!result) return;
  draftContent.value = result.content;
  await store.updateContent(file.value.id, result.content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(result.selectPath, { select: "self" });
  MessagePlugin.success(t("app.duplicatedNode"));
}

/** Copy the node at `path`, or the current selection when omitted. */
function onCopyNode(path?: string): void {
  if (!file.value) return;
  if (!path && selectedPaths.value.length > 1) {
    onCopyNodes(selectedPaths.value);
    return;
  }
  const target = path ?? selected.value?.path;
  if (!target) return;
  if (!copyNodeFromPath(draftContent.value, target)) return;
  bumpClipboardEpoch();
  MessagePlugin.success(t("app.copiedNode"));
}

function onCopyNodes(paths: string[]): void {
  if (!file.value || paths.length < 1) return;
  if (!copyNodesFromPaths(draftContent.value, paths)) return;
  bumpClipboardEpoch();
  MessagePlugin.success(t("app.copiedNode"));
}

/** Remove `path` using the same rules as Delete, without a second undo step. */
function removePathForCut(content: string, path: string): string | null {
  if (path.startsWith("model:")) {
    const loc = parseTreePath(path);
    if (loc?.kind === "model" && loc.useIndex === undefined) {
      const next = removeModelById(content, loc.modelId);
      return next === content ? null : next;
    }
    return removeElementAtPath(content, path);
  }
  if (path.startsWith("defs:")) {
    const loc = parseTreePath(path);
    if (loc?.kind === "group" && loc.indices.length === 0) {
      const next = removeGroupById(content, loc.groupId);
      return next === content ? null : next;
    }
    return removeElementAtPath(content, path);
  }
  if (
    path.startsWith("material:") ||
    path.startsWith("texture:") ||
    path.startsWith("anim:")
  ) {
    return removeElementAtPath(content, path);
  }
  return null;
}

/** Cut the node at `path`, or the current selection when omitted (one undo). */
async function onCutNode(path?: string): Promise<void> {
  if (!file.value) return;
  if (!path && selectedPaths.value.length > 1) {
    await onCutNodes(selectedPaths.value);
    return;
  }
  const target = path ?? selected.value?.path;
  if (!target) return;
  if (!copyNodeFromPath(draftContent.value, target)) return;
  bumpClipboardEpoch();
  const content = removePathForCut(draftContent.value, target);
  if (!content) return;
  const selectPath = target.startsWith("material:")
    ? "materials"
    : target.startsWith("texture:")
      ? "textures"
      : target.startsWith("anim:")
        ? "animations"
        : target.startsWith("model:") && !target.includes(".", 6)
          ? "models"
          : treeParentPath(target);
  draftContent.value = content;
  if (selected.value?.path === target) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  if (
    selected.value?.kind === "model" &&
    target.startsWith("model:") &&
    selected.value.modelId === target.slice("model:".length).split(".")[0]
  ) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  const loc = parseTreePath(target);
  if (loc?.kind === "model" && loc.useIndex === undefined) {
    if (activeModelId.value === loc.modelId) activeModelId.value = "";
  }
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  MessagePlugin.success(t("app.cutNode"));
}

async function onCutNodes(paths: string[]): Promise<void> {
  if (!file.value || paths.length < 1) return;
  if (!copyNodesFromPaths(draftContent.value, paths)) return;
  bumpClipboardEpoch();
  const content = removePathsOrdered(draftContent.value, paths);
  if (!content) return;
  const selectPath =
    clipboardParentPath(paths[0]!) ?? treeParentPath(paths[0]!);
  draftContent.value = content;
  selected.value = null;
  selectedPaths.value = [];
  interactHost.value?.setHighlight(null);
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  MessagePlugin.success(t("app.cutNode"));
}

async function onWrapSelection(payload: {
  paths: string[];
  kind: string;
}): Promise<void> {
  if (!file.value) return;
  const kind = payload.kind as WrapSelectionKind;
  const result = wrapNodesAtPaths(draftContent.value, payload.paths, kind);
  if (!result) return;
  draftContent.value = result.content;
  await store.updateContent(file.value.id, result.content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(result.selectPath, { select: "self" });
  MessagePlugin.success(`${t("app.addedChild")} ${kind}`);
}

/** Remove many paths last-in-document first (same rules as cut/delete single). */
function removePathsOrdered(content: string, paths: string[]): string | null {
  const ordered = [...paths].sort((a, b) => {
    const ar = findRangeForTreePath(content, a)?.start ?? -1;
    const br = findRangeForTreePath(content, b)?.start ?? -1;
    return br - ar;
  });
  let next = content;
  let changed = false;
  for (const path of ordered) {
    const removed = removePathForCut(next, path);
    if (!removed) continue;
    next = removed;
    changed = true;
  }
  return changed ? next : null;
}

async function onDeleteNodes(paths: string[]): Promise<void> {
  if (!file.value || paths.length < 1) return;
  const content = removePathsOrdered(draftContent.value, paths);
  if (!content) return;
  const selectPath =
    clipboardParentPath(paths[0]!) ?? treeParentPath(paths[0]!);
  draftContent.value = content;
  selected.value = null;
  selectedPaths.value = [];
  interactHost.value?.setHighlight(null);
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  MessagePlugin.success(t("app.deletedNode"));
}

/** Delete the current selection (Edit menu / Del). */
async function onDeleteSelection(): Promise<void> {
  if (!file.value) return;
  if (selectedPaths.value.length > 1) {
    await onDeleteNodes(selectedPaths.value);
    return;
  }
  const path = selected.value?.path ?? selectedPaths.value[0];
  if (!path) return;
  if (path.startsWith("style:")) {
    const name = path.slice("style:".length).replace(/^\./, "");
    await onDeleteStyleCategory({ path, name });
    return;
  }
  await onDeleteNodes([path]);
}

/**
 * Paste below `path` (or the current selection). No-op when the anchor is not
 * a valid paste target for the clipboard contents.
 */
async function onPasteNode(path?: string): Promise<void> {
  if (!file.value) return;
  const target =
    path ??
    (selectedPaths.value.length > 1
      ? clipboardParentPath(selectedPaths.value[0]!)
      : selected.value?.path);
  if (!target) return;
  if (!canPasteAt(target, undefined, draftContent.value)) return;
  const result = pasteClipboardAt(draftContent.value, target);
  if (!result) return;
  draftContent.value = result.content;
  await store.updateContent(file.value.id, result.content, true);
  await nextTick();
  bumpClipboardEpoch();
  const selectPath = result.selectPath;
  if (
    selectPath === "defs" ||
    selectPath === "models" ||
    selectPath === "materials" ||
    selectPath === "textures" ||
    selectPath === "animations"
  ) {
    treePanel.value?.syncAfterEdit(selectPath);
  } else {
    treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  }
  MessagePlugin.success(t("app.pastedNode"));
}

async function onDeleteNode(payload: {
  path: string;
  groupId: string;
}): Promise<void> {
  if (!file.value) return;
  const content = removeGroupById(draftContent.value, payload.groupId);
  if (content === draftContent.value) return;
  const selectPath = treeParentPath(payload.path);
  draftContent.value = content;
  if (selected.value?.kind === "geometry" && selected.value.path === payload.path) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  MessagePlugin.success(`${t("app.deletedNode")} ${payload.groupId}`);
}

async function onDeleteModel(payload: {
  path: string;
  modelId: string;
}): Promise<void> {
  if (!file.value) return;
  const content = removeModelById(draftContent.value, payload.modelId);
  if (content === draftContent.value) return;
  draftContent.value = content;
  const sel = selected.value;
  if (
    sel &&
    ((sel.kind === "model" && sel.modelId === payload.modelId) ||
      (sel.kind === "geometry" && sel.path.startsWith(`${payload.path}.`)))
  ) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  if (activeModelId.value === payload.modelId) {
    activeModelId.value = "";
  }
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("models", { select: "self" });
  MessagePlugin.success(`${t("app.deletedNode")} ${payload.modelId}`);
}

async function onDeleteUse(payload: { path: string }): Promise<void> {
  if (!file.value) return;
  const content = removeElementAtPath(draftContent.value, payload.path);
  if (!content || content === draftContent.value) return;
  const selectPath = payload.path.startsWith("material:")
    ? "materials"
    : payload.path.startsWith("texture:")
      ? "textures"
      : treeParentPath(payload.path);
  draftContent.value = content;
  if (
    (selected.value?.kind === "geometry" ||
      selected.value?.kind === "material" ||
      selected.value?.kind === "texture") &&
    selected.value.path === payload.path
  ) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(selectPath, { select: "self" });
  MessagePlugin.success(t("app.deletedNode"));
}

async function onDeleteStyleCategory(payload: {
  path: string;
  name: string;
}): Promise<void> {
  if (!file.value) return;
  const name = payload.name.trim().replace(/^\./, "");
  if (!name || name === ":root") return;

  let next = removeStyleCategory(draftContent.value, name);
  if (next === draftContent.value) return;
  next = normalizeXmlNewlines(next);
  draftContent.value = next;
  if (selected.value?.kind === "style" && selected.value.path === payload.path) {
    selected.value = null;
    interactHost.value?.setHighlight(null);
  }
  await store.updateContent(file.value.id, next, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("style", { select: "self" });
  MessagePlugin.success(`${t("app.deletedNode")} ${name}`);
}

const optimizeDialogVisible = ref(false);

function onOptimize(): void {
  if (!file.value) return;
  optimizeDialogVisible.value = true;
}

async function runOptimize(options: OptimizeOptions): Promise<void> {
  if (!file.value) return;
  const { content, changed, stats } = await optimizeSvg3dxContent(
    draftContent.value,
    options
  );
  if (!changed) {
    MessagePlugin.info(t("app.optimizeNoChange"));
    return;
  }
  draftContent.value = content;
  selected.value = null;
  interactHost.value?.setHighlight(null);
  await store.updateContent(file.value.id, content, true);
  await nextTick();
  treePanel.value?.syncAfterEdit("models", { select: "self" });
  MessagePlugin.success(
    t("app.optimizeDone", { n: String(totalOptimizeRemoved(stats)) })
  );
}

async function onSave(): Promise<void> {
  if (!file.value) return;
  await store.updateContent(file.value.id, draftContent.value, false);
  await store.persist(file.value.id);
  MessagePlugin.success(t("app.saved"));
}

function askSaveAsName(defaultName: string): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const state = { name: defaultName };
    const finish = (name: string | null) => {
      if (settled) return;
      settled = true;
      dialog.hide();
      dialog.destroy();
      resolve(name);
    };
    const dialog = DialogPlugin.confirm({
      header: t("app.saveAsHeader"),
      body: () =>
        h(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            },
          },
          [
            h(
              "label",
              {
                style: {
                  fontSize: "14px",
                  color: "var(--td-text-color-secondary)",
                },
              },
              t("app.saveAsName")
            ),
            h(TInput, {
              defaultValue: defaultName,
              autofocus: true,
              clearable: true,
              onChange: (v) => {
                state.name = String(v ?? "");
              },
              onEnter: (v) => {
                const next = String(v ?? state.name).trim();
                if (next) finish(next);
              },
            }),
          ]
        ),
      confirmBtn: { content: t("app.saveAs"), theme: "primary" },
      cancelBtn: { content: t("app.cancel"), theme: "default" },
      closeOnOverlayClick: false,
      onConfirm: () => {
        const next = state.name.trim();
        if (!next) return false;
        finish(next);
        return false;
      },
      onClose: () => finish(null),
      onCancel: () => finish(null),
    });
  });
}

async function onSaveAs(): Promise<void> {
  if (!file.value) return;
  const defaultName = nextCopyFileName(
    file.value.name,
    store.files.map((f) => f.name)
  );
  const name = await askSaveAsName(defaultName);
  if (!name) return;
  try {
    const created = await store.duplicateDocument(file.value.id, {
      name,
      content: draftContent.value,
      select: true,
    });
    MessagePlugin.success(t("app.saveAsDone", { name: created.name }));
    skipLeaveConfirm = true;
    nav.goEdit(created.id);
  } catch (e) {
    if (e instanceof FileNameConflictError) {
      MessagePlugin.warning(t("app.saveAsConflict"));
      return;
    }
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
  }
}

function onDownload(): void {
  if (!file.value) return;
  downloadText(file.value.name, draftContent.value);
  MessagePlugin.success(t("app.downloaded"));
}

async function onDownloadPackage(): Promise<void> {
  if (!file.value) return;
  try {
    const assets = await listReferencedAssets(draftContent.value);
    const packed = await writeSvg3dxzBytes(
      draftContent.value,
      assets.map((a) => ({ path: a.path, bytes: a.blob }))
    );
    const name = packageDownloadName(file.value.name);
    downloadBlob(name, bytesToBlob(packed, "application/zip"));
    MessagePlugin.success(t("app.downloadedPackage"));
  } catch (e) {
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
  }
}

function onSelect(
  payload: TreeSelectPayload | null,
  paths: string[] = []
): void {
  selected.value = payload;
  selectedPaths.value = paths.length
    ? paths
    : payload?.path
      ? [payload.path]
      : [];
  // Keep Vue model bar in sync when the tree targets another `<s3dx:model>`.
  // InteractHost.setHighlight also switches evaluation when needed.
  const modelId =
    payload?.kind === "model"
      ? payload.modelId
      : payload?.path?.startsWith("model:")
        ? payload.path.slice("model:".length).split(".")[0] || null
        : null;
  if (modelId && modelId !== activeModelId.value) {
    activeModelId.value = modelId;
  }
  // Viewport highlight only for scene paths; other tree tabs (外观/标准/…)
  // must not drive a model crumb / tab switch via setHighlight.
  const path = payload?.path ?? null;
  const scenePath =
    !!path && (path.startsWith("defs:") || path.startsWith("model:"));
  interactHost.value?.setHighlight(scenePath ? path : null);
  syncMultiDrillMarks();
}

/** All multi-selected nodes share the tip breadcrumb index in the tree. */
function syncMultiDrillMarks(): void {
  const paths = selectedPaths.value;
  if (paths.length <= 1) return;
  const tipN = drillMarks.value.length
    ? Math.max(...drillMarks.value.map((m) => m.n))
    : 1;
  const byPath = new Map(drillMarks.value.map((m) => [m.path, m.n]));
  for (const p of paths) byPath.set(p, tipN);
  drillMarks.value = [...byPath.entries()].map(([path, n]) => ({ path, n }));
}

function onAnimTrackSelect(path: string): void {
  treePanel.value?.selectPath(path);
}

function openSectionProfileEditor(path: string): void {
  const xml = readSectionElementXml(draftContent.value, path);
  if (!xml || !isSectionEditable(draftContent.value, path)) {
    MessagePlugin.warning(t("app.shapeEditorLoadFailed"));
    return;
  }
  sectionEditorPath.value = path;
  sectionEditorXml.value = xml;
  sectionEditorOpen.value = true;
}

function onEditSection(payload: { path: string }): void {
  openSectionProfileEditor(payload.path);
}

async function onSectionProfileConfirm(childrenXml: string): Promise<void> {
  if (!file.value || !sectionEditorPath.value) return;
  const next = replaceChildrenAtPath(
    draftContent.value,
    sectionEditorPath.value,
    childrenXml
  );
  if (!next) {
    MessagePlugin.warning(t("app.shapeEditorSaveFailed"));
    return;
  }
  const formatted = normalizeXmlNewlines(next);
  draftContent.value = formatted;
  await store.updateContent(file.value.id, formatted, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(sectionEditorPath.value, { select: "self" });
  MessagePlugin.success(t("app.updatedNode"));
}

function onDrillCrumbs(crumbs: DrillCrumb[]): void {
  drillMarks.value = crumbs
    .filter((c) => c.nodePath)
    .map((c, i) => ({ path: c.nodePath, n: i + 1 }));
  syncMultiDrillMarks();
}

function onViewportPick(path: string | null): void {
  if (!path) {
    // Viewport already cleared the entity pick and kept the drill level.
    selected.value = null;
    selectedPaths.value = [];
    treePanel.value?.selectPath(null);
    return;
  }
  treePanel.value?.selectPath(path);
}

/** Live gizmo → inspector only (no document / undo). */
function onViewportTransformPreview(payload: {
  path: string;
  transform: string;
  attrs?: Record<string, string>;
}): void {
  inspectorPanel.value?.applyTransformPreview(
    payload.path,
    payload.transform,
    payload.attrs
  );
}

async function onViewportAnnotationValue(
  detail: AnnotationValueDetail
): Promise<void> {
  if (!file.value) return;
  const attrs = readAttrsAtPath(draftContent.value, detail.path) ?? {};
  const root = extractRootProps(draftContent.value);
  const params: Record<string, string | number | boolean> = {};
  for (const [key, raw] of Object.entries(root)) {
    const name = key.replace(/^--/, "");
    const n = Number(raw);
    params[name] = Number.isFinite(n) ? n : raw;
  }
  const name = dimensionDriveParam(detail.tag || attrs.tag || "", params);
  if (!name) {
    getAnimViewer()?.invalidate();
    return;
  }
  const oldParam = currentParamNumber(params, name);
  const oldMeasure = parseDimensionMeasure(detail.text);
  if (oldParam === null || oldMeasure === null) {
    getAnimViewer()?.invalidate();
    return;
  }
  const nextValue = scaledParamValue(oldParam, oldMeasure, detail.value);
  if (nextValue === null) {
    getAnimViewer()?.invalidate();
    return;
  }
  const nextProps = { ...root, [`--${name}`]: formatParamNumber(nextValue) };
  let next = setRootRuleProps(draftContent.value, nextProps);
  if (next === draftContent.value) {
    getAnimViewer()?.invalidate();
    return;
  }
  next = normalizeXmlNewlines(next);
  draftContent.value = next;
  await store.updateContent(file.value.id, next, true);
}

async function onViewportTransform(payload: {
  path: string;
  transform: string;
  attrs?: Record<string, string>;
}): Promise<void> {
  // Keep inspector in sync if the last preview frame was cancelled on mouseUp.
  inspectorPanel.value?.applyTransformPreview(
    payload.path,
    payload.transform,
    payload.attrs
  );
  await onNodeAttrsChange({
    path: payload.path,
    updates: {
      "s3dx:transform": payload.transform,
      ...(payload.attrs ?? {}),
    },
  });
}

async function onSourceContent(next: string): Promise<void> {
  if (!file.value) return;
  const normalized = normalizeXmlNewlines(next);
  if (normalized === draftContent.value) return;
  draftContent.value = normalized;
  await store.updateContent(file.value.id, normalized, true);
}

async function onSourceApplyRepair(repair: DocumentOp): Promise<void> {
  if (!file.value) return;
  const result = applyDocumentEdits(draftContent.value, [repair]);
  if (!result.ok) {
    MessagePlugin.error(t("app.sourceErrorFixFailed"));
    return;
  }
  const next = normalizeXmlNewlines(result.content);
  draftContent.value = next;
  await store.updateContent(file.value.id, next, true);
  MessagePlugin.success(t("app.sourceErrorFixed"));
  await nextTick();
  if (repair.op === "update" && repair.handle) {
    sourcePanel.value?.revealPath(repair.handle, { scroll: true });
  }
}

async function onStyleParamsChange(propsMap: Record<string, string>): Promise<void> {
  const sel = selected.value;
  if (!sel || sel.kind !== "style" || !file.value) return;

  const isRoot = sel.scope === "root" || sel.name === ":root";
  const className = isRoot
    ? ":root"
    : sel.name.split(/\s+/).filter(Boolean)[0];
  if (!className) return;

  let next = isRoot
    ? setRootRuleProps(draftContent.value, propsMap)
    : setClassRuleProps(draftContent.value, className, propsMap);
  if (next === draftContent.value) {
    selected.value = { ...sel, props: propsMap };
    return;
  }
  next = normalizeXmlNewlines(next);
  draftContent.value = next;
  selected.value = { ...sel, props: propsMap };
  await store.updateContent(file.value.id, next, true);
  await nextTick();
  revealSelectedInSource();
}

async function onStyleCategoryRename(payload: {
  from: string;
  to: string;
}): Promise<void> {
  const sel = selected.value;
  if (!sel || sel.kind !== "style" || !file.value) return;
  if (sel.scope === "root") return;

  const from = payload.from.trim();
  const to = payload.to.trim();
  if (!from || !to || from === to) return;

  let next = renameStyleCategory(draftContent.value, from, to);
  if (next === draftContent.value) {
    MessagePlugin.warning(t("app.styleCategoryDuplicate"));
    return;
  }
  next = normalizeXmlNewlines(next);
  const newPath = `style:.${to}`;
  draftContent.value = next;
  selected.value = {
    ...sel,
    path: newPath,
    name: to,
    groupId: sel.groupId,
  };
  await store.updateContent(file.value.id, next, true);
  await nextTick();
  treePanel.value?.syncAfterEdit(newPath, { select: "self" });
  revealSelectedInSource();
}

async function onPickGltfHref(payload: { path: string }): Promise<void> {
  const href = await pickAndAttachGltf();
  if (!href) return;
  await onNodeAttrsChange({ path: payload.path, updates: { href } });
  MessagePlugin.success(t("app.gltfAttached", { name: href }));
}

/** Tree double-click rename of `id` / 标识. */
async function onRenameNodeId(payload: {
  path: string;
  id: string;
}): Promise<void> {
  if (!file.value) return;
  const nextId = payload.id.trim();
  const prev = (readAttrsAtPath(draftContent.value, payload.path)?.id ?? "").trim();
  if (nextId === prev) return;

  const required =
    payload.path.startsWith("model:") ||
    payload.path.startsWith("material:") ||
    payload.path.startsWith("texture:") ||
    (() => {
      const loc = parseTreePath(payload.path);
      return loc?.kind === "group" && loc.indices.length === 0;
    })();
  if (!nextId && required) {
    MessagePlugin.warning(t("app.idRequired"));
    return;
  }
  if (nextId) {
    const used = collectElementIds(draftContent.value);
    if (used.has(nextId) && nextId !== prev) {
      MessagePlugin.warning(t("app.idDuplicate", { id: nextId }));
      return;
    }
  }
  await onNodeAttrsChange({
    path: payload.path,
    updates: { id: nextId },
  });
}

async function onNodeAttrsChange(payload: {
  path: string;
  updates: Record<string, string>;
  /** When set, write the same updates to every path (one undo). */
  paths?: string[];
}): Promise<void> {
  if (!file.value) return;

  const targets =
    payload.paths && payload.paths.length > 1
      ? payload.paths
      : [payload.path];
  if (targets.length > 1) {
    let next = draftContent.value;
    let changed = false;
    for (const path of targets) {
      const attrUpdates = { ...payload.updates };
      delete attrUpdates.__textBody;
      const patched = applyAttrsAtPath(next, path, attrUpdates);
      if (patched && patched !== next) {
        next = patched;
        changed = true;
      }
    }
    if (!changed) return;
    next = normalizeXmlNewlines(next);
    draftContent.value = next;
    await store.updateContent(file.value.id, next, true);
    await nextTick();
    revealSelectedInSource();
    return;
  }

  const textBody = payload.updates.__textBody;
  const attrUpdates = { ...payload.updates };
  delete attrUpdates.__textBody;
  let next =
    applyAttrsAtPath(draftContent.value, payload.path, attrUpdates) ??
    draftContent.value;
  if (textBody !== undefined) {
    next = replaceElementTextAtPath(next, payload.path, textBody) ?? next;
  }
  if (!next || next === draftContent.value) return;

  const sel = selected.value;
  if (payload.path.startsWith("material:")) {
    const oldId = payload.path.slice("material:".length);
    const newId = (payload.updates.id ?? oldId).trim() || oldId;
    if (newId !== oldId) {
      next = rewriteMaterialIdRefs(next, oldId, newId);
    }
    next = normalizeXmlNewlines(next);
    const newPath = `material:${newId}`;
    const prevMat = sel?.kind === "material" ? sel : null;
    selected.value = {
      kind: "material",
      path: newPath,
      materialId: newId,
      color:
        payload.updates.color !== undefined
          ? payload.updates.color || undefined
          : prevMat?.color,
      metalness:
        payload.updates.metalness !== undefined
          ? payload.updates.metalness || undefined
          : prevMat?.metalness,
      roughness:
        payload.updates.roughness !== undefined
          ? payload.updates.roughness || undefined
          : prevMat?.roughness,
    };
    draftContent.value = next;
    await store.updateContent(file.value.id, next, true);
    if (newPath !== payload.path) {
      treePanel.value?.syncAfterEdit("materials");
      await nextTick();
      treePanel.value?.selectPath(newPath);
    } else {
      await nextTick();
      revealSelectedInSource();
    }
    return;
  }

  if (payload.path.startsWith("texture:")) {
    const oldId = payload.path.slice("texture:".length);
    const newId = (payload.updates.id ?? oldId).trim() || oldId;
    if (newId !== oldId) {
      next = rewriteTextureIdRefs(next, oldId, newId);
    }
    next = normalizeXmlNewlines(next);
    const newPath = `texture:${newId}`;
    const prevTex = sel?.kind === "texture" ? sel : null;
    selected.value = {
      kind: "texture",
      path: newPath,
      textureId: newId,
      fn: payload.updates.fn ?? prevTex?.fn,
    };
    draftContent.value = next;
    await store.updateContent(file.value.id, next, true);
    if (newPath !== payload.path) {
      treePanel.value?.syncAfterEdit("textures");
      await nextTick();
      treePanel.value?.selectPath(newPath);
    } else {
      await nextTick();
      revealSelectedInSource();
    }
    return;
  }

  if (
    payload.path.startsWith("model:") &&
    !payload.path.includes(".", "model:".length)
  ) {
    const oldId = payload.path.slice("model:".length);
    const newId = (payload.updates.id ?? oldId).trim() || oldId;
    next = normalizeXmlNewlines(next);
    const newPath = `model:${newId}`;
    selected.value = {
      kind: "model",
      path: newPath,
      modelId: newId,
    };
    if (activeModelId.value === oldId) {
      activeModelId.value = newId;
    }
    draftContent.value = next;
    await store.updateContent(file.value.id, next, true);
    if (newPath !== payload.path) {
      treePanel.value?.syncAfterEdit("models");
      await nextTick();
      treePanel.value?.selectPath(newPath);
    } else {
      await nextTick();
      revealSelectedInSource();
    }
    return;
  }

  // Top-level defs `<g id>` rename: rewrite use hrefs and reselect.
  const groupLoc = parseTreePath(payload.path);
  if (
    groupLoc?.kind === "group" &&
    groupLoc.indices.length === 0 &&
    payload.updates.id !== undefined
  ) {
    const oldId = groupLoc.groupId;
    const newId = payload.updates.id.trim();
    if (newId && newId !== oldId) {
      next = rewriteGroupHrefRefs(next, oldId, newId);
      next = normalizeXmlNewlines(next);
      const newPath = `defs:${newId}`;
      draftContent.value = next;
      await store.updateContent(file.value.id, next, true);
      if (sel?.kind === "geometry" && sel.path === payload.path) {
        const node = sel.node;
        selected.value = {
          kind: "geometry",
          path: newPath,
          node:
            node.type === "group"
              ? { ...node, id: newId }
              : node,
          className: sel.className,
        };
      }
      treePanel.value?.syncAfterEdit("defs");
      await nextTick();
      treePanel.value?.selectPath(newPath);
      return;
    }
  }

  next = normalizeXmlNewlines(next);
  draftContent.value = next;
  await store.updateContent(file.value.id, next, true);
  await nextTick();
  // Nested / leaf id change may only refresh the label.
  if (payload.updates.id !== undefined) {
    treePanel.value?.syncAfterEdit(payload.path, { select: "self" });
  } else {
    revealSelectedInSource();
  }
}

function persistWidths(): void {
  try {
    localStorage.setItem(TREE_W_KEY, String(treeWidth.value));
    localStorage.setItem(INSPECTOR_W_KEY, String(inspectorWidth.value));
    localStorage.setItem(INSPECTOR_H_KEY, String(inspectorHeight.value));
    localStorage.setItem(SOURCE_W_KEY, String(sourceWidth.value));
    localStorage.setItem(SOURCE_H_KEY, String(sourceHeight.value));
  } catch {
    /* ignore */
  }
}

function onResizeMove(ev: PointerEvent): void {
  const side = resizing.value;
  if (!side) return;
  if (side === "ai") {
    const page = editPageEl.value?.getBoundingClientRect();
    if (!page) return;
    chatStore.setWidth(page.right - ev.clientX);
    return;
  }
  const root = workspaceEl.value;
  if (!root) return;
  const rect = root.getBoundingClientRect();
  if (side === "tree") {
    treeWidth.value = Math.min(
      TREE_W_MAX,
      Math.max(TREE_W_MIN, ev.clientX - rect.left)
    );
  } else if (side === "source") {
    const mid = midEl.value;
    if (midStacked.value && mid) {
      const midRect = mid.getBoundingClientRect();
      const maxH = Math.max(SOURCE_H_MIN, midRect.height - SOURCE_H_MIN);
      const nextH = sourceFirst.value
        ? ev.clientY - midRect.top
        : midRect.bottom - ev.clientY;
      sourceHeight.value = Math.min(
        maxH,
        Math.max(SOURCE_H_MIN, nextH)
      );
    } else {
      const midRect = mid?.getBoundingClientRect();
      const midLeft = midRect?.left ?? rect.left + treeWidth.value;
      const midRight = midRect?.right ?? rect.right;
      const nextW = sourceFirst.value
        ? ev.clientX - midLeft
        : midRight - ev.clientX;
      sourceWidth.value = Math.min(
        SOURCE_W_MAX,
        Math.max(SOURCE_W_MIN, nextW)
      );
    }
  } else if (side === "inspector-row") {
    const rail = leftRailEl.value;
    if (!rail) return;
    const railRect = rail.getBoundingClientRect();
    const maxH = Math.max(INSPECTOR_H_MIN, railRect.height - TREE_H_MIN);
    const nextH = inspectorAboveTree.value
      ? ev.clientY - railRect.top
      : railRect.bottom - ev.clientY;
    inspectorHeight.value = Math.min(
      maxH,
      Math.max(INSPECTOR_H_MIN, nextH)
    );
  } else {
    inspectorWidth.value = Math.min(
      INSPECTOR_W_MAX,
      Math.max(INSPECTOR_W_MIN, rect.right - ev.clientX)
    );
  }
}

function startResize(
  side: "tree" | "inspector" | "inspector-row" | "source" | "ai",
  ev: PointerEvent
): void {
  ev.preventDefault();
  resizing.value = side;
  const row =
    side === "inspector-row" || (side === "source" && midStacked.value);
  document.body.style.cursor = row ? "row-resize" : "col-resize";
  document.body.style.userSelect = "none";
  workspaceEl.value?.classList.toggle("row-resize", row);
}

function stopResize(): void {
  if (!resizing.value) return;
  resizing.value = null;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  workspaceEl.value?.classList.remove("row-resize");
  persistWidths();
}

watch(midEl, (el, _prev, onCleanup) => {
  if (!el || typeof ResizeObserver === "undefined") return;
  const ro = new ResizeObserver(() => updateMidStack());
  ro.observe(el);
  updateMidStack();
  onCleanup(() => ro.disconnect());
});

watch(midBoth, async () => {
  await nextTick();
  updateMidStack();
});

onBeforeUnmount(() => {
  if (handleErrorTimer != null) {
    clearTimeout(handleErrorTimer);
    handleErrorTimer = null;
  }
  registerStudioEditBridge(null);
  window.removeEventListener("pointermove", onResizeMove);
  window.removeEventListener("pointerup", stopResize);
  window.removeEventListener("pointercancel", stopResize);
  window.removeEventListener("keydown", onEditKeydown, true);
  stopResize();
  chatStore.setMountEl(null);
  clearGltfCache();
});

// Keep this page mounted when the viewer package hot-updates; InteractHost
// remounts the viewport. Without this accept, Vite reloads EditView mid-recreate.
if (import.meta.hot) {
  import.meta.hot.accept("svg3dx-viewer", () => {});
}
</script>

<template>
  <div
    ref="editPageEl"
    class="edit-page"
    :class="[
      STUDIO_PAGE_ISLAND_CLASS,
      { 'edit-page--ai-open': aiDockOpen, resizing: resizing === 'ai' },
    ]"
    :style="editPageStyle"
  >
    <div class="edit-shell">
      <header class="topbar">
        <slot name="topbar-start">
          <div class="brand">
            <img class="logo" src="/logo-nav.png" alt="svg3dx studio" width="22" height="22" />
            <span class="product">svg3dx Studio</span>
          </div>
        </slot>
        <AppMenus
          v-if="pageReady && file"
          :show-model="showModel"
          :show-source="showSource"
          :show-anim-tools="showAnimTools"
          :show-smart-toolbar="showSmartToolbar"
          :show-node-params="showNodeParams"
          :can-undo="canUndo"
          :can-redo="canRedo"
          :can-duplicate="canDuplicateSelection"
          :can-copy="canCopySelection"
          :can-cut="canCopySelection"
          :can-paste="canPasteSelection"
          :can-delete="canDeleteSelection"
          @save="onSave"
          @save-as="onSaveAs"
          @export="onDownload"
          @export-package="onDownloadPackage"
          @back="goBrowse"
          @undo="() => onUndo({ focusSource: true })"
          @redo="() => onRedo({ focusSource: true })"
          @duplicate="() => onDuplicateNode()"
          @copy="() => onCopyNode()"
          @cut="() => onCutNode()"
          @paste="() => onPasteNode()"
          @delete="() => onDeleteSelection()"
          @optimize="onOptimize"
          @toggle-model="setShowModel(!showModel)"
          @toggle-source="setShowSource(!showSource)"
          @toggle-anim-tools="setShowAnimTools(!showAnimTools)"
          @toggle-smart-toolbar="setShowSmartToolbar(!showSmartToolbar)"
          @toggle-node-params="setShowNodeParams(!showNodeParams)"
        />
        <div
          v-if="pageReady && file && showSmartToolbar"
          class="smart-toolbar-host"
        >
          <SmartNodeToolbar
            :key="
              selectedPaths.length > 1
                ? selectedPaths.join('|')
                : (selected?.path ?? 'none')
            "
            :path="selected?.path ?? null"
            :revision="smartToolbarRevision"
            :resolve="resolveSmartToolbar"
            @hide="setShowSmartToolbar(false)"
          />
        </div>
        <slot name="toolbar-extra" />
        <div class="right">
          <slot name="topbar-end">
            <AiChatHeaderButton v-if="showAiAssistant" />
            <AboutMenu v-if="showAboutMenu" />
            <SettingsMenu v-if="showSettingsMenu" />
          </slot>
        </div>
      </header>

      <div class="edit-body">
        <div class="edit-main">
          <EditPageSkeleton v-if="!pageReady" :show-topbar="false" />

        <template v-else-if="file">
          <div
            ref="workspaceEl"
            class="workspace"
            :class="{ resizing: !!resizing && resizing !== 'ai' }"
            :style="workspaceStyle"
          >
      <div
        ref="leftRailEl"
        class="left-rail"
        :class="{ 'left-rail--with-inspector': inspectorOnLeft }"
        :style="leftRailStyle"
      >
        <div class="left-rail-tree">
          <div v-if="draftHint" class="draft-gate-hint" role="status">
            {{ draftHint }}
          </div>
          <slot name="tree">
            <NodeTreePanel
              ref="treePanel"
              class="tree"
              :result="result"
              :content="draftContent"
              :error-paths="handleAttrErrors"
              :loading="contentLoading"
              :file-name="file.name"
              :dirty="dirty"
              :drill-marks="drillMarks"
              :asset-entries="documentAssetEntries"
              :is-package="isPackageDocument"
              :clipboard-epoch="clipboardEpoch"
              :can-paste-at-path="canPasteAtPath"
              @select="onSelect"
              @add-group="onAddGroup"
              @add-model="onAddModel"
              @add-material="onAddMaterial"
              @add-texture="onAddTexture"
              @add-root-animate="onAddRootAnimate"
              @add-style-category="onAddStyleCategory"
              @add-use="onAddUse"
              @add-child="onAddChild"
              @insert-child-at-path="onInsertChildAtPath"
              @edit-section="onEditSection"
              @delete-node="onDeleteNode"
              @delete-model="onDeleteModel"
              @delete-use="onDeleteUse"
              @delete-element="onDeleteUse"
              @delete-style-category="onDeleteStyleCategory"
              @introduce-standards="onIntroduceStandards"
              @remove-standard="onRemoveStandard"
              @add-vendor-child="onAddVendorChild"
              @duplicate-node="(p) => onDuplicateNode(p)"
              @copy-node="onCopyNode"
              @cut-node="(p) => onCutNode(p)"
              @paste-node="(p) => onPasteNode(p)"
              @wrap-selection="onWrapSelection"
              @duplicate-nodes="onDuplicateNodes"
              @copy-nodes="onCopyNodes"
              @cut-nodes="onCutNodes"
              @delete-nodes="onDeleteNodes"
              @rename-node-id="onRenameNodeId"
              @optimize="onOptimize"
            />
          </slot>
        </div>
        <template v-if="inspectorOnLeft">
          <div
            class="resize-handle resize-handle--inspector-row"
            role="separator"
            aria-orientation="horizontal"
            :aria-valuenow="inspectorHeight"
            :title="t('app.resizePanel')"
            @pointerdown="(e) => startResize('inspector-row', e)"
          />
          <div ref="inspectorMountLeft" class="inspector-mount" />
        </template>
      </div>
      <div
        class="resize-handle resize-handle--tree"
        role="separator"
        aria-orientation="vertical"
        :aria-valuenow="treeWidth"
        :title="t('app.resizePanel')"
        @pointerdown="(e) => startResize('tree', e)"
      />

      <div class="mid">
        <div
          ref="midEl"
          class="mid-panes"
          :class="{
            'mid-panes--both': midBoth,
            'mid-panes--stacked': midBoth && midStacked,
            'mid-panes--source-after': midBoth && !sourceFirst,
            'mid-panes--source-only': showSource && !showModel,
            'mid-panes--model-only': showModel && !showSource,
          }"
          :style="midStyle"
        >
          <slot name="source">
            <SourceEditorPanel
              v-if="showSource"
              ref="sourcePanel"
              class="source"
              :heading="t('app.sourceCode')"
              :model-value="draftContent"
              :dock="sourceDock"
              :loading="contentLoading"
              @update:model-value="onSourceContent"
              @update:dock="setSourceDock"
              @cursor-path="onSourceCursorPath"
              @apply-repair="onSourceApplyRepair"
              @hide="setShowSource(false)"
            />
          </slot>
          <div
            v-if="midBoth"
            class="resize-handle resize-handle--mid"
            :class="
              midStacked
                ? 'resize-handle--source-row'
                : 'resize-handle--source'
            "
            role="separator"
            :aria-orientation="midStacked ? 'horizontal' : 'vertical'"
            :aria-valuenow="midStacked ? sourceHeight : sourceWidth"
            :title="t('app.resizePanel')"
            @pointerdown="(e) => startResize('source', e)"
          />
          <main v-if="showModel" class="viewport">
            <slot name="viewport-chrome">
              <ViewportSkeleton v-if="showViewportSkeleton" />
              <InteractHost
                ref="interactHost"
                :key="file.id"
                :content="draftContent"
                :model="activeModelId || undefined"
                :document-base-url="file.documentBaseUrl"
                :document-asset-urls="documentAssetUrls"
                :multi-select-tip="selectedPaths.length > 1"
                @space-ready="viewportSpaceReady = true"
                @result="onResult"
                @error="(m) => MessagePlugin.error(m)"
                @params-change="paramEpoch++"
                @pick="onViewportPick"
                @transform-preview="onViewportTransformPreview"
                @transform="onViewportTransform"
                @annotation-value="onViewportAnnotationValue"
                @drill="onDrillCrumbs"
                @edit-section="onEditSection"
              />
            </slot>
          </main>
        </div>
        <AnimationTimelineBar
          v-if="showAnimTools"
          class="anim-dock"
          :get-viewer="getAnimViewer"
          :content="draftContent"
          :selected-path="selected?.path ?? null"
          @hide="setShowAnimTools(false)"
          @select-path="onAnimTrackSelect"
          @node-attrs-change="onNodeAttrsChange"
        />
      </div>

      <template v-if="inspectorOnRight">
        <div
          class="resize-handle resize-handle--inspector"
          role="separator"
          aria-orientation="vertical"
          :aria-valuenow="inspectorWidth"
          :title="t('app.resizePanel')"
          @pointerdown="(e) => startResize('inspector', e)"
        />
        <div ref="inspectorMountRight" class="inspector-mount inspector-mount--right" />
      </template>
        </div>

        <Teleport v-if="inspectorMountEl" :to="inspectorMountEl">
          <aside
            class="inspector"
            :class="{
              'inspector--left': inspectorOnLeft,
              'inspector--left-top': inspectorOnLeft && inspectorAboveTree,
            }"
          >
            <slot name="inspector">
              <div class="panel-head">
                <span class="panel-head-title">
                  {{
                    selected?.kind === "style"
                      ? t("app.styleParams")
                      : t("app.nodeParams")
                  }}
                </span>
                <t-dropdown
                  :options="nodeParamsMoreOptions"
                  :max-column-width="200"
                  :min-column-width="140"
                  trigger="click"
                  placement="bottom-right"
                  :direction="nodeParamsMoreDirection"
                  @click="onNodeParamsMoreClick"
                >
                  <TipIconButton
                    ref="nodeParamsMoreBtn"
                    class="panel-more"
                    theme="default"
                    shape="square"
                    variant="text"
                    size="small"
                    :tip="t('app.moreActions')"
                    @mousedown="updateNodeParamsMoreDirection"
                  >
                    <template #icon><MoreIcon /></template>
                  </TipIconButton>
                </t-dropdown>
              </div>
              <PanelSkeleton v-if="contentLoading && !selected" :rows="5" />
              <NodeInspectorPanel
                v-else
                ref="inspectorPanel"
                :selected="selected"
                :selected-paths="selectedPaths"
                :content="draftContent"
                :attr-errors="selectedAttrErrors"
                :document-base-url="file.documentBaseUrl"
                :document-asset-urls="documentAssetUrls"
                :gltf-clip-names="gltfClipNames"
                :resolve-attr="resolveMetadataAttr"
                :param-epoch="paramEpoch"
                @style-params-change="onStyleParamsChange"
                @style-category-rename="onStyleCategoryRename"
                @node-attrs-change="onNodeAttrsChange"
                @edit-section="onEditSection"
                @pick-gltf-href="onPickGltfHref"
                @add-vendor-child="onAddVendorChild"
                @delete-metadata-entry="onDeleteMetadataEntry"
              />
            </slot>
          </aside>
        </Teleport>

          <SectionProfileEditorDialog
            v-model:visible="sectionEditorOpen"
            :section-xml="sectionEditorXml"
            :document-content="draftContent"
            :section-path="sectionEditorPath"
            :document-base-url="file.documentBaseUrl"
            :document-asset-urls="documentAssetUrls"
            :show-smart-toolbar="showSmartToolbar"
            @confirm="onSectionProfileConfirm"
            @hide-smart-toolbar="setShowSmartToolbar(false)"
          />
          <OptimizeDialog
            v-model:visible="optimizeDialogVisible"
            @confirm="runOptimize"
          />
        </template>
        </div>
      </div>
    </div>

    <template v-if="aiDockOpen">
      <div
        class="resize-handle resize-handle--ai"
        role="separator"
        aria-orientation="vertical"
        :aria-valuenow="chatStore.width"
        :title="t('app.resizePanel')"
        @pointerdown="(e) => startResize('ai', e)"
      />
      <div ref="aiMountEl" class="ai-mount" />
    </template>
  </div>
</template>

<style scoped>
.edit-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.edit-page--ai-open {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.edit-page.resizing {
  cursor: col-resize;
}

.edit-shell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.edit-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.edit-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.topbar {
  position: relative;
  height: var(--svg3dx-studio-topbar-height, 40px);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  background: var(--td-bg-color-container);
  border-bottom: 1px solid var(--td-component-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.logo {
  width: 22px;
  height: 22px;
  object-fit: contain;
  border-radius: 4px;
}

.product {
  font-weight: 600;
  font-size: 13px;
}

.smart-toolbar-host {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 0 8px;
}

.right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  margin-left: auto;
}


.workspace {
  flex: 1;
  display: grid;
  grid-template-columns: 260px 0px minmax(0, 1fr) 0px 280px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.workspace.resizing {
  cursor: col-resize;
}

.workspace.resizing:has(.resize-handle--source-row:hover),
.workspace.resizing:has(.resize-handle--inspector-row:hover),
.workspace.resizing.row-resize {
  cursor: row-resize;
}

.left-rail {
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.left-rail--with-inspector > .left-rail-tree {
  grid-area: tree;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.left-rail--with-inspector > .resize-handle--inspector-row {
  grid-area: handle;
}

.left-rail--with-inspector > .inspector-mount {
  grid-area: inspector;
  height: 100%;
}

.left-rail-tree {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.draft-gate-hint {
  flex: 0 0 auto;
  margin: 8px 10px 0;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--td-text-color-secondary);
  background: var(--td-bg-color-secondarycontainer);
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
}

.left-rail-tree > .tree {
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
}

.mid {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.mid-panes {
  flex: 1;
  display: grid;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.mid-panes--source-only,
.mid-panes--model-only {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.mid-panes--both > .source {
  grid-area: source;
}

.mid-panes--both > .resize-handle--mid {
  grid-area: handle;
}

.mid-panes--both > .viewport {
  grid-area: viewport;
}

.tree,
.source,
.inspector {
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.source {
  overflow: hidden;
}

.mid-panes--stacked > .source {
  border-left: none;
  border-right: none;
}

.mid-panes--stacked:not(.mid-panes--source-after) > .source {
  border-bottom: 1px solid var(--td-component-border);
}

.mid-panes--stacked.mid-panes--source-after > .source {
  border-top: 1px solid var(--td-component-border);
}

.viewport {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--td-bg-color-page);
}

/** Editor-shell animation dock (not viewer chrome). */
.anim-dock {
  flex-shrink: 0;
  z-index: 4;
}
.anim-dock :deep(.anim-editor) {
  border-radius: 0;
  border-left: none;
  border-right: none;
  border-bottom: none;
  border-top: 1px solid var(--td-component-border);
  box-shadow: none;
}

.resize-handle {
  position: relative;
  width: 0;
  margin: 0 -3px;
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
}

.resize-handle--source-row,
.resize-handle--inspector-row {
  width: auto;
  height: 0;
  margin: -3px 0;
  cursor: row-resize;
}

.resize-handle::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: -3px;
  width: 6px;
  background: transparent;
  transition: background 0.12s ease;
}

.resize-handle--source-row::after,
.resize-handle--inspector-row::after {
  top: -3px;
  bottom: auto;
  left: 0;
  right: 0;
  width: auto;
  height: 6px;
}

.resize-handle:hover::after,
.workspace.resizing .resize-handle::after {
  background: var(--td-brand-color-light);
}

.inspector-mount {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.inspector-mount--right {
  height: 100%;
}

.ai-mount {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.edit-page.resizing .resize-handle--ai::after {
  background: var(--td-brand-color-light);
}

.inspector {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: var(--td-bg-color-container);
  border-left: 1px solid var(--td-component-border);
  overflow: hidden;
}

.inspector--left {
  border-left: none;
  border-top: 1px solid var(--td-component-border);
}

.inspector--left-top {
  border-top: none;
  border-bottom: 1px solid var(--td-component-border);
}

.inspector :deep(.node-inspector),
.inspector > :not(.panel-head) {
  flex: 1;
  min-height: 0;
  overflow: auto;
  /* Flush to panel edges — more room for attr rows. */
  padding: 0;
}

.panel-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--td-component-border);
}

.panel-head-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--td-text-color-secondary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-more {
  flex-shrink: 0;
  color: var(--td-text-color-secondary);
}

/* Keep inspector visible; narrow mid panes stack via midStacked instead.
 * Old max-width:960 rule hid the inspector and left users thinking it was
 * “pushed off screen”. */
@media (max-width: 720px) {
  .workspace {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .left-rail,
  .resize-handle--tree,
  .resize-handle--inspector,
  .inspector-mount {
    display: none;
  }
}
</style>
