<script setup lang="ts">
import {
  computed,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type Component,
} from "vue";
import {
  AddIcon,
  BrushIcon,
  CatalogIcon,
  CutIcon,
  DeleteIcon,
  EditIcon,
  FileAddIcon,
  FileCopyIcon,
  FileIcon,
  FilePasteIcon,
  FilterClearIcon,
  FolderOpenIcon,
  JumpIcon,
  LayersIcon,
  Link1Icon,
  MoreIcon,
  PaletteIcon,
  WidgetIcon,
} from "tdesign-icons-vue-next";
import { storeToRefs } from "pinia";
import { useStandardsStore } from "@/stores/standards";
import {
  buildVendorCatalogTree,
  filterAddableCatalog,
  listDocumentVendorStandards,
  vendorStandardDisplayName,
} from "@/standards/display";
import {
  officialStandardTitle,
  OFFICIAL_STANDARD,
  OFFICIAL_STANDARD_NAMESPACE,
} from "@/standards/official";
import type { RegistryEntry } from "@/standards/types";
import {
  countVendorPrefixedNodes,
  resolveStandardPrefix,
} from "@/utils/documentStandards";
import {
  buildAssetPathTree,
  packageTreePaths,
  type AssetOrigin,
  type AssetPathTreeNode,
  type DocumentAssetEntry,
} from "@/utils/documentAssets";
import {
  ArcIcon,
  BoolCategoryIcon,
  BoolIntersectIcon,
  BoolSubtractIcon,
  BoolUnionIcon,
  BoxIcon,
  ConeIcon,
  CurveCategoryIcon,
  CylinderIcon,
  DefsSectionIcon,
  ExtrudeIcon,
  ExternalResourcesIcon,
  GroupIcon,
  IfIcon,
  IfNotIcon,
  LineIcon,
  LogicCategoryIcon,
  LoftIcon,
  LoopIcon,
  MaterialIcon,
  ModelIcon,
  ModelingCategoryIcon,
  PathIcon,
  TextureIcon,
  PipeIcon,
  PointIcon,
  PrismIcon,
  PyramidIcon,
  RevolveIcon,
  RootParamsIcon,
  SectorCylinderIcon,
  SolidCategoryIcon,
  SphereIcon,
  SweepIcon,
  TorusIcon,
  WedgeIcon,
  AnimateIcon,
  AnimateTransformIcon,
  LabelIcon,
  DimensionIcon,
} from "@/components/icons/lucideIcons";
import { DialogPlugin, MessagePlugin, type DropdownOption } from "tdesign-vue-next";
import {
  type EvaluationResult,
  type GeometryInstruction,
  type Value,
} from "svg3dx-viewer";
import {
  extractClassRules,
  extractClassedGroups,
  extractDefsGroups,
  extractRootProps,
  firstGroupIdForClass,
  listStyleCategories,
} from "@/utils/styleClasses";
import PanelSkeleton from "@/components/skeletons/PanelSkeleton.vue";
import TreeNodeTooltip from "@/components/TreeNodeTooltip.vue";
import TipIconButton from "@/components/TipIconButton.vue";
import { locale, useI18n } from "@/i18n";
import type { AddChildKind, GeometryKind } from "@/types/file";
import { extractDocumentMaterials } from "@/utils/documentMaterials";
import { extractDocumentTextures } from "@/utils/documentTextures";
import {
  attrFields,
  canMount,
  canMountAnimation,
  insertableChildren,
} from "@/nsdef/index";
import {
  encodeVendorInsertValue,
  listDocumentMetadataInsertables,
  parseVendorInsertValue,
  vendorInsertableLabel,
  type VendorInsertable,
  type VendorNsdefSource,
} from "@/nsdef/vendorInsert";
import {
  ADD_CHILD_MENU,
  ANIM_MENU,
  ANIM_TRANSFORM_MENU,
  ASSET_MENU,
  BOOL_MENU,
  ANNOTATION_MENU,
  CURVE_MENU,
  LOGIC_MENU,
  LOOP_MENU,
  MODELING_MENU,
  PRIMITIVE_MENU,
  SOLID_MENU,
  type AddChildMenuItem,
  type PathInsertMenuItem,
} from "@/utils/svgEdit";
import {
  listChildOpensAtPath,
  listRootAnimOpens,
  readAttrsAtPath,
  SYNTHETIC_TREE_PATH_PREFIX,
  isSyntheticTreePath,
} from "@/utils/nodeXmlEdit";
import {
  MENU_ICON_SIZE,
  markLastDivider,
  menuContentWithShortcut,
  menuPrefixIcon,
} from "@/utils/menuIcon";
import {
  copyShortcut,
  cutShortcut,
  deleteShortcut,
  duplicateShortcut,
  jumpToHrefShortcut,
  pasteShortcut,
} from "@/utils/menuShortcuts";
import {
  canDuplicateAt,
  canWrapSelectionAt,
  commonClipboardParent,
  slotFromPath,
  type WrapSelectionKind,
} from "@/utils/nodeClipboard";

/**
 * Constructed solids that expose structural children in the editor tree
 * (revolve → section; sweep → section + path). Derived from nsdef when possible.
 */
const SECTION_PARENT_KINDS = new Set(
  ["extrude", "revolve", "loft", "sweep"].filter((k) =>
    insertableChildren(k).includes("section")
  )
);

/** Filter menu rows by nsdef canMount against a parent kind. */
function menuAllowedOn(
  parentKind: string,
  items: AddChildMenuItem[],
  parentAttrs: Record<string, string> = {}
): AddChildMenuItem[] {
  return items.filter((p) => canMount(p.kind, parentKind, parentAttrs));
}

function animMenuOn(parentKind: string): AddChildMenuItem[] {
  return ANIM_MENU.filter((p) =>
    canMountAnimation(
      p.kind === "animate" ? "animate" : "animateTransform",
      parentKind
    )
  );
}

function animTransformMenuOn(parentKind: string): AddChildMenuItem[] {
  return ANIM_TRANSFORM_MENU.filter((p) =>
    canMountAnimation("animateTransform", parentKind)
  );
}
const SVG_SHAPE_LOCALS = new Set([
  "path",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "rect",
]);

const IDENTITY_M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export type TreeSelectPayload =
  | {
      kind: "geometry";
      path: string;
      node: GeometryInstruction;
      /** Class attribute from the element / ancestor group when known. */
      className?: string;
    }
  | { kind: "model"; path: string; modelId: string }
  | {
      kind: "material";
      path: string;
      materialId: string;
      color?: string;
      metalness?: string;
      roughness?: string;
    }
  | {
      kind: "texture";
      path: string;
      textureId: string;
      fn?: string;
    }
  | {
      kind: "style";
      path: string;
      /** CSS class name(s) on the group, space-joined — or `:root`. */
      name: string;
      groupId: string;
      props: Record<string, string>;
      resolved: Record<string, Value>;
      /** Global `:root` rule vs class rule attached to a group. */
      scope?: "root" | "class";
    }
  /** Section root (贴图集 / 材质集 / …) — smart toolbar only, no inspector. */
  | { kind: "section"; path: string };

const props = defineProps<{
  result: EvaluationResult | null;
  /** Raw SVG text — used to list style classes applied on groups. */
  content?: string;
  /**
   * Tree paths with validateDocument attribute errors (icon + label turn red).
   * Map values are unused here — presence of the key is enough.
   */
  errorPaths?: Map<string, unknown> | Set<string>;
  /** Show panel skeleton while document is evaluating. */
  loading?: boolean;
  /** Current document file name shown in the panel head. */
  fileName?: string;
  /** Whether the document has unsaved changes. */
  dirty?: boolean;
  /**
   * Drill breadcrumb marks. `n` is shown on the right of the matching node.
   */
  drillMarks?: { path: string; n: number }[];
  /**
   * Local sidecars for this document with provenance (`package` / `external`).
   * Combined with `isPackage` to build the Resources file tree.
   */
  assetEntries?: DocumentAssetEntry[];
  /** True when the open document came from a `.svg3dxz` package. */
  isPackage?: boolean;
  /** Bumps when the in-memory node clipboard changes. */
  clipboardEpoch?: number;
  /** Whether paste is valid with the current clipboard at this tree path. */
  canPasteAtPath?: (path: string) => boolean;
}>();

const emit = defineEmits<{
  /**
   * Primary payload for the inspector tip, plus all sibling multi-select paths
   * (`paths` is empty when cleared).
   */
  select: [payload: TreeSelectPayload | null, paths: string[]];
  addGroup: [];
  addModel: [];
  addMaterial: [];
  addTexture: [];
  /** Document-global `<s3dx:animate>` under root `<svg>` (§10.2). */
  addRootAnimate: [];
  addStyleCategory: [];
  addUse: [payload: { modelId?: string; path: string; href?: string }];
  addChild: [payload: { parentPath: string; parentGroupId: string; kind: AddChildKind; snippet?: string }];
  /** Insert a child by tree path (revolve→section). */
  insertChildAtPath: [payload: { parentPath: string; kind: string }];
  /** Open the section profile editor for a collapsed section leaf. */
  editSection: [payload: { path: string }];
  deleteNode: [payload: { path: string; groupId: string }];
  deleteModel: [payload: { path: string; modelId: string }];
  deleteUse: [payload: { path: string }];
  /** Delete any geometry element by tree path (primitive / bool / nested, etc.). */
  deleteElement: [payload: { path: string }];
  deleteStyleCategory: [payload: { path: string; name: string }];
  duplicateNode: [path: string];
  copyNode: [path: string];
  cutNode: [path: string];
  pasteNode: [path: string];
  /** Multi-select: wrap sibling paths in group / bool / logic / loop. */
  wrapSelection: [payload: { paths: string[]; kind: string }];
  /** Multi-select clipboard / delete (paths in document order). */
  duplicateNodes: [paths: string[]];
  copyNodes: [paths: string[]];
  cutNodes: [paths: string[]];
  deleteNodes: [paths: string[]];
  /** Commit a new `id` attribute for a tree node that supports 标识. */
  renameNodeId: [payload: { path: string; id: string }];
  optimize: [];
  /** Patch document xmlns / metadata for newly introduced vendor standards. */
  introduceStandards: [entries: RegistryEntry[]];
  /** Drop document xmlns / metadata for a removed vendor standard. */
  removeStandard: [
    payload: { entry: RegistryEntry; stripNodes: boolean },
  ];
  /** Insert a vendor nsdef element (document/host metadata or structural). */
  addVendorChild: [
    payload: {
      parentPath: string | null;
      mode: "document-metadata" | "host-metadata" | "structural";
      namespace: string;
      localName: string;
    },
  ];
}>();

const { t, tagLabel, elementLabel } = useI18n();

type TreeKind =
  | "section"
  | "model"
  | "geometry"
  | "style"
  | "material"
  | "texture"
  | "resource"
  | "standard";

type TreeItem = {
  value: string;
  label: string;
  children?: TreeItem[];
  meta: {
    kind: TreeKind;
    icon: Component;
    node?: GeometryInstruction | null;
    modelId?: string;
    modelMode?: string;
    className?: string;
    /** `<g role="…">` when present (e.g. locator pose socket). */
    groupRole?: string;
    styleName?: string;
    styleGroupId?: string;
    styleProps?: Record<string, string>;
    styleResolved?: Record<string, Value>;
    styleScope?: "root" | "class";
    materialId?: string;
    materialColor?: string;
    materialMetalness?: string;
    materialRoughness?: string;
    textureId?: string;
    textureFn?: string;
    /** Relative path inside the package / document asset tree. */
    resourcePath?: string;
    /** Folder vs leaf file vs origin group under Resources. */
    resourceKind?: "folder" | "file" | "group";
    /** Package unpack vs attached / folder sidecar. */
    resourceOrigin?: AssetOrigin;
    /** Introduced standard namespace URI. */
    standardNamespace?: string;
    standardSource?: "official" | "vendor";
    standardValid?: boolean;
    /** Tree trailing action button(s). */
    action?:
      | "add-group"
      | "add-child"
      | "add-model"
      | "add-material"
      | "add-texture"
      | "add-animate"
      | "add-style"
      | "add-standard"
      | "model-more"
      | "use-more"
      /** Geometry leaf / non-group: more menu with delete. */
      | "geom-more"
      /** Bool / if / loop containers: categorized create-child / delete. */
      | "container-more"
      /** Revolve: add section (only) / delete. */
      | "revolve-more"
      /** Sweep: add section / path / delete. */
      | "sweep-more"
      /** Loft: add section / path / delete. */
      | "loft-more"
      /** Section under revolve/sweep/loft: edit profile / delete. */
      | "section-more"
      /** Path under sweep/loft: delete. */
      | "path-more"
      /** Material row: more menu with delete. */
      | "material-more"
      | "texture-more"
      /** Style category row: more menu with delete. */
      | "style-more"
      /** Vendor standard row: more menu with remove. */
      | "standard-more";
    /** Own `id` on `<s3dx:use>` when present. */
    useId?: string;
    /** Bare href target group id (no `#`); empty when unset. */
    hrefGroupId?: string;
    /** Label is only the href target (no own id) — render muted. */
    useTargetLabel?: boolean;
    /**
     * Secondary tree text for animation rows (param name without `--`, or
     * `animateTransform` `type`) — same role as `:root` under 全局.
     */
    animHint?: string;
  };
};

const standardsStore = useStandardsStore();
const { vendorIntroduced, vendorCatalog, validity, nsdefByNamespace } =
  storeToRefs(standardsStore);
const addStandardDialogVisible = ref(false);
const selectedStandardNamespaces = ref<string[]>([]);

/** Remembered + catalog rows used to label document xmlns bindings. */
const knownStandardEntries = computed(() => [
  ...vendorIntroduced.value,
  ...vendorCatalog.value,
]);

/** Standards tree follows the document (undo/redo safe), not localStorage alone. */
const documentStandards = computed(() => {
  const vendors = listDocumentVendorStandards(
    props.content ?? "",
    knownStandardEntries.value,
    validity.value
  );
  return [
    { ...OFFICIAL_STANDARD, valid: true as const },
    ...vendors,
  ];
});

const addableCatalogForDocument = computed(() =>
  filterAddableCatalog(vendorCatalog.value, props.content ?? "")
);

const addableCatalogTree = computed(() =>
  buildVendorCatalogTree(addableCatalogForDocument.value, locale.value)
);

/** Full document tree; UI shows a tab-filtered slice via `displayTreeData`. */
const allTreeData = ref<TreeItem[]>([]);
const treeBodyEl = ref<HTMLElement | null>(null);
const actived = ref<string[]>([]);
/** Anchor for Shift+range select (last plain / Ctrl click). */
const shiftAnchorPath = ref<string | null>(null);
const expanded = ref<string[]>([
  "standards",
  "models",
  "defs",
  "textures",
  "materials",
  "style",
  "animations",
  "resources",
  "resources:package",
  "resources:external",
]);

type TreeTabId = "standards" | "graphics" | "appearance" | "resources";

const TREE_TAB_SECTIONS: Record<TreeTabId, readonly string[]> = {
  standards: ["standards"],
  graphics: ["models", "defs", "style", "animations"],
  appearance: ["textures", "materials"],
  resources: ["resources"],
};

/** Edit sessions always land on Graphics; other tabs are on-demand. */
const treeTab = ref<TreeTabId>("graphics");

/** Inline `id` rename (double-click label). */
const renamingPath = ref<string | null>(null);
const renameDraft = ref("");
const renameInputRef = ref<{ focus?: () => void; select?: () => void } | null>(
  null
);

