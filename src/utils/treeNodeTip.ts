/**
 * Model-tree node hover tip: nsdef element title + brief params
 * (type / id / class / geometry dims from standard attrFields).
 */

import type { GeometryInstruction } from "svg3dx-viewer";
import { attrFields, nsdefElementTitle } from "@/nsdef/index";
import { attrLabel, elementLabel } from "@/i18n";
import { nodeKindAtPath, readAttrsAtPath } from "@/utils/nodeXmlEdit";

export type TreeTipMeta = {
  kind:
    | "section"
    | "model"
    | "geometry"
    | "style"
    | "material"
    | "texture"
    | "resource"
    | "standard";
  node?: GeometryInstruction | null;
  className?: string;
  groupRole?: string;
  modelId?: string;
  modelMode?: string;
  materialId?: string;
  textureId?: string;
  textureFn?: string;
  styleName?: string;
  styleScope?: "root" | "class";
  useId?: string;
  hrefGroupId?: string;
  animHint?: string;
  standardNamespace?: string;
  standardSource?: "official" | "vendor";
  resourcePath?: string;
  resourceKind?: "folder" | "file" | "group";
};

export type TreeTipInput = {
  path: string;
  label: string;
  meta: TreeTipMeta;
};

export type TreeTipContent = {
  description: string;
  paramLines: string[];
};

type Translate = (
  key: string,
  fallbackOrParams?: string | Record<string, string | number>
) => string;

const MAX_PARAM_ATTRS = 8;

function attrLookup(
  attrs: Record<string, string> | null,
  name: string
): string {
  if (!attrs) return "";
  if (name in attrs) return (attrs[name] ?? "").trim();
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(attrs)) {
    if (k.toLowerCase() === lower) return v.trim();
  }
  return "";
}

