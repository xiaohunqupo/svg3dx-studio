import type {
  ConditionalChildren,
  NsdefAttr,
  NsdefAttrType,
  NsdefElement,
  NsdefShared,
  ParsedNsdef,
  StructureAllow,
  StructureRequire,
  StructureTemplate,
} from "@/nsdef/types";
import { NSDEF_NS, SVG_NS } from "@/nsdef/types";

const KNOWN_TYPES = new Set<string>([
  "string",
  "number",
  "boolean",
  "enum",
  "point",
  "vector",
  "matrix12",
  "path",
  "color",
  "href",
]);

function localName(el: Element): string {
  return el.localName || el.nodeName.replace(/^.*:/, "");
}

function attr(el: Element, name: string): string {
  return (el.getAttribute(name) ?? "").trim();
}

function splitTokens(s: string): string[] {
  if (!s.trim()) return [];
  return s.trim().split(/\s+/).filter(Boolean);
}

function childElements(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let n = parent.firstElementChild; n; n = n.nextElementSibling) {
    if (localName(n) === name) out.push(n);
  }
  return out;
}

function parseAttrs(el: Element): NsdefAttr[] {
  const out: NsdefAttr[] = [];
  for (const a of childElements(el, "attr")) {
    const name = attr(a, "name");
    if (!name) continue;
    const typeRaw = attr(a, "type") || "string";
    const type = (KNOWN_TYPES.has(typeRaw) ? typeRaw : "string") as NsdefAttrType;
    const use = attr(a, "use") === "required" ? "required" : "optional";
    const enumValues = splitTokens(attr(a, "enum"));
    const enumDisplays = splitTokens(attr(a, "enum-display"));
    const enumDisplaysZh = splitTokens(attr(a, "enum-display-zh"));
    const defaultValue = attr(a, "default") || undefined;
    out.push({
      name,
      type,
      use,
      enumValues: enumValues.length ? enumValues : undefined,
      enumDisplays: enumDisplays.length ? enumDisplays : undefined,
      enumDisplaysZh: enumDisplaysZh.length ? enumDisplaysZh : undefined,
      defaultValue,
      title: attr(a, "title") || undefined,
      titleZh: attr(a, "title-zh") || undefined,
      description: attr(a, "description") || undefined,
      descriptionZh: attr(a, "description-zh") || undefined,
    });
  }
  return out;
}

/** UI label for an enum token; falls back to the stored value. */
export function enumDisplayLabel(
  attr: {
    enumValues?: readonly string[];
    enumDisplays?: readonly string[];
    enumDisplaysZh?: readonly string[];
  },
  value: string,
  locale: string
): string {
  const i = attr.enumValues?.indexOf(value) ?? -1;
  if (i < 0) return value;
  if (locale === "zh") {
    const zh = attr.enumDisplaysZh?.[i];
    if (zh) return zh;
  }
  const en = attr.enumDisplays?.[i];
  return en || value;
}