/** True when this tree row exposes an `id` / 标识 attribute. */
function canRenameNodeId(item: TreeItem | undefined): boolean {
  if (!item) return false;
  const path = item.value;
  if (!path || isSyntheticTreePath(path)) return false;
  const { meta } = item;
  if (
    meta.kind === "model" ||
    meta.kind === "material" ||
    meta.kind === "texture"
  ) {
    return true;
  }
  if (meta.kind !== "geometry" || !meta.node) return false;
  const node = meta.node;
  if (node.type === "group" || node.type === "instance") return true;
  if (node.type === "bool_op") {
    // bool_op has `op`, not `kind` — map to bool-union / bool-subtract / …
    return attrFields(containerKindOf(item), {
      includeSharedDrawable: true,
    }).some((f) => f.name === "id");
  }
  if (node.type === "primitive") {
    const kind = node.kind;
    // Animations expose `id` in the inspector but do not extend drawable in
    // nsdef, so attrFields would miss it — allow rename explicitly.
    if (kind === "animate" || kind === "animateTransform") return true;
    return attrFields(kind, { includeSharedDrawable: true }).some(
      (f) => f.name === "id"
    );
  }
  return false;
}

function currentIdAttr(path: string, item: TreeItem): string {
  const attrs = readAttrsAtPath(props.content ?? "", path);
  if (attrs && "id" in attrs) return (attrs.id ?? "").trim();
  if (item.meta.kind === "model") return item.meta.modelId ?? "";
  if (item.meta.kind === "material") return item.meta.materialId ?? "";
  if (item.meta.kind === "texture") return item.meta.textureId ?? "";
  if (item.meta.useId) return item.meta.useId;
  if (item.meta.node?.type === "group" && item.meta.node.id) {
    return item.meta.node.id;
  }
  return "";
}

function beginRenameId(item: TreeItem): void {
  if (!canRenameNodeId(item)) return;
  // Already selected — skip re-emit; dblclick otherwise flashes ops text selection.
  if (actived.value[0] !== item.value) {
    activatePath(item.value);
  }
  // Clear any word-select from the dblclick (e.g. drill index "2").
  window.getSelection()?.removeAllRanges();
  renamingPath.value = item.value;
  renameDraft.value = currentIdAttr(item.value, item);
  void nextTick(() => {
    const el = renameInputRef.value as
      | (HTMLInputElement & { focus: () => void; select: () => void })
      | null;
    el?.focus?.();
    el?.select?.();
  });
}

/**
 * TDesign Tree hardcodes `title={node.label}` on `.t-tree__label`, which stacks
 * a native browser tip on top of our TreeNodeTooltip. Strip it on hover.
 */
function onTreeLabelMouseOver(e: MouseEvent): void {
  const el = (e.target as HTMLElement | null)?.closest?.(".t-tree__label");
  if (el instanceof HTMLElement && el.getAttribute("title")) {
    el.removeAttribute("title");
  }
}

/**
 * TDesign wraps the `#label` slot in an inner `span { position: relative }` that
 * shrink-wraps to text width — so dblclick on `.tree-label` never covers the
 * full `.t-tree__item`. Delegate from the row instead.
 */
function onTreeDblClick(e: MouseEvent): void {
  const el = e.target as HTMLElement | null;
  if (!el) return;
  if (
    el.closest(
      ".t-tree__icon, .tree-action, .t-dropdown, .tree-rename-input, input, button"
    )
  ) {
    return;
  }
  const row = el.closest(".t-tree__item");
  if (!row || !treeBodyEl.value?.contains(row)) return;
  const path = row
    .querySelector("[data-tree-path]")
    ?.getAttribute("data-tree-path");
  if (!path) return;
  const item = findItem(allTreeData.value, path);
  if (!item || !canRenameNodeId(item)) return;
  e.preventDefault();
  e.stopPropagation();
  beginRenameId(item);
}

function cancelRenameId(): void {
  renamingPath.value = null;
  renameDraft.value = "";
}

function commitRenameId(): void {
  const path = renamingPath.value;
  if (!path) return;
  const item = findItem(allTreeData.value, path);
  const next = renameDraft.value.trim();
  const prev = item ? currentIdAttr(path, item) : "";
  renamingPath.value = null;
  renameDraft.value = "";
  if (!item || next === prev) return;
  emit("renameNodeId", { path, id: next });
}

function onRenameIdKeydown(e: KeyboardEvent): void {
  if (e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    commitRenameId();
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    cancelRenameId();
  }
}

watch(
  () => props.fileName,
  (name, prev) => {
    if (name && name !== prev) treeTab.value = "graphics";
  }
);

const treeTabList = computed(() => [
  {
    value: "standards" as const,
    label: t("app.treeTabStandards"),
    tip: t("app.treeTabTipStandards"),
    icon: CatalogIcon,
  },
  {
    value: "graphics" as const,
    label: t("app.treeTabGraphics"),
    tip: t("app.treeTabTipGraphics"),
    icon: ModelIcon,
  },
  {
    value: "appearance" as const,
    label: t("app.treeTabAppearance"),
    tip: t("app.treeTabTipAppearance"),
    icon: PaletteIcon,
  },
  {
    value: "resources" as const,
    label: t("app.treeTabResources"),
    tip: t("app.treeTabTipResources"),
    icon: LayersIcon,
  },
]);

const treeTabsEl = ref<HTMLElement | null>(null);
/** Icon-only when any equal-width tab cannot fit its full label. */
const treeTabsCompact = ref(false);
/**
 * Min bar width to show icon+label: equal flex slots mean we need
 * `n * max(naturalWidth)` so the widest label fits every column.
 */
let treeTabsNeededWidth = 0;
let treeTabsRo: ResizeObserver | null = null;

function treeTabButtons(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll(".t-radio-button")] as HTMLElement[];
}

/** Full content width of one tab (padding + icon + gap + untruncated text). */
function measureTreeTabNaturalWidth(btn: HTMLElement): number {
  const label = btn.querySelector(".tree-tab-label") as HTMLElement | null;
  if (!label) return btn.scrollWidth;
  const icon = label.querySelector(".tree-tab-icon") as HTMLElement | null;
  const text = label.querySelector(".tree-tab-text") as HTMLElement | null;
  const style = getComputedStyle(btn);
  const pad =
    (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const iconW = icon?.offsetWidth ?? 14;
  let textW = 0;
  if (text) {
    const prev = text.style.width;
    // Temporarily unconstrain so scrollWidth is the full glyph width even if
    // the visible tab is already clipped / icon-only.
    text.style.width = "auto";
    text.style.position = "absolute";
    text.style.visibility = "hidden";
    text.style.display = "inline";
    textW = text.scrollWidth;
    text.style.width = prev;
    text.style.position = "";
    text.style.visibility = "";
    text.style.display = "";
  }
  const gap = textW > 0 ? 3 : 0;
  return pad + iconW + gap + textW;
}

function measureTreeTabsNeededWidth(root: HTMLElement): number {
  const buttons = treeTabButtons(root);
  if (!buttons.length) return 0;
  let maxNatural = 0;
  for (const btn of buttons) {
    maxNatural = Math.max(maxNatural, measureTreeTabNaturalWidth(btn));
  }
  return maxNatural * buttons.length;
}

function anyTabOverflows(root: HTMLElement): boolean {
  for (const btn of treeTabButtons(root)) {
    // +1px slack for subpixel rounding; equal flex columns must fit the widest label.
    if (measureTreeTabNaturalWidth(btn) > btn.clientWidth + 1) return true;
  }
  return false;
}

function syncTreeTabsCompact(): void {
  const root = treeTabsEl.value;
  if (!root) return;
  treeTabsNeededWidth = measureTreeTabsNeededWidth(root);
  // Prefer icon-only as soon as the bar is tighter than n×widest label — never ellipsis.
  const next =
    treeTabsNeededWidth > root.clientWidth || anyTabOverflows(root);
  if (treeTabsCompact.value !== next) treeTabsCompact.value = next;
}

/** Remeasure after locale / mount (labels may change width). */
async function remeasureTreeTabsWidth(): Promise<void> {
  const root = treeTabsEl.value;
  if (!root) return;
  // Measure with labels in DOM; compact class must not hide text mid-measure.
  treeTabsCompact.value = false;
  await nextTick();
  syncTreeTabsCompact();
}

onMounted(() => {
  const root = treeTabsEl.value;
  if (!root || typeof ResizeObserver === "undefined") {
    void remeasureTreeTabsWidth();
    return;
  }
  treeTabsRo = new ResizeObserver(() => syncTreeTabsCompact());
  treeTabsRo.observe(root);
  void remeasureTreeTabsWidth();
});

onBeforeUnmount(() => {
  treeTabsRo?.disconnect();
  treeTabsRo = null;
});

watch(locale, () => {
  void remeasureTreeTabsWidth();
});

const displayTreeData = computed(() => {
  if (treeTab.value === "resources") {
    // Tab label already says Resources — surface package/external groups directly.
    const section = allTreeData.value.find((n) => n.value === "resources");
    return section?.children ?? [];
  }
  const allow = new Set(TREE_TAB_SECTIONS[treeTab.value]);
  return allTreeData.value.filter((n) => allow.has(n.value));
});

function tabForPath(path: string): TreeTabId {
  const root = ancestorPaths(path)[0] ?? path.split(".")[0] ?? path;
  if ((TREE_TAB_SECTIONS.standards as readonly string[]).includes(root)) {
    return "standards";
  }
  if ((TREE_TAB_SECTIONS.appearance as readonly string[]).includes(root)) {
    return "appearance";
  }
  if (
    (TREE_TAB_SECTIONS.resources as readonly string[]).includes(root) ||
    path.startsWith("resource:")
  ) {
    return "resources";
  }
  return "graphics";
}

function ensureTreeTab(path: string): void {
  const next = tabForPath(path);
  if (treeTab.value !== next) treeTab.value = next;
}

function resourceTreeValue(origin: AssetOrigin | null, path: string): string {
  return origin ? `resource:${origin}:${path}` : `resource:${path}`;
}

function mapAssetPathNode(
  node: AssetPathTreeNode,
  origin: AssetOrigin | null
): TreeItem {
  const isFolder = !!node.children?.length;
  return {
    value: resourceTreeValue(origin, node.path),
    label: node.name,
    meta: {
      kind: "resource",
      icon: isFolder ? FolderOpenIcon : FileIcon,
      resourcePath: node.path,
      resourceKind: isFolder ? "folder" : "file",
      resourceOrigin: origin ?? undefined,
    },
    children: node.children?.map((c) => mapAssetPathNode(c, origin)),
  };
}

function pathsForOrigin(
  entries: DocumentAssetEntry[],
  origin: AssetOrigin
): string[] {
  return entries
    .filter((e) => e.origin === origin)
    .map((e) => e.path);
}

/** Resources section: always expose external; package group only for packages. */
function buildResourcesSection(): TreeItem {
  const entries = props.assetEntries ?? [];
  const isPackage = !!props.isPackage;
  const children: TreeItem[] = [];

  if (isPackage) {
    const packagePaths = packageTreePaths(
      pathsForOrigin(entries, "package"),
      true
    );
    children.push({
      value: "resources:package",
      label: tagLabel("resourcesPackage"),
      meta: {
        kind: "resource",
        icon: CatalogIcon,
        resourceKind: "group",
        resourceOrigin: "package",
      },
      children: buildAssetPathTree(packagePaths).map((n) =>
        mapAssetPathNode(n, "package")
      ),
    });
  }

  const externalOnly = pathsForOrigin(entries, "external");
  const externalSource =
    externalOnly.length || isPackage
      ? externalOnly
      : entries.map((e) => e.path);
  const externalPaths = packageTreePaths(externalSource, false);
  children.push({
    value: "resources:external",
    label: tagLabel("resourcesExternal"),
    meta: {
      kind: "resource",
      icon: ExternalResourcesIcon,
      resourceKind: "group",
      resourceOrigin: "external",
    },
    children: buildAssetPathTree(externalPaths).map((n) =>
      mapAssetPathNode(n, "external")
    ),
  });

  return {
    value: "resources",
    label: tagLabel("resources"),
    meta: { kind: "section", icon: LayersIcon },
    children,
  };
}

function collectResourceExpandKeys(item: TreeItem): string[] {
  const keys: string[] = [];
  if (
    item.meta.kind === "resource" &&
    (item.meta.resourceKind === "folder" || item.meta.resourceKind === "group")
  ) {
    keys.push(item.value);
  }
  for (const child of item.children ?? []) {
    keys.push(...collectResourceExpandKeys(child));
  }
  return keys;
}

const PRIMITIVE_KIND_SET = new Set<string>(PRIMITIVE_MENU.map((p) => p.kind));
/** Legacy kinds still renderable in tree when opening older documents. */
const LEGACY_PRIMITIVE_KINDS = new Set(["point"]);
/** Bool / if / loop containers — editable in the tree but not eval leaf kinds. */
const CONTAINER_KIND_SET = new Set<string>([
  ...BOOL_MENU.map((p) => p.kind),
  ...LOGIC_MENU.map((p) => p.kind),
  ...LOOP_MENU.map((p) => p.kind),
]);
/** Expand/skip in eval — never overlay their markup node with flattened children. */
const CONTROL_FLOW_KIND_SET = new Set([
  "if",
  "if-not",
  "loop-points",
  "loop-range",
]);
/** SMIL-shaped animation elements (draft §10). */
const ANIM_KIND_SET = new Set(["animate", "animatetransform", "animateTransform"]);

function normalizeAnimKind(local: string): "animate" | "animateTransform" | null {
  const l = local.toLowerCase();
  if (l === "animate") return "animate";
  if (l === "animatetransform") return "animateTransform";
  return null;
}

/** Tree secondary text for anim rows — strip leading `--` on param names. */
function animTreeHint(
  animKind: "animate" | "animateTransform",
  attrs: string
): string | undefined {
  if (animKind === "animateTransform") {
    return attrOf(attrs, "type") ?? undefined;
  }
  const raw = attrOf(attrs, "attributeName");
  if (!raw) return undefined;
  return raw.startsWith("--") ? raw.slice(2) : raw;
}

function attrOf(attrs: string, name: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i"
  );
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? "").trim() || null : null;
}

/** Inner XML of `<g id="…">…</g>` (first match), or null. */
function groupInnerXml(svg: string, groupId: string): string | null {
  const openRe = /<g\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = openRe.exec(svg))) {
    const attrs = m[1] ?? "";
    if (attrOf(attrs, "id") !== groupId) continue;
    const full = m[0];
    if (/\/\s*>$/.test(full)) return "";
    const start = m.index + full.length;
    let depth = 1;
    const tokenRe = /<\/?g\b[^>]*\/?>/gi;
    tokenRe.lastIndex = start;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(svg))) {
      const tok = tm[0];
      if (/^<\//.test(tok)) {
        depth -= 1;
        if (depth === 0) return svg.slice(start, tm.index);
      } else if (!/\/\s*>$/.test(tok)) {
        depth += 1;
      }
    }
    return null;
  }
  return null;
}

/**
 * Build tree children from XML at `parentPath`.
 * Prefer this over evaluation children: core inlines `<s3dx:use>` as groups
 * for bool/CSG, which must still appear as use rows in the editor tree.
 */
function constructMoreAction(
  kind: string
): "revolve-more" | "sweep-more" | "loft-more" | "geom-more" {
  if (kind === "revolve") return "revolve-more";
  if (kind === "sweep") return "sweep-more";
  if (kind === "loft") return "loft-more";
  return "geom-more";
}

