<script setup lang="ts">
import { computed, h, onMounted, reactive, ref, watch } from "vue";
import {
  AddIcon,
  CatalogIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  DeleteIcon,
  FolderOpenIcon,
} from "tdesign-icons-vue-next";
import { storeToRefs } from "pinia";
import {
  BUILTIN_MATERIALS,
  ensureDefaultFont,
  type GeometryInstruction,
} from "svg3dx-viewer";
import {
  DialogPlugin,
  MessagePlugin,
  type DropdownOption,
  type SelectOption,
} from "tdesign-vue-next";
import type { TreeSelectPayload } from "@/components/NodeTreePanel.vue";
import AppearancePreview from "@/components/AppearancePreview.vue";
import AttrNameTooltip from "@/components/AttrNameTooltip.vue";
import TipIconButton from "@/components/TipIconButton.vue";
import StyleParamEditor from "@/components/StyleParamEditor.vue";
import BlendAttrSelect from "@/components/BlendAttrSelect.vue";
import CornerAttrSelect from "@/components/CornerAttrSelect.vue";
import VecRgbInput from "@/components/VecRgbInput.vue";
import ExprAttrInput from "@/components/ExprAttrInput.vue";
import HrefRefInput from "@/components/HrefRefInput.vue";
import { PenToolIcon } from "@/components/icons/lucideIcons";
import { useI18n, locale } from "@/i18n";
import { dominantBaselineSelectValue } from "@/i18n/vocab";
import "@/utils/sectionTextOutlines";
import { useStandardsStore } from "@/stores/standards";
import {
  listDocumentVendorStandards,
} from "@/standards/display";
import { OFFICIAL_STANDARD_NAMESPACE } from "@/standards/official";
import {
  listVendorInsertablesForHost,
  parseVendorInsertValue,
  type VendorNsdefSource,
} from "@/nsdef/vendorInsert";
import {
  listHostMetadataEntries,
  type HostMetadataEntry,
} from "@/utils/metadataEdit";
import {
  buildVendorInsertMenuOptions,
  isVendorMenuCategoryValue,
} from "@/utils/vendorMenuOptions";
import {
  pickDropdownSubmenuDirection,
  type DropdownSubmenuDirection,
} from "@/utils/dropdownSubmenuDirection";
import {
  buildSectionProfilePreviewSvg,
  isSectionEditable,
} from "@/utils/shapeSvgEditor";
import {
  APPEARANCE_ATTR_NAMES,
  APPEARANCE_FIELDS,
  appearanceFieldsForKind,
  BOOL_ATTR_VALUES,
  GROUP_BASIC_FIELDS,
  IDENTITY_TRANSFORM_DISPLAY,
  MODEL_MODE_VALUES,
  TRANSFORM_FIELDS,
  TRANSFORM_PART_KEYS,
  TRANSFORM_TRS_KEYS,
  REVOLVE_SECTION_TRANSFORM_DISPLAY,
  convertTransformForm,
  detectTransformForm,
  emptyTransformParts,
  emptyTransformTrs,
  evaluateTransformToMatrix12,
  isIdentityTransformDisplay,
  transformFormSwitchNeedsConfirm,
  looksLikeVecRgbText,
  primitiveAttrFields,
  syncTransformPartsFromDisplay,
  syncTransformTrsFromDisplay,
  transformDisplayFromParts,
  transformDisplayFromTrs,
  transformPartPlaceholder,
  transformToAttr,
  transformToDisplay,
  transformTrsPlaceholder,
  type AttrField,
  type TransformForm,
  type TransformPartKey,
  type TransformParts,
  type TransformTrs,
  type TransformTrsKey,
} from "@/utils/nodeSchema";
import { previewExprResult } from "@/utils/exprEval";
import { fontFamilyChoices } from "@/utils/documentFonts";
import { extractDocumentMaterials } from "@/utils/documentMaterials";
import {
  DEFAULT_FILL_HEX8,
  DEFAULT_MATERIAL_COLOR_HEX8,
  fillToHex8,
  hex8ToFill,
} from "@/utils/fillColor";
import {
  nodeKindAtPath,
  readAttrsAtPath,
  readElementTextAtPath,
} from "@/utils/nodeXmlEdit";
import { parentTreePath } from "@/interact/sectionProxy";
import {
  animateParamAttrNames,
} from "@/utils/animParamAttrs";
import {
  collectParamSourceGroups,
  effectiveBareParamNames,
} from "@/utils/paramScope";
import {
  extractDefsGroups,
  isValidStyleCategoryName,
  listStyleCategories,
} from "@/utils/styleClasses";
import {
  blankIfEqualsDefault,
  normalizeAttrCommit,
} from "@/utils/attrDefault";
import {
  activeFormAttrNames,
  inactiveFormAttrNames,
  inferPrimitiveForm,
  isAttrActiveForForm,
  primitiveFormSpec,
} from "@/utils/primitiveForms";
import { enumDisplayLabel } from "@/nsdef/parse";
import { isExprCapableAttrType } from "@/nsdef/types";
import {
  formatHandleAttrError,
  type HandleAttrError,
} from "@/utils/sourceDiagnostics";

const props = defineProps<{
  selected: TreeSelectPayload | null;
  /** Sibling multi-select paths (includes primary). Empty / omitted → single. */
  selectedPaths?: string[];
  /** Raw SVG — source of truth for editable attributes. */
  content?: string;
  /** Attribute errors for the selected node (param name turns red + X). */
  attrErrors?: HandleAttrError[];
  /** Document base URL for external texture / glTF hrefs. */
  documentBaseUrl?: string;
  /** Package sidecar blob URLs (`path → blob:`). */
  documentAssetUrls?: Record<string, string>;
  /** Clip names from the hydrated glTF asset (empty = bind pose only). */
  gltfClipNames?: string[];
  /**
   * Resolve expression-capable metadata attrs (document-root param scope).
   * Bump `paramEpoch` when params change so resolved values refresh.
   */
  resolveAttr?: (
    raw: string
  ) => { ok: true; value: unknown } | { ok: false; warning: string } | null;
  /** Increments when document params / session change. */
  paramEpoch?: number;
}>();

const emit = defineEmits<{
  styleParamsChange: [propsMap: Record<string, string>];
  styleCategoryRename: [payload: { from: string; to: string }];
  nodeAttrsChange: [
    payload: {
      path: string;
      updates: Record<string, string>;
      paths?: string[];
    },
  ];
  editSection: [payload: { path: string }];
  pickGltfHref: [payload: { path: string }];
  /** Insert vendor host-metadata under the selected geometry host. */
  addVendorChild: [
    payload: {
      parentPath: string | null;
      mode: "document-metadata" | "host-metadata" | "structural";
      namespace: string;
      localName: string;
    },
  ];
  /** Remove one payload under the host `<metadata>`. */
  deleteMetadataEntry: [
    payload: { hostPath: string; childIndex: number },
  ];
}>();

const standardsStore = useStandardsStore();
const { vendorIntroduced, vendorCatalog, validity, nsdefByNamespace } =
  storeToRefs(standardsStore);

const canEditSectionProfile = computed(() => {
  if (isMultiSelect.value) return false;
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry" || !props.content) return false;
  return isSectionEditable(props.content, sel.path);
});

const textFontEpoch = ref(0);
onMounted(() => {
  void ensureDefaultFont().then((ok) => {
    if (ok) textFontEpoch.value += 1;
  });
});

/** Inline SVG thumbnail for the section profile (above Edit profile). */
const sectionProfilePreviewSvg = computed(() => {
  void textFontEpoch.value;
  if (!canEditSectionProfile.value) return null;
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry" || !props.content) return null;
  return buildSectionProfilePreviewSvg(
    props.content,
    sel.path,
    (raw) => previewExprResult(raw, effectiveParamValues.value)
  );
});

function openSectionProfile(): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return;
  emit("editSection", { path: sel.path });
}

const isGltfHrefField = computed(() => {
  if (isMultiSelect.value) return false;
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return false;
  return sel.node.type === "primitive" && sel.node.kind === "gltf";
});

function browseGltfHref(): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return;
  emit("pickGltfHref", { path: sel.path });
}

const {
  t,
  tagLabel,
  attrLabel,
  attrValueLabel,
  elementLabel,
  materialLabel,
  modeLabel,
} = useI18n();

const gltfClipOptions = computed(() => {
  const names = [...(props.gltfClipNames ?? [])];
  const current = String(draft.clip ?? "").trim();
  if (current && !names.includes(current)) names.unshift(current);
  return [
    { label: t("app.gltfClipNone"), value: "" },
    ...names.map((name) => ({ label: name, value: name })),
  ];
});

type FieldRow = AttrField & {
  key: string;
  value: string;
  readonly?: boolean;
  /** Hover tip on the value (e.g. raw XML type / kind). */
  valueTitle?: string;
  /** Multi-select: values differ across nodes — show “多个” until edited. */
  multi?: boolean;
};

type Section = {
  id: string;
  title: string;
  fields: FieldRow[];
};

/** Local draft values keyed by attr name (per selection). */
const draft = reactive<Record<string, string>>({});
let draftPath = "";
/** Attr names still mixed across a multi-selection (skip on commit until edited). */
const mixedAttrs = reactive(new Set<string>());

const multiPaths = computed(() => {
  const paths = (props.selectedPaths ?? []).filter(Boolean);
  if (paths.length > 1) return paths;
  const one = props.selected && "path" in props.selected ? props.selected.path : "";
  return one ? [one] : [];
});
const isMultiSelect = computed(() => multiPaths.value.length > 1);

/** Open inspector sections (collapse panel values). */
const openSections = ref<Array<string | number>>([]);
/** Style inspector sections — keep basic + params expanded together. */
const styleOpenSections = ref<Array<string | number>>(["basic", "params"]);
/** Material inspector section. */
const materialOpenSections = ref<Array<string | number>>(["basic", "shading"]);
const textureOpenSections = ref<Array<string | number>>(["basic", "pattern"]);
/** Model inspector sections. */
const modelOpenSections = ref<Array<string | number>>(["basic", "transform"]);

/** Color swatch / picker fallback: fill default vs material color default. */
const colorSwatchDefaultHex = computed(() =>
  props.selected?.kind === "material"
    ? DEFAULT_MATERIAL_COLOR_HEX8
    : DEFAULT_FILL_HEX8
);

/** Draft key for the shared color control (`fill` on geometry, `color` on material). */
function colorDraftAttr(): "fill" | "color" {
  return props.selected?.kind === "material" ? "color" : "fill";
}

function nodeTypeLabel(node: GeometryInstruction): string {
  switch (node.type) {
    case "primitive":
      return elementLabel(node.kind);
    case "group":
      return tagLabel("group");
    case "bool_op":
      return elementLabel(`bool-${node.op}`);
    case "instance":
      return tagLabel("use");
    default:
      return "node";
  }
}

/** Raw type token for hover tip (XML / kind id, not localized). */
function nodeTypeRaw(node: GeometryInstruction): string {
  switch (node.type) {
    case "primitive":
      return node.kind;
    case "group":
      return "g";
    case "bool_op":
      return `bool-${node.op}`;
    case "instance":
      return "use";
    default:
      return "node";
  }
}

function withTypeTip(row: FieldRow, raw: string): FieldRow {
  row.valueTitle = raw;
  return row;
}

function attrErrorFor(name: string): HandleAttrError | undefined {
  const list = props.attrErrors;
  if (!list?.length) return undefined;
  const key = name.trim().toLowerCase();
  return list.find((e) => e.attribute.trim().toLowerCase() === key);
}

function attrErrorTitle(name: string): string | undefined {
  const err = attrErrorFor(name);
  return err ? formatHandleAttrError(err) : undefined;
}

function fieldDisplayName(name: string, field?: AttrField): string {
  if (name === "__textBody") return elementLabel("text");
  if (field?.labelKey) return attrLabel(field.labelKey);
  return attrLabel(name);
}

/** Tooltip field for a row. Text body is element content. */
function tipFieldFor(field: FieldRow): AttrField {
  if (field.name !== "__textBody") return field;
  return {
    ...field,
    description: field.description || "Single-line text content.",
    descriptionZh: field.descriptionZh || "单行文字内容。",
  };
}

/** nsdef element kind for property-name tip descriptions. */
const tipKind = computed((): string | undefined => {
  const sel = props.selected;
  if (!sel) return undefined;
  if (sel.kind === "material") return "material";
  if (sel.kind === "texture") return "texture";
  if (sel.kind === "model") return "model";
  if (sel.kind !== "geometry") return undefined;
  const node = sel.node;
  if (node.type === "primitive") return node.kind;
  if (node.type === "group") return undefined;
  if (node.type === "bool_op") return `bool-${node.op}`;
  if (node.type === "instance") return "use";
  return undefined;
});

function attrLookup(
  xmlAttrs: Record<string, string> | null,
  name: string
): string {
  if (!xmlAttrs) return "";
  if (name in xmlAttrs) return xmlAttrs[name] ?? "";
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(xmlAttrs)) {
    if (k.toLowerCase() === lower) return v;
  }
  if (name.includes(":")) {
    const local = name.split(":")[1]!;
    for (const [k, v] of Object.entries(xmlAttrs)) {
      if (k === name || k.endsWith(`:${local}`) || k === local) return v;
    }
  }
  return "";
}

/**
 * Transform shown for a section: XML value, or revolve's effective XY→XOZ
 * default when unset (so the inspector matches the section plane / eval).
 */
function sectionTransformDisplay(
  content: string,
  path: string,
  xmlAttrs: Record<string, string> | null
): string {
  const raw = attrLookup(xmlAttrs, "s3dx:transform");
  if (raw.trim()) return raw;
  const parent = parentTreePath(path);
  if (parent && nodeKindAtPath(content, parent)?.kind === "revolve") {
    return transformToAttr(REVOLVE_SECTION_TRANSFORM_DISPLAY);
  }
  return "";
}

/** HEX8 string shown in the fill text input / swatch (not the XML form). */
const fillHexUi = ref("");