function truncateValue(raw: string, max = 56): string {
  const s = raw.trim().replace(/\s+/g, " ");
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

function geometryKind(meta: TreeTipMeta): string | undefined {
  const node = meta.node;
  if (!node) return undefined;
  switch (node.type) {
    case "primitive":
      return node.kind;
    case "group":
      // SVG `<g>` — not an s3dx nsdef element; label via ELEMENT_LABELS.group.
      return "group";
    case "bool_op":
      return `bool-${node.op}`;
    case "instance":
      return "use";
    default:
      return undefined;
  }
}

function resolveNsdefKind(
  item: TreeTipInput,
  content: string | undefined
): string | undefined {
  const meta = item.meta;
  if (meta.kind === "material") return "material";
  if (meta.kind === "texture") return "texture";
  if (meta.kind === "model") return "model";
  if (meta.kind === "geometry") {
    return (
      geometryKind(meta) ||
      (content ? nodeKindAtPath(content, item.path)?.kind : undefined)
    );
  }
  if (content) return nodeKindAtPath(content, item.path)?.kind;
  return undefined;
}

function pushLine(
  lines: string[],
  t: Translate,
  key: string,
  value: string | undefined | null
): void {
  const v = (value ?? "").trim();
  if (!v) return;
  lines.push(t(key, { value: truncateValue(v) }));
}

function pushNamed(
  lines: string[],
  t: Translate,
  name: string,
  value: string | undefined | null
): void {
  const v = (value ?? "").trim();
  if (!v) return;
  lines.push(t("app.treeTipParam", { name, value: truncateValue(v) }));
}

function sectionHelpText(path: string, t: Translate): string {
  const key = `app.treeTipSection.${path}`;
  const hit = t(key);
  return hit && hit !== key ? hit : "";
}

/** Fixed folder-like rows: explanation only (no redundant type/id lines). */
function isStructuralFolder(item: TreeTipInput): boolean {
  const { meta, path } = item;
  if (meta.kind === "section") return true;
  if (
    meta.kind === "resource" &&
    meta.resourceKind === "group" &&
    (path === "resources:package" || path === "resources:external")
  ) {
    return true;
  }
  return false;
}

/** Build hover tip for a model-tree row. */
export function buildTreeNodeTipContent(opts: {
  item: TreeTipInput;
  content?: string;
  locale: string;
  t: Translate;
}): TreeTipContent {
  const { item, content, locale, t } = opts;
  const meta = item.meta;
  const kind = resolveNsdefKind(item, content);
  const attrs = content ? readAttrsAtPath(content, item.path) : null;

  let description = "";
  if (meta.kind === "section") {
    description =
      sectionHelpText(item.path, t) || item.label || item.path;
  } else if (
    meta.kind === "resource" &&
    (item.path === "resources:package" || item.path === "resources:external")
  ) {
    description =
      sectionHelpText(item.path, t) || t("app.treeTipResourceGroup");
  } else if (meta.kind === "style") {
    description =
      meta.styleScope === "root"
        ? t("app.treeTipStyleRoot")
        : t("app.treeTipStyleClass");
  } else if (meta.kind === "resource") {
    description =
      meta.resourceKind === "folder"
        ? t("app.treeTipResourceFolder")
        : meta.resourceKind === "group"
          ? t("app.treeTipResourceGroup")
          : t("app.treeTipResourceFile");
  } else if (meta.kind === "standard") {
    description =
      meta.standardSource === "official"
        ? t("app.treeTipStandardOfficial")
        : meta.standardSource === "vendor"
          ? t("app.treeTipStandardVendor")
          : t("app.treeTipStandard");
  } else if (kind) {
    description =
      nsdefElementTitle(kind, locale) || elementLabel(kind) || "";
  } else if (item.label) {
    description = item.label;
  }

  const paramLines: string[] = [];

  // Structural folders — explanation only, no fake "type" row.
  if (isStructuralFolder(item)) {
    return { description, paramLines };
  }

  if (kind) {
    const typeLabel = elementLabel(kind);
    pushLine(
      paramLines,
      t,
      "app.treeTipType",
      typeLabel && typeLabel !== kind ? `${typeLabel} (${kind})` : kind
    );
  }

  const id =
    attrLookup(attrs, "id") ||
    meta.modelId ||
    meta.materialId ||
    meta.textureId ||
    meta.useId ||
    (meta.styleScope === "class" ? meta.styleName || "" : "");
  pushLine(paramLines, t, "app.treeTipId", id);

  const className =
    meta.className ||
    attrLookup(attrs, "class") ||
    (meta.styleScope === "class" ? meta.styleName || "" : "");
  pushLine(paramLines, t, "app.treeTipClass", className);

  if (meta.groupRole) {
    pushNamed(paramLines, t, attrLabel("role"), meta.groupRole);
  }
  if (meta.modelMode) {
    pushNamed(paramLines, t, attrLabel("mode"), meta.modelMode);
  }
  if (meta.hrefGroupId) {
    pushNamed(paramLines, t, attrLabel("href"), `#${meta.hrefGroupId}`);
  }
  if (meta.textureFn) {
    pushNamed(paramLines, t, attrLabel("fn"), meta.textureFn);
  }
  if (meta.animHint) {
    pushNamed(paramLines, t, t("app.treeTipAnim"), meta.animHint);
  }
  if (meta.standardNamespace) {
    pushLine(paramLines, t, "app.treeTipNamespace", meta.standardNamespace);
  }
  if (meta.resourcePath) {
    pushLine(paramLines, t, "app.treeTipPath", meta.resourcePath);
  }

  // Geometry / schema params from nsdef (box → length/width/height, …).
  if (kind && kind !== "group") {
    const shown = new Set(["id", "class", "role", "mode", "href", "fn"]);
    let added = 0;
    for (const f of attrFields(kind)) {
      if (shown.has(f.name)) continue;
      const raw = attrLookup(attrs, f.name);
      if (!raw) continue;
      pushNamed(paramLines, t, attrLabel(f.name), raw);
      shown.add(f.name);
      added++;
      if (added >= MAX_PARAM_ATTRS) break;
    }
  }

  return { description, paramLines };
}

export function treeTipHasContent(content: TreeTipContent): boolean {
  return !!(content.description || content.paramLines.length);
}
