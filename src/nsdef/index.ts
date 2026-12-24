/**
 * Draft 0.2 nsdef driver for Studio.
 * Source: bundled official nsdef (synced from sibling svg3dx).
 */

import { officialNsdef, OFFICIAL_STANDARD_NAMESPACE } from "@/standards/official";
import {
  expandMountTokens,
  parseNsdefXml,
  resolvedAttrs,
} from "@/nsdef/parse";
import { applyAttrOverlays } from "@/nsdef/overlays";
import type {
  NsdefAttrField,
  NsIdentity,
  NsdefElement,
  ParsedNsdef,
  StructureAllow,
  StructureRequire,
  StructureTemplate,
} from "@/nsdef/types";
import { S3DX_DRAFT_02, SVG_NS } from "@/nsdef/types";

let cached: ParsedNsdef | null = null;
let cachedSource: string | null = null;

/** Fixed core table for the Studio 0.2 exploration track. */
export function getCoreNsdef(): ParsedNsdef {
  const source = officialNsdef();
  if (!cached || cachedSource !== source) {
    cached = parseNsdefXml(source);
    cachedSource = source;
  }
  return cached;
}

/**
 * Self-closing `<s3dx:…/>` for a core leaf: writes every **required** attr
 * using nsdef `default` (or a type stub). Optional attrs are omitted so
 * hosts apply their when-omitted defaults.
 */