/** Expanded editors for s3dx:transform (axes or TRS). */
const transformExpanded = ref(false);
const transformForm = ref<TransformForm>("matrix");
const transformParts = reactive<TransformParts>(emptyTransformParts());
const transformTrs = reactive<TransformTrs>(emptyTransformTrs());

function seedDraft(fields: FieldRow[], path: string): void {
  const pathChanged = draftPath !== path;
  draftPath = path;
  for (const k of Object.keys(draft)) delete draft[k];
  mixedAttrs.clear();
  fillHexUi.value = "";
  // Keep transform split open across content refreshes on the same node
  // (commit → XML update → watch). Only collapse when selection path changes.
  if (pathChanged) {
    transformExpanded.value = false;
  }
  Object.assign(transformParts, emptyTransformParts());
  Object.assign(transformTrs, emptyTransformTrs());
  for (const f of fields) {
    // Display-only rows can share a name with a real XML attribute (e.g. type).
    if (f.readonly) continue;
    if (f.multi) mixedAttrs.add(f.name);
    if (f.name === "material") {
      draft[f.name] = f.value;
    } else if (f.name === "s3dx:transform") {
      if (f.multi) {
        draft[f.name] = "";
      } else {
        draft[f.name] = transformToDisplay(f.value);
        transformForm.value = detectTransformForm(f.value || draft[f.name]);
        Object.assign(transformParts, syncTransformPartsFromDisplay(draft[f.name]));
        Object.assign(transformTrs, syncTransformTrsFromDisplay(draft[f.name]));
      }
    } else if (
      (f.name === "fill" || f.name === "color") &&
      !f.enumValues?.length
    ) {
      draft[f.name] = f.multi ? "" : f.value;
      fillHexUi.value = f.multi ? "" : fillToHex8(f.value);
    } else if (f.multi) {
      draft[f.name] = "";
    } else {
      // Display: value === placeholder/default → unset (incl. required).
      draft[f.name] = blankIfEqualsDefault(
        f.value,
        f.placeholder,
        f.name,
        f.required
      );
    }
  }
}

const styleIsRoot = computed(
  () => props.selected?.kind === "style" && props.selected.scope === "root"
);

const styleClassName = computed(() => {
  if (props.selected?.kind !== "style") return "";
  if (props.selected.scope === "root") return ":root";
  return props.selected.name.split(/\s+/).filter(Boolean)[0] ?? "";
});

const styleBasicFields = computed((): FieldRow[] => {
  if (props.selected?.kind !== "style" || !styleClassName.value) return [];
  // Touch locale so labels refresh on language switch.
  void attrLabel("class");
  void tagLabel("category");
  if (styleIsRoot.value) {
    return [
      {
        key: "style:type",
        name: "type",
        value: tagLabel("root"),
        readonly: true,
        valueTitle: ":root",
      },
      {
        key: "style:selector",
        name: "selector",
        value: ":root",
        readonly: true,
      },
    ];
  }
  return [
    {
      key: "style:type",
      name: "type",
      value: tagLabel("category"),
      readonly: true,
      valueTitle: "class",
    },
    {
      key: "style:class",
      name: "class",
      value: styleClassName.value,
    },
  ];
});

/** Categories from `<style>` (excl. `:root`) for the class / 分类 picker. */
const styleCategoryNames = computed(() =>
  listStyleCategories(props.content ?? "")
);

function classFieldWithCategories(value: string): AttrField {
  const cur = value.trim();
  const cats = styleCategoryNames.value;
  const enumValues =
    cur && !cats.includes(cur) ? [...cats, cur] : [...cats];
  return { name: "class", enumValues };
}

type MaterialInspectorSection = {
  id: string;
  title: string;
  fields: FieldRow[];
};

const materialSections = computed((): MaterialInspectorSection[] => {
  if (props.selected?.kind !== "material") return [];
  // Touch locale via attrLabel/tagLabel so labels refresh on language switch.
  void attrLabel("type");
  void t("app.basicInfo");
  const sel = props.selected;
  const xml = props.content ? readAttrsAtPath(props.content, sel.path) : null;
  const mapPh = "url(#id)";
  return [
    {
      id: "basic",
      title: t("app.basicInfo"),
      fields: [
        {
          key: "material:type",
          name: "type",
          value: tagLabel("material"),
          readonly: true,
          valueTitle: "material",
        },
        {
          key: "material:id",
          name: "id",
          value: xml?.id ?? sel.materialId,
        },
      ],
    },
    {
      id: "shading",
      title: t("app.materialShading"),
      fields: [
        {
          key: "material:color",
          name: "color",
          value: xml?.color ?? sel.color ?? "",
          placeholder: DEFAULT_MATERIAL_COLOR_HEX8,
        },
        {
          key: "material:metalness",
          name: "metalness",
          value: xml?.metalness ?? String(sel.metalness ?? ""),
          placeholder: "0",
        },
        {
          key: "material:roughness",
          name: "roughness",
          value: xml?.roughness ?? String(sel.roughness ?? ""),
          placeholder: "0.5",
        },
        {
          key: "material:emissive",
          name: "emissive",
          value: xml?.emissive ?? "",
          placeholder: "0 0 0",
        },
        {
          key: "material:emissiveIntensity",
          name: "emissiveIntensity",
          value: xml?.emissiveIntensity ?? "",
          placeholder: "1",
        },
      ],
    },
    {
      id: "physical",
      title: t("app.materialPhysical"),
      fields: [
        {
          key: "material:ior",
          name: "ior",
          value: xml?.ior ?? "",
          placeholder: "1.5",
        },
        {
          key: "material:transmission",
          name: "transmission",
          value: xml?.transmission ?? "",
          placeholder: "0",
        },
        {
          key: "material:thickness",
          name: "thickness",
          value: xml?.thickness ?? "",
          placeholder: "0",
        },
        {
          key: "material:clearcoat",
          name: "clearcoat",
          value: xml?.clearcoat ?? "",
          placeholder: "0",
        },
        {
          key: "material:clearcoatRoughness",
          name: "clearcoatRoughness",
          value: xml?.clearcoatRoughness ?? "",
          placeholder: "0",
        },
        {
          key: "material:occlusion",
          name: "occlusion",
          value: xml?.occlusion ?? "",
          placeholder: "1",
        },
        {
          key: "material:normalScale",
          name: "normalScale",
          value: xml?.normalScale ?? "",
          placeholder: "1",
        },
      ],
    },
    {
      id: "maps",
      title: t("app.materialMaps"),
      fields: [
        {
          key: "material:colorMap",
          name: "colorMap",
          value: xml?.colorMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:roughnessMap",
          name: "roughnessMap",
          value: xml?.roughnessMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:metalnessMap",
          name: "metalnessMap",
          value: xml?.metalnessMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:emissiveMap",
          name: "emissiveMap",
          value: xml?.emissiveMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:normalMap",
          name: "normalMap",
          value: xml?.normalMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:occlusionMap",
          name: "occlusionMap",
          value: xml?.occlusionMap ?? "",
          placeholder: mapPh,
        },
        {
          key: "material:ormMap",
          name: "ormMap",
          value: xml?.ormMap ?? "",
          placeholder: mapPh,
        },
      ],
    },
  ];
});

const materialAllFields = computed((): FieldRow[] =>
  materialSections.value.flatMap((s) => s.fields)
);

const TEXTURE_FN_VALUES = [
  "noise",
  "checker",
  "stripes",
  "gradient",
  "dots",
  "normal-from-height",
  "constant",
  "image",
];

type TextureInspectorSection = {
  id: string;
  title: string;
  fields: FieldRow[];
};

const textureSections = computed((): TextureInspectorSection[] => {
  if (props.selected?.kind !== "texture") return [];
  void attrLabel("type");
  void t("app.basicInfo");
  const sel = props.selected;
  const xml = props.content ? readAttrsAtPath(props.content, sel.path) : null;
  const fn = (
    draft.fn ??
    xml?.fn ??
    sel.fn ??
    "noise"
  )
    .trim()
    .toLowerCase() || "noise";

  const sections: TextureInspectorSection[] = [
    {
      id: "basic",
      title: t("app.basicInfo"),
      fields: [
        {
          key: "texture:type",
          name: "type",
          value: tagLabel("texture"),
          readonly: true,
          valueTitle: "texture",
        },
        {
          key: "texture:id",
          name: "id",
          value: xml?.id ?? sel.textureId,
        },
        {
          key: "texture:fn",
          name: "fn",
          value: xml?.fn ?? sel.fn ?? "noise",
          enumValues: TEXTURE_FN_VALUES,
        },
      ],
    },
  ];

  if (fn === "image") {
    sections.push({
      id: "source",
      title: t("app.textureSource"),
      fields: [
        {
          key: "texture:href",
          name: "href",
          value: xml?.href ?? "",
          placeholder: "assets/map.png",
        },
      ],
    });
  } else {
    const pattern: FieldRow[] = [
      {
        key: "texture:resolution",
        name: "resolution",
        value: xml?.resolution ?? "",
        placeholder: "256",
      },
    ];
    if (fn === "constant") {
      pattern.push({
        key: "texture:color",
        name: "color",
        value: xml?.color ?? "",
        placeholder: "1 1 1 1",
      });
    } else {
      pattern.push({
        key: "texture:scale",
        name: "scale",
        value: xml?.scale ?? "",
        placeholder: fn === "stripes" || fn === "dots" ? "8" : "4",
      });
    }
    if (fn === "noise" || fn === "normal-from-height") {
      pattern.push(
        {
          key: "texture:octaves",
          name: "octaves",
          value: xml?.octaves ?? "",
          placeholder: "1",
        },
        {
          key: "texture:persistence",
          name: "persistence",
          value: xml?.persistence ?? "",
          placeholder: "0.5",
        },
        {
          key: "texture:lacunarity",
          name: "lacunarity",
          value: xml?.lacunarity ?? "",
          placeholder: "2",
        },
        {
          key: "texture:seed",
          name: "seed",
          value: xml?.seed ?? "",
          placeholder: "0",
        },
        {
          key: "texture:contrast",
          name: "contrast",
          value: xml?.contrast ?? "",
          placeholder: "1",
        }
      );
    }
    if (fn === "normal-from-height") {
      pattern.push(
        {
          key: "texture:source",
          name: "source",
          value: xml?.source ?? "",
          placeholder: "url(#id)",
        },
        {
          key: "texture:strength",
          name: "strength",
          value: xml?.strength ?? "",
          placeholder: "1",
        }
      );
    }
    if (fn === "stripes" || fn === "gradient") {
      pattern.push({
        key: "texture:axis",
        name: "axis",
        value: xml?.axis ?? "",
        placeholder: "u",
        enumValues: ["u", "v"],
      });
    }
    if (fn === "stripes") {
      pattern.push({
        key: "texture:duty",
        name: "duty",
        value: xml?.duty ?? "",
        placeholder: "0.5",
      });
    }
    if (fn === "gradient") {
      pattern.push({
        key: "texture:ease",
        name: "ease",
        value: xml?.ease ?? "",
        placeholder: "linear",
        enumValues: ["linear", "smooth"],
      });
    }
    if (fn === "dots") {
      pattern.push({
        key: "texture:radius",
        name: "radius",
        value: xml?.radius ?? "",
        placeholder: "0.35",
      });
    }
    if (
      fn === "checker" ||
      fn === "stripes" ||
      fn === "gradient" ||
      fn === "dots" ||
      fn === "noise"
    ) {
      pattern.push(
        {
          key: "texture:colorA",
          name: "colorA",
          value: xml?.colorA ?? "",
          placeholder: "0 0 0 1",
        },
        {
          key: "texture:colorB",
          name: "colorB",
          value: xml?.colorB ?? "",
          placeholder: "1 1 1 1",
        }
      );
    }
    sections.push({
      id: "pattern",
      title: t("app.texturePattern"),
      fields: pattern,
    });
  }

  sections.push({
    id: "sampling",
    title: t("app.textureSampling"),
    fields: [
      {
        key: "texture:wrap",
        name: "wrap",
        value: xml?.wrap ?? "",
        placeholder: "repeat",
        enumValues: ["repeat", "clamp", "mirror"],
      },
      {
        key: "texture:offset",
        name: "offset",
        value: xml?.offset ?? "",
        placeholder: "0 0",
      },
      {
        key: "texture:repeat",
        name: "repeat",
        value: xml?.repeat ?? "",
        placeholder: "1 1",
      },
      {
        key: "texture:rotation",
        name: "rotation",
        value: xml?.rotation ?? "",
        placeholder: "0",
      },
      {
        key: "texture:colorSpace",
        name: "colorSpace",
        value: xml?.colorSpace ?? "",
        enumValues: ["srgb", "linear"],
      },
    ],
  });

  return sections;
});

const textureAllFields = computed((): FieldRow[] =>
  textureSections.value.flatMap((s) => s.fields)
);

const modelBasicFields = computed((): FieldRow[] => {
  if (props.selected?.kind !== "model") return [];
  void attrLabel("type");
  void modeLabel("solid");
  const sel = props.selected;
  const xml = props.content ? readAttrsAtPath(props.content, sel.path) : null;
  return [
    {
      key: "model:type",
      name: "type",
      value: tagLabel("model"),
      readonly: true,
      valueTitle: "model",
    },
    {
      key: "model:id",
      name: "id",
      value: xml?.id ?? sel.modelId,
    },
    {
      key: "model:mode",
      name: "mode",
      value: attrLookup(xml, "mode") || "solid",
      placeholder: "solid",
      enumValues: MODEL_MODE_VALUES,
    },
    {
      key: "model:active",
      name: "active",
      value: attrLookup(xml, "active"),
      enumValues: BOOL_ATTR_VALUES,
    },
  ];
});

const modelTransformFields = computed((): FieldRow[] => {
  if (props.selected?.kind !== "model") return [];
  const xml = props.content
    ? readAttrsAtPath(props.content, props.selected.path)
    : null;
  return TRANSFORM_FIELDS.map((f) => ({
    ...f,
    key: `model:${f.name}`,
    value: attrLookup(xml, f.name),
  }));
});