function childrenFromPathMarkup(
  content: string,
  parentPath: string,
  classById: Map<string, string>,
  parentKind?: string
): TreeItem[] {
  return listChildOpensAtPath(content, parentPath).flatMap((open, idx) => {
    const path = `${parentPath}.${idx}`;
    const local = open.local.toLowerCase();
    // Host `<metadata>` lives in the inspector「元数据」group — keep path
    // indices, but do not show a tree row.
    if (local === "metadata") return [];
    const attrs = open.attrs;
    if (local === "g") {
      const id = attrOf(attrs, "id") ?? `g-${idx}`;
      const classAttr = attrOf(attrs, "class");
      const groupRole = attrOf(attrs, "role") ?? undefined;
      return [
        {
          value: path,
          label: id,
          children: childrenFromPathMarkup(content, path, classById),
          meta: {
            kind: "geometry" as const,
            icon: GroupIcon,
            node: syntheticGroup(id),
            className:
              classAttr?.split(/\s+/).filter(Boolean).join(" ") ||
              classById.get(id),
            groupRole,
            action: "add-child" as const,
          },
        },
      ];
    }
    if (local === "use") {
      const href = attrOf(attrs, "href") ?? "";
      return [
        makeUseTreeItem(
          path,
          href.replace(/^#/, ""),
          attrOf(attrs, "id")
        ),
      ];
    }
    // Must run before PRIMITIVE_KIND_SET: `section` is now a GeometryKind
    // (standalone face), but SVG profile kids stay in the section editor only.
    if (local === "section") {
      const elemId = attrOf(attrs, "id") ?? undefined;
      const classAttr = attrOf(attrs, "class");
      return [
        {
          value: path,
          label: elemId ?? elementLabel("section"),
          children: undefined,
          meta: {
            kind: "geometry" as const,
            icon: LayersIcon,
            node: syntheticPrimitive("section", parentPath),
            className: classAttr?.split(/\s+/).filter(Boolean).join(" "),
            action: "section-more" as const,
          },
        },
      ];
    }
    if (PRIMITIVE_KIND_SET.has(local) || LEGACY_PRIMITIVE_KINDS.has(local)) {
      const kind = local as GeometryKind;
      const elemId = attrOf(attrs, "id") ?? undefined;
      const classAttr = attrOf(attrs, "class");
      // Include markup kids (section / path / nested animate*) whenever open.
      const kids = !open.selfClosing
        ? childrenFromPathMarkup(content, path, classById, kind)
        : undefined;
      const isSweepPath =
        (parentKind === "sweep" || parentKind === "loft") && kind === "path";
      return [
        {
          value: path,
          label: elemId ?? (isSweepPath ? elementLabel("path") : ""),
          children: kids?.length ? kids : undefined,
          meta: {
            kind: "geometry" as const,
            icon: kindIcon(kind),
            node: syntheticPrimitive(kind, parentPath),
            className: classAttr?.split(/\s+/).filter(Boolean).join(" "),
            action: SECTION_PARENT_KINDS.has(kind)
              ? constructMoreAction(kind)
              : kind === "path" || kind === "pipe"
                ? ("path-more" as const)
                : ("geom-more" as const),
          },
        },
      ];
    }
    if (CONTAINER_KIND_SET.has(local)) {
      const elemId = attrOf(attrs, "id") ?? undefined;
      const classAttr = attrOf(attrs, "class");
      const kids = open.selfClosing
        ? undefined
        : childrenFromPathMarkup(content, path, classById);
      return [
        {
          value: path,
          // Same as primitives: icon only when no id (no type-name fallback).
          label: elemId ?? "",
          children: kids?.length ? kids : undefined,
          meta: {
            kind: "geometry" as const,
            icon: kindIcon(local),
            node: syntheticPrimitive(local, parentPath),
            className: classAttr?.split(/\s+/).filter(Boolean).join(" "),
            action: "container-more" as const,
          },
        },
      ];
    }
    const animKind = normalizeAnimKind(local);
    if (animKind) {
      const elemId = attrOf(attrs, "id") ?? undefined;
      return [
        {
          value: path,
          label: elemId ?? "",
          children: undefined,
          meta: {
            kind: "geometry" as const,
            icon: kindIcon(animKind),
            node: syntheticPrimitive(animKind, parentPath),
            animHint: animTreeHint(animKind, attrs),
            action: "geom-more" as const,
          },
        },
      ];
    }
    const elemId = attrOf(attrs, "id") ?? undefined;
    const classAttr = attrOf(attrs, "class");
    const children = open.selfClosing
      ? undefined
      : childrenFromPathMarkup(content, path, classById);
    const svgLabel = SVG_SHAPE_LOCALS.has(local)
      ? elemId || local
      : elemId ?? "";
    return [
      {
        value: path,
        label: svgLabel,
        children: children?.length ? children : undefined,
        meta: {
          kind: "geometry" as const,
          icon: SVG_SHAPE_LOCALS.has(local) ? PathIcon : kindIcon(local),
          node: SVG_SHAPE_LOCALS.has(local)
            ? syntheticPrimitive(`svg-${local}`, parentPath)
            : null,
          className: classAttr?.split(/\s+/).filter(Boolean).join(" "),
          action: "geom-more" as const,
        },
      },
    ];
  });
}

/** @deprecated Prefer childrenFromPathMarkup — kept as thin alias for defs groups. */
function childrenFromGroupMarkup(
  content: string,
  _groupId: string,
  parentPath: string,
  classById: Map<string, string>
): TreeItem[] {
  return childrenFromPathMarkup(content, parentPath, classById);
}

function ensureExpanded(paths: string[]): void {
  const next = new Set(expanded.value);
  for (const p of paths) {
    if (p) next.add(p);
  }
  expanded.value = [...next];
}

/** Section roots used as `syncAfterEdit` / expand targets. */
const TREE_SECTION_ROOTS = new Set([
  "standards",
  "models",
  "defs",
  "style",
  "animations",
  "textures",
  "materials",
  "resources",
]);

function ancestorPaths(path: string): string[] {
  // Bare section ids (`materials`, `standards`, …) — must not fall through to
  // the defs default or ensureTreeTab will yank appearance/standards → 图形.
  if (TREE_SECTION_ROOTS.has(path)) return [path];
  if (path.startsWith("model:")) {
    const parts = ["models"];
    const m = /^model:([^.]+)(.*)$/.exec(path);
    if (!m) return parts;
    parts.push(`model:${m[1]}`);
    const rest = m[2];
    if (!rest) return parts;
    const segs = rest.replace(/^\./, "").split(".").filter(Boolean);
    let cur = `model:${m[1]}`;
    for (let i = 0; i < segs.length - 1; i++) {
      cur = `${cur}.${segs[i]}`;
      parts.push(cur);
    }
    return parts;
  }
  if (path.startsWith("standard:")) return ["standards"];
  if (path.startsWith("style:")) return ["style"];
  if (path.startsWith("material:")) return ["materials"];
  if (path.startsWith("texture:")) return ["textures"];
  if (path.startsWith("anim:")) return ["animations"];
  if (
    path === "resources" ||
    path.startsWith("resources:") ||
    path.startsWith("resource:")
  ) {
    const parts: string[] = ["resources"];
    if (path === "resources") return parts;
    if (path === "resources:package" || path === "resources:external") {
      parts.push(path);
      return parts;
    }
    if (!path.startsWith("resource:")) return parts;
    const body = path.slice("resource:".length);
    let origin: AssetOrigin | null = null;
    let rel = body;
    if (body.startsWith("package:")) {
      origin = "package";
      rel = body.slice("package:".length);
      parts.push("resources:package");
    } else if (body.startsWith("external:")) {
      origin = "external";
      rel = body.slice("external:".length);
      parts.push("resources:external");
    }
    const segs = rel.split("/").filter(Boolean);
    let cur = "";
    for (let i = 0; i < segs.length - 1; i++) {
      cur = cur ? `${cur}/${segs[i]}` : segs[i]!;
      parts.push(resourceTreeValue(origin, cur));
    }
    return parts;
  }
  const parts: string[] = ["defs"];
  const m = new RegExp(
    `^(defs:[^.]+|${SYNTHETIC_TREE_PATH_PREFIX}\\d+)(.*)$`
  ).exec(path);
  if (!m) return path.includes(":") ? [path.split(".")[0]!] : parts;
  const root = m[1]!;
  parts.push(root);
  const rest = m[2];
  if (!rest) return parts;
  const segs = rest.replace(/^\./, "").split(".").filter(Boolean);
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    cur = `${cur}.${segs[i]}`;
    parts.push(cur);
  }
  return parts;
}

function pathHasError(path: string | undefined): boolean {
  if (!path || !props.errorPaths) return false;
  return props.errorPaths.has(path);
}

function drillMark(data: TreeItem | undefined): number | null {
  const path = data?.value;
  if (!path) return null;
  const hit = props.drillMarks?.find((m) => m.path === path);
  return hit ? hit.n : null;
}

watch(
  () => props.drillMarks,
  (marks) => {
    if (!marks?.length) return;
    // Expand only — do not ensureTreeTab here. Viewport picks already call
    // selectPath→ensureTreeTab; reacting to drill crumbs would yank 标准/外观/
    // 资源 back to 图形 whenever highlight falls back to `model:…`.
    ensureExpanded(marks.flatMap((m) => ancestorPaths(m.path)));
  }
);

function activatePath(path: string): void {
  applySingleSelect(path);
}