/** Parse nsdef XML text into a structured table. */
export function parseNsdefXml(xml: string): ParsedNsdef {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const root = doc.documentElement;
  if (!root || localName(root) !== "nsdef") {
    throw new Error("nsdef: root <nsdef> missing");
  }

  const parentSets: Record<string, string[]> = {};
  for (const el of childElements(root, "parent-set")) {
    const name = attr(el, "name");
    if (!name) continue;
    parentSets[name] = splitTokens(attr(el, "parents"));
  }

  const shared: Record<string, NsdefShared> = {};
  for (const el of childElements(root, "shared")) {
    const name = attr(el, "name");
    if (!name) continue;
    shared[name] = { name, attrs: parseAttrs(el) };
  }

  const elements: Record<string, NsdefElement> = {};
  for (const el of childElements(root, "element")) {
    const name = attr(el, "name");
    if (!name) continue;
    const conditionalChildren: ConditionalChildren[] = [];
    for (const ch of childElements(el, "children")) {
      const whenAttr = attr(ch, "when-attr");
      const whenValue = attr(ch, "when-value");
      if (!whenAttr) continue;
      conditionalChildren.push({
        whenAttr,
        whenValue,
        children: splitTokens(ch.textContent ?? ""),
      });
    }
    const contentRaw = attr(el, "content");
    const content =
      contentRaw === "text" || contentRaw === "empty" ? contentRaw : undefined;
    const use = attr(el, "use") || undefined;
    elements[name] = {
      name,
      title: attr(el, "title") || undefined,
      titleZh: attr(el, "title-zh") || undefined,
      mount: splitTokens(attr(el, "mount")),
      defaultChildren: splitTokens(attr(el, "children") || "none"),
      conditionalChildren,
      extends: attr(el, "extends") || undefined,
      attrs: parseAttrs(el),
      content,
      use,
    };
  }

  const templates: StructureTemplate[] = [];
  for (const tpl of childElements(root, "template")) {
    const name = attr(tpl, "name");
    if (!name) continue;
    templates.push({
      name,
      title: attr(tpl, "title") || undefined,
      titleZh: attr(tpl, "title-zh") || undefined,
      requires: childElements(tpl, "require").map(parseRequire),
    });
  }

  return {
    uri: attr(root, "uri"),
    prefix: attr(root, "prefix"),
    version: attr(root, "version"),
    title: attr(root, "title"),
    titleZh: attr(root, "title-zh"),
    parentSets,
    shared,
    elements,
    templates,
  };
}

function parseRequire(el: Element): StructureRequire {
  const minRaw = attr(el, "min");
  const maxRaw = attr(el, "max");
  let min = 1;
  if (minRaw !== "") {
    const n = Number(minRaw);
    if (Number.isInteger(n) && n >= 0) min = n;
  }
  let max: number | null = null;
  if (maxRaw !== "" && maxRaw !== "*") {
    const n = Number(maxRaw);
    if (Number.isInteger(n) && n >= 0) max = n;
  }

  const uses: string[] = [];
  for (const u of childElements(el, "use")) {
    const href = attr(u, "href");
    if (href.startsWith("#") && href.length > 1) uses.push(href.slice(1));
  }

  const allow: StructureAllow[] = [];
  for (const a of childElements(el, "allow")) {
    const metadata = splitTokens(attr(a, "metadata"));
    const geometry = splitTokens(attr(a, "geometry"));
    if (!metadata.length && !geometry.length) continue;
    allow.push({
      ...(metadata.length ? { metadata } : {}),
      ...(geometry.length ? { geometry } : {}),
    });
  }

  return {
    kind: attr(el, "kind"),
    id: attr(el, "id") || undefined,
    idPattern: attr(el, "id-pattern") || undefined,
    role: attr(el, "role") || undefined,
    host: attr(el, "host") || undefined,
    mode: attr(el, "mode") || undefined,
    active: attr(el, "active") || undefined,
    min,
    max,
    uses,
    allow,
    children: childElements(el, "require").map(parseRequire),
  };
}

/** Match a document `id` against nsdef `require/@id-pattern` (`*` = one non-empty run). */
export function matchIdPattern(pattern: string, id: string): boolean {
  if (!pattern) return false;
  if (!pattern.includes("*")) return pattern === id;
  const parts = pattern.split("*");
  if (parts.length !== 2) return false;
  const [pre, post] = parts;
  if (!id.startsWith(pre) || !id.endsWith(post)) return false;
  const midLen = id.length - pre.length - post.length;
  return midLen > 0;
}

export function expandMountTokens(
  nsdef: ParsedNsdef,
  tokens: string[]
): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) {
    if (t.startsWith("#")) {
      const set = nsdef.parentSets[t.slice(1)];
      if (set) for (const p of set) out.add(p);
    } else {
      out.add(t);
    }
  }
  return out;
}

/** Resolved attrs including `extends` shared sets (own attrs win). */
export function resolvedAttrs(
  nsdef: ParsedNsdef,
  el: NsdefElement
): NsdefAttr[] {
  const map = new Map<string, NsdefAttr>();
  if (el.extends) {
    const sh = nsdef.shared[el.extends];
    if (sh) for (const a of sh.attrs) map.set(a.name, a);
  }
  for (const a of el.attrs) map.set(a.name, a);
  return [...map.values()];
}

export { SVG_NS, NSDEF_NS };