const modelAllFields = computed((): FieldRow[] => [
  ...modelBasicFields.value,
  ...modelTransformFields.value,
]);

const geometryView = computed(() => {
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return null;

  const node = sel.node;
  const path = sel.path;
  const xmlAttrs = props.content ? readAttrsAtPath(props.content, path) : null;

  const sections: Section[] = [];
  const allFields: FieldRow[] = [];

  const pushField = (
    sectionId: string,
    field: AttrField,
    value: string,
    readonly = false
  ): FieldRow => {
    const row: FieldRow = {
      ...field,
      key: `${sectionId}:${field.name}`,
      value,
      readonly,
    };
    allFields.push(row);
    return row;
  };

  if (node.type === "group") {
    const basic: FieldRow[] = [
      withTypeTip(
        pushField("basic", { name: "type" }, nodeTypeLabel(node), true),
        nodeTypeRaw(node)
      ),
      ...GROUP_BASIC_FIELDS.map((f) => {
        let value = attrLookup(xmlAttrs, f.name);
        if (!value && f.name === "id") value = node.id ?? "";
        if (!value && f.name === "class" && sel.className) value = sel.className;
        if (f.name === "class") {
          return pushField("basic", classFieldWithCategories(value), value);
        }
        return pushField("basic", f, value);
      }),
    ];
    sections.push({
      id: "basic",
      title: t("app.basicInfo"),
      fields: basic,
    });

    sections.push({
      id: "appearance",
      title: t("app.appearance"),
      fields: APPEARANCE_FIELDS.map((f) =>
        pushField("appearance", f, attrLookup(xmlAttrs, f.name))
      ),
    });

    const xformVal = attrLookup(xmlAttrs, "s3dx:transform");
    sections.push({
      id: "transform",
      title: t("app.transform"),
      fields: TRANSFORM_FIELDS.map((f) =>
        pushField("transform", f, f.name === "s3dx:transform" ? xformVal : "")
      ),
    });
  } else if (node.type === "primitive") {
    /** Control-flow assembly nodes: params + transform; no appearance cascade. */
    const isControlFlow =
      node.kind === "if" ||
      node.kind === "if-not" ||
      node.kind === "loop-points" ||
      node.kind === "loop-range";
    const isAnimation =
      node.kind === "animate" || node.kind === "animateTransform";
    const idVal = attrLookup(xmlAttrs, "id");
    const classVal = attrLookup(xmlAttrs, "class") || sel.className || "";
    sections.push({
      id: "basic",
      title: t("app.basicInfo"),
      fields: [
        withTypeTip(
          pushField("basic", { name: "type" }, nodeTypeLabel(node), true),
          nodeTypeRaw(node)
        ),
        pushField("basic", { name: "id" }, idVal),
        ...(isAnimation
          ? []
          : [pushField("basic", classFieldWithCategories(classVal), classVal)]),
      ],
    });

    const schema = primitiveAttrFields(node.kind).map((f) => {
      // Param animation: attributeName picks a custom property on the host scope.
      if (node.kind === "animate" && f.name === "attributeName") {
        const opts = animateParamAttrNames(
          props.content ?? "",
          sel.path
        );
        const cur = attrLookup(xmlAttrs, "attributeName");
        const enumValues =
          cur && !opts.includes(cur) ? [...opts, cur] : opts;
        return { ...f, enumValues };
      }
      if (node.kind === "text" && f.name === "font-family") {
        return {
          ...f,
          enumValues: fontFamilyChoices(
            props.content ?? "",
            attrLookup(xmlAttrs, "font-family") ?? ""
          ),
        };
      }
      return f;
    });
    const inferredForm = primitiveFormSpec(node.kind)
      ? inferPrimitiveForm(node.kind, xmlAttrs ?? {})
      : "";
    const paramFields = schema.map((f) => {
      let value = attrLookup(xmlAttrs, f.name);
      if (f.name === "form" && !value && inferredForm) value = inferredForm;
      return pushField("params", f, value);
    });
    if (node.kind === "text" || node.kind === "label" || node.kind === "dimension") {
      const body = readElementTextAtPath(props.content ?? "", sel.path) ?? "";
      paramFields.unshift(
        pushField(
          "params",
          {
            name: "__textBody",
            placeholder: "",
            description: "Single-line text content.",
            descriptionZh: "单行文字内容。",
          },
          body
        )
      );
    }
    if (xmlAttrs) {
      const known = new Set([
        ...schema.map((f) => f.name.toLowerCase()),
        "id",
        "class",
        "style",
        "s3dx:transform",
        "transform",
        "__textbody",
        ...APPEARANCE_ATTR_NAMES,
      ]);
      for (const [name, value] of Object.entries(xmlAttrs)) {
        if (known.has(name.toLowerCase())) continue;
        if (name.startsWith("xmlns")) continue;
        paramFields.push(pushField("params", { name }, value));
      }
    }
    sections.push({
      id: "params",
      title: t("app.basicParams"),
      fields: paramFields,
    });

    if (!isControlFlow && !isAnimation) {
      sections.push({
        id: "appearance",
        title: t("app.appearance"),
        fields: appearanceFieldsForKind(node.kind).map((f) =>
          pushField("appearance", f, attrLookup(xmlAttrs, f.name))
        ),
      });
    }

    // Animation elements have no s3dx:transform; control-flow / geometry do.
    if (!isAnimation) {
      const xformVal =
        node.kind === "section"
          ? sectionTransformDisplay(props.content ?? "", path, xmlAttrs)
          : attrLookup(xmlAttrs, "s3dx:transform");
      sections.push({
        id: "transform",
        title: t("app.transform"),
        fields: TRANSFORM_FIELDS.map((f) =>
          pushField("transform", f, f.name === "s3dx:transform" ? xformVal : "")
        ),
      });
    }
  } else if (node.type === "instance") {
    const idVal = attrLookup(xmlAttrs, "id") || sel.className || "";
    // Prefer XML href only — do not fall back to node.group_id, or clearing
    // the attr would be immediately restored on the next seedDraft.
    const hrefVal = attrLookup(xmlAttrs, "href");
    sections.push({
      id: "basic",
      title: t("app.basicInfo"),
      fields: [
        withTypeTip(
          pushField("basic", { name: "type" }, nodeTypeLabel(node), true),
          nodeTypeRaw(node)
        ),
        pushField("basic", { name: "id" }, idVal),
        pushField("basic", { name: "href" }, hrefVal),
      ],
    });
    const xformVal = attrLookup(xmlAttrs, "s3dx:transform");
    sections.push({
      id: "transform",
      title: t("app.transform"),
      fields: TRANSFORM_FIELDS.map((f) =>
        pushField("transform", f, f.name === "s3dx:transform" ? xformVal : "")
      ),
    });
  } else {
    const otherClassVal = attrLookup(xmlAttrs, "class");
    sections.push({
      id: "basic",
      title: t("app.basicInfo"),
      fields: [
        withTypeTip(
          pushField("basic", { name: "type" }, nodeTypeLabel(node), true),
          nodeTypeRaw(node)
        ),
        pushField("basic", { name: "id" }, attrLookup(xmlAttrs, "id")),
        pushField(
          "basic",
          classFieldWithCategories(otherClassVal),
          otherClassVal
        ),
      ],
    });

    sections.push({
      id: "appearance",
      title: t("app.appearance"),
      fields: APPEARANCE_FIELDS.map((f) =>
        pushField("appearance", f, attrLookup(xmlAttrs, f.name))
      ),
    });

    if (xmlAttrs) {
      const skip = new Set([
        "xmlns",
        "type",
        "id",
        "class",
        "style",
        "s3dx:transform",
        "transform",
        ...APPEARANCE_ATTR_NAMES,
      ]);
      const extras = Object.entries(xmlAttrs)
        .filter(
          ([n]) => !n.startsWith("xmlns") && !skip.has(n.toLowerCase())
        )
        .map(([name, value]) => pushField("params", { name }, value));
      if (extras.length) {
        sections.push({
          id: "params",
          title: t("app.basicParams"),
          fields: extras,
        });
      }
    }

    const xformVal = attrLookup(xmlAttrs, "s3dx:transform");
    sections.push({
      id: "transform",
      title: t("app.transform"),
      fields: TRANSFORM_FIELDS.map((f) =>
        pushField("transform", f, f.name === "s3dx:transform" ? xformVal : "")
      ),
    });
  }

  if (!isMultiSelect.value) {
    return { path, title: nodeTypeLabel(node), sections, allFields };
  }

  // Multi-select: keep attributes common to every path; mixed values → multi.
  const paths = multiPaths.value;
  const content = props.content ?? "";
  const nameSets = paths.map((p) => {
    const attrs = readAttrsAtPath(content, p) ?? {};
    const kind = nodeKindAtPath(content, p)?.kind ?? "";
    const names = new Set<string>(Object.keys(attrs));
    // Schema-side attrs still count even when omitted (equal default / unset).
    if (kind && kind !== "group" && kind !== "model") {
      for (const f of primitiveAttrFields(kind)) names.add(f.name);
    }
    for (const f of appearanceFieldsForKind(kind)) names.add(f.name);
    for (const f of TRANSFORM_FIELDS) names.add(f.name);
    names.add("class");
    names.add("href");
    return names;
  });
  let common = nameSets[0] ?? new Set<string>();
  for (let i = 1; i < nameSets.length; i++) {
    const next = nameSets[i]!;
    common = new Set([...common].filter((n) => next.has(n)));
  }
  // Always keep the readonly type row for context.
  common.add("type");
  // Id must stay unique per node — never batch-edit in multi-select.
  common.delete("id");

  const filterFields = (fields: FieldRow[]): FieldRow[] =>
    fields
      .filter(
        (f) => f.name !== "id" && (common.has(f.name) || f.name === "type")
      )
      .map((f) => {
        if (f.name === "type" || f.readonly) {
          const types = paths.map((p) => {
            const k = nodeKindAtPath(content, p);
            return k?.kind ?? "";
          });
          const same = types.every((x) => x === types[0]);
          if (f.name === "type") {
            return {
              ...f,
              value: same ? f.value : t("app.multiValue"),
              multi: !same,
            };
          }
          return f;
        }
        const values = paths.map((p) => {
          const attrs = readAttrsAtPath(content, p);
          let v = attrLookup(attrs, f.name);
          if (f.name === "form" && !v) {
            const kind = nodeKindAtPath(content, p)?.kind ?? "";
            if (kind && primitiveFormSpec(kind)) {
              v = inferPrimitiveForm(kind, attrs ?? {});
            }
          }
          if (f.name === "s3dx:transform") {
            v = transformToDisplay(v);
          }
          return v;
        });
        const same = values.every((x) => x === values[0]);
        return {
          ...f,
          value: same ? (values[0] ?? "") : "",
          multi: !same,
          placeholder: !same ? t("app.multiValue") : f.placeholder,
        };
      });

  const multiSections = sections
    .map((s) => ({ ...s, fields: filterFields(s.fields) }))
    .filter((s) => s.fields.length > 0);
  const multiFields = multiSections.flatMap((s) => s.fields);
  return {
    path: paths.slice().sort().join("\n"),
    title: t("app.multiNodeTitle"),
    sections: multiSections,
    allFields: multiFields,
  };
});

/** Hosts that may carry in-place SVG `<metadata>` (not animation leaves). */
function canHostMetadata(node: GeometryInstruction): boolean {
  if (node.type === "group") return true;
  if (node.type === "bool_op") return true;
  if (node.type === "primitive") {
    return node.kind !== "animate" && node.kind !== "animateTransform";
  }
  return false;
}

function hostParentToken(node: GeometryInstruction): string {
  if (node.type === "group") return "svg:g";
  if (node.type === "bool_op") {
    if (node.op === "union") return "bool-union";
    if (node.op === "subtract") return "bool-subtract";
    return "bool-intersect";
  }
  if (node.type === "primitive") {
    const kind = node.kind;
    if (kind.startsWith("svg-")) return `svg:${kind.slice(4)}`;
    return kind || "svg:g";
  }
  return "svg:g";
}