/** Scroll the tree row for `path` into the scrollable body (nearest). */
function scrollPathIntoView(path: string | null | undefined): void {
  const root = treeBodyEl.value;
  if (!root || !path) return;
  const label = root.querySelector(
    `[data-tree-path="${CSS.escape(path)}"]`
  );
  const item = label?.closest<HTMLElement>(".t-tree__item");
  item?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/**
 * Programmatic selection (e.g. viewport pick → tree).
 * Expands ancestors and emits the same `select` payload as a user click.
 */
function selectPath(path: string | null | undefined): void {
  if (!path) {
    actived.value = [];
    shiftAnchorPath.value = null;
    emit("select", null, []);
    return;
  }
  ensureTreeTab(path);
  ensureExpanded(ancestorPaths(path));
  void nextTick(() => {
    applySingleSelect(path);
    // Tab switch / expand may land one frame later — retry scroll.
    void nextTick(() => {
      scrollPathIntoView(path);
      requestAnimationFrame(() => scrollPathIntoView(path));
    });
  });
}

/** Select last child under parent, or the path itself. */
function focusAfterEdit(
  parentPath: string,
  mode: "last-child" | "self" = "last-child"
): void {
  ensureTreeTab(parentPath);
  ensureExpanded([...ancestorPaths(parentPath), parentPath]);
  if (mode === "self") {
    if (findItem(allTreeData.value, parentPath)) activatePath(parentPath);
    else {
      actived.value = [parentPath];
      shiftAnchorPath.value = parentPath;
    }
    return;
  }
  const parent = findItem(allTreeData.value, parentPath);
  const last = parent?.children?.[parent.children.length - 1];
  if (last) activatePath(last.value);
  else if (parent?.meta.node) activatePath(parentPath);
}

const KNOWN_MODES = new Set(["solid", "wireframe", "lite-solid", "hidden-line"]);

function childrenOf(inst: GeometryInstruction): GeometryInstruction[] {
  if (inst.type === "group") return inst.children;
  if (inst.type === "bool_op") return inst.operands;
  return [];
}

function kindIcon(kind: string): Component {
  switch (kind) {
    case "box":
      return BoxIcon;
    case "cylinder":
      return CylinderIcon;
    case "sphere":
      return SphereIcon;
    case "cone":
      return ConeIcon;
    case "torus":
      return TorusIcon;
    case "wedge":
      return WedgeIcon;
    case "prism":
      return PrismIcon;
    case "sector-cylinder":
      return SectorCylinderIcon;
    case "pyramid":
      return PyramidIcon;
    case "pipe":
      return PipeIcon;
    case "point":
      return PointIcon;
    case "line":
      return LineIcon;
    case "arc":
      return ArcIcon;
    case "path":
      return PathIcon;
    case "extrude":
      return ExtrudeIcon;
    case "revolve":
      return RevolveIcon;
    case "section":
      return LayersIcon;
    case "text":
      return EditIcon;
    case "label":
      return LabelIcon;
    case "dimension":
      return DimensionIcon;
    case "loft":
      return LoftIcon;
    case "sweep":
      return SweepIcon;
    case "gltf":
      return LayersIcon;
    case "svg3dx":
      return Link1Icon;
    case "group":
      return GroupIcon;
    case "bool-union":
      return BoolUnionIcon;
    case "bool-subtract":
      return BoolSubtractIcon;
    case "bool-intersect":
      return BoolIntersectIcon;
    case "if":
      return IfIcon;
    case "if-not":
      return IfNotIcon;
    case "loop-points":
    case "loop-range":
      return LoopIcon;
    case "animate":
      return AnimateIcon;
    case "animateTransform":
      return AnimateTransformIcon;
    default:
      return WidgetIcon;
  }
}

function geometryIcon(inst: GeometryInstruction): Component {
  if (inst.type === "group") return GroupIcon;
  if (inst.type === "bool_op") {
    if (inst.op === "union") return BoolUnionIcon;
    if (inst.op === "subtract") return BoolSubtractIcon;
    return BoolIntersectIcon;
  }
  if (inst.type === "instance" || inst.type === "svg3dx_ref") return Link1Icon;
  return kindIcon(inst.kind);
}

function menuOptions(items: AddChildMenuItem[]): DropdownOption[] {
  return items.map((p) => ({
    content: p.menuValue
      ? locale.value === "zh"
        ? p.labelZh
        : p.labelEn
      : elementLabel(p.kind),
    value: p.menuValue ?? p.kind,
    prefixIcon: menuPrefixIcon(kindIcon(p.kind)),
  }));
}

function categoryOption(
  labelKey: string,
  value: string,
  icon: Component,
  children: AddChildMenuItem[]
): DropdownOption {
  return {
    content: t(labelKey),
    value,
    prefixIcon: menuPrefixIcon(icon),
    children: menuOptions(children),
  };
}

/** Document-bound vendor standards with a loaded nsdef. */
const vendorNsdefSources = computed<VendorNsdefSource[]>(() => {
  const out: VendorNsdefSource[] = [];
  for (const row of documentStandards.value) {
    if (row.namespace === OFFICIAL_STANDARD_NAMESPACE) continue;
    if (!row.spec?.trim()) continue;
    const nsdef = nsdefByNamespace.value[row.namespace];
    if (!nsdef) continue;
    out.push({
      namespace: row.namespace,
      vendor: row.vendor,
      prefix: row.prefix || nsdef.prefix,
      title: row.title,
      titleZh: row.titleZh,
      nsdef,
    });
  }
  return out;
});

watch(
  documentStandards,
  (rows) => {
    void standardsStore.loadNsdefsFor(
      rows.filter(
        (r) =>
          r.namespace !== OFFICIAL_STANDARD_NAMESPACE && !!r.spec?.trim()
      )
    );
  },
  { immediate: true, deep: true }
);

/**
 * 厂商 → 厂商名 → 节点类型.
 * Keep one first-level entry so many vendors do not flood the more menu.
 */
function vendorStandardMenuChildren(
  items: VendorInsertable[]
): DropdownOption[] {
  const byVendor = new Map<string, VendorInsertable[]>();
  for (const item of items) {
    const vendor = item.vendor.trim() || item.prefix || "vendor";
    const list = byVendor.get(vendor);
    if (list) list.push(item);
    else byVendor.set(vendor, [item]);
  }
  return [...byVendor.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([vendor, rows]) => ({
      content: vendor,
      value: `__add-vendor:${vendor}`,
      prefixIcon: menuPrefixIcon(CatalogIcon),
      children: rows.map((item) => ({
        content: vendorInsertableLabel(item, locale.value),
        value: encodeVendorInsertValue(item),
        prefixIcon: menuPrefixIcon(CatalogIcon),
      })),
    }));
}

/** Append divider + single「厂商」submenu (standards → element types). */
function appendVendorMenus(
  opts: DropdownOption[],
  items: VendorInsertable[],
  labelKey = "app.vendorMenu"
): void {
  if (!items.length) return;
  markLastDivider(opts);
  opts.push({
    content: t(labelKey),
    value: "__add-vendor",
    prefixIcon: menuPrefixIcon(CatalogIcon),
    children: vendorStandardMenuChildren(items),
  });
}

function emitVendorInsert(
  parentPath: string | null,
  value: unknown
): boolean {
  const parsed = parseVendorInsertValue(value);
  if (!parsed) return false;
  emit("addVendorChild", {
    parentPath,
    mode: parsed.mode,
    namespace: parsed.namespace,
    localName: parsed.localName,
  });
  return true;
}

function pasteDisabledAt(path: string): boolean {
  void props.clipboardEpoch;
  return !(props.canPasteAtPath?.(path) ?? false);
}

/** Delete row with Del shortcut hint (`label`/`shortcut` for smart toolbar titles). */
function deleteNodeOption(): DropdownOption {
  const label = t("app.deleteNode");
  return {
    content: menuContentWithShortcut(label, deleteShortcut),
    label,
    shortcut: deleteShortcut,
    value: "delete",
    theme: "error",
    prefixIcon: menuPrefixIcon(DeleteIcon),
  };
}

/** Duplicate / copy / cut / paste rows (paste always listed; may be disabled). */
function clipboardActionOptions(
  path: string,
  opts?: { copyCut?: boolean }
): DropdownOption[] {
  void props.clipboardEpoch;
  const includeCopyCut = opts?.copyCut !== false && !!slotFromPath(path);
  const rows: DropdownOption[] = [];
  const content = props.content ?? "";
  // Duplicate only when the parent can host another of this kind (nsdef mount).
  if (includeCopyCut && content && canDuplicateAt(path, content)) {
    const dupLabel = t("app.duplicate");
    rows.push({
      content: menuContentWithShortcut(dupLabel, duplicateShortcut),
      label: dupLabel,
      shortcut: duplicateShortcut,
      value: "duplicate",
      prefixIcon: menuPrefixIcon(FileAddIcon),
      divider: true,
    });
  }
  if (includeCopyCut) {
    const copyLabel = t("app.copy");
    const cutLabel = t("app.cut");
    rows.push(
      {
        content: menuContentWithShortcut(copyLabel, copyShortcut),
        label: copyLabel,
        shortcut: copyShortcut,
        value: "copy",
        prefixIcon: menuPrefixIcon(FileCopyIcon),
      },
      {
        content: menuContentWithShortcut(cutLabel, cutShortcut),
        label: cutLabel,
        shortcut: cutShortcut,
        value: "cut",
        prefixIcon: menuPrefixIcon(CutIcon),
      }
    );
  }
  const pasteLabel = t("app.paste");
  rows.push({
    content: menuContentWithShortcut(pasteLabel, pasteShortcut),
    label: pasteLabel,
    shortcut: pasteShortcut,
    value: "paste",
    disabled: pasteDisabledAt(path),
    prefixIcon: menuPrefixIcon(FilePasteIcon),
  });
  return rows;
}

/**
 * Insert clipboard actions before delete (or at end).
 * Dividers: preceding actions | clipboard | delete (when those blocks exist).
 */
function withClipboardActions(
  path: string,
  opts: DropdownOption[],
  options?: { copyCut?: boolean }
): DropdownOption[] {
  const clip = clipboardActionOptions(path, options);
  const deleteIdx = opts.findIndex(
    (o) => o.value === "delete" || o.value === "standards-remove"
  );
  if (deleteIdx < 0) {
    if (opts.length) markLastDivider(opts);
    return [...opts, ...clip];
  }
  const before = opts.slice(0, deleteIdx);
  if (before.length) markLastDivider(before);
  markLastDivider(clip);
  return [...before, ...clip, ...opts.slice(deleteIdx)];
}

function handleClipboardMenuValue(
  path: string,
  value: unknown
): boolean {
  if (value === "duplicate") {
    emit("duplicateNode", path);
    return true;
  }
  if (value === "copy") {
    emit("copyNode", path);
    return true;
  }
  if (value === "cut") {
    emit("cutNode", path);
    return true;
  }
  if (value === "paste") {
    if (pasteDisabledAt(path)) return true;
    emit("pasteNode", path);
    return true;
  }
  return false;
}

/** Section root (former Add button) → More: add | paste. */
function sectionRootMoreOptions(
  section: string,
  addLabelKey: string,
  addValue = "add",
  addIcon: Component = AddIcon
): DropdownOption[] {
  void props.clipboardEpoch;
  const pasteLabel = t("app.paste");
  return [
    {
      content: t(addLabelKey),
      value: addValue,
      prefixIcon: menuPrefixIcon(addIcon),
      divider: true,
    },
    {
      content: menuContentWithShortcut(pasteLabel, pasteShortcut),
      label: pasteLabel,
      shortcut: pasteShortcut,
      value: "paste",
      disabled: pasteDisabledAt(section),
      prefixIcon: menuPrefixIcon(FilePasteIcon),
    },
  ];
}

function onSectionRootMoreClick(
  section: string,
  item: { value?: string | number | object },
  onAdd: () => void
): void {
  const value = item?.value;
  if (value === "add") {
    onAdd();
    return;
  }
  handleClipboardMenuValue(section, value);
}

/** Panel header “more” menu (document-level actions). */
const panelMoreOptions = computed<DropdownOption[]>(() => {
  const opts: DropdownOption[] = [];
  appendVendorMenus(
    opts,
    listDocumentMetadataInsertables(vendorNsdefSources.value),
    "app.addDocumentMetadata"
  );
  markLastDivider(opts);
  opts.push({
    content: t("app.optimize"),
    value: "optimize",
    prefixIcon: menuPrefixIcon(FilterClearIcon),
  });
  return opts;
});

function onPanelMoreClick(item: DropdownOption): void {
  if (isMenuCategoryValue(item.value)) return;
  if (emitVendorInsert(null, item.value)) return;
  if (item.value !== "optimize") return;
  emit("optimize");
}

/** Submenu targets for「添加引用到」— models in the current document. */
function modelUseTargetOptions(): DropdownOption[] {
  const models = props.result?.models ?? [];
  if (!models.length) {
    return [
      {
        content: t("app.noActiveModel"),
        value: "__use-in-model-empty",
        disabled: true,
      },
    ];
  }
  return models.map((m) => ({
    content: m.id,
    value: `use-in-model:${m.id}`,
    prefixIcon: menuPrefixIcon(ModelIcon),
  }));
}

/** Categorized structural children for an assembly host (`svg:g` / bool / if / loop). */
function assemblyChildCategories(parent: string): DropdownOption[] {
  return [
    categoryOption(
      "app.addCurve",
      "__add-curve",
      CurveCategoryIcon,
      menuAllowedOn(parent, CURVE_MENU)
    ),
    categoryOption(
      "app.addSolid",
      "__add-solid",
      SolidCategoryIcon,
      menuAllowedOn(parent, SOLID_MENU)
    ),
    categoryOption(
      "app.addModeling",
      "__add-modeling",
      ModelingCategoryIcon,
      menuAllowedOn(parent, MODELING_MENU)
    ),
    categoryOption(
      "app.addAnnotation",
      "__add-annotation",
      LabelIcon,
      menuAllowedOn(parent, ANNOTATION_MENU)
    ),
    categoryOption(
      "app.addAsset",
      "__add-asset",
      LayersIcon,
      menuAllowedOn(parent, ASSET_MENU)
    ),
    categoryOption(
      "app.addBool",
      "__add-bool",
      BoolCategoryIcon,
      menuAllowedOn(parent, BOOL_MENU)
    ),
    categoryOption(
      "app.addLogic",
      "__add-logic",
      LogicCategoryIcon,
      menuAllowedOn(parent, LOGIC_MENU)
    ),
    categoryOption(
      "app.addLoop",
      "__add-loop",
      LoopIcon,
      menuAllowedOn(parent, LOOP_MENU)
    ),
    categoryOption(
      "app.addAnim",
      "__add-anim",
      AnimateIcon,
      animMenuOn(parent)
    ),
  ];
}

/** Group row “more” menu: nested group / categorized children / clipboard / delete. */
function groupMoreOptionsFor(path: string): DropdownOption[] {
  const parent = "svg:g";
  const opts: DropdownOption[] = [
    {
      content: t("app.addGroup"),
      value: "group",
      prefixIcon: menuPrefixIcon(GroupIcon),
    },
    {
      content: t("app.addLocator"),
      value: "locator",
      prefixIcon: menuPrefixIcon(PointIcon),
    },
    ...assemblyChildCategories(parent),
  ];
  markLastDivider(opts);
  opts.push({
    content: t("app.addUseTo"),
    value: "__use-in-model",
    prefixIcon: menuPrefixIcon(Link1Icon),
    children: modelUseTargetOptions(),
  });
  opts.push(deleteNodeOption());
  return withClipboardActions(path, opts);
}

/**
 * Bool / if / loop “more” menu: same structural inserts as `<g>` (nsdef
 * `children="*"` + `#assembly`), via path insert — no nested group / use-in-model.
 */
function containerMoreOptionsFor(item: TreeItem): DropdownOption[] {
  const parent = containerKindOf(item);
  if (!parent) return geomMoreOptionsFor(item);
  const opts = assemblyChildCategories(parent);
  opts.push(deleteNodeOption());
  return withClipboardActions(item.value, opts);
}

/** Model row “more” menu: add use / clipboard / delete. */
function modelMoreOptionsFor(path: string): DropdownOption[] {
  return withClipboardActions(path, [
    {
      content: t("app.addUse"),
      value: "add-use",
      prefixIcon: menuPrefixIcon(Link1Icon),
    },
    deleteNodeOption(),
  ]);
}

/** Use / reference row “more” menu: jump (when href set) / clipboard / delete. */
function useMoreOptions(item: TreeItem): DropdownOption[] {
  return withClipboardActions(item.value, [
    {
      content: menuContentWithShortcut(t("app.jumpToHref"), jumpToHrefShortcut),
      value: "jump",
      disabled: !item.meta.hrefGroupId,
      prefixIcon: menuPrefixIcon(JumpIcon),
    },
    deleteNodeOption(),
  ]);
}

/** Delete + clipboard menu for animation leaves (no nested children). */
function animLeafMoreOptionsFor(path: string): DropdownOption[] {
  return withClipboardActions(path, [deleteNodeOption()]);
}

/**
 * Primitive / bool / other geometry “more” menu.
 * Transform hosts may nest `animateTransform` (§10.3); delete always available.
 * Vendor / metadata insert stays on the inspector (not tree geometry menus).
 */
function geomMoreOptionsFor(item: TreeItem): DropdownOption[] {
  const kind =
    item.meta.node?.type === "primitive" ? item.meta.node.kind : "";
  if (kind === "animate" || kind === "animateTransform") {
    return animLeafMoreOptionsFor(item.value);
  }
  const animItems = animTransformMenuOn(kind || "svg:g");
  const opts: DropdownOption[] = [];
  if (animItems.length) {
    opts.push(
      categoryOption("app.addAnim", "__add-anim", AnimateIcon, animItems)
    );
  }
  opts.push(deleteNodeOption());
  return withClipboardActions(item.value, opts);
}

function pathInsertMenuOptions(items: PathInsertMenuItem[]): DropdownOption[] {
  return items.map((p) => ({
    content: locale.value === "zh" ? p.labelZh : p.labelEn,
    value: p.kind,
    prefixIcon: menuPrefixIcon(kindIcon(String(p.kind).replace(/^svg-/, ""))),
  }));
}

/** Structural children from nsdef (revolve → section; sweep → section + path). */
function constructMoreOptions(
  parentKind: string,
  path: string
): DropdownOption[] {
  const kids = insertableChildren(parentKind);
  const opts: DropdownOption[] = [];
  for (const k of kids) {
    if (k === "section") {
      opts.push({
        content: t("app.addSection"),
        value: "section",
        prefixIcon: menuPrefixIcon(LayersIcon),
      });
    } else if (k === "path") {
      opts.push({
        content: t("app.addPath"),
        value: "path",
        prefixIcon: menuPrefixIcon(PathIcon),
      });
    } else if (!k.startsWith("svg:")) {
      opts.push({
        content: elementLabel(k),
        value: k,
        prefixIcon: menuPrefixIcon(kindIcon(k)),
      });
    }
  }
  opts.push(deleteNodeOption());
  return withClipboardActions(path, opts);
}

function revolveMoreOptionsFor(path: string): DropdownOption[] {
  return constructMoreOptions("revolve", path);
}
function sweepMoreOptionsFor(path: string): DropdownOption[] {
  return constructMoreOptions("sweep", path);
}
function loftMoreOptionsFor(path: string): DropdownOption[] {
  return constructMoreOptions("loft", path);
}

/** Section leaf: edit profile in dialog / clipboard / delete. */
function sectionMoreOptionsFor(path: string): DropdownOption[] {
  return withClipboardActions(path, [
    {
      content: t("app.editSectionProfile"),
      value: "edit-profile",
      prefixIcon: menuPrefixIcon(EditIcon),
    },
    deleteNodeOption(),
  ]);
}

/** Material row “more” menu: clipboard / delete. */
function materialMoreOptionsFor(path: string): DropdownOption[] {
  return withClipboardActions(path, [deleteNodeOption()]);
}

const standardMoreOptions = computed<DropdownOption[]>(() => [
  {
    content: t("app.standardsRemove"),
    value: "delete",
    theme: "error",
    prefixIcon: menuPrefixIcon(DeleteIcon),
  },
]);

async function openAddStandards(): Promise<void> {
  if (!standardsStore.vendorBaseUrl) {
    MessagePlugin.warning(t("app.standardsAddEmptyBase"));
    return;
  }
  selectedStandardNamespaces.value = [];
  addStandardDialogVisible.value = true;
  await standardsStore.refreshVendorCatalog();
  if (standardsStore.catalogError === "empty") {
    MessagePlugin.warning(t("app.standardsAddEmptyBase"));
    addStandardDialogVisible.value = false;
    return;
  }
  if (standardsStore.catalogError) {
    MessagePlugin.error(
      t("app.standardsAddLoadFailed", {
        detail: standardsStore.catalogError,
      })
    );
  }
}

function confirmAddStandards(): void {
  const wanted = new Set(selectedStandardNamespaces.value);
  const entries = addableCatalogForDocument.value.filter((e) =>
    wanted.has(e.namespace)
  );
  addStandardDialogVisible.value = false;
  selectedStandardNamespaces.value = [];
  if (entries.length) emit("introduceStandards", entries);
}

function onStandardMoreClick(
  item: TreeItem,
  dropdown: { value?: string | number | object }
): void {
  if (dropdown?.value !== "delete") return;
  const namespace = item.meta.standardNamespace;
  if (!namespace || item.meta.standardSource === "official") {
    MessagePlugin.info(t("app.standardsOfficialLocked"));
    return;
  }
  const entry = documentStandards.value.find(
    (row) => row.namespace === namespace && row.source === "vendor"
  );
  if (!entry) {
    MessagePlugin.info(t("app.standardsOfficialLocked"));
    return;
  }
  const prefix = resolveStandardPrefix(entry);
  const nodeCount = countVendorPrefixedNodes(props.content ?? "", prefix);
  // Mutable flag updated by the checkbox; do not default-strip when unsure.
  const stripState = { checked: nodeCount > 0 };

  const dialog = DialogPlugin.confirm({
    header: t("app.standardsRemoveHeader"),
    body: () =>
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            gap: "12px",
            fontSize: "14px",
            lineHeight: "1.5",
          },
        },
        [
          h(
            "p",
            { style: { margin: "0" } },
            t("app.standardsRemoveBody", { name: item.label })
          ),
          nodeCount > 0
            ? h(
                "label",
                {
                  style: {
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "8px",
                    cursor: "pointer",
                    userSelect: "none",
                  },
                },
                [
                  h("input", {
                    type: "checkbox",
                    // Uncontrolled — a controlled `checked` resets when the
                    // DialogPlugin body re-renders and ignores uncheck.
                    defaultChecked: true,
                    style: { marginTop: "3px" },
                    onClick: (ev: Event) => {
                      stripState.checked = (
                        ev.target as HTMLInputElement
                      ).checked;
                    },
                    onChange: (ev: Event) => {
                      stripState.checked = (
                        ev.target as HTMLInputElement
                      ).checked;
                    },
                  }),
                  h(
                    "span",
                    t("app.standardsRemoveStripNodes", { n: nodeCount })
                  ),
                ]
              )
            : null,
        ]
      ),
    theme: "danger",
    confirmBtn: { content: t("app.standardsRemoveConfirm"), theme: "danger" },
    cancelBtn: { content: t("app.cancel"), theme: "default" },
    confirmOnEnter: false,
    onOpened: () => {
      const root = document.querySelector(
        ".t-dialog__ctx--active .t-dialog__footer"
      );
      const cancel = root?.querySelector<HTMLButtonElement>(
        ".t-button:not(.t-button--theme-danger)"
      );
      cancel?.focus();
    },
    onConfirm: async () => {
      // Prefer live DOM value if still present; never fall back to "strip".
      const box = document.querySelector<HTMLInputElement>(
        ".t-dialog__ctx--active input[type='checkbox']"
      );
      const stripNodes =
        nodeCount > 0 && (box ? box.checked : stripState.checked);
      dialog.hide();
      try {
        emit("removeStandard", { entry, stripNodes });
      } finally {
        dialog.destroy();
      }
    },
  });
}