export function buildCoreLeafSnippet(localName: string): string | null {
  const nsdef = getCoreNsdef();
  const el = nsdef.elements[localName];
  if (!el) return null;
  const parts: string[] = [];
  for (const a of resolvedAttrs(nsdef, el)) {
    if (a.use !== "required") continue;
    let value = a.defaultValue;
    if (value == null || value === "") {
      if (a.type === "enum" && a.enumValues?.length) value = a.enumValues[0]!;
      else if (a.type === "boolean") value = "false";
      else if (a.type === "number") value = "0";
      else if (a.type === "href") value = "";
      else value = "";
    }
    const escaped = value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    parts.push(`${a.name}="${escaped}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  return `<s3dx:${localName}${attrText}/>`;
}

/** True when document xmlns:s3dx is the exploration driver URI. */
export function isDraft02Namespace(uri: string | null | undefined): boolean {
  return !!uri && (uri === S3DX_DRAFT_02 || uri === OFFICIAL_STANDARD_NAMESPACE);
}

export function identityToken(id: NsIdentity, nsdef: ParsedNsdef = getCoreNsdef()): string {
  if (id.uri === SVG_NS) return `svg:${id.local}`;
  if (id.uri === nsdef.uri || !id.uri) return id.local;
  if (id.uri.startsWith("urn:s3dx:")) return id.local;
  return `${id.local}`;
}

export function tokenToIdentity(
  token: string,
  nsdef: ParsedNsdef = getCoreNsdef()
): NsIdentity {
  if (token === "svg") return { uri: SVG_NS, local: "svg" };
  if (token.startsWith("svg:")) {
    return { uri: SVG_NS, local: token.slice(4) };
  }
  if (token.includes(":")) {
    const [p, local] = token.split(":", 2);
    if (p === nsdef.prefix) return { uri: nsdef.uri, local: local! };
  }
  return { uri: nsdef.uri, local: token };
}

export function elementOf(
  kindOrId: string | NsIdentity,
  nsdef: ParsedNsdef = getCoreNsdef()
): NsdefElement | null {
  // SVG locals can share a name with a core element (`path`, `text`).
  // `svg:path` / `svg:text` are section profile shapes, not those core elements.
  if (typeof kindOrId !== "string") {
    if (kindOrId.uri === SVG_NS) return null;
    return nsdef.elements[kindOrId.local] ?? null;
  }
  if (kindOrId === "svg" || kindOrId.startsWith("svg:")) return null;
  const bare = kindOrId.includes(":")
    ? kindOrId.split(":").pop()!
    : kindOrId;
  if (bare === "g") return null;
  return nsdef.elements[bare] ?? null;
}

/**
 * Effective structural children tokens for a parent, given current attrs
 * (for form conditions). Missing form → default @children.
 */
export function effectiveChildren(
  kindOrId: string | NsIdentity,
  attrs: Record<string, string> = {},
  nsdef: ParsedNsdef = getCoreNsdef()
): string[] {
  // Host svg:g — synthetic children from mount rules + self-nest.
  const token =
    typeof kindOrId === "string"
      ? kindOrId
      : identityToken(kindOrId, nsdef);
  if (token === "svg:g" || token === "g") {
    return hostSvgGChildren(nsdef);
  }

  const el = elementOf(kindOrId, nsdef);
  if (!el) return ["none"];

  for (const block of el.conditionalChildren) {
    const cur = (attrs[block.whenAttr] ?? "").trim();
    if (cur === block.whenValue) return [...block.children];
  }
  return [...el.defaultChildren];
}

function hostSvgGChildren(nsdef: ParsedNsdef): string[] {
  const out = new Set<string>(["svg:g"]);
  for (const el of Object.values(nsdef.elements)) {
    if (isAnimationName(el.name)) continue;
    const mounts = expandMountTokens(nsdef, el.mount);
    if (mounts.has("svg:g") || mounts.has("#assembly")) {
      // #assembly already expanded — check svg:g membership
    }
    const expanded = expandMountTokens(nsdef, el.mount);
    if (expanded.has("svg:g")) out.add(el.name);
  }
  // Also anything that mounts via #assembly (includes svg:g)
  for (const el of Object.values(nsdef.elements)) {
    if (isAnimationName(el.name)) continue;
    const expanded = expandMountTokens(nsdef, el.mount);
    if (expanded.has("svg:g")) out.add(el.name);
  }
  return [...out];
}

function isAnimationName(name: string): boolean {
  return name === "animate" || name === "animateTransform";
}

/**
 * Structural mount check (animations use {@link canMountAnimation}).
 */
export function canMount(
  childKind: string | NsIdentity,
  parentKind: string | NsIdentity,
  parentAttrs: Record<string, string> = {},
  nsdef: ParsedNsdef = getCoreNsdef()
): boolean {
  const childTok =
    typeof childKind === "string"
      ? childKind
      : identityToken(childKind, nsdef);
  const parentTok =
    typeof parentKind === "string"
      ? parentKind
      : identityToken(parentKind, nsdef);

  // Nested svg:g
  if (
    (childTok === "svg:g" || childTok === "g") &&
    (parentTok === "svg:g" || parentTok === "g")
  ) {
    return true;
  }

  const childEl = elementOf(childTok, nsdef);
  if (!childEl) {
    // SVG shape under section
    if (childTok.startsWith("svg:") && elementOf(parentTok, nsdef)?.name === "section") {
      const kids = effectiveChildren(parentTok, parentAttrs, nsdef);
      return kids.includes(childTok);
    }
    return false;
  }
  if (isAnimationName(childEl.name)) return false;

  const mounts = expandMountTokens(nsdef, childEl.mount);
  const parentKey =
    parentTok === "g" ? "svg:g" : parentTok.startsWith("svg:") ? parentTok : parentTok;

  if (!mounts.has(parentKey) && !(parentKey === "svg:g" && mounts.has("svg:g"))) {
    // local parent element name
    const parentLocal = parentKey.includes(":")
      ? parentKey.split(":").pop()!
      : parentKey;
    if (!mounts.has(parentLocal)) return false;
  }

  const kids = effectiveChildren(parentTok, parentAttrs, nsdef);
  if (kids.length === 1 && kids[0] === "none") return false;
  if (kids.includes("*")) {
    return mounts.has(parentKey) || mounts.has(parentKey.split(":").pop()!);
  }
  const childLocal = childEl.name;
  return (
    kids.includes(childLocal) ||
    kids.includes(childTok) ||
    kids.includes(`s3dx:${childLocal}`)
  );
}

/** Animation insert: only consult animate* mount lists. */
export function canMountAnimation(
  animKind: "animate" | "animateTransform",
  parentKind: string | NsIdentity,
  nsdef: ParsedNsdef = getCoreNsdef()
): boolean {
  const el = nsdef.elements[animKind];
  if (!el) return false;
  const mounts = expandMountTokens(nsdef, el.mount);
  const parentTok =
    typeof parentKind === "string"
      ? parentKind
      : identityToken(parentKind, nsdef);
  const key = parentTok === "g" ? "svg:g" : parentTok;
  const local = key.includes(":") ? key.split(":").pop()! : key;
  return mounts.has(key) || mounts.has(local);
}

/** Structural leaf: effective children is `none` (no form override to a list). */
export function isLeaf(
  kindOrId: string | NsIdentity,
  attrs: Record<string, string> = {},
  nsdef: ParsedNsdef = getCoreNsdef()
): boolean {
  const token =
    typeof kindOrId === "string"
      ? kindOrId
      : identityToken(kindOrId, nsdef);
  if (token === "svg:g" || token === "g") return false;
  const kids = effectiveChildren(kindOrId, attrs, nsdef);
  return kids.length === 1 && kids[0] === "none";
}

/**
 * Attr fields for inspector: nsdef types + studio overlays.
 * Excludes appearance/transform shared fields when `geometryOnly` (default).
 */
export function attrFields(
  kind: string,
  opts?: { includeSharedDrawable?: boolean }
): NsdefAttrField[] {
  const nsdef = getCoreNsdef();
  const el = nsdef.elements[kind];
  if (!el) return [];
  const attrs = resolvedAttrs(nsdef, el);
  const includeShared = opts?.includeSharedDrawable === true;
  const skip = new Set(
    includeShared
      ? []
      : ["id", "class", "fill", "material", "opacity", "s3dx:transform"]
  );
  const fields: NsdefAttrField[] = [];
  for (const a of attrs) {
    if (skip.has(a.name)) continue;
    fields.push({
      name: a.name,
      attrType: a.type,
      enumValues: a.enumValues,
      enumDisplays: a.enumDisplays,
      enumDisplaysZh: a.enumDisplaysZh,
      boolean: a.type === "boolean",
      pointAttr: a.type === "point",
      placeholder: a.defaultValue,
      required: a.use === "required",
      title: a.title,
      titleZh: a.titleZh,
      description: a.description,
      descriptionZh: a.descriptionZh,
    });
  }
  return applyAttrOverlays(kind, fields);
}

/** Locale-aware element title from the core nsdef (`title` / `title-zh`). */
export function nsdefElementTitle(kind: string | undefined, locale: string): string {
  const key = kind?.trim();
  if (!key) return "";
  const el = getCoreNsdef().elements[key];
  if (!el) return "";
  if (locale === "zh" && el.titleZh?.trim()) return el.titleZh.trim();
  return el.title?.trim() || "";
}

/**
 * Locale-aware attr meaning from the core nsdef (element + extends shared).
 * Falls back to any shared set that declares the name (e.g. drawable / animTiming).
 */
export function nsdefAttrDescription(
  kind: string | undefined,
  name: string,
  locale: string
): string {
  const attrName = name.trim();
  if (!attrName) return "";
  const nsdef = getCoreNsdef();
  const pick = (description?: string, descriptionZh?: string): string => {
    if (locale === "zh" && descriptionZh?.trim()) return descriptionZh.trim();
    return description?.trim() || "";
  };
  if (kind?.trim()) {
    const el = nsdef.elements[kind.trim()];
    if (el) {
      const hit = resolvedAttrs(nsdef, el).find((a) => a.name === attrName);
      if (hit) {
        const text = pick(hit.description, hit.descriptionZh);
        if (text) return text;
      }
    }
  }
  for (const sh of Object.values(nsdef.shared)) {
    const hit = sh.attrs.find((a) => a.name === attrName);
    if (hit) {
      const text = pick(hit.description, hit.descriptionZh);
      if (text) return text;
    }
  }
  return "";
}

/** Appearance fields from drawable shared set. */
export function appearanceFields(): NsdefAttrField[] {
  const nsdef = getCoreNsdef();
  const sh = nsdef.shared.drawable;
  if (!sh) return [];
  return sh.attrs
    .filter((a) => ["fill", "material", "opacity"].includes(a.name))
    .map((a) => ({
      name: a.name,
      attrType: a.type,
      placeholder: a.defaultValue,
      required: a.use === "required",
      title: a.title,
      titleZh: a.titleZh,
      description: a.description,
      descriptionZh: a.descriptionZh,
    }));
}

export function transformFields(): NsdefAttrField[] {
  const nsdef = getCoreNsdef();
  const a = nsdef.shared.drawable?.attrs.find(
    (x) => x.name === "s3dx:transform"
  );
  return [
    {
      name: "s3dx:transform",
      attrType: a?.type ?? "matrix12",
      placeholder: a?.defaultValue ?? "1 0 0 0 1 0 0 0 1 0 0 0",
      required: a?.use === "required",
      title: a?.title,
      titleZh: a?.titleZh,
      description: a?.description,
      descriptionZh: a?.descriptionZh,
    },
  ];
}

/** Local element names declared in the core table. */
export function coreElementNames(nsdef: ParsedNsdef = getCoreNsdef()): string[] {
  return Object.keys(nsdef.elements);
}

/** Insertable structural children under a parent (no animations). */
export function insertableChildren(
  parentKind: string | NsIdentity,
  parentAttrs: Record<string, string> = {},
  nsdef: ParsedNsdef = getCoreNsdef()
): string[] {
  const kids = effectiveChildren(parentKind, parentAttrs, nsdef);
  if (kids.length === 1 && kids[0] === "none") return [];
  if (kids.includes("*")) {
    const parentTok =
      typeof parentKind === "string"
        ? parentKind
        : identityToken(parentKind, nsdef);
    const parentKey = parentTok === "g" ? "svg:g" : parentTok;
    const parentLocal = parentKey.includes(":")
      ? parentKey.split(":").pop()!
      : parentKey;
    return Object.values(nsdef.elements)
      .filter((el) => !isAnimationName(el.name))
      .filter((el) => {
        const mounts = expandMountTokens(nsdef, el.mount);
        return mounts.has(parentKey) || mounts.has(parentLocal);
      })
      .map((el) => el.name);
  }
  return kids.filter((k) => k !== "none" && k !== "*");
}

export type {
  ParsedNsdef,
  NsIdentity,
  NsdefAttrField,
  NsdefElement,
  StructureTemplate,
  StructureRequire,
  StructureAllow,
};
export { matchIdPattern, enumDisplayLabel } from "@/nsdef/parse";
export {
  S3DX_DRAFT_02,
  SVG_NS,
  isExprCapableAttrType,
  EXPR_CAPABLE_ATTR_TYPES,
} from "@/nsdef/types";