const vendorNsdefSources = computed<VendorNsdefSource[]>(() => {
  const known = [...vendorIntroduced.value, ...vendorCatalog.value];
  const vendors = listDocumentVendorStandards(
    props.content ?? "",
    known,
    validity.value
  );
  const out: VendorNsdefSource[] = [];
  for (const row of vendors) {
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
  () => props.content,
  (content) => {
    const known = [...vendorIntroduced.value, ...vendorCatalog.value];
    const vendors = listDocumentVendorStandards(
      content ?? "",
      known,
      validity.value
    ).filter(
      (r) =>
        r.namespace !== OFFICIAL_STANDARD_NAMESPACE && !!r.spec?.trim()
    );
    void standardsStore.loadNsdefsFor(vendors);
  },
  { immediate: true }
);

const showMetadataSection = computed(() => {
  if (isMultiSelect.value) return false;
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return false;
  return canHostMetadata(sel.node);
});

const metadataEntries = computed((): HostMetadataEntry[] => {
  if (!showMetadataSection.value || !props.content) return [];
  const path = props.selected && "path" in props.selected
    ? props.selected.path
    : "";
  if (!path) return [];
  return listHostMetadataEntries(props.content, path);
});

const metadataAddOptions = computed<DropdownOption[]>(() => {
  if (!showMetadataSection.value || !props.selected || props.selected.kind !== "geometry") {
    return [];
  }
  const items = listVendorInsertablesForHost(
    vendorNsdefSources.value,
    hostParentToken(props.selected.node)
  ).filter((i) => i.mode === "host-metadata");
  // + already means「添加元数据」— open at vendor name → element type.
  return buildVendorInsertMenuOptions(items, {
    locale: locale.value,
    icon: CatalogIcon,
  });
});

/** Nested vendor → element column: flip left when the inspector is at the right edge. */
const metadataAddDirection = ref<DropdownSubmenuDirection>("right");
const metadataAddBtn = ref<{ $el?: HTMLElement } | null>(null);

function updateMetadataAddDirection(): void {
  const el = metadataAddBtn.value?.$el ?? null;
  metadataAddDirection.value = pickDropdownSubmenuDirection(el, 180);
}

function metadataEntryLabel(entry: HostMetadataEntry): string {
  const src = vendorNsdefSources.value.find(
    (s) => s.prefix === entry.prefix || s.nsdef.prefix === entry.prefix
  );
  const el = src?.nsdef.elements[entry.localName];
  if (el) {
    if (locale.value === "zh" && el.titleZh?.trim()) return el.titleZh.trim();
    if (el.title?.trim()) return el.title.trim();
  }
  return entry.qName;
}

function metadataEntrySummary(entry: HostMetadataEntry): string {
  const parts = Object.entries(entry.attrs)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${v}`);
  if (entry.text) parts.push(entry.text.slice(0, 40));
  return parts.join(" · ");
}

function formatResolvedValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join(" ");
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

type MetadataAttrRow = {
  name: string;
  label: string;
  /** nsdef description / description-zh for tooltip. */
  help: string;
  /** Tip field metadata for AttrNameTooltip input rules. */
  tipField: AttrField;
  raw: string;
  /** Locale display for enum tokens (`enum-display` / `enum-display-zh`). */
  display: string | null;
  resolved: string | null;
  warning: string | null;
};

function metadataAttrRows(entry: HostMetadataEntry): MetadataAttrRow[] {
  void props.paramEpoch;
  const src = vendorNsdefSources.value.find(
    (s) => s.prefix === entry.prefix || s.nsdef.prefix === entry.prefix
  );
  const el = src?.nsdef.elements[entry.localName];
  const attrDefs = el?.attrs ?? [];
  const byName = new Map(attrDefs.map((a) => [a.name, a]));
  const rows: MetadataAttrRow[] = [];
  for (const [name, raw] of Object.entries(entry.attrs)) {
    const def = byName.get(name);
    const label =
      (locale.value === "zh" && def?.titleZh?.trim()) ||
      def?.title?.trim() ||
      name;
    const help =
      (locale.value === "zh" && def?.descriptionZh?.trim()) ||
      def?.description?.trim() ||
      "";
    const tipField: AttrField = {
      name,
      attrType: def?.type,
      required: def?.use === "required",
      placeholder: def?.defaultValue,
      description: def?.description,
      descriptionZh: def?.descriptionZh,
      enumValues: def?.enumValues,
      enumDisplays: def?.enumDisplays,
      enumDisplaysZh: def?.enumDisplaysZh,
      boolean: def?.type === "boolean",
      pointAttr: def?.type === "point",
    };
    let display: string | null = null;
    if (def?.type === "enum" && raw.trim()) {
      const shown = enumDisplayLabel(def, raw.trim(), locale.value);
      if (shown !== raw.trim()) display = shown;
    }
    let resolved: string | null = null;
    let warning: string | null = null;
    if (def && isExprCapableAttrType(def.type) && raw.trim() && props.resolveAttr) {
      const r = props.resolveAttr(raw);
      if (r?.ok) resolved = formatResolvedValue(r.value);
      else if (r && !r.ok) warning = r.warning;
    }
    rows.push({ name, label, help, tipField, raw, display, resolved, warning });
  }
  return rows;
}

function onMetadataAddClick(item: DropdownOption): void {
  if (isVendorMenuCategoryValue(item.value)) return;
  const parsed = parseVendorInsertValue(item.value);
  if (!parsed) return;
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return;
  emit("addVendorChild", {
    parentPath: sel.path,
    mode: parsed.mode,
    namespace: parsed.namespace,
    localName: parsed.localName,
  });
}

function onDeleteMetadataEntry(entry: HostMetadataEntry): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry") return;
  emit("deleteMetadataEntry", {
    hostPath: sel.path,
    childIndex: entry.childIndex,
  });
}

watch(
  () =>
    [
      props.selected?.kind,
      props.selected && "path" in props.selected ? props.selected.path : "",
      (props.selectedPaths ?? []).join("\n"),
      props.content,
    ] as const,
  () => {
    if (props.selected?.kind === "style") {
      openSections.value = [];
      styleOpenSections.value = ["basic", "params"];
      materialOpenSections.value = ["basic", "shading"];
      fillHexUi.value = "";
      transformExpanded.value = false;
      Object.assign(transformParts, emptyTransformParts());
      if (styleIsRoot.value) {
        draftPath = "";
        for (const k of Object.keys(draft)) delete draft[k];
      } else {
        seedDraft(styleBasicFields.value, props.selected.path);
      }
      return;
    }
    if (props.selected?.kind === "material") {
      const path = props.selected.path;
      const samePath = draftPath === path;
      openSections.value = [];
      materialOpenSections.value = ["basic", "shading"];
      transformExpanded.value = false;
      Object.assign(transformParts, emptyTransformParts());
      seedDraft(materialAllFields.value, path);
      if (!samePath) materialOpenSections.value = ["basic", "shading"];
      return;
    }
    if (props.selected?.kind === "texture") {
      const path = props.selected.path;
      const samePath = draftPath === path;
      openSections.value = [];
      materialOpenSections.value = ["basic", "shading"];
      transformExpanded.value = false;
      Object.assign(transformParts, emptyTransformParts());
      seedDraft(textureAllFields.value, path);
      if (!samePath) {
        const fn = (draft.fn ?? "").trim().toLowerCase();
        textureOpenSections.value =
          fn === "image" ? ["basic", "source", "sampling"] : ["basic", "pattern", "sampling"];
      }
      return;
    }
    if (props.selected?.kind === "model") {
      const path = props.selected.path;
      const samePath = draftPath === path;
      openSections.value = [];
      materialOpenSections.value = ["basic", "shading"];
      seedDraft(modelAllFields.value, path);
      if (!samePath) modelOpenSections.value = ["basic", "transform"];
      return;
    }
    const view = geometryView.value;
    if (!view) {
      draftPath = "";
      openSections.value = [];
      fillHexUi.value = "";
      transformExpanded.value = false;
      Object.assign(transformParts, emptyTransformParts());
      for (const k of Object.keys(draft)) delete draft[k];
      return;
    }
    const samePath = draftPath === view.path;
    seedDraft(view.allFields, view.path);
    if (!samePath) {
      const ids = view.sections.map((s) => s.id);
      if (canEditSectionProfile.value) ids.unshift("profile");
      if (showMetadataSection.value) ids.push("metadata");
      openSections.value = ids;
    }
  },
  { immediate: true }
);

function markAttrEdited(name: string): void {
  mixedAttrs.delete(name);
}

function commitField(_name: string): void {
  const view = geometryView.value;
  if (!view || draftPath !== view.path) return;
  if (_name) markAttrEdited(_name);
  const updates: Record<string, string> = {};
  let changed = false;
  for (const f of view.allFields) {
    if (f.readonly) continue;
    // Hidden form-dependent fields are not written; cleared below when form applies.
    if (!isFieldVisible(f) && f.visibleWhen?.name === "form") {
      continue;
    }
    // Mixed multi-select value left untouched — keep each node's own attr.
    if (mixedAttrs.has(f.name)) continue;
    let raw = (draft[f.name] ?? "").trim();
    if (f.name === "__textBody") {
      const prev = (f.value ?? "").trim();
      updates.__textBody = (draft[f.name] ?? "").replace(/\s+/g, " ").trim();
      if (updates.__textBody !== prev) changed = true;
      continue;
    }
    if (f.name === "s3dx:transform") {
      if (isIdentityTransformDisplay(raw)) raw = "";
    } else {
      // Commit: required empty/default → write default; optional → omit.
      // Multi placeholder is display-only — don't treat it as a real default.
      const ph = f.multi ? undefined : f.placeholder;
      raw = normalizeAttrCommit(raw, ph, f.name, f.required);
    }
    // Draft stays display-shaped (blank when equals default).
    const display = blankIfEqualsDefault(
      raw,
      f.multi ? undefined : f.placeholder,
      f.name,
      f.required
    );
    if (draft[f.name] !== display) draft[f.name] = display;
    const next =
      f.name === "s3dx:transform" ? transformToAttr(raw) : raw;
    // Compare against what is actually stored in XML (not re-normalized).
    const prev =
      f.name === "s3dx:transform"
        ? transformToAttr(f.value ?? "")
        : (f.value ?? "").trim();
    updates[f.name] = next;
    if (next !== prev) changed = true;
  }

  const sel = props.selected;
  const kind =
    sel?.kind === "geometry" && sel.node?.type === "primitive"
      ? sel.node.kind
      : "";
  // Form dual-attr cleanup only when every selected node shares this kind.
  const formKindOk =
    !!kind &&
    (!isMultiSelect.value ||
      multiPaths.value.every(
        (p) => nodeKindAtPath(props.content ?? "", p)?.kind === kind
      ));
  if (formKindOk && primitiveFormSpec(kind)) {
    const form =
      (updates.form ?? draft.form ?? "").trim() ||
      inferPrimitiveForm(kind, { ...draft, ...updates });
    if (form && !mixedAttrs.has("form")) {
      const prevForm =
        view.allFields.find((f) => f.name === "form")?.value?.trim() ?? "";
      updates.form = form;
      draft.form = form;
      if (form !== prevForm) changed = true;
      for (const inactive of inactiveFormAttrNames(kind, form)) {
        if (mixedAttrs.has(inactive)) continue;
        const prev =
          view.allFields.find((f) => f.name === inactive)?.value?.trim() ?? "";
        const cur = (updates[inactive] ?? draft[inactive] ?? "").trim();
        if (cur || prev) {
          updates[inactive] = "";
          draft[inactive] = "";
          changed = true;
        }
      }
      // Seed empty form-side attrs when the user switches forms (placeholders).
      // Skip when only materializing an inferred form (prevForm empty): path
      // children may omit `from` / `center` to join or use origin — seeding would
      // break that. UI still shows unset when value === recommended default.
      if (form !== prevForm && prevForm) {
        const skipSeed = new Set<string>(["major"]);
        if (form === "ends") {
          skipSeed.add("from");
          skipSeed.add("center");
        }
        for (const name of activeFormAttrNames(kind, form)) {
          if (skipSeed.has(name) || mixedAttrs.has(name)) continue;
          const cur = (updates[name] ?? draft[name] ?? "").trim();
          if (cur) continue;
          const field = view.allFields.find((f) => f.name === name);
          const def = field?.placeholder?.trim() ?? "";
          if (!def) continue;
          updates[name] = def;
          draft[name] = blankIfEqualsDefault(def, def, name, true);
          changed = true;
        }
      }
    }
  }

  if (!changed) return;
  const paths = isMultiSelect.value ? multiPaths.value : undefined;
  emit("nodeAttrsChange", {
    path: paths?.[0] ?? view.path.split("\n")[0]!,
    updates,
    paths,
  });
}

/** Commit editable material node attributes (id / color / metalness / roughness). */
function commitMaterialAttrs(_name?: string): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "material" || draftPath !== sel.path) return;
  const fields = materialAllFields.value;
  const updates: Record<string, string> = {};
  let changed = false;
  for (const f of fields) {
    if (f.readonly || f.name === "type") continue;
    const next = blankIfEqualsDefault(
      draft[f.name] ?? "",
      f.placeholder,
      f.name
    );
    if (draft[f.name] !== next) draft[f.name] = next;
    const prev = blankIfEqualsDefault(f.value ?? "", f.placeholder, f.name);
    updates[f.name] = next;
    if (next !== prev) changed = true;
  }
  if (!changed) return;
  // id is required — restore previous when cleared
  if (!updates.id) {
    draft.id = sel.materialId;
    return;
  }
  emit("nodeAttrsChange", { path: sel.path, updates });
}

/** Commit editable texture node attributes. */
function commitTextureAttrs(_name?: string): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "texture" || draftPath !== sel.path) return;
  const fields = textureAllFields.value;
  const updates: Record<string, string> = {};
  let changed = false;
  for (const f of fields) {
    if (f.readonly || f.name === "type") continue;
    let next = blankIfEqualsDefault(
      draft[f.name] ?? "",
      f.placeholder,
      f.name
    );
    if (f.name === "href" && next.toLowerCase().startsWith("data:")) {
      next = "";
      draft.href = "";
    }
    if (draft[f.name] !== next) draft[f.name] = next;
    const prev = blankIfEqualsDefault(f.value ?? "", f.placeholder, f.name);
    updates[f.name] = next;
    if (next !== prev) changed = true;
  }
  if (!changed) return;
  if (!updates.id) {
    draft.id = sel.textureId;
    return;
  }
  emit("nodeAttrsChange", { path: sel.path, updates });
}

/** Commit editable model attrs (id / mode / active / transform). */
function commitModelAttrs(_name?: string): void {
  const sel = props.selected;
  if (!sel || sel.kind !== "model" || draftPath !== sel.path) return;
  const fields = modelAllFields.value;
  const updates: Record<string, string> = {};
  let changed = false;
  for (const f of fields) {
    if (f.readonly || f.name === "type") continue;
    let raw = (draft[f.name] ?? "").trim();
    if (f.name === "s3dx:transform") {
      if (isIdentityTransformDisplay(raw)) raw = "";
    } else {
      raw = blankIfEqualsDefault(raw, f.placeholder, f.name);
    }
    if (draft[f.name] !== raw) draft[f.name] = raw;
    const next =
      f.name === "s3dx:transform" ? transformToAttr(raw) : raw;
    const prev =
      f.name === "s3dx:transform"
        ? transformToAttr(f.value ?? "")
        : blankIfEqualsDefault(f.value ?? "", f.placeholder, f.name);
    updates[f.name] = next;
    if (next !== prev) changed = true;
  }
  if (!changed) return;
  if (!updates.id) {
    draft.id = sel.modelId;
    return;
  }
  if (!updates.mode) {
    draft.mode = "solid";
    updates.mode = "solid";
  }
  emit("nodeAttrsChange", { path: sel.path, updates });
}

function onModelEnumChange(name: string, value: unknown): void {
  if (value == null || value === "") {
    draft[name] = "";
  } else if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    draft[name] = String(value);
  } else {
    return;
  }
  commitModelAttrs(name);
}

let fillCommitTimer: ReturnType<typeof setTimeout> | null = null;

function commitColorAttr(): void {
  if (props.selected?.kind === "material") commitMaterialAttrs("color");
  else commitField("fill");
}

function scheduleFillCommit(): void {
  if (fillCommitTimer) clearTimeout(fillCommitTimer);
  fillCommitTimer = setTimeout(() => {
    fillCommitTimer = null;
    commitColorAttr();
  }, 180);
}

/** Panel / complete pick: write RGBA fill/color and normalize HEX8 UI. */
function applyFillHex(hex: string, immediate = false): void {
  const attr = colorDraftAttr();
  const raw = hex.trim();
  if (!raw) {
    draft[attr] = "";
    fillHexUi.value = "";
    if (immediate) commitColorAttr();
    else scheduleFillCommit();
    return;
  }
  const fill = hex8ToFill(raw);
  if (!fill) return;
  draft[attr] = fill;
  fillHexUi.value = fillToHex8(fill);
  if (immediate) commitColorAttr();
  else scheduleFillCommit();
}

function onFillPanelChange(hex: string): void {
  applyFillHex(hex ?? "");
}

/** Text input: commit only on blur/enter so partial typing is not expanded. */
function commitFillFromUi(): void {
  const attr = colorDraftAttr();
  const raw = fillHexUi.value.trim();
  if (!raw) {
    applyFillHex("", true);
    return;
  }
  if (!hex8ToFill(raw)) {
    // Invalid partial/garbage — restore last committed color.
    fillHexUi.value = fillToHex8(draft[attr] ?? "");
    return;
  }
  applyFillHex(raw, true);
}

function onFillClear(): void {
  if (fillCommitTimer) {
    clearTimeout(fillCommitTimer);
    fillCommitTimer = null;
  }
  draft[colorDraftAttr()] = "";
  fillHexUi.value = "";
  commitColorAttr();
}

function syncExpandedFromCompact(): void {
  const raw = draft["s3dx:transform"] ?? "";
  transformForm.value = detectTransformForm(raw);
  Object.assign(transformParts, syncTransformPartsFromDisplay(raw));
  Object.assign(transformTrs, syncTransformTrsFromDisplay(raw));
}

/** Compact row: when expanded, mirror split editors; identity stays empty. */
const transformCompactShown = computed(() => {
  if (transformExpanded.value) {
    if (transformForm.value === "trs") {
      const next = transformDisplayFromTrs(transformTrs);
      if (!next || isIdentityTransformDisplay(next)) return "";
      return next;
    }
    const next = transformDisplayFromParts(transformParts);
    if (!next || isIdentityTransformDisplay(next)) return "";
    return next;
  }
  return draft["s3dx:transform"] ?? "";
});

function toggleTransformExpand(): void {
  if (!transformExpanded.value) {
    syncExpandedFromCompact();
    transformExpanded.value = true;
    return;
  }
  if (transformForm.value === "trs") {
    const next = transformDisplayFromTrs(transformTrs);
    if (next == null) syncExpandedFromCompact();
    else draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  } else {
    const next = transformDisplayFromParts(transformParts);
    if (next == null) syncExpandedFromCompact();
    else draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  }
  transformExpanded.value = false;
}

function evalTransformToken(tok: string): number | null {
  const preview = previewExprResult(tok, effectiveParamValues.value);
  if (preview == null) return null;
  const n = Number(preview);
  return Number.isFinite(n) ? n : null;
}

function applyTransformDraft(attr: string, commit: "field" | "model"): void {
  draft["s3dx:transform"] = attr;
  transformForm.value = detectTransformForm(attr);
  Object.assign(transformParts, syncTransformPartsFromDisplay(attr));
  Object.assign(transformTrs, syncTransformTrsFromDisplay(attr));
  if (commit === "model") commitModelAttrs("s3dx:transform");
  else commitField("s3dx:transform");
}

/**
 * Live gizmo preview: refresh inspector fields without writing XML / undo.
 * Mirrors Three.js editor `objectChange` → sidebar refresh.
 */
function applyTransformPreview(
  path: string,
  transform: string,
  attrs?: Record<string, string>
): void {
  if (!path || draftPath !== path) return;
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k in draft) draft[k] = v;
    }
  }
  if (!("s3dx:transform" in draft)) return;
  const display = transform ? transformToDisplay(transform) : "";
  draft["s3dx:transform"] = display;
  // Keep the user's matrix/TRS mode; only refresh numeric channels.
  Object.assign(transformParts, syncTransformPartsFromDisplay(display));
  Object.assign(transformTrs, syncTransformTrsFromDisplay(display));
}

function onTransformFormRadio(value: unknown): void {
  const next: TransformForm = value === "trs" ? "trs" : "matrix";
  requestSwitchTransformForm(next);
}

function performTransformFormSwitch(
  next: TransformForm,
  raw: string,
  evaluated: number[]
): void {
  const attr = convertTransformForm(raw, next, evaluated);
  const isModel = props.selected?.kind === "model";
  applyTransformDraft(
    attr === "" ? "" : transformToDisplay(attr),
    isModel ? "model" : "field"
  );
  transformForm.value = next;
  transformExpanded.value = true;
}

function requestSwitchTransformForm(next: TransformForm): void {
  if (next === transformForm.value) return;
  const raw = (draft["s3dx:transform"] ?? "").trim();
  const evaluated = evaluateTransformToMatrix12(raw, evalTransformToken);
  if (!evaluated) {
    MessagePlugin.warning(t("app.switchTransformFormFailed"));
    return;
  }
  const run = () => performTransformFormSwitch(next, raw, evaluated);
  // Only warn when conversion would drop expressions or shear / non-TRS linear part.
  if (!transformFormSwitchNeedsConfirm(raw, evaluated)) {
    run();
    return;
  }
  const dialog = DialogPlugin.confirm({
    header: t("app.switchTransformFormTitle"),
    body: t("app.switchTransformFormBody"),
    confirmBtn: t("app.switchTransformFormConfirm"),
    onConfirm: () => {
      dialog.destroy();
      run();
    },
  });
}

function commitTransformCompact(): void {
  if (transformExpanded.value) return;
  const raw = (draft["s3dx:transform"] ?? "").trim();
  if (raw && isIdentityTransformDisplay(raw)) {
    draft["s3dx:transform"] = "";
  }
  transformForm.value = detectTransformForm(draft["s3dx:transform"] ?? "");
  syncExpandedFromCompact();
  commitField("s3dx:transform");
}

function clearTransform(): void {
  if (transformExpanded.value) return;
  draft["s3dx:transform"] = "";
  transformForm.value = "matrix";
  Object.assign(transformParts, emptyTransformParts());
  Object.assign(transformTrs, emptyTransformTrs());
  commitField("s3dx:transform");
}

function commitTransformParts(): void {
  const next = transformDisplayFromParts(transformParts);
  if (next == null) {
    syncExpandedFromCompact();
    return;
  }
  draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  transformForm.value = "matrix";
  Object.assign(
    transformParts,
    syncTransformPartsFromDisplay(draft["s3dx:transform"])
  );
  commitField("s3dx:transform");
}

function clearTransformPart(key: TransformPartKey): void {
  transformParts[key] = "";
  commitTransformParts();
}

function commitTransformTrs(): void {
  const next = transformDisplayFromTrs(transformTrs);
  if (next == null) {
    syncExpandedFromCompact();
    return;
  }
  draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  transformForm.value = "trs";
  Object.assign(transformTrs, syncTransformTrsFromDisplay(draft["s3dx:transform"]));
  commitField("s3dx:transform");
}

function clearTransformTrsChannel(key: TransformTrsKey): void {
  transformTrs[key] = "";
  commitTransformTrs();
}

function commitModelTransformCompact(): void {
  if (transformExpanded.value) return;
  const raw = (draft["s3dx:transform"] ?? "").trim();
  if (raw && isIdentityTransformDisplay(raw)) {
    draft["s3dx:transform"] = "";
  }
  transformForm.value = detectTransformForm(draft["s3dx:transform"] ?? "");
  syncExpandedFromCompact();
  commitModelAttrs("s3dx:transform");
}

function clearModelTransform(): void {
  if (transformExpanded.value) return;
  draft["s3dx:transform"] = "";
  transformForm.value = "matrix";
  Object.assign(transformParts, emptyTransformParts());
  Object.assign(transformTrs, emptyTransformTrs());
  commitModelAttrs("s3dx:transform");
}

function commitModelTransformParts(): void {
  const next = transformDisplayFromParts(transformParts);
  if (next == null) {
    syncExpandedFromCompact();
    return;
  }
  draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  transformForm.value = "matrix";
  Object.assign(
    transformParts,
    syncTransformPartsFromDisplay(draft["s3dx:transform"])
  );
  commitModelAttrs("s3dx:transform");
}

function clearModelTransformPart(key: TransformPartKey): void {
  transformParts[key] = "";
  commitModelTransformParts();
}

function commitModelTransformTrs(): void {
  const next = transformDisplayFromTrs(transformTrs);
  if (next == null) {
    syncExpandedFromCompact();
    return;
  }
  draft["s3dx:transform"] = isIdentityTransformDisplay(next) ? "" : next;
  transformForm.value = "trs";
  Object.assign(transformTrs, syncTransformTrsFromDisplay(draft["s3dx:transform"]));
  commitModelAttrs("s3dx:transform");
}

function clearModelTransformTrsChannel(key: TransformTrsKey): void {
  transformTrs[key] = "";
  commitModelTransformTrs();
}

/** Flat rows so transform parts sit as siblings of s3dx:transform. */
type InspectorRow =
  | { kind: "field"; field: FieldRow }
  | { kind: "transform-part"; key: TransformPartKey }
  | { kind: "transform-trs"; key: TransformTrsKey }
  | { kind: "transform-form-toggle" };
/** Whether a schema field should show, given current draft values. */
function isFieldVisible(field: AttrField): boolean {
  const sel = props.selected;
  const kind =
    sel?.kind === "geometry" && sel.node?.type === "primitive"
      ? sel.node.kind
      : "";
  // Form dual-attrs (e.g. arc radius only on angles) — primitiveForms is source of truth.
  if (kind && primitiveFormSpec(kind)) {
    const form =
      (draft.form ?? "").trim() ||
      inferPrimitiveForm(kind, draft) ||
      primitiveFormSpec(kind)!.default;
    if (!isAttrActiveForForm(kind, form, field.name)) return false;
  }
  const rule = field.visibleWhen;
  if (!rule) return true;
  const raw = (draft[rule.name] ?? "").trim();
  // Empty `values` means "show when the named attr is non-empty" (label leader fields).
  if (!rule.values.length) return raw.length > 0;
  const cur = raw || rule.whenEmpty || "";
  return rule.values.includes(cur);
}

function enumSelectValue(name: string, raw: string | undefined): string | undefined {
  if (name === "dominant-baseline") return dominantBaselineSelectValue(raw);
  const value = (raw ?? "").trim();
  if (!value) return undefined;
  return value;
}

function enumOptionsFor(field: AttrField): SelectOption[] {
  return (field.enumValues ?? []).map((value) => {
    const fromVocab = attrValueLabel(field.name, value);
    const fromNsdef = enumDisplayLabel(field, value, locale.value);
    const label =
      fromVocab !== value
        ? fromVocab
        : fromNsdef !== value
          ? fromNsdef
          : field.name === "mode"
            ? modeLabel(value)
            : value;
    return { label, value };
  });
}

function classSelectOptions(current: string): SelectOption[] {
  const cur = current.trim();
  const cats = styleCategoryNames.value;
  const values = cur && !cats.includes(cur) ? [...cats, cur] : cats;
  return values.map((value) => ({ label: value, value }));
}

function onEnumAttrChange(name: string, value: unknown): void {
  markAttrEdited(name);
  if (value == null || value === "") {
    draft[name] = "";
  } else if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    draft[name] = String(value);
  } else {
    return;
  }
  commitField(name);
}

/** Effective checked state for boolean attrs (empty → placeholder default). */
function isBoolAttrChecked(field: AttrField): boolean {
  // Mixed multi-select: show unchecked until the user picks a value for all.
  if (mixedAttrs.has(field.name)) return false;
  const raw = (draft[field.name] ?? "").trim().toLowerCase();
  if (!raw) {
    const ph = (field.placeholder ?? "true").trim().toLowerCase();
    if (ph === "多个" || ph === "multiple") return false;
    return ph !== "false";
  }
  return raw === "true" || raw === "1" || raw === "yes";
}

function onBoolAttrChange(field: AttrField, checked: unknown): void {
  markAttrEdited(field.name);
  const on = checked === true || checked === "true" || checked === 1;
  draft[field.name] = on ? "true" : "false";
  commitField(field.name);
}

function rowsForSection(fields: FieldRow[]): InspectorRow[] {
  const rows: InspectorRow[] = [];
  for (const field of fields) {
    rows.push({ kind: "field", field });
    if (field.name === "s3dx:transform" && transformExpanded.value) {
      rows.push({ kind: "transform-form-toggle" });
      if (transformForm.value === "trs") {
        for (const key of TRANSFORM_TRS_KEYS) {
          rows.push({ kind: "transform-trs", key });
        }
      } else {
        for (const key of TRANSFORM_PART_KEYS) {
          rows.push({ kind: "transform-part", key });
        }
      }
    }
  }
  return rows;
}

/** Points / vectors / matrices whose numbers should render as R·G·B segments. */
function isVecRgbField(field: AttrField): boolean {
  if (field.pointAttr || field.attrType === "point") return true;
  if (field.attrType === "matrix12" || field.name === "s3dx:transform") {
    return detectTransformForm(draft["s3dx:transform"] ?? "") === "matrix";
  }
  if (field.attrType === "vector") return true;
  return looksLikeVecRgbText(field.placeholder ?? "");
}

/** Color swatch fields from nsdef `type="color"` (and legacy `fill`). */
function isColorField(field: AttrField): boolean {
  return field.attrType === "color" || field.name === "fill" || field.name === "color";
}

/** Scalar geometry attrs that accept literals / var / calc. */
const EXPR_ATTR_SKIP = new Set([
  "id",
  "class",
  "type",
  "form",
  "href",
  "xlink:href",
  "fill",
  "material",
  "opacity",
  "s3dx:transform",
  "blend",
  "outerCorner",
  "innerCorner",
  "solid",
  "path",
]);

function isExprScalarField(field: AttrField): boolean {
  if (EXPR_ATTR_SKIP.has(field.name)) return false;
  if (isVecRgbField(field)) return false;
  return true;
}

const paramSourceGroups = computed(() => {
  const sel = props.selected;
  if (!sel || sel.kind !== "geometry" || !props.content) return [];
  return collectParamSourceGroups(props.content, sel.path);
});

const effectiveParamNames = computed(() =>
  effectiveBareParamNames(paramSourceGroups.value)
);

/** Top-level `<g id>` under `<defs>` — href targets for `<s3dx:use>`. */
const defsHrefOptions = computed(() =>
  extractDefsGroups(props.content ?? "").map((g) => g.id)
);

/** Effective param bare-name → value, for expression result preview. */
const effectiveParamValues = computed(() => {
  const map = new Map<string, string>();
  for (const g of paramSourceGroups.value) {
    for (const it of g.items) {
      if (!it.overridden) map.set(it.bare, it.value);
    }
  }
  return map;
});

function swatchStyle(colorRaw: string | undefined): Record<string, string> {
  const hex = colorRaw ? fillToHex8(colorRaw) : "";
  return {
    display: "inline-block",
    width: "12px",
    height: "12px",
    borderRadius: "2px",
    flexShrink: "0",
    border: "1px solid var(--td-component-border)",
    background: hex || "transparent",
  };
}

function materialOptionContent(label: string, colorRaw?: string) {
  return () =>
    h(
      "span",
      {
        style: {
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          minWidth: 0,
        },
      },
      [h("span", { style: swatchStyle(colorRaw) }), h("span", label)]
    );
}

type MaterialOption = {
  label: string;
  value: string;
  content: () => ReturnType<typeof h>;
};

/** TDesign default dropdown is 300px — too short once groups + swatches stack. */
const materialSelectPopupProps = {
  overlayInnerStyle: { maxHeight: "480px" },
};

/** RGBA color for the closed select preview (unset → builtin default). */
const selectedMaterialColor = computed((): string | undefined => {
  const cur = (draft.material ?? "").trim();
  const ref = cur || "default";
  const url = /^url\(\s*#([^)\s]+)\s*\)$/i.exec(ref);
  const docs = extractDocumentMaterials(props.content ?? "");
  if (url) {
    const doc = docs.find((m) => m.id === url[1]);
    return doc?.color;
  }
  const builtin = BUILTIN_MATERIALS[ref];
  if (builtin?.color) return builtin.color.join(" ");
  return undefined;
});

const materialSelectOptions = computed((): SelectOption[] => {
  const builtin: MaterialOption[] = Object.entries(BUILTIN_MATERIALS).map(
    ([id, desc]) => {
      const label = materialLabel(id);
      return {
        label,
        value: id,
        content: materialOptionContent(
          label,
          desc.color ? desc.color.join(" ") : undefined
        ),
      };
    }
  );

  const docs = extractDocumentMaterials(props.content ?? "");
  const documentOpts: MaterialOption[] = docs.map((m) => ({
    label: m.id,
    value: `url(#${m.id})`,
    content: materialOptionContent(m.id, m.color),
  }));

  const groups: SelectOption[] = [
    {
      group: t("app.materialBuiltin"),
      children: builtin,
    },
  ];
  if (documentOpts.length) {
    groups.push({
      group: t("app.materialDocument"),
      children: documentOpts,
    });
  }

  const cur = (draft.material ?? "").trim();
  if (cur) {
    const known = new Set([
      ...builtin.map((o) => o.value),
      ...documentOpts.map((o) => o.value),
    ]);
    if (!known.has(cur)) {
      groups.push({
        group: t("app.materialOther"),
        children: [{ label: cur, value: cur }],
      });
    }
  }

  return groups;
});