/** Style category row “more” menu: delete. */
const styleMoreOptions = computed<DropdownOption[]>(() => [deleteNodeOption()]);

function labelOf(inst: GeometryInstruction, useId?: string): string {
  switch (inst.type) {
    case "primitive":
      return elementLabel(inst.kind);
    case "group":
      return inst.id ?? tagLabel("group");
    case "bool_op":
      return elementLabel(`bool-${inst.op}`);
    case "instance":
      return useId?.trim() || (inst.group_id ? `#${inst.group_id}` : "");
    case "svg3dx_ref":
      return inst.id?.trim() || elementLabel("svg3dx");
    default:
      return "?";
  }
}

/** Parse `<s3dx:use>` children of a model from raw SVG (keeps optional use `id`). */
function extractModelUses(
  svg: string,
  modelId: string
): { id: string | null; groupId: string }[] {
  const openRe = /<s3dx:model\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  let openEnd = -1;
  while ((m = openRe.exec(svg))) {
    if (attrOf(m[1] ?? "", "id") !== modelId) continue;
    openEnd = m.index + m[0].length;
    break;
  }
  if (openEnd < 0) return [];

  const closeRe = /<\/s3dx:model\s*>/gi;
  closeRe.lastIndex = openEnd;
  const close = closeRe.exec(svg);
  if (!close) return [];
  const body = svg.slice(openEnd, close.index);
  const out: { id: string | null; groupId: string }[] = [];
  const useRe = /<s3dx:use\b([^>]*)\/?>/gi;
  let um: RegExpExecArray | null;
  while ((um = useRe.exec(body))) {
    const attrs = um[1] ?? "";
    // Keep empty href so the tree still shows unset references.
    const href = attrOf(attrs, "href") ?? "";
    out.push({
      id: attrOf(attrs, "id"),
      groupId: href.replace(/^#/, ""),
    });
  }
  return out;
}

function makeUseTreeItem(
  path: string,
  groupId: string,
  useId: string | null | undefined,
  transformM?: number[]
): TreeItem {
  const id = useId?.trim() || undefined;
  const hrefGroupId = groupId.trim() || undefined;
  // Own id → primary label; otherwise show target group id (full text, muted).
  // Unset href → localized placeholder (still a visible tree node).
  const label =
    id || (hrefGroupId ? `#${hrefGroupId}` : t("app.unsetHref"));
  return {
    value: path,
    label,
    meta: {
      kind: "geometry",
      icon: Link1Icon,
      node: syntheticInstance(hrefGroupId ?? "", path, transformM),
      useId: id,
      hrefGroupId,
      useTargetLabel: !id,
      action: "use-more",
    },
  };
}

function findGroupById(
  roots: GeometryInstruction[],
  id: string
): GeometryInstruction | null {
  for (const inst of roots) {
    if (inst.type === "group" && (inst.id === id || inst.node_id === id)) {
      return inst;
    }
    const hit = findGroupById(childrenOf(inst), id);
    if (hit) return hit;
  }
  return null;
}

function mapGeometry(
  inst: GeometryInstruction,
  path: string,
  classById: Map<string, string>,
  content?: string
): TreeItem {
  const xml = content ? readAttrsAtPath(content, path) : null;
  const elemId = xml?.id?.trim() || undefined;
  const classFromXml = xml?.class?.trim() || undefined;
  const className =
    classFromXml ||
    (inst.type === "group" && inst.id ? classById.get(inst.id) : undefined);
  const hrefGroupId =
    inst.type === "instance" && inst.group_id?.trim()
      ? inst.group_id.trim()
      : undefined;
  // Primitives / bools: only show real XML id (empty if none). Groups / uses keep labelOf.
  let label = labelOf(inst);
  if (inst.type === "primitive" || inst.type === "bool_op") {
    label = elemId ?? "";
  }
  // XML structure wins: evaluation inlines `<s3dx:use>` as groups (needed for
  // CSG), but the tree must still show use rows without exploding targets.
  let children: TreeItem[];
  if (content) {
    const markupKids = childrenFromPathMarkup(content, path, classById);
    const evalKids = childrenOf(inst);
    // Pair markup rows with eval siblings. Core emits one wrapper Group per
    // if / loop / use (stable indices); keep those markup rows but still
    // consume the eval slot so following solids (e.g. revolve) stay aligned.
    let evalIdx = 0;
    children = markupKids.map((item) => {
      const kind =
        item.meta.node?.type === "primitive" ? item.meta.node.kind : "";
      // Never replace a markup `<s3dx:use>` with the inlined eval group.
      if (
        item.meta.action === "use-more" ||
        item.meta.node?.type === "instance"
      ) {
        evalIdx++;
        return item;
      }
      // if / loop: keep markup UI; consume the wrapper Group from eval.
      if (kind && CONTROL_FLOW_KIND_SET.has(kind)) {
        evalIdx++;
        return item;
      }
      // animate* are not geometry instructions — do not consume eval slots.
      if (kind && ANIM_KIND_SET.has(kind)) {
        return item;
      }
      const ev = evalKids[evalIdx++];
      if (!ev) return item;
      return {
        ...item,
        meta: {
          ...item.meta,
          icon: geometryIcon(ev),
          node: ev,
          action:
            ev.type === "group" && ev.id
              ? ("add-child" as const)
              : item.meta.action,
        },
        // Keep markup children (already on item) — do not expand eval kids.
      };
    });
  } else {
    children = childrenOf(inst).map((c, i) =>
      mapGeometry(c, `${path}.${i}`, classById, content)
    );
  }
  return {
    value: path,
    label,
    meta: {
      kind: "geometry",
      icon: geometryIcon(inst),
      node: inst,
      className,
      hrefGroupId,
      action: treeActionForInst(inst),
    },
    children: children.length ? children : undefined,
  };
}

/** Tree trailing action for an evaluated geometry instruction. */
function treeActionForInst(
  inst: GeometryInstruction
): NonNullable<TreeItem["meta"]["action"]> {
  if (inst.type === "instance") return "use-more";
  if (inst.type === "group" && inst.id) return "add-child";
  if (inst.type === "bool_op") return "container-more";
  if (inst.type === "primitive" && CONTAINER_KIND_SET.has(inst.kind)) {
    return "container-more";
  }
  return "geom-more";
}

/** Local element name for bool / if / loop container rows. */
function containerKindOf(item: TreeItem): string {
  const node = item.meta.node;
  if (!node) return "";
  if (node.type === "primitive") return node.kind;
  if (node.type === "bool_op") {
    if (node.op === "union") return "bool-union";
    if (node.op === "subtract") return "bool-subtract";
    return "bool-intersect";
  }
  return "";
}

function syntheticGroup(id: string): GeometryInstruction {
  return {
    type: "group",
    node_id: id,
    id,
    styles: {},
    children: [],
    transform: { m: [...IDENTITY_M] },
  };
}

/** Prefer eval when in sync with markup; otherwise build from document. */
function makeDefsGroupItem(
  id: string,
  className: string | undefined,
  evaluated: GeometryInstruction | undefined,
  classById: Map<string, string>,
  content?: string
): TreeItem {
  const path = `defs:${id}`;
  const contentKids = content
    ? childrenFromGroupMarkup(content, id, path, classById)
    : [];

  if (
    evaluated &&
    (contentKids.length === 0 ||
      childrenOf(evaluated).length === contentKids.length)
  ) {
    const item = mapGeometry(evaluated, path, classById, content);
    if (className) item.meta.className = className;
    item.meta.action = "add-child";
    return item;
  }

  return {
    value: path,
    label: id,
    children: contentKids,
    meta: {
      kind: "geometry",
      icon: GroupIcon,
      node: evaluated ?? syntheticGroup(id),
      className,
      action: "add-child",
    },
  };
}

function buildDefsChildren(
  result: EvaluationResult,
  content: string,
  classById: Map<string, string>
): TreeItem[] {
  if (!content.trim()) return [];

  const defsGroups = extractDefsGroups(content);
  const evalById = new Map<string, GeometryInstruction>();
  for (const inst of result.instructions) {
    if (inst.type === "group" && inst.id) evalById.set(inst.id, inst);
    else if (inst.type === "group" && inst.node_id) {
      evalById.set(inst.node_id, inst);
    }
  }

  const children: TreeItem[] = [];
  const seen = new Set<string>();

  for (const g of defsGroups) {
    seen.add(g.id);
    const className = g.classes.join(" ") || classById.get(g.id) || undefined;
    children.push(
      makeDefsGroupItem(g.id, className, evalById.get(g.id), classById, content)
    );
  }

  result.instructions.forEach((inst, i) => {
    const key =
      inst.type === "group" ? inst.id ?? inst.node_id : inst.node_id;
    if (key && seen.has(key)) return;
    children.push(
      mapGeometry(inst, `${SYNTHETIC_TREE_PATH_PREFIX}${i}`, classById, content)
    );
  });

  return children;
}

function buildTree(
  result: EvaluationResult,
  content: string
): TreeItem[] {
  const classedGroups = extractClassedGroups(content);
  const classById = new Map(
    classedGroups.map((g) => [g.id, g.classes.join(" ")] as const)
  );
  const classRules = extractClassRules(content);

  // XML is source of truth. Empty source must not fall back to eval materials /
  // models / defs — that resurrects deleted nodes after the editor is cleared.
  const hasXml = !!content.trim();
  const docTextures = hasXml ? extractDocumentTextures(content) : [];
  const docMaterials = hasXml ? extractDocumentMaterials(content) : [];
  const treeModels = hasXml ? result.models : [];

  const sections: TreeItem[] = [
    {
      value: "standards",
      label: tagLabel("standards"),
      meta: {
        kind: "section",
        icon: CatalogIcon,
        action: "add-standard",
      },
      children: documentStandards.value.map((row) => ({
        value: `standard:${row.namespace}`,
        label:
          row.source === "official"
            ? officialStandardTitle(locale.value)
            : vendorStandardDisplayName(row, locale.value),
        meta: {
          kind: "standard" as const,
          icon: CatalogIcon,
          standardNamespace: row.namespace,
          standardSource: row.source,
          standardValid: row.valid,
          action:
            row.source === "official"
              ? undefined
              : ("standard-more" as const),
        },
      })),
    },
    {
      value: "models",
      label: tagLabel("models"),
      meta: { kind: "section", icon: ModelIcon, action: "add-model" },
      children: treeModels.map((m) => ({
        value: `model:${m.id}`,
        label: m.id,
        meta: {
          kind: "model",
          icon: ModelIcon,
          modelId: m.id,
          modelMode: m.mode,
          action: "model-more" as const,
        },
        children: (() => {
          // Prefer XML order so empty/invalid href uses remain visible in the tree.
          const fromXml = hasXml ? extractModelUses(content, m.id) : [];
          const rows =
            fromXml.length > 0
              ? fromXml
              : m.uses.map((u) => ({
                  id: null as string | null,
                  groupId: u.group_id,
                }));
          return rows.map((u, i) => {
            const path = `model:${m.id}.${i}`;
            const transformM = u.groupId
              ? m.uses.find((eu) => eu.group_id === u.groupId)?.transform?.m
              : undefined;
            return makeUseTreeItem(path, u.groupId, u.id, transformM);
          });
        })(),
      })),
    },
    {
      value: "defs",
      label: tagLabel("defs"),
      meta: { kind: "section", icon: DefsSectionIcon, action: "add-group" },
      children: buildDefsChildren(result, content, classById),
    },
    {
      value: "textures",
      label: tagLabel("textures"),
      meta: { kind: "section", icon: TextureIcon, action: "add-texture" },
      children: docTextures.map((tex) => ({
        value: `texture:${tex.id}`,
        label: tex.id,
        meta: {
          kind: "texture" as const,
          icon: TextureIcon,
          textureId: tex.id,
          textureFn: tex.fn,
          action: "texture-more" as const,
        },
      })),
    },
    {
      value: "materials",
      label: tagLabel("materials"),
      meta: { kind: "section", icon: MaterialIcon, action: "add-material" },
      children: docMaterials.map((m) => ({
        value: `material:${m.id}`,
        label: m.id,
        meta: {
          kind: "material" as const,
          icon: MaterialIcon,
          materialId: m.id,
          materialColor: m.color,
          materialMetalness: m.metalness,
          materialRoughness: m.roughness,
          action: "material-more" as const,
        },
      })),
    },
    {
      value: "style",
      label: tagLabel("styles"),
      meta: { kind: "section", icon: PaletteIcon, action: "add-style" },
      children: [
        {
          value: "style::root",
          label: tagLabel("root"),
          meta: {
            kind: "style" as const,
            icon: RootParamsIcon,
            styleName: ":root",
            styleGroupId: "",
            styleScope: "root" as const,
            styleProps: extractRootProps(content),
            styleResolved: {},
          },
        },
        // Categories from `<style>` rules ∪ class attrs on defs/groups.
        ...listStyleCategories(content).map((className) => {
          const groupId = firstGroupIdForClass(content, className);
          const groupNode = groupId
            ? findGroupById(result.instructions, groupId)
            : null;
          return {
            value: `style:.${className}`,
            label: className,
            meta: {
              kind: "style" as const,
              icon: BrushIcon,
              styleName: className,
              styleGroupId: groupId,
              className,
              styleScope: "class" as const,
              styleProps: { ...(classRules[className] ?? {}) },
              styleResolved: groupNode?.styles ?? {},
              action: "style-more" as const,
            },
          };
        }),
      ],
    },
  ];
  const rootAnims = content ? listRootAnimOpens(content) : [];
  sections.push({
    value: "animations",
    label: tagLabel("animations"),
    meta: {
      kind: "section",
      icon: AnimateIcon,
      action: "add-animate",
    },
    children: rootAnims.map((open, i) => {
      const animKind =
        normalizeAnimKind(open.local) ?? ("animate" as const);
      const elemId = attrOf(open.attrs, "id") ?? undefined;
      const path = `anim:${i}`;
      return {
        value: path,
        label: elemId ?? "",
        meta: {
          kind: "geometry" as const,
          icon: kindIcon(animKind),
          node: syntheticPrimitive(animKind, "animations"),
          animHint: animTreeHint(animKind, open.attrs),
          action: "geom-more" as const,
        },
      };
    }),
  });
  sections.push(buildResourcesSection());
  return sections;
}

/** Rebuild style tree when categories appear/disappear (not on prop edits). */
function styleCategoriesKey(svg: string): string {
  return listStyleCategories(svg).join("\n");
}

/** Rebuild when group↔class attachments change (参数定义组 hints). */
function styleAttachmentKey(svg: string): string {
  return extractClassedGroups(svg)
    .map((g) => `${g.id}:${g.classes.join(" ")}`)
    .join("\n");
}

function defsStructureKey(content: string): string {
  return extractDefsGroups(content)
    .map((g) => {
      const inner = (groupInnerXml(content, g.id) ?? "")
        .replace(/\s+/g, " ")
        .trim();
      return `${g.id}#${inner}`;
    })
    .join("\n");
}

/** Rebuild when root `<s3dx:animate>` children appear/disappear or change. */
function rootAnimsStructureKey(content: string): string {
  return listRootAnimOpens(content)
    .map((o) => `${o.local}@${o.start}:${o.attrs}`)
    .join("\n");
}

/** Official TDesign pattern: replace `:data`; tree watches and rebuilds. */
function rebuildTree(): void {
  if (!props.result) {
    allTreeData.value = [];
    return;
  }
  allTreeData.value = buildTree(props.result, props.content ?? "");
}

/**
 * After document edit: refresh `:data` from content+result, then focus.
 */
function syncAfterEdit(
  parentPath?: string,
  opts?: { select?: "last-child" | "self" }
): void {
  const parent = parentPath ?? "defs";
  rebuildTree();
  void nextTick(() => {
    focusAfterEdit(parent, opts?.select ?? "last-child");
  });
}

function materialsStructureKey(content: string): string {
  return extractDocumentMaterials(content)
    .map((m) => m.id)
    .join("\n");
}

function texturesStructureKey(content: string): string {
  return extractDocumentTextures(content)
    .map((t) => `${t.id}:${t.fn ?? ""}`)
    .join("\n");
}

/** Root xmlns vendor bindings — drives the 标准集 tree with undo/redo. */
function standardsStructureKey(content: string): string {
  return listDocumentVendorStandards(content, knownStandardEntries.value)
    .map((row) => `${row.prefix ?? ""}:${row.namespace}`)
    .join("\n");
}

function resultStructureKey(r: EvaluationResult): string {
  const walk = (inst: GeometryInstruction): string => {
    const kids = childrenOf(inst).map(walk).join(",");
    return `${inst.node_id}(${kids})`;
  };
  return [
    r.models
      .map(
        (m) =>
          `${m.id}:${m.mode}:${m.active}:${m.uses.map((u) => u.group_id).join(",")}`
      )
      .join("|"),
    r.instructions.map(walk).join("|"),
    (r.materials ?? []).map((m) => m.id).join(","),
    (
      (r as unknown as { textures?: { id: string }[] }).textures ?? []
    )
      .map((t) => t.id)
      .join(","),
  ].join("||");
}

watch(
  () => props.result,
  (r, prev) => {
    if (!r) {
      allTreeData.value = [];
      return;
    }
    if (!prev) {
      rebuildTree();
      const resourceKeys = (allTreeData.value.find((n) => n.value === "resources")
        ?.children ?? []).flatMap(collectResourceExpandKeys);
      expanded.value = [
        "standards",
        "models",
        "defs",
        "textures",
        "materials",
        "style",
        "animations",
        "resources",
        "resources:package",
        "resources:external",
        ...resourceKeys,
        ...r.models.map((m) => `model:${m.id}`),
      ];
      return;
    }
    if (
      resultStructureKey(prev) === resultStructureKey(r) &&
      allTreeData.value.length
    ) {
      return;
    }
    rebuildTree();
  }
);

watch(
  () => props.content,
  (content, prev) => {
    if (!props.result || content === prev) return;
    // Empty / whitespace / missing source must rebuild so stale eval nodes leave the tree.
    if (content == null || !content.trim()) {
      rebuildTree();
      return;
    }
    if (
      prev &&
      styleCategoriesKey(prev) === styleCategoriesKey(content) &&
      styleAttachmentKey(prev) === styleAttachmentKey(content) &&
      defsStructureKey(prev) === defsStructureKey(content) &&
      rootAnimsStructureKey(prev) === rootAnimsStructureKey(content) &&
      materialsStructureKey(prev) === materialsStructureKey(content) &&
      texturesStructureKey(prev) === texturesStructureKey(content) &&
      standardsStructureKey(prev) === standardsStructureKey(content)
    ) {
      return;
    }
    rebuildTree();
  }
);

watch(locale, () => {
  if (props.result) rebuildTree();
});

watch(
  [documentStandards, vendorIntroduced],
  () => {
    if (props.result) rebuildTree();
  },
  { deep: true }
);

function assetEntriesKey(entries: DocumentAssetEntry[] | undefined): string {
  return (entries ?? [])
    .map((e) => `${e.origin}:${e.path}`)
    .sort()
    .join("\n");
}

watch(
  () => [props.isPackage, assetEntriesKey(props.assetEntries)] as const,
  (next, prev) => {
    if (!props.result) return;
    if (prev && next[0] === prev[0] && next[1] === prev[1]) return;
    rebuildTree();
    const extra = ["resources", "resources:package", "resources:external"];
    const missing = extra.filter((k) => !expanded.value.includes(k));
    if ((next[0] || next[1]) && missing.length) {
      expanded.value = [...expanded.value, ...missing];
    }
  }
);

function findItem(items: TreeItem[], value: string): TreeItem | null {
  for (const it of items) {
    if (it.value === value) return it;
    if (it.children) {
      const hit = findItem(it.children, value);
      if (hit) return hit;
    }
  }
  return null;
}

/** Section / chrome rows — click highlights but does not drive the inspector. */
function isTreeChromePath(path: string): boolean {
  return (
    path === "standards" ||
    path === "models" ||
    path === "defs" ||
    path === "materials" ||
    path === "textures" ||
    path === "style" ||
    path === "animations" ||
    path === "resources" ||
    path.startsWith("resources:") ||
    path.startsWith("resource:") ||
    path.startsWith("standard:")
  );
}

function canEmitSelect(path: string): boolean {
  if (isTreeChromePath(path)) return false;
  const item = findItem(allTreeData.value, path);
  if (!item) return false;
  const { meta } = item;
  return (
    (meta.kind === "geometry" && !!meta.node) ||
    (meta.kind === "model" && !!meta.modelId) ||
    (meta.kind === "material" && !!meta.materialId) ||
    (meta.kind === "texture" && !!meta.textureId) ||
    (meta.kind === "style" && meta.styleName !== undefined)
  );
}

/** Sibling list + index for `path` under `allTreeData` (same parent = 同级). */
function siblingContext(
  path: string
): { siblings: string[]; index: number; parentValue: string | null } | null {
  const walk = (
    items: TreeItem[],
    parentValue: string | null
  ): { siblings: string[]; index: number; parentValue: string | null } | null => {
    const index = items.findIndex((it) => it.value === path);
    if (index >= 0) {
      return {
        siblings: items.map((it) => it.value),
        index,
        parentValue,
      };
    }
    for (const it of items) {
      if (!it.children?.length) continue;
      const hit = walk(it.children, it.value);
      if (hit) return hit;
    }
    return null;
  };
  return walk(allTreeData.value, null);
}

function selectionPaths(): string[] {
  return actived.value.filter(canEmitSelect);
}

function payloadForPath(path: string): TreeSelectPayload | null {
  if (isTreeChromePath(path)) return null;
  const item = findItem(allTreeData.value, path);
  if (!item) return null;
  const { meta } = item;
  if (meta.kind === "geometry" && meta.node) {
    return {
      kind: "geometry",
      path,
      node: meta.node,
      className: meta.className,
    };
  }
  if (meta.kind === "model" && meta.modelId) {
    return { kind: "model", path, modelId: meta.modelId };
  }
  if (meta.kind === "material" && meta.materialId) {
    return {
      kind: "material",
      path,
      materialId: meta.materialId,
      color: meta.materialColor,
      metalness: meta.materialMetalness,
      roughness: meta.materialRoughness,
    };
  }
  if (meta.kind === "texture" && meta.textureId) {
    return {
      kind: "texture",
      path,
      textureId: meta.textureId,
      fn: meta.textureFn,
    };
  }
  if (meta.kind === "style" && meta.styleName !== undefined) {
    const scope = meta.styleScope ?? "class";
    const liveProps =
      scope === "root"
        ? extractRootProps(props.content ?? "")
        : (meta.styleProps ?? {});
    return {
      kind: "style",
      path,
      name: meta.styleName,
      groupId: meta.styleGroupId ?? "",
      props: liveProps,
      resolved: meta.styleResolved ?? {},
      scope,
    };
  }
  return null;
}

function emitSelectForPath(path: string | null): void {
  const paths = selectionPaths();
  if (!path) {
    emit("select", null, paths);
    return;
  }
  const payload = payloadForPath(path);
  if (payload) {
    emit("select", payload, paths);
    return;
  }
  // Chrome row: keep multi tip if still selected; else expose actionable
  // section roots (materials / textures / …) so the smart toolbar can resolve.
  if (paths.length) {
    const tip = paths[paths.length - 1]!;
    emit("select", payloadForPath(tip), paths);
    return;
  }
  const item = findItem(allTreeData.value, path);
  if (item?.meta.action) {
    emit("select", { kind: "section", path }, []);
    return;
  }
  emit("select", null, []);
}

function applySingleSelect(path: string): void {
  actived.value = [path];
  shiftAnchorPath.value = path;
  emitSelectForPath(path);
}

/** Ctrl/Cmd+click: toggle among siblings only; other level → restart. */
function applyCtrlToggle(path: string): void {
  if (!canEmitSelect(path)) {
    applySingleSelect(path);
    return;
  }
  const ctx = siblingContext(path);
  if (!ctx) {
    applySingleSelect(path);
    return;
  }
  const sibSet = new Set(ctx.siblings.filter(canEmitSelect));
  if (!sibSet.has(path)) {
    applySingleSelect(path);
    return;
  }
  const cur = actived.value.filter(canEmitSelect);
  const sameLevel = cur.length > 0 && cur.every((p) => sibSet.has(p));
  let next: string[];
  if (!sameLevel) {
    next = [path];
  } else if (cur.includes(path)) {
    next = cur.filter((p) => p !== path);
  } else {
    next = [...cur, path];
  }
  // Keep sibling document order.
  next = ctx.siblings.filter((s) => next.includes(s));
  actived.value = next;
  shiftAnchorPath.value = path;
  if (!next.length) {
    emitSelectForPath(null);
    return;
  }
  emitSelectForPath(next.includes(path) ? path : next[next.length - 1]!);
}

/** Shift+click: inclusive range from anchor to click (siblings only). */
function applyShiftRange(path: string): void {
  if (!canEmitSelect(path)) {
    applySingleSelect(path);
    return;
  }
  const ctx = siblingContext(path);
  if (!ctx) {
    applySingleSelect(path);
    return;
  }
  const anchor = shiftAnchorPath.value ?? actived.value[0] ?? path;
  const anchorCtx = siblingContext(anchor);
  if (
    !anchorCtx ||
    anchorCtx.parentValue !== ctx.parentValue ||
    !canEmitSelect(anchor)
  ) {
    applySingleSelect(path);
    return;
  }
  const a = ctx.siblings.indexOf(anchor);
  const b = ctx.index;
  if (a < 0) {
    applySingleSelect(path);
    return;
  }
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const range = ctx.siblings
    .slice(lo, hi + 1)
    .filter(canEmitSelect);
  actived.value = range.length ? range : [path];
  // Keep Shift anchor (Explorer-style); primary = click end.
  emitSelectForPath(path);
}

function onActive(values: Array<string | number>): void {
  const path = String(values[0] ?? "");
  // Ignore re-click clear: TDesign activable toggles off on second click, which
  // races dblclick id-rename. Explicit clear still goes through selectPath(null).
  if (!path) {
    if (actived.value.length) {
      const keep = [...actived.value];
      void nextTick(() => {
        actived.value = keep;
      });
    }
    return;
  }
  applySingleSelect(path);
}

function labelHint(item: TreeItem | undefined): string {
  const meta = item?.meta;
  if (!meta) return "";
  if (meta.kind === "resource") return "";
  if (meta.kind === "standard") {
    if (meta.standardSource === "official") return t("app.standardsOfficial");
    return meta.standardNamespace ?? "";
  }
  if (meta.kind === "style") {
    // Category rows: do not hint a single consumer id (many may share it).
    if (meta.styleScope === "root") return ":root";
    return "";
  }
  if (meta.animHint) return meta.animHint;
  if (meta.groupRole === "locator") return t("app.roleLocator");
  if (meta.className) return meta.className;
  if (meta.kind === "model" && meta.modelMode) {
    return KNOWN_MODES.has(meta.modelMode)
      ? t(`mode.${meta.modelMode}`, meta.modelMode)
      : meta.modelMode;
  }
  if (meta.kind === "geometry" && meta.node) {
    const n = meta.node;
    if (n.type === "instance") {
      // Target already in label when no own id; with own id, hint shows target.
      if (meta.useId && n.group_id) return `#${n.group_id}`;
      return "";
    }
    // Groups / primitives: class stays as small hint; never show box:0 serials.
    return "";
  }
  return "";
}

function onAddGroup(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addGroup");
}

function onAddModel(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addModel");
}

function onAddMaterial(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addMaterial");
}

function onAddTexture(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addTexture");
}

function onAddRootAnimate(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addRootAnimate");
}

function onAddStyleCategory(ev?: Event): void {
  ev?.preventDefault();
  ev?.stopPropagation();
  emit("addStyleCategory");
}

function onModelMoreClick(
  model: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (handleClipboardMenuValue(model.value, value)) return;
  const modelId = model.meta.modelId;
  if (!modelId) return;
  if (value === "add-use") {
    emit("addUse", { modelId, path: model.value });
    return;
  }
  if (value === "delete") {
    emit("deleteModel", { path: model.value, modelId });
  }
}

/** Jump from a use/reference tree item to its href target under defs. */
function jumpUseItemToHref(useItem: TreeItem): boolean {
  const groupId = useItem.meta.hrefGroupId;
  if (!groupId) return false;
  const target = `defs:${groupId}`;
  if (!findItem(allTreeData.value, target)) {
    MessagePlugin.warning(t("app.jumpTargetMissing"));
    return false;
  }
  selectPath(target);
  return true;
}

/**
 * Ctrl/Cmd+G: jump from the active use/reference selection to its href target.
 * Returns true when the selection is a use row (shortcut consumed), even if
 * href is unset or the target is missing.
 */
function jumpSelectedHref(): boolean {
  const path = actived.value[0];
  if (!path) return false;
  const item = findItem(allTreeData.value, path);
  if (!item || item.meta.action !== "use-more") return false;
  jumpUseItemToHref(item);
  return true;
}

function onUseMoreClick(
  useItem: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (handleClipboardMenuValue(useItem.value, value)) return;
  if (value === "jump") {
    jumpUseItemToHref(useItem);
    return;
  }
  if (value === "delete") {
    emit("deleteUse", { path: useItem.value });
  }
}

function onGeomMoreClick(
  geom: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(geom.value, value)) return;
  if (emitVendorInsert(geom.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: geom.value });
    return;
  }
  // Transform animation under figure / bool / logic hosts (§10.3).
  if (value === "animateTransform") {
    emit("insertChildAtPath", {
      parentPath: geom.value,
      kind: "animateTransform",
    });
  }
}