function onMaterialChange(value: unknown): void {
  if (value == null || value === "") {
    draft.material = "";
  } else if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    draft.material = String(value);
  } else {
    return;
  }
  commitField("material");
}

function onMaterialClear(): void {
  draft.material = "";
  commitField("material");
}

function onStyleChange(map: Record<string, string>): void {
  emit("styleParamsChange", map);
}

function commitStyleCategoryName(): void {
  if (props.selected?.kind !== "style" || styleIsRoot.value) return;
  if (draftPath !== props.selected.path) return;
  const from = styleClassName.value;
  const to = (draft.class ?? "").trim();
  if (!to || to === from) {
    draft.class = from;
    return;
  }
  if (!isValidStyleCategoryName(to)) {
    MessagePlugin.warning(t("app.styleCategoryInvalid"));
    draft.class = from;
    return;
  }
  const taken = styleCategoryNames.value.some(
    (c) => c !== from && c === to
  );
  if (taken) {
    MessagePlugin.warning(t("app.styleCategoryDuplicate"));
    draft.class = from;
    return;
  }
  emit("styleCategoryRename", { from, to });
}

defineExpose({ applyTransformPreview });
</script>

<template>
  <div class="node-inspector">
    <!-- Style -->
    <template v-if="selected?.kind === 'style' && styleClassName">
      <t-collapse
        v-model="styleOpenSections"
        expand-icon-placement="left"
        class="param-collapse"
      >
        <t-collapse-panel value="basic" :header="t('app.basicInfo')">
          <div class="param-fields">
            <div
              v-for="field in styleBasicFields"
              :key="field.key"
              class="param-row"
              :class="{ 'readonly-row': field.readonly }"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind" :field="field">
                  <span class="name-label">{{
                    fieldDisplayName(field.name)
                  }}</span>
                </AttrNameTooltip>
              </span>
              <span
                v-if="field.readonly"
                class="value"
                :title="field.valueTitle || undefined"
                >{{ draft[field.name] ?? field.value }}</span
              >
              <div v-else class="value-cell">
                <t-input
                  v-model="draft[field.name]"
                  size="small"
                  class="value-input"
                  @blur="commitStyleCategoryName"
                  @enter="commitStyleCategoryName"
                />
              </div>
            </div>
          </div>
        </t-collapse-panel>
        <t-collapse-panel value="params" :header="t('app.paramDefs')">
          <StyleParamEditor
            :class-name="styleClassName"
            :model-value="selected.props"
            embedded
            @change="onStyleChange"
          />
        </t-collapse-panel>
      </t-collapse>
    </template>

    <!-- Model -->
    <template v-else-if="selected?.kind === 'model'">
      <t-collapse
        v-model="modelOpenSections"
        expand-icon-placement="left"
        class="param-collapse"
      >
        <t-collapse-panel value="basic" :header="t('app.basicInfo')">
          <div class="param-fields">
            <div
              v-for="field in modelBasicFields"
              :key="field.key"
              class="param-row"
              :class="{ 'readonly-row': field.readonly }"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind" :field="field">
                  <span class="name-label">{{
                    fieldDisplayName(field.name)
                  }}</span>
                </AttrNameTooltip>
              </span>
              <span
                v-if="field.readonly"
                class="value"
                :title="field.valueTitle || undefined"
                >{{ draft[field.name] ?? field.value }}</span
              >
              <div v-else class="value-cell">
                <t-select
                  v-if="field.enumValues"
                  :value="draft[field.name] || undefined"
                  :options="enumOptionsFor(field)"
                  clearable
                  size="small"
                  :placeholder="
                    field.placeholder
                      ? field.name === 'mode'
                        ? modeLabel(field.placeholder)
                        : attrValueLabel(field.name, field.placeholder)
                      : t('app.unsetHint')
                  "
                  class="enum-select"
                  @change="(v: unknown) => onModelEnumChange(field.name, v)"
                  @clear="() => onModelEnumChange(field.name, '')"
                />
                <t-input
                  v-else
                  v-model="draft[field.name]"
                  size="small"
                  clearable
                  :placeholder="field.placeholder || undefined"
                  class="value-input"
                  @blur="commitModelAttrs(field.name)"
                  @enter="commitModelAttrs(field.name)"
                  @clear="
                    () => {
                      draft[field.name] = '';
                      commitModelAttrs(field.name);
                    }
                  "
                />
              </div>
            </div>
          </div>
        </t-collapse-panel>
        <t-collapse-panel value="transform" :header="t('app.transform')">
          <div class="param-fields">
            <div
              v-for="field in modelTransformFields"
              :key="field.key"
              class="param-row"
            >
              <span class="name name--with-action">
                <AttrNameTooltip :kind="tipKind" :field="field">
                  <span class="name-label">{{
                    fieldDisplayName(field.name)
                  }}</span>
                </AttrNameTooltip>
                <t-button
                  size="small"
                  variant="text"
                  shape="square"
                  class="name-action"
                  :title="
                    transformExpanded
                      ? t('app.collapseTransform')
                      : t('app.expandTransform')
                  "
                  @click="toggleTransformExpand"
                >
                  <template #icon>
                    <ChevronUpIcon v-if="transformExpanded" />
                    <ChevronDownIcon v-else />
                  </template>
                </t-button>
              </span>
              <div class="value-cell">
                <ExprAttrInput
                  :model-value="transformCompactShown"
                  :readonly="transformExpanded"
                  :clearable="!transformExpanded"
                  class="value-input"
                  :placeholder="
                    transformForm === 'trs'
                      ? 'translate(0 0 0) rotate(0 0 0) scale(1 1 1)'
                      : IDENTITY_TRANSFORM_DISPLAY
                  "
                  :param-groups="paramSourceGroups"
                  :effective-names="effectiveParamNames"
                  :param-values="effectiveParamValues"
                  @update:model-value="
                    (v: string) => {
                      if (!transformExpanded)
                        draft['s3dx:transform'] = String(v ?? '');
                    }
                  "
                  @blur="commitModelTransformCompact"
                  @enter="commitModelTransformCompact"
                  @clear="clearModelTransform"
                />
              </div>
            </div>
            <div
              v-if="transformExpanded"
              class="param-row transform-form-row"
            >
              <span class="name">{{ t("app.transformFormMode") }}</span>
              <div class="value-cell">
                <t-radio-group
                  :value="transformForm"
                  size="small"
                  variant="default-filled"
                  @change="onTransformFormRadio"
                >
                  <t-radio-button value="matrix">{{
                    t("app.transformFormAxes")
                  }}</t-radio-button>
                  <t-radio-button value="trs">{{
                    t("app.transformFormTrs")
                  }}</t-radio-button>
                </t-radio-group>
              </div>
            </div>
            <div
              v-for="key in transformExpanded && transformForm === 'matrix'
                ? TRANSFORM_PART_KEYS
                : []"
              :key="key"
              class="param-row"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind"
                  :field="{
                    name: key,
                    attrType: 'vector',
                    placeholder: transformPartPlaceholder(key),
                  }"
                >
                  <span class="name-label">{{ fieldDisplayName(key) }}</span>
                </AttrNameTooltip>
              </span>
              <div class="value-cell">
                <VecRgbInput
                  v-model="transformParts[key]"
                  clearable
                  class="value-input"
                  :placeholder="transformPartPlaceholder(key)"
                  :max-components="3"
                  :param-groups="paramSourceGroups"
                  :effective-names="effectiveParamNames"
                  :param-values="effectiveParamValues"
                  @blur="commitModelTransformParts"
                  @enter="commitModelTransformParts"
                  @clear="() => clearModelTransformPart(key)"
                />
              </div>
            </div>
            <div
              v-for="key in transformExpanded && transformForm === 'trs'
                ? TRANSFORM_TRS_KEYS
                : []"
              :key="key"
              class="param-row"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind"
                  :field="{
                    name: key,
                    attrType: 'vector',
                    placeholder: transformTrsPlaceholder(key),
                  }"
                >
                  <span class="name-label">{{ fieldDisplayName(key) }}</span>
                </AttrNameTooltip>
              </span>
              <div class="value-cell">
                <VecRgbInput
                  v-model="transformTrs[key]"
                  clearable
                  class="value-input"
                  :placeholder="transformTrsPlaceholder(key)"
                  :max-components="3"
                  :param-groups="paramSourceGroups"
                  :effective-names="effectiveParamNames"
                  :param-values="effectiveParamValues"
                  @blur="commitModelTransformTrs"
                  @enter="commitModelTransformTrs"
                  @clear="() => clearModelTransformTrsChannel(key)"
                />
              </div>
            </div>
          </div>
        </t-collapse-panel>
      </t-collapse>
    </template>

    <!-- Texture -->
    <template v-else-if="selected?.kind === 'texture'">
      <AppearancePreview
        mode="texture"
        :texture-id="selected.textureId"
        :draft="draft"
        :content="content"
        :document-base-url="documentBaseUrl"
        :document-asset-urls="documentAssetUrls"
      />
      <t-collapse
        v-model="textureOpenSections"
        expand-icon-placement="left"
        class="param-collapse"
      >
        <t-collapse-panel
          v-for="sec in textureSections"
          :key="sec.id"
          :value="sec.id"
          :header="sec.title"
        >
          <div class="param-fields">
            <div
              v-for="field in sec.fields"
              :key="field.key"
              class="param-row"
              :class="{ 'readonly-row': field.readonly }"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind" :field="field">
                  <span class="name-label">{{
                    fieldDisplayName(field.name)
                  }}</span>
                </AttrNameTooltip>
              </span>
              <span
                v-if="field.readonly"
                class="value"
                :title="field.valueTitle || undefined"
                >{{ draft[field.name] ?? field.value }}</span
              >
              <div v-else class="value-cell">
                <t-select
                  v-if="field.enumValues?.length"
                  v-model="draft[field.name]"
                  size="small"
                  clearable
                  :placeholder="field.placeholder || undefined"
                  class="value-input"
                  @change="commitTextureAttrs(field.name)"
                  @blur="commitTextureAttrs(field.name)"
                >
                  <t-option
                    v-for="opt in field.enumValues"
                    :key="opt"
                    :value="opt"
                    :label="attrValueLabel(field.name, opt)"
                  />
                </t-select>
                <t-input
                  v-else
                  v-model="draft[field.name]"
                  size="small"
                  clearable
                  :placeholder="field.placeholder || undefined"
                  class="value-input"
                  @blur="commitTextureAttrs(field.name)"
                  @enter="commitTextureAttrs(field.name)"
                  @clear="
                    () => {
                      draft[field.name] = '';
                      commitTextureAttrs(field.name);
                    }
                  "
                />
              </div>
            </div>
          </div>
        </t-collapse-panel>
      </t-collapse>
    </template>

    <!-- Material -->
    <template v-else-if="selected?.kind === 'material'">
      <AppearancePreview
        mode="material"
        :material-id="selected.materialId"
        :draft="draft"
        :content="content"
        :document-base-url="documentBaseUrl"
        :document-asset-urls="documentAssetUrls"
      />
      <t-collapse
        v-model="materialOpenSections"
        expand-icon-placement="left"
        class="param-collapse"
      >
        <t-collapse-panel
          v-for="sec in materialSections"
          :key="sec.id"
          :value="sec.id"
          :header="sec.title"
        >
          <div class="param-fields">
            <div
              v-for="field in sec.fields"
              :key="field.key"
              class="param-row"
              :class="{ 'readonly-row': field.readonly }"
            >
              <span class="name">
                <AttrNameTooltip :kind="tipKind" :field="field">
                  <span class="name-label">{{
                    fieldDisplayName(field.name)
                  }}</span>
                </AttrNameTooltip>
              </span>
              <span
                v-if="field.readonly"
                class="value"
                :title="field.valueTitle || undefined"
                >{{ draft[field.name] ?? field.value }}</span
              >
              <div v-else class="value-cell">
                <div
                  v-if="field.name === 'color'"
                  class="fill-color-field"
                >
                  <t-popup
                    trigger="click"
                    placement="bottom-left"
                    :overlay-inner-style="{ padding: '0' }"
                  >
                    <button
                      type="button"
                      class="fill-swatch"
                      :class="{ 'is-default': !fillHexUi }"
                      :style="{
                        background: fillHexUi || colorSwatchDefaultHex,
                      }"
                      :aria-label="field.name"
                    />
                    <template #content>
                      <t-color-picker-panel
                        :model-value="fillHexUi || colorSwatchDefaultHex"
                        format="HEX8"
                        enable-alpha
                        :color-modes="['monochrome']"
                        @change="(v: string) => onFillPanelChange(v)"
                      />
                    </template>
                  </t-popup>
                  <t-input
                    v-model="fillHexUi"
                    size="small"
                    clearable
                    :placeholder="
                      field.placeholder || colorSwatchDefaultHex
                    "
                    class="fill-hex-input"
                    @blur="commitFillFromUi"
                    @enter="commitFillFromUi"
                    @clear="onFillClear"
                  />
                </div>
                <t-input
                  v-else
                  v-model="draft[field.name]"
                  size="small"
                  clearable
                  :placeholder="field.placeholder || undefined"
                  class="value-input"
                  @blur="commitMaterialAttrs(field.name)"
                  @enter="commitMaterialAttrs(field.name)"
                  @clear="
                    () => {
                      draft[field.name] = '';
                      commitMaterialAttrs(field.name);
                    }
                  "
                />
              </div>
            </div>
          </div>
        </t-collapse-panel>
      </t-collapse>
    </template>

    <div v-else-if="!geometryView" class="muted">{{ t("app.clickNode") }}</div>

    <!-- Geometry / group -->
    <template v-else>
      <t-collapse
        v-model="openSections"
        expand-icon-placement="left"
        class="param-collapse"
      >
        <t-collapse-panel
          v-if="canEditSectionProfile"
          value="profile"
          :header="t('app.sectionProfile')"
        >
          <div class="section-profile-panel">
            <div
              v-if="sectionProfilePreviewSvg"
              class="section-profile-preview"
              role="img"
              :aria-label="t('app.sectionProfilePreview')"
              v-html="sectionProfilePreviewSvg"
            />
            <p v-else class="section-profile-empty">
              {{ t("app.sectionProfileEmpty") }}
            </p>
            <div class="section-profile-action">
              <t-button
                size="small"
                variant="outline"
                @click="openSectionProfile"
              >
                <template #icon>
                  <PenToolIcon :size="14" :stroke-width="1.75" />
                </template>
                {{ t("app.editSectionProfile") }}
              </t-button>
            </div>
          </div>
        </t-collapse-panel>
        <t-collapse-panel
          v-for="sec in geometryView.sections"
          :key="sec.id"
          :value="sec.id"
          :header="sec.title"
        >
          <div class="param-fields">
            <template
              v-for="row in rowsForSection(sec.fields)"
              :key="
                row.kind === 'field'
                  ? row.field.key
                  : row.kind === 'transform-form-toggle'
                    ? 'xform:form'
                    : `xform:${row.key}`
              "
            >
              <!-- Form toggle: axes vs TRS -->
              <div
                v-if="row.kind === 'transform-form-toggle'"
                class="param-row transform-form-row"
              >
                <span class="name">{{ t("app.transformFormMode") }}</span>
                <div class="value-cell">
                  <t-radio-group
                    :value="transformForm"
                    size="small"
                    variant="default-filled"
                    @change="onTransformFormRadio"
                  >
                    <t-radio-button value="matrix">{{
                      t("app.transformFormAxes")
                    }}</t-radio-button>
                    <t-radio-button value="trs">{{
                      t("app.transformFormTrs")
                    }}</t-radio-button>
                  </t-radio-group>
                </div>
              </div>

              <!-- Transform axis parts: peer rows of s3dx:transform -->
              <div
                v-else-if="row.kind === 'transform-part'"
                class="param-row transform-part-row"
              >
                <span class="name">
                  <AttrNameTooltip :kind="tipKind"
                    :field="{
                      name: row.key,
                      attrType: 'vector',
                      placeholder: transformPartPlaceholder(row.key),
                    }"
                  >
                    <span class="name-label">{{
                      fieldDisplayName(row.key)
                    }}</span>
                  </AttrNameTooltip>
                </span>
                <div class="value-cell">
                  <VecRgbInput
                    v-model="transformParts[row.key]"
                    clearable
                    class="value-input"
                    :placeholder="transformPartPlaceholder(row.key)"
                    :max-components="3"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @blur="commitTransformParts"
                    @enter="commitTransformParts"
                    @clear="() => clearTransformPart(row.key)"
                  />
                </div>
              </div>

              <!-- TRS channels -->
              <div
                v-else-if="row.kind === 'transform-trs'"
                class="param-row transform-part-row"
              >
                <span class="name">
                  <AttrNameTooltip :kind="tipKind"
                    :field="{
                      name: row.key,
                      attrType: 'vector',
                      placeholder: transformTrsPlaceholder(row.key),
                    }"
                  >
                    <span class="name-label">{{
                      fieldDisplayName(row.key)
                    }}</span>
                  </AttrNameTooltip>
                </span>
                <div class="value-cell">
                  <VecRgbInput
                    v-model="transformTrs[row.key]"
                    clearable
                    class="value-input"
                    :placeholder="transformTrsPlaceholder(row.key)"
                    :max-components="3"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @blur="commitTransformTrs"
                    @enter="commitTransformTrs"
                    @clear="() => clearTransformTrsChannel(row.key)"
                  />
                </div>
              </div>

              <div
                v-else-if="row.kind === 'field' && isFieldVisible(row.field)"
                class="param-row"
                :class="{ 'readonly-row': row.field.readonly }"
              >
                <span
                  class="name"
                  :class="{
                    'name--with-action': row.field.name === 's3dx:transform',
                    'is-error': !!attrErrorFor(row.field.name),
                  }"
                >
                  <AttrNameTooltip :kind="tipKind"
                    :field="tipFieldFor(row.field)"
                    :error="attrErrorFor(row.field.name)"
                  >
                    <span class="name-text">
                      <span class="name-label">{{
                        fieldDisplayName(row.field.name, row.field)
                      }}</span>
                      <CloseIcon
                        v-if="attrErrorFor(row.field.name)"
                        class="name-error-mark"
                        size="14px"
                        :aria-label="attrErrorTitle(row.field.name)"
                      />
                    </span>
                  </AttrNameTooltip>
                  <t-button
                    v-if="row.field.name === 's3dx:transform'"
                    size="small"
                    variant="text"
                    shape="square"
                    class="name-action"
                    :title="
                      transformExpanded
                        ? t('app.collapseTransform')
                        : t('app.expandTransform')
                    "
                    @click="toggleTransformExpand"
                  >
                    <template #icon>
                      <ChevronUpIcon v-if="transformExpanded" />
                      <ChevronDownIcon v-else />
                    </template>
                  </t-button>
                </span>
                <span
                  v-if="row.field.readonly"
                  class="value"
                  :title="row.field.valueTitle || undefined"
                  >{{ row.field.value }}</span
                >
                <div v-else class="value-cell">
                  <div
                    v-if="
                      isColorField(row.field) &&
                      row.field.name === 'fill' &&
                      !row.field.enumValues
                    "
                    class="fill-color-field"
                  >
                    <t-popup
                      trigger="click"
                      placement="bottom-left"
                      :overlay-inner-style="{ padding: '0' }"
                    >
                      <button
                        type="button"
                        class="fill-swatch"
                        :class="{ 'is-default': !fillHexUi }"
                        :style="{
                          background: fillHexUi || colorSwatchDefaultHex,
                        }"
                        :aria-label="row.field.name"
                      />
                      <template #content>
                        <t-color-picker-panel
                          :model-value="fillHexUi || colorSwatchDefaultHex"
                          format="HEX8"
                          enable-alpha
                          :color-modes="['monochrome']"
                          @change="(v: string) => onFillPanelChange(v)"
                        />
                      </template>
                    </t-popup>
                    <t-input
                      v-model="fillHexUi"
                      size="small"
                      clearable
                      :placeholder="
                        row.field.placeholder || colorSwatchDefaultHex
                      "
                      class="fill-hex-input"
                      @blur="commitFillFromUi"
                      @enter="commitFillFromUi"
                      @clear="onFillClear"
                    />
                  </div>
                  <t-checkbox
                    v-else-if="row.field.boolean"
                    :checked="isBoolAttrChecked(row.field)"
                    class="bool-check"
                    @change="(v: unknown) => onBoolAttrChange(row.field, v)"
                  />
                  <BlendAttrSelect
                    v-else-if="
                      row.field.name === 'blend' || row.field.name === 'calcMode'
                    "
                    :model-value="draft[row.field.name]"
                    :schematic="
                      row.field.name === 'calcMode' ? 'curve' : 'loft'
                    "
                    :attr-name="
                      row.field.name === 'calcMode' ? 'calcMode' : 'blend'
                    "
                    :ease="
                      row.field.name === 'calcMode' ? draft.ease : undefined
                    "
                    clearable
                    :placeholder="
                      row.field.placeholder
                        ? attrValueLabel(row.field.name, row.field.placeholder)
                        : t('app.unsetHint')
                    "
                    @change="
                      (v: string) => onEnumAttrChange(row.field.name, v)
                    "
                    @clear="() => onEnumAttrChange(row.field.name, '')"
                  />
                  <CornerAttrSelect
                    v-else-if="
                      row.field.name === 'outerCorner' ||
                      row.field.name === 'innerCorner'
                    "
                    :model-value="draft[row.field.name]"
                    clearable
                    :placeholder="
                      row.field.placeholder
                        ? attrValueLabel(row.field.name, row.field.placeholder)
                        : t('app.unsetHint')
                    "
                    @change="(v: string) => onEnumAttrChange(row.field.name, v)"
                    @clear="() => onEnumAttrChange(row.field.name, '')"
                  />
                  <t-select
                    v-else-if="
                      row.field.enumValues || row.field.name === 'class'
                    "
                    :value="enumSelectValue(row.field.name, draft[row.field.name])"
                    :options="
                      row.field.name === 'class'
                        ? classSelectOptions(draft[row.field.name] ?? '')
                        : enumOptionsFor(row.field)
                    "
                    clearable
                    :filterable="row.field.name === 'font-family'"
                    size="small"
                    :placeholder="
                      row.field.name === 'class'
                        ? ''
                        : row.field.placeholder
                          ? attrValueLabel(
                              row.field.name,
                              row.field.placeholder
                            )
                          : t('app.unsetHint')
                    "
                    class="enum-select"
                    @change="(v: unknown) => onEnumAttrChange(row.field.name, v)"
                    @clear="() => onEnumAttrChange(row.field.name, '')"
                  />
                  <div
                    v-else-if="row.field.name === 'material'"
                    class="material-select-field"
                  >
                    <span
                      class="fill-swatch material-preview-swatch"
                      :class="{
                        'is-default': !(draft.material ?? '').trim(),
                      }"
                      :style="{
                        background:
                          fillToHex8(selectedMaterialColor ?? '') ||
                          'transparent',
                      }"
                      aria-hidden="true"
                    />
                    <t-select
                      :value="draft[row.field.name] || undefined"
                      :options="materialSelectOptions"
                      clearable
                      filterable
                      size="small"
                      :placeholder="materialLabel('default')"
                      class="material-select"
                      :popup-props="materialSelectPopupProps"
                      @change="onMaterialChange"
                      @clear="onMaterialClear"
                    />
                  </div>
                  <ExprAttrInput
                    v-else-if="
                      row.field.name === 's3dx:transform' &&
                      transformForm === 'trs'
                    "
                    :model-value="transformCompactShown"
                    :readonly="transformExpanded"
                    :clearable="!transformExpanded"
                    placeholder="translate(0 0 0) rotate(0 0 0) scale(1 1 1)"
                    class="value-input"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @update:model-value="
                      (v: string) => {
                        if (!transformExpanded)
                          draft['s3dx:transform'] = String(v ?? '');
                      }
                    "
                    @blur="commitTransformCompact"
                    @enter="commitTransformCompact"
                    @clear="clearTransform"
                  />
                  <VecRgbInput
                    v-else-if="row.field.name === 's3dx:transform'"
                    :model-value="transformCompactShown"
                    :readonly="transformExpanded"
                    :clearable="!transformExpanded"
                    :placeholder="IDENTITY_TRANSFORM_DISPLAY"
                    class="value-input"
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @update:model-value="
                      (v: string) => {
                        if (!transformExpanded)
                          draft['s3dx:transform'] = String(v ?? '');
                      }
                    "
                    @blur="commitTransformCompact"
                    @enter="commitTransformCompact"
                    @clear="clearTransform"
                  />
                  <VecRgbInput
                    v-else-if="isVecRgbField(row.field)"
                    v-model="draft[row.field.name]"
                    clearable
                    class="value-input"
                    :placeholder="
                      row.field.placeholder || t('app.unsetHint')
                    "
                    :max-components="
                      row.field.attrType === 'matrix12'
                        ? 12
                        : row.field.pointAttr ||
                            row.field.attrType === 'point' ||
                            row.field.attrType === 'vector'
                          ? 3
                          : 0
                    "
                    :param-groups="paramSourceGroups"
                    :effective-names="effectiveParamNames"
                    :param-values="effectiveParamValues"
                    @blur="commitField(row.field.name)"
                    @enter="commitField(row.field.name)"
                    @clear="
                      () => {
                        draft[row.field.name] = '';
                        commitField(row.field.name);
                      }
                    "
                  />
                  <div
                    v-else-if="
                      isGltfHrefField &&
                      (row.field.name === 'href' ||
                        row.field.name === 'xlink:href')
                    "
                    class="value-input-row"
                  >
                    <t-input
                      v-model="draft[row.field.name]"
                      clearable
                      size="small"
                      class="value-input"
                      :placeholder="
                        row.field.placeholder || 'assets/model.glb'
                      "
                      @blur="commitField(row.field.name)"
                      @enter="commitField(row.field.name)"
                      @clear="
                        () => {
                          draft[row.field.name] = '';
                          commitField(row.field.name);
                        }
                      "
                    />
                    <TipIconButton
                      size="small"
                      variant="outline"
                      shape="square"
                      :tip="t('app.browseGltf')"
                      @click="browseGltfHref"
                    >
                      <template #icon><FolderOpenIcon /></template>
                    </TipIconButton>
                  </div>
                  <t-select
                    v-else-if="isGltfHrefField && row.field.name === 'clip'"
                    :value="draft[row.field.name] || ''"
                    :options="gltfClipOptions"
                    clearable
                    filterable
                    size="small"
                    class="value-input"
                    :placeholder="t('app.gltfClipNone')"
                    @change="
                      (v: unknown) => {
                        draft.clip = typeof v === 'string' ? v : '';
                        commitField('clip');
                      }
                    "
                    @clear="
                      () => {
                        draft.clip = '';
                        commitField('clip');
                      }
                    "
                  />
                  <HrefRefInput
                    v-else-if="
                      row.field.name === 'href' ||
                      row.field.name === 'xlink:href'
                    "
                    :model-value="draft[row.field.name]"
                    clearable
                    class="value-input"
                    :options="defsHrefOptions"
                    :placeholder="row.field.placeholder || '#groupId'"
                    @update:model-value="
                      (v: string) => {
                        draft[row.field.name] = v ?? '';
                        commitField(row.field.name);
                      }
                    "
                    @blur="commitField(row.field.name)"
                    @enter="commitField(row.field.name)"
                    @clear="
                      () => {
                        draft[row.field.name] = '';
                        commitField(row.field.name);
                      }
                    "
                  />
                  <div
                    v-else-if="isExprScalarField(row.field)"
                    class="value-input-row"
                  >
                    <ExprAttrInput
                      v-model="draft[row.field.name]"
                      clearable
                      class="value-input"
                      :placeholder="
                        row.field.placeholder || t('app.unsetHint')
                      "
                      :required="!!row.field.required"
                      :param-groups="paramSourceGroups"
                      :effective-names="effectiveParamNames"
                      :param-values="effectiveParamValues"
                      @blur="commitField(row.field.name)"
                      @enter="commitField(row.field.name)"
                      @clear="
                        () => {
                          draft[row.field.name] = '';
                          commitField(row.field.name);
                        }
                      "
                    />
                  </div>
                  <t-input
                    v-else
                    v-model="draft[row.field.name]"
                    clearable
                    size="small"
                    :placeholder="
                      row.field.name === 'class'
                        ? ''
                        : row.field.placeholder || t('app.unsetHint')
                    "
                    class="value-input"
                    @blur="commitField(row.field.name)"
                    @enter="commitField(row.field.name)"
                    @clear="
                      () => {
                        draft[row.field.name] = '';
                        commitField(row.field.name);
                      }
                    "
                  />
                </div>
              </div>
            </template>
          </div>
        </t-collapse-panel>

        <t-collapse-panel
          v-if="showMetadataSection"
          value="metadata"
        >
          <template #header>
            <div class="metadata-header">
              <span class="metadata-header-title">{{ t("app.metadata") }}</span>
              <t-dropdown
                v-if="metadataAddOptions.length"
                :options="metadataAddOptions"
                :max-column-width="180"
                :min-column-width="100"
                :max-height="360"
                trigger="click"
                placement="bottom-right"
                :direction="metadataAddDirection"
                @click="onMetadataAddClick"
              >
                <TipIconButton
                  ref="metadataAddBtn"
                  size="small"
                  variant="text"
                  shape="square"
                  class="metadata-add-btn"
                  :tip="t('app.addMetadata')"
                  @mousedown="updateMetadataAddDirection"
                  @click.stop.prevent
                >
                  <template #icon><AddIcon /></template>
                </TipIconButton>
              </t-dropdown>
            </div>
          </template>
          <div class="param-fields">
            <div
              v-if="!metadataEntries.length"
              class="param-row metadata-empty"
            >
              <span class="muted">{{ t("app.metadataEmpty") }}</span>
            </div>
            <div
              v-for="entry in metadataEntries"
              :key="`${entry.qName}:${entry.childIndex}`"
              class="metadata-entry-block"
            >
              <div class="param-row metadata-entry-row">
                <span class="name" :title="entry.qName">{{
                  metadataEntryLabel(entry)
                }}</span>
                <div class="value-cell metadata-entry-value">
                  <TipIconButton
                    size="small"
                    variant="text"
                    shape="square"
                    theme="danger"
                    :tip="t('app.deleteNode')"
                    @click="onDeleteMetadataEntry(entry)"
                  >
                    <template #icon><DeleteIcon /></template>
                  </TipIconButton>
                </div>
              </div>
              <div
                v-for="row in metadataAttrRows(entry)"
                :key="`${entry.childIndex}:${row.name}`"
                class="param-row metadata-attr-row"
              >
                <span class="name">
                  <AttrNameTooltip :kind="tipKind"
                    :field="row.tipField"
                    :help="row.help || undefined"
                  >
                    <span class="name-label">{{ row.label }}</span>
                  </AttrNameTooltip>
                </span>
                <div class="value-cell metadata-attr-value">
                  <div class="metadata-value-line">
                    <span class="metadata-raw" :title="row.raw">{{
                      row.display ?? row.raw
                    }}</span>
                    <span
                      v-if="row.display"
                      class="metadata-token muted"
                      :title="row.raw"
                      >({{ row.raw }})</span
                    >
                  </div>
                  <span
                    v-if="row.resolved != null"
                    class="metadata-resolved muted"
                    :title="t('app.metadataResolved')"
                    >→ {{ row.resolved }}</span
                  >
                  <span
                    v-else-if="row.warning"
                    class="metadata-warn muted"
                    :title="row.warning"
                    >⚠</span
                  >
                </div>
              </div>
              <div
                v-if="entry.text"
                class="param-row metadata-attr-row"
              >
                <span class="name">{{ t("app.metadataText") }}</span>
                <div class="value-cell">
                  <span class="metadata-raw">{{ entry.text }}</span>
                </div>
              </div>
            </div>
          </div>
        </t-collapse-panel>
      </t-collapse>
    </template>
  </div>
</template>

<style scoped>
.node-inspector {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
}

/*
 * `.param-collapse` uses overflow:hidden. With default flex-shrink that
 * lets the panel compress into the short dock, so the parent scrollport
 * never overflows. Keep intrinsic height; scroll on `.node-inspector`
 * (see EditView `.inspector :deep(.node-inspector)`).
 */
.node-inspector > * {
  flex-shrink: 0;
}

.node-inspector > .muted {
  padding: 10px 12px;
}

.param-collapse {
  border: 1px solid var(--td-component-border);
  border-radius: 0;
  border-left: none;
  border-right: none;
  overflow: hidden;
  background: var(--td-bg-color-container);
}

.param-collapse + .param-collapse,
.param-collapse + .param-list,
.param-list + .param-collapse,
.appearance-preview + .param-collapse {
  border-top: none;
}

.param-collapse :deep(.t-collapse-panel__header) {
  padding: 8px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--td-text-color-secondary);
  background: var(--td-bg-color-secondarycontainer);
}

.metadata-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-width: 0;
}

.metadata-header-title {
  min-width: 0;
}

.metadata-add-btn {
  flex-shrink: 0;
  margin-right: 2px;
}

.metadata-empty {
  grid-template-columns: 1fr;
}

.metadata-entry-block {
  display: flex;
  flex-direction: column;
  border-bottom: 1px solid var(--td-component-border);
  padding-bottom: 4px;
  margin-bottom: 4px;
}