function onContainerMoreClick(
  container: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(container.value, value)) return;
  if (emitVendorInsert(container.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: container.value });
    return;
  }
  if (!isAddChildKind(value) || value === "group") return;
  emit("insertChildAtPath", {
    parentPath: container.value,
    kind: value,
  });
}

function onRevolveMoreClick(
  revolve: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(revolve.value, value)) return;
  if (emitVendorInsert(revolve.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: revolve.value });
    return;
  }
  if (value !== "section") return;
  const hasSection = listChildOpensAtPath(
    props.content ?? "",
    revolve.value
  ).some((o) => o.local === "section");
  if (hasSection) {
    MessagePlugin.warning(t("app.sectionAlreadyExists"));
    return;
  }
  emit("insertChildAtPath", { parentPath: revolve.value, kind: "section" });
}

function onSweepMoreClick(
  sweep: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(sweep.value, value)) return;
  if (emitVendorInsert(sweep.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: sweep.value });
    return;
  }
  if (value !== "section" && value !== "path") return;
  const kids = listChildOpensAtPath(props.content ?? "", sweep.value);
  if (value === "section") {
    if (kids.some((o) => o.local === "section")) {
      MessagePlugin.warning(t("app.sectionAlreadyExists"));
      return;
    }
    emit("insertChildAtPath", { parentPath: sweep.value, kind: "section" });
    return;
  }
  if (kids.some((o) => o.local === "path")) {
    MessagePlugin.warning(t("app.pathAlreadyExists"));
    return;
  }
  emit("insertChildAtPath", { parentPath: sweep.value, kind: "path" });
}

function onLoftMoreClick(
  loft: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(loft.value, value)) return;
  if (emitVendorInsert(loft.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: loft.value });
    return;
  }
  if (value !== "section" && value !== "path") return;
  const kids = listChildOpensAtPath(props.content ?? "", loft.value);
  if (value === "section") {
    emit("insertChildAtPath", { parentPath: loft.value, kind: "section" });
    return;
  }
  if (kids.some((o) => o.local === "path")) {
    MessagePlugin.warning(t("app.pathAlreadyExists"));
    return;
  }
  emit("insertChildAtPath", { parentPath: loft.value, kind: "path" });
}

function pathMoreOptionsFor(item: TreeItem): DropdownOption[] {
  const kind =
    item.meta.node?.type === "primitive" ? item.meta.node.kind : "path";
  const content = props.content ?? "";
  const attrs: Record<string, string> = {};
  try {
    const map = readAttrsAtPath(content, item.value) ?? {};
    if (map.form) attrs.form = String(map.form);
    else if (kind === "path") {
      const kids = listChildOpensAtPath(content, item.value);
      if (kids.some((k) => k.local === "line" || k.local === "arc")) {
        attrs.form = "segments";
      }
    } else if (kind === "pipe") {
      const kids = listChildOpensAtPath(content, item.value);
      if (kids.some((k) => k.local === "path")) attrs.form = "child";
    }
  } catch {
    /* ignore */
  }
  const kids = insertableChildren(kind, attrs);
  const opts: DropdownOption[] = [];
  for (const k of kids) {
    if (k.startsWith("svg:")) continue;
    opts.push({
      content: elementLabel(k),
      value: k,
      prefixIcon: menuPrefixIcon(kindIcon(k)),
    });
  }
  const animItems = animTransformMenuOn(kind);
  if (animItems.length) {
    opts.push(
      categoryOption("app.addAnim", "__add-anim", AnimateIcon, animItems)
    );
  }
  opts.push(deleteNodeOption());
  return withClipboardActions(item.value, opts);
}

function onPathMoreClick(
  pathItem: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(pathItem.value, value)) return;
  if (emitVendorInsert(pathItem.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: pathItem.value });
    return;
  }
  if (typeof value === "string" && (value === "line" || value === "arc" || value === "path")) {
    emit("insertChildAtPath", { parentPath: pathItem.value, kind: value });
  }
}

function onSectionMoreClick(
  section: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(section.value, value)) return;
  if (emitVendorInsert(section.value, value)) return;
  if (value === "delete") {
    emit("deleteElement", { path: section.value });
    return;
  }
  if (value === "edit-profile") {
    emit("editSection", { path: section.value });
  }
}

function onMaterialMoreClick(
  material: TreeItem,
  item: { value?: string | number | object }
): void {
  if (handleClipboardMenuValue(material.value, item?.value)) return;
  if (item?.value === "delete") {
    emit("deleteElement", { path: material.value });
  }
}

function textureMoreOptionsFor(path: string): DropdownOption[] {
  return withClipboardActions(path, [deleteNodeOption()]);
}

function onTextureMoreClick(
  texture: TreeItem,
  item: { value?: string | number | object }
): void {
  if (handleClipboardMenuValue(texture.value, item?.value)) return;
  if (item?.value === "delete") {
    emit("deleteElement", { path: texture.value });
  }
}

export type SmartToolbarSpec =
  | { mode: "none" }
  | { mode: "add"; title: string; run: () => void }
  | {
      mode: "menu";
      options: DropdownOption[];
      onClick: (item: { value?: string | number | object }) => void;
    };

const WRAP_KIND_SET = new Set<string>([
  "group",
  ...BOOL_MENU.map((p) => p.kind),
  ...LOGIC_MENU.map((p) => p.kind),
  ...LOOP_MENU.map((p) => p.kind),
]);

function isWrapSelectionKind(v: unknown): v is WrapSelectionKind {
  return typeof v === "string" && WRAP_KIND_SET.has(v);
}

/**
 * Multi-select smart toolbar: wrap (组 / bool / 逻辑 / 循环) + clipboard + delete.
 * Only sibling selections (tree multi-select) reach here.
 */
function multiSelectMoreOptions(paths: string[]): DropdownOption[] {
  const content = props.content ?? "";
  const opts: DropdownOption[] = [];
  if (canWrapSelectionAt(content, paths, "group")) {
    opts.push({
      content: t("app.addGroup"),
      value: "group",
      prefixIcon: menuPrefixIcon(GroupIcon),
    });
  }
  const boolItems = BOOL_MENU.filter((p) =>
    canWrapSelectionAt(content, paths, p.kind as WrapSelectionKind)
  );
  if (boolItems.length) {
    opts.push(
      categoryOption("app.addBool", "__wrap-bool", BoolCategoryIcon, boolItems)
    );
  }
  const logicItems = LOGIC_MENU.filter((p) =>
    canWrapSelectionAt(content, paths, p.kind as WrapSelectionKind)
  );
  if (logicItems.length) {
    opts.push(
      categoryOption(
        "app.addLogic",
        "__wrap-logic",
        LogicCategoryIcon,
        logicItems
      )
    );
  }
  const loopItems = LOOP_MENU.filter((p) =>
    canWrapSelectionAt(content, paths, p.kind as WrapSelectionKind)
  );
  if (loopItems.length) {
    opts.push(
      categoryOption("app.addLoop", "__wrap-loop", LoopIcon, loopItems)
    );
  }

  const primary = paths[0] ?? "";
  const pasteAnchor = commonClipboardParent(paths) ?? primary;
  const clip: DropdownOption[] = [];
  if (paths.every((p) => !!slotFromPath(p) && canDuplicateAt(p, content))) {
    const dupLabel = t("app.duplicate");
    clip.push({
      content: menuContentWithShortcut(dupLabel, duplicateShortcut),
      label: dupLabel,
      shortcut: duplicateShortcut,
      value: "duplicate",
      prefixIcon: menuPrefixIcon(FileAddIcon),
      divider: true,
    });
  }
  if (paths.every((p) => !!slotFromPath(p))) {
    const copyLabel = t("app.copy");
    const cutLabel = t("app.cut");
    clip.push(
      {
        content: menuContentWithShortcut(copyLabel, copyShortcut),
        label: copyLabel,
        shortcut: copyShortcut,
        value: "copy",
        prefixIcon: menuPrefixIcon(FileCopyIcon),
      },
      {
        content: menuContentWithShortcut(cutLabel, cutShortcut),
        label: cutLabel,
        shortcut: cutShortcut,
        value: "cut",
        prefixIcon: menuPrefixIcon(CutIcon),
      }
    );
  }
  const pasteLabel = t("app.paste");
  clip.push({
    content: menuContentWithShortcut(pasteLabel, pasteShortcut),
    label: pasteLabel,
    shortcut: pasteShortcut,
    value: "paste",
    disabled: pasteDisabledAt(pasteAnchor),
    prefixIcon: menuPrefixIcon(FilePasteIcon),
  });

  if (opts.length) markLastDivider(opts);
  opts.push(...clip);
  markLastDivider(opts);
  opts.push(deleteNodeOption());
  return opts;
}

function onMultiSelectMoreClick(
  paths: string[],
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (
    value === "__wrap-bool" ||
    value === "__wrap-logic" ||
    value === "__wrap-loop" ||
    isMenuCategoryValue(value)
  ) {
    return;
  }
  if (isWrapSelectionKind(value)) {
    emit("wrapSelection", { paths: [...paths], kind: value });
    return;
  }
  if (value === "duplicate") {
    emit("duplicateNodes", [...paths]);
    return;
  }
  if (value === "copy") {
    emit("copyNodes", [...paths]);
    return;
  }
  if (value === "cut") {
    emit("cutNodes", [...paths]);
    return;
  }
  if (value === "paste") {
    const anchor = commonClipboardParent(paths) ?? paths[0];
    if (!anchor || pasteDisabledAt(anchor)) return;
    emit("pasteNode", anchor);
    return;
  }
  if (value === "delete") {
    emit("deleteNodes", [...paths]);
  }
}

/** Multi-select toolbar when `paths.length > 1`; otherwise single-path toolbar. */
function smartToolbarForPaths(paths: string[]): SmartToolbarSpec {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length > 1) {
    return {
      mode: "menu",
      options: multiSelectMoreOptions(unique),
      onClick: (opt) => onMultiSelectMoreClick(unique, opt),
    };
  }
  return smartToolbarForPath(unique[0] ?? null);
}

/** Same add / more actions as the tree row for `path` (selection-driven toolbar). */
function smartToolbarForPath(path: string | null | undefined): SmartToolbarSpec {
  if (!path) return { mode: "none" };
  const item = findItem(allTreeData.value, path);
  if (!item?.meta.action) return { mode: "none" };
  const action = item.meta.action;
  switch (action) {
    case "add-group":
      return {
        mode: "menu",
        options: sectionRootMoreOptions(
          "defs",
          "app.addGroup",
          "add",
          GroupIcon
        ),
        onClick: (opt) =>
          onSectionRootMoreClick("defs", opt, () => emit("addGroup")),
      };
    case "add-model":
      return {
        mode: "menu",
        options: sectionRootMoreOptions(
          "models",
          "app.addModel",
          "add",
          ModelIcon
        ),
        onClick: (opt) =>
          onSectionRootMoreClick("models", opt, () => emit("addModel")),
      };
    case "add-texture":
      return {
        mode: "menu",
        options: sectionRootMoreOptions(
          "textures",
          "app.addTexture",
          "add",
          TextureIcon
        ),
        onClick: (opt) =>
          onSectionRootMoreClick("textures", opt, () => emit("addTexture")),
      };
    case "add-material":
      return {
        mode: "menu",
        options: sectionRootMoreOptions(
          "materials",
          "app.addMaterial",
          "add",
          MaterialIcon
        ),
        onClick: (opt) =>
          onSectionRootMoreClick("materials", opt, () => emit("addMaterial")),
      };
    case "add-animate":
      return {
        mode: "menu",
        options: sectionRootMoreOptions(
          "animations",
          "app.addRootAnimate",
          "add",
          AnimateIcon
        ),
        onClick: (opt) =>
          onSectionRootMoreClick("animations", opt, () =>
            emit("addRootAnimate")
          ),
      };
    case "add-style":
      return {
        mode: "add",
        title: t("app.addStyleCategory"),
        run: () => emit("addStyleCategory"),
      };
    case "add-standard":
      return {
        mode: "add",
        title: t("app.standardsAdd"),
        run: () => {
          void openAddStandards();
        },
      };
    case "model-more":
      return {
        mode: "menu",
        options: modelMoreOptionsFor(item.value),
        onClick: (opt) => onModelMoreClick(item, opt),
      };
    case "use-more":
      return {
        mode: "menu",
        options: useMoreOptions(item),
        onClick: (opt) => onUseMoreClick(item, opt),
      };
    case "add-child":
      return {
        mode: "menu",
        options: groupMoreOptionsFor(item.value),
        onClick: (opt) => onGroupMoreClick(item, opt),
      };
    case "revolve-more":
      return {
        mode: "menu",
        options: revolveMoreOptionsFor(item.value),
        onClick: (opt) => onRevolveMoreClick(item, opt),
      };
    case "sweep-more":
      return {
        mode: "menu",
        options: sweepMoreOptionsFor(item.value),
        onClick: (opt) => onSweepMoreClick(item, opt),
      };
    case "loft-more":
      return {
        mode: "menu",
        options: loftMoreOptionsFor(item.value),
        onClick: (opt) => onLoftMoreClick(item, opt),
      };
    case "section-more":
      return {
        mode: "menu",
        options: sectionMoreOptionsFor(item.value),
        onClick: (opt) => onSectionMoreClick(item, opt),
      };
    case "path-more":
      return {
        mode: "menu",
        options: pathMoreOptionsFor(item),
        onClick: (opt) => onPathMoreClick(item, opt),
      };
    case "container-more":
      return {
        mode: "menu",
        options: containerMoreOptionsFor(item),
        onClick: (opt) => onContainerMoreClick(item, opt),
      };
    case "geom-more":
      return {
        mode: "menu",
        options: geomMoreOptionsFor(item),
        onClick: (opt) => onGeomMoreClick(item, opt),
      };
    case "material-more":
      return {
        mode: "menu",
        options: materialMoreOptionsFor(item.value),
        onClick: (opt) => onMaterialMoreClick(item, opt),
      };
    case "texture-more":
      return {
        mode: "menu",
        options: textureMoreOptionsFor(item.value),
        onClick: (opt) => onTextureMoreClick(item, opt),
      };
    case "style-more":
      return {
        mode: "menu",
        options: styleMoreOptions.value,
        onClick: (opt) => onStyleMoreClick(item, opt),
      };
    case "standard-more":
      return {
        mode: "menu",
        options: standardMoreOptions.value,
        onClick: (opt) => onStandardMoreClick(item, opt),
      };
    default:
      return { mode: "none" };
  }
}

function onStyleMoreClick(
  styleItem: TreeItem,
  item: { value?: string | number | object }
): void {
  if (item?.value !== "delete") return;
  const name = styleItem.meta.styleName?.trim() ?? "";
  if (!name || name === ":root") return;
  emit("deleteStyleCategory", { path: styleItem.value, name });
}

function isAddChildKind(v: unknown): v is AddChildKind {
  if (v === "group" || v === "locator") return true;
  return ADD_CHILD_MENU.some((p) => p.kind === v);
}

function menuInsert(v: unknown): { kind: AddChildKind; snippet?: string } | null {
  if (typeof v !== "string") return null;
  const item = ADD_CHILD_MENU.find((p) => (p.menuValue ?? p.kind) === v);
  if (item) return { kind: item.kind, snippet: item.snippet };
  if (isAddChildKind(v)) return { kind: v };
  return null;
}

function groupIdOf(item: TreeItem): string | undefined {
  if (item.meta.node?.type === "group") {
    return item.meta.node.id ?? item.meta.node.node_id;
  }
  return undefined;
}

const MENU_CATEGORY_VALUES = new Set([
  "__add-curve",
  "__add-solid",
  "__add-modeling",
  "__add-annotation",
  "__add-asset",
  "__add-bool",
  "__add-logic",
  "__add-loop",
  "__add-anim",
  "__add-vendor",
  "__wrap-bool",
  "__wrap-logic",
  "__wrap-loop",
  /** Parent of「添加引用到」submenu — expand only, no action. */
  "__use-in-model",
  "__use-in-model-empty",
]);

function isMenuCategoryValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  if (MENU_CATEGORY_VALUES.has(value)) return true;
  return (
    value.startsWith("__add-vendor-std:") || value.startsWith("__add-vendor:")
  );
}

function onGroupMoreClick(
  parent: TreeItem,
  item: { value?: string | number | object }
): void {
  const value = item?.value;
  if (isMenuCategoryValue(value)) return;
  if (handleClipboardMenuValue(parent.value, value)) return;

  if (emitVendorInsert(parent.value, value)) return;

  const groupId = groupIdOf(parent);
  if (!groupId) return;

  if (value === "delete") {
    emit("deleteNode", { path: parent.value, groupId });
    return;
  }
  if (typeof value === "string" && value.startsWith("use-in-model:")) {
    const modelId = value.slice("use-in-model:".length).trim();
    if (!modelId) return;
    emit("addUse", { modelId, path: parent.value, href: groupId });
    return;
  }
  const insert = menuInsert(value);
  if (!insert) return;
  emit("addChild", {
    parentPath: parent.value,
    parentGroupId: groupId,
    kind: insert.kind,
    snippet: insert.snippet,
  });
}

function syntheticPrimitive(kind: string, parentPath: string): GeometryInstruction {
  return {
    type: "primitive",
    node_id: `${parentPath}/${kind}:new`,
    kind,
    params: {},
    styles: {},
    transform: { m: [...IDENTITY_M] },
  };
}

function syntheticInstance(
  groupId: string,
  path: string,
  transformM?: number[]
): GeometryInstruction {
  return {
    type: "instance",
    node_id: `${path}/use`,
    group_id: groupId,
    styles: {},
    transform: {
      m: transformM?.length ? [...transformM] : [...IDENTITY_M],
    },
  };
}