.metadata-entry-block:last-child {
  border-bottom: none;
  margin-bottom: 0;
  padding-bottom: 0;
}

.metadata-entry-value {
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
}

.metadata-attr-row .name {
  font-size: 12px;
  color: var(--td-text-color-secondary);
}

.metadata-attr-value {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.metadata-value-line {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}

.metadata-raw {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.metadata-token {
  flex-shrink: 0;
  font-size: 11px;
}

.metadata-resolved {
  font-size: 11px;
}

.metadata-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--td-text-color-secondary);
}

.muted {
  color: var(--td-text-color-secondary);
  font-size: 12px;
}

.param-collapse :deep(.t-collapse-panel__body) {
  background: var(--td-bg-color-container);
}

.param-collapse :deep(.t-collapse-panel__content) {
  padding: 0;
}

.param-fields {
  display: flex;
  flex-direction: column;
}

.section-profile-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px 10px;
}

.section-profile-preview {
  width: 100%;
  height: 140px;
  border: 1px solid var(--td-component-border);
  background: var(--td-bg-color-page);
  overflow: hidden;
}

.section-profile-preview :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
  /* Match editor / viewer: section Y-up. */
  transform: scaleY(-1);
}

.section-profile-empty {
  margin: 0;
  padding: 12px 8px;
  font-size: 12px;
  color: var(--td-text-color-placeholder);
  text-align: center;
  border: 1px dashed var(--td-component-border);
  background: var(--td-bg-color-page);
}