function onExpand(values: Array<string | number | bigint>): void {
  expanded.value = values.map(String);
}

function onActiveSafe(
  values: Array<string | number | bigint>,
  ctx?: {
    node?: { value?: string | number | bigint };
    e?: MouseEvent;
    trigger?: "node-click" | "setItem";
  }
): void {
  const clicked = String(ctx?.node?.value ?? values[0] ?? "");
  const e = ctx?.e;
  // Programmatic / non-mouse: single-select (or keep on empty toggle).
  if (!e || ctx?.trigger === "setItem") {
    onActive(values.map(String));
    return;
  }
  if (!clicked) {
    onActive([]);
    return;
  }
  if (e.shiftKey) {
    applyShiftRange(clicked);
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    applyCtrlToggle(clicked);
    return;
  }
  applySingleSelect(clicked);
}

/**
 * After undo/redo: rebuild tree and restore the previous path when it still
 * exists. Returns false when the path vanished (caller should clear selection).
 * Unlike syncAfterEdit(), never jumps to defs/last-child.
 */
function resyncAfterHistory(path?: string | null): boolean {
  rebuildTree();
  if (path && findItem(allTreeData.value, path)) {
    ensureTreeTab(path);
    ensureExpanded(ancestorPaths(path));
    activatePath(path);
    return true;
  }
  actived.value = [];
  shiftAnchorPath.value = null;
  return false;
}

defineExpose({
  syncAfterEdit,
  selectPath,
  scrollPathIntoView,
  resyncAfterHistory,
  smartToolbarForPath,
  smartToolbarForPaths,
  jumpSelectedHref,
});
</script>

<template>
  <aside class="node-tree-panel">
    <div class="panel-head">
      <div class="file-name" :title="fileName || undefined">
        <span class="file-name-text">{{ fileName }}</span>
        <t-tag
          v-if="dirty"
          class="dirty-tag"
          size="small"
          theme="warning"
          variant="light"
        >
          {{ t("app.unsaved") }}
        </t-tag>
      </div>
      <t-dropdown
        :options="panelMoreOptions"
        :max-column-width="200"
        :min-column-width="120"
        trigger="click"
        placement="bottom-right"
        @click="onPanelMoreClick"
      >
        <TipIconButton
          class="panel-more"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="t('app.moreActions')"
        >
            <template #icon><MoreIcon /></template>
          </TipIconButton>
      </t-dropdown>
    </div>
    <div
      ref="treeTabsEl"
      class="tree-tabs"
      :class="{ 'tree-tabs--compact': treeTabsCompact }"
    >
      <t-radio-group
        v-model="treeTab"
        class="tree-tabs-seg"
        variant="default-filled"
        size="small"
      >
        <t-radio-button
          v-for="tab in treeTabList"
          :key="tab.value"
          :value="tab.value"
        >
          <t-tooltip
            :content="tab.tip"
            theme="light"
            placement="bottom"
            show-arrow
            destroy-on-close
          >
            <span class="tree-tab-label">
              <component :is="tab.icon" class="tree-tab-icon" />
              <span class="tree-tab-text">{{ tab.label }}</span>
            </span>
          </t-tooltip>
        </t-radio-button>
      </t-radio-group>
    </div>
    <div ref="treeBodyEl" class="tree-body">
    <PanelSkeleton v-if="loading && !allTreeData.length" :rows="8" />
    <div
      v-else-if="!displayTreeData.length"
      class="empty"
    >
      {{ t("app.treeTabEmpty") }}
    </div>
    <t-tree
      v-else
      :data="displayTreeData"
      hover
      activable
      active-multiple
      line
      :transition="false"
      :label="true"
      :actived="actived"
      :expanded="expanded"
      :keys="{ value: 'value', label: 'label', children: 'children' }"
      @active="onActiveSafe"
      @expand="onExpand"
      @dblclick="onTreeDblClick"
      @mouseover="onTreeLabelMouseOver"
    >
      <template #label="{ node }">
        <TreeNodeTooltip
          :item="
            (node.data as TreeItem | undefined)
              ? {
                  path: (node.data as TreeItem).value,
                  label: (node.data as TreeItem).label,
                  meta: (node.data as TreeItem).meta,
                }
              : null
          "
          :content="content"
          :disabled="
            renamingPath === (node.data as TreeItem | undefined)?.value
          "
        >
          <span
            class="tree-label"
            :data-tree-path="(node.data as TreeItem | undefined)?.value"
            :class="{
              'is-renaming':
                renamingPath === (node.data as TreeItem | undefined)?.value,
              'is-error': pathHasError(
                (node.data as TreeItem | undefined)?.value
              ),
            }"
          >
            <component
              :is="(node.data as TreeItem | undefined)?.meta?.icon || WidgetIcon"
              class="tree-type-icon"
              :size="MENU_ICON_SIZE"
            />
            <input
              v-if="renamingPath === (node.data as TreeItem | undefined)?.value"
              ref="renameInputRef"
              v-model="renameDraft"
              class="tree-rename-input"
              :aria-label="t('app.nodeId')"
              @click.stop
              @mousedown.stop
              @dblclick.stop
              @keydown="onRenameIdKeydown"
              @blur="commitRenameId"
            />
            <template v-else>
              <span
                v-if="node.label"
                class="tree-label-text"
                :class="{
                  'is-use-target': (node.data as TreeItem | undefined)?.meta
                    ?.useTargetLabel,
                }"
                >{{ node.label }}</span
              >
              <span
                v-if="labelHint(node.data as TreeItem | undefined)"
                class="tree-label-hint"
                >{{ labelHint(node.data as TreeItem | undefined) }}</span
              >
              <span
                v-if="
                  (node.data as TreeItem | undefined)?.meta?.kind ===
                    'standard' &&
                  (node.data as TreeItem | undefined)?.meta?.standardValid ===
                    false
                "
                class="tree-standard-invalid"
                >{{ t("app.standardsInvalid") }}</span
              >
            </template>
          </span>
        </TreeNodeTooltip>
      </template>
      <template #operations="{ node }">
        <span
          v-if="drillMark(node.data as TreeItem | undefined)"
          class="tree-drill-index"
        >{{ drillMark(node.data as TreeItem | undefined) }}</span>
        <t-dropdown
          v-if="(node.data as TreeItem | undefined)?.meta?.action === 'add-group'"
          :options="sectionRootMoreOptions('defs', 'app.addGroup', 'add', GroupIcon)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionRootMoreClick('defs', item, onAddGroup)"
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
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-model'
          "
          :options="sectionRootMoreOptions('models', 'app.addModel', 'add', ModelIcon)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionRootMoreClick('models', item, onAddModel)"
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
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-texture'
          "
          :options="sectionRootMoreOptions('textures', 'app.addTexture', 'add', TextureIcon)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionRootMoreClick('textures', item, onAddTexture)"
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
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-material'
          "
          :options="sectionRootMoreOptions('materials', 'app.addMaterial', 'add', MaterialIcon)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionRootMoreClick('materials', item, onAddMaterial)"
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
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-animate'
          "
          :options="sectionRootMoreOptions('animations', 'app.addRootAnimate', 'add', AnimateIcon)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionRootMoreClick('animations', item, onAddRootAnimate)"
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
        <TipIconButton
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-style'
          "
          class="tree-action"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="t('app.addStyleCategory')"
          @click="onAddStyleCategory"
          @mousedown.stop
        >
          <template #icon><AddIcon /></template>
        </TipIconButton>
        <TipIconButton
          v-else-if="
            (node.data as TreeItem | undefined)?.meta?.action === 'add-standard'
          "
          class="tree-action"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="t('app.standardsAddTooltip')"
          @click="openAddStandards"
          @mousedown.stop
        >
          <template #icon><AddIcon /></template>
        </TipIconButton>
        <t-dropdown
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'model-more'"
          :options="modelMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onModelMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'use-more'"
          :options="useMoreOptions(node.data as TreeItem)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onUseMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'add-child'"
          :options="groupMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          :max-height="560"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onGroupMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'revolve-more'"
          :options="revolveMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onRevolveMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'sweep-more'"
          :options="sweepMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSweepMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'loft-more'"
          :options="loftMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onLoftMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'section-more'"
          :options="sectionMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          :max-height="560"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onSectionMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'path-more'"
          :options="pathMoreOptionsFor(node.data as TreeItem)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onPathMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'container-more'"
          :options="containerMoreOptionsFor(node.data as TreeItem)"
          :max-column-width="200"
          :min-column-width="120"
          :max-height="560"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onContainerMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'geom-more'"
          :options="geomMoreOptionsFor(node.data as TreeItem)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onGeomMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'material-more'"
          :options="materialMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onMaterialMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'texture-more'"
          :options="textureMoreOptionsFor((node.data as TreeItem).value)"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onTextureMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'style-more'"
          :options="styleMoreOptions"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onStyleMoreClick(node.data as TreeItem, item)"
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
          v-else-if="(node.data as TreeItem | undefined)?.meta?.action === 'standard-more'"
          :options="standardMoreOptions"
          :max-column-width="200"
          :min-column-width="120"
          trigger="click"
          placement="bottom-right"
          @click="(item) => onStandardMoreClick(node.data as TreeItem, item)"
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
        <span v-else class="tree-action-spacer" aria-hidden="true" />
      </template>
    </t-tree>
    </div>

    <t-dialog
      v-model:visible="addStandardDialogVisible"
      :header="t('app.standardsAddTitle')"
      :confirm-btn="{
        content: t('app.standardsAddConfirm'),
        disabled:
          !selectedStandardNamespaces.length || standardsStore.catalogLoading,
      }"
      :cancel-btn="t('app.cancel')"
      width="480px"
      @confirm="confirmAddStandards"
    >
      <div v-if="standardsStore.catalogLoading" class="add-status">
        {{ t("browse.fetchingSamples") }}
      </div>
      <div
        v-else-if="
          standardsStore.catalogError && standardsStore.catalogError !== 'empty'
        "
        class="add-status add-status--error"
      >
        {{
          t("app.standardsAddLoadFailed", {
            detail: standardsStore.catalogError,
          })
        }}
      </div>
      <div
        v-else-if="!addableCatalogForDocument.length"
        class="add-status"
      >
        {{ t("app.standardsAddNone") }}
      </div>
      <t-tree
        v-else
        v-model:value="selectedStandardNamespaces"
        class="add-catalog-tree"
        :data="addableCatalogTree"
        checkable
        hover
        line
        expand-all
        value-mode="onlyLeaf"
        :transition="false"
        :keys="{ value: 'value', label: 'label', children: 'children' }"
      >
        <template #label="{ node }">
          <span class="add-catalog-label">
            <span class="add-catalog-name">{{ node.label }}</span>
            <span
              v-if="node.data?.namespace"
              class="add-catalog-ns"
            >{{ node.data.namespace }}</span>
          </span>
        </template>
      </t-tree>
    </t-dialog>
  </aside>
</template>

<style scoped>
.node-tree-panel {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 10px 8px 0;
  background: var(--td-bg-color-container);
  border-right: 1px solid var(--td-component-border);
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 600;
  padding: 4px 0 8px 8px;
}

.tree-tabs {
  flex-shrink: 0;
  margin: 0 0 8px;
  padding: 0 4px;
  min-width: 0;
  overflow: hidden;
}

.tree-tabs-seg {
  width: 100%;
  min-width: 0;
  display: flex;
  overflow: hidden;
}

.tree-tabs-seg :deep(.t-radio-button) {
  flex: 1 1 0;
  min-width: 0;
  padding: 0 4px;
  font-size: 12px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* TDesign wraps slot in block __label with body line-height — overflows the 20px button. */
.tree-tabs-seg :deep(.t-radio-button__label) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  line-height: 1;
  height: 100%;
}

.tree-tab-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  max-width: 100%;
  line-height: 1;
}

.tree-tab-icon {
  display: block;
  flex-shrink: 0;
  width: 14px;
  height: 14px;
}

.tree-tab-text {
  flex: 0 0 auto;
  white-space: nowrap;
  line-height: 1;
}

.tree-tabs--compact .tree-tab-label {
  gap: 0;
}

.tree-tabs--compact .tree-tab-text {
  display: none;
}

.tree-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding-bottom: 16px;
}

.file-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  font-size: 14px;
  font-weight: 600;
}

.file-name-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dirty-tag {
  flex-shrink: 0;
}

.panel-more {
  flex-shrink: 0;
}

.empty {
  color: var(--td-text-color-secondary);
  font-size: 13px;
  padding: 8px;
}

:deep(.tree-type-icon) {
  color: var(--td-text-color-secondary);
  flex-shrink: 0;
  width: 16px;
  height: 16px;
}

:deep(.tree-label.is-error .tree-type-icon),
:deep(.tree-label.is-error .tree-label-text),
:deep(.tree-label.is-error .tree-label-hint) {
  color: var(--td-error-color);
}

/*
 * TDesign nests slot content in `span { position: relative }` (shrink-wrap).
 * Force that wrapper + our label to fill `.t-tree__label` for layout/input.
 * Scope to the editor tree only — checkable catalog trees put `.t-checkbox__input`
 * as a direct `.t-tree__label > span`, and width:100% blows the box up.
 */
:deep(.tree-body .t-tree__label > span:not(.t-checkbox__input)) {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 100%;
}

:deep(.tree-node-tip-trigger) {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  width: 100%;
  min-width: 0;
  min-height: 100%;
}

:deep(.tree-label) {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 100%;
  box-sizing: border-box;
}

:deep(.tree-rename-input) {
  flex: 1 1 auto;
  min-width: 48px;
  max-width: 100%;
  height: 22px;
  margin: 0;
  padding: 0 6px;
  border: 1px solid var(--td-brand-color);
  border-radius: var(--td-radius-small);
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  outline: none;
  user-select: text;
}

:deep(.tree-label-text) {
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  min-width: 0;
}

:deep(.tree-label-text.is-use-target) {
  font-size: 12px;
  font-weight: 400;
  color: var(--td-text-color-secondary);
}

:deep(.tree-label-hint) {
  /* No id: secondary text sits left (after icon), content-sized. */
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--td-text-color-secondary);
  opacity: 0.85;
}

/* Has id (primary label): secondary text hugs the right of the row. */
:deep(.tree-label-text:not(.is-use-target) + .tree-label-hint) {
  flex: 1 1 0;
  text-align: right;
}

:deep(.tree-standard-invalid) {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  color: var(--td-error-color);
}

.add-status {
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.add-status--error {
  color: var(--td-error-color);
}

.add-catalog-tree {
  max-height: 360px;
  overflow: auto;
}

.add-catalog-label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.add-catalog-name {
  font-size: 13px;
  color: var(--td-text-color-primary);
}

.add-catalog-ns {
  font-size: 11px;
  color: var(--td-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

:deep(.add-catalog-tree .t-tree__label) {
  display: flex;
  align-items: center;
  min-width: 0;
}

/* Keep catalog checkboxes at TDesign size (do not inherit editor-tree stretch). */
:deep(.add-catalog-tree .t-checkbox__input) {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  min-width: 16px;
  min-height: 16px;
}

/* Keep row actions from inheriting `.t-tree__item--open .t-icon` brand color. */
:deep(.t-tree__operations .tree-action.t-button .t-icon) {
  color: inherit;
}

:deep(.t-tree__operations .t-dropdown),
:deep(.t-tree__operations .t-popup__reference) {
  display: inline-flex;
  align-items: center;
}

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

/* Dblclick must not word-select label / drill index before rename starts. */
:deep(.t-tree__item) {
  user-select: none;
}

.tree-drill-index {
  flex-shrink: 0;
  min-width: 1.1em;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  color: var(--td-brand-color);
  text-align: center;
}

:deep(.t-tree__operations:empty) {
  display: none;
}

.tree-action-spacer {
  display: inline-block;
  width: 0;
  height: 0;
  overflow: hidden;
}
</style>