.section-profile-action {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.param-fields .param-row {
  padding: 8px 10px;
  border-bottom: 1px solid var(--td-component-border);
}

.param-fields .param-row:last-child {
  border-bottom: none;
}

.param-list {
  border: 1px solid var(--td-component-border);
  border-radius: 0;
  border-left: none;
  border-right: none;
  overflow: hidden;
  background: var(--td-bg-color-container);
}

.param-row {
  display: grid;
  grid-template-columns: minmax(0, 5.5rem) minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  width: 100%;
  font-size: 13px;
  box-sizing: border-box;
}

.param-row.readonly-row {
  align-items: center;
}

.value-cell {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.value-input-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.value-input-row .value-input {
  flex: 1;
  min-width: 0;
}

.value-input-row :deep(.t-button) {
  flex-shrink: 0;
}

.value-action {
  flex-shrink: 0;
}

.name {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
  width: 100%;
  font-weight: 600;
  overflow: hidden;
}

.name--with-action {
  align-items: center;
  gap: 2px;
}

/* Label + error X stay together; transform chevron can still sit on the right. */
.name-text {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}

.name-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.name.is-error,
.name.is-error .name-label {
  color: var(--td-error-color);
}

.name-error-mark {
  flex-shrink: 0;
  color: var(--td-error-color);
}

.name-action {
  flex-shrink: 0;
  margin-left: auto;
}

.value {
  min-width: 0;
  word-break: break-word;
  font-variant-numeric: tabular-nums;
}

.value-input {
  max-width: 100%;
  min-width: 0;
}

.value-input :deep(.t-input) {
  font-variant-numeric: tabular-nums;
}

.fill-color-field {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
}

.fill-swatch {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  padding: 0;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-small);
  cursor: pointer;
  background-clip: padding-box;
}

.fill-swatch.is-default {
  /* Unset fill still previews the §8.2 default; dashed border marks “not written”. */
  border-style: dashed;
}

.fill-swatch:hover {
  border-color: var(--td-brand-color);
}

.fill-hex-input {
  flex: 1;
  min-width: 0;
}

.fill-hex-input :deep(.t-input) {
  font-variant-numeric: tabular-nums;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.material-select-field {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-width: 0;
}

.material-select {
  flex: 1;
  min-width: 0;
}

.material-preview-swatch {
  cursor: default;
  pointer-events: none;
}

.transform-form-row :deep(.t-radio-group) {
  flex-wrap: wrap;
}

/* Mode + axis/TRS channels share the indented sub-row label column. */
.transform-form-row .name,
.transform-part-row .name {
  color: var(--td-text-color-secondary);
  font-weight: 500;
  padding-left: 8px;
  align-items: center;
  min-height: 28px;
}

.muted {
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

:deep(.t-list__header) {
  font-size: 12px;
  font-weight: 600;
  color: var(--td-text-color-secondary);
  padding: 8px 10px;
  background: var(--td-bg-color-secondarycontainer);
}

:deep(.t-list-item) {
  padding: 8px 10px;
}

:deep(.t-list-item .t-list-item__content) {
  width: 100%;
}
</style>
