/**
 * Sync vendor standards into document source: root `xmlns:prefix` + optional
 * document-level `<metadata><prefix:profile …/></metadata>` (spec §9).
 */

import type { RegistryEntry } from "@/standards/types";
import { ensureSvgShell } from "@/utils/svgEdit";

function lineEnding(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function findRootSvgOpen(svg: string): {
  start: number;
  end: number;
  attrs: string;
  selfClosing: boolean;
} | null {
  const m = /<svg\b([^>]*)\/?>/i.exec(svg);
  if (!m) return null;
  const full = m[0];
  return {
    start: m.index,
    end: m.index + full.length,
    attrs: m[1] ?? "",
    selfClosing: /\/\s*>$/.test(full),
  };
}

function parseAttrMap(attrs: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrs))) {
    out[m[1]!] = m[2] ?? m[3] ?? "";
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeAttrValue(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/**
 * Prefer the whitespace that already separates attributes (often `\n     `),
 * so new `xmlns:*` keeps the original multi-line root tag layout.
 */
function attrSeparator(attrs: string): string {
  const gaps: string[] = [];
  const re = /([A-Za-z_:][\w:.-]*)\s*=\s*(?:"[^"]*"|'[^']*')/g;
  let m: RegExpExecArray | null;
  let prevEnd = 0;
  while ((m = re.exec(attrs))) {
    if (prevEnd > 0) gaps.push(attrs.slice(prevEnd, m.index));
    prevEnd = m.index + m[0].length;
  }
  for (let i = gaps.length - 1; i >= 0; i--) {
    const gap = gaps[i]!;
    if (/\n/.test(gap)) return gap;
  }
  const leadingNl = /^\s*\n[ \t]*/.exec(attrs);
  if (leadingNl) return leadingNl[0].replace(/^[^\n]*/, "");
  return " ";
}

/**
 * Patch one root attribute in place — never rewrite the whole attr list, so
 * multi-line `<svg …>` formatting is preserved.
 */
function patchRootAttr(
  content: string,
  name: string,
  value: string | null
): string {
  const open = findRootSvgOpen(content);
  if (!open) return content;

  const nameEsc = escapeRegExp(name);
  const attrRe = new RegExp(
    `(\\s*)${nameEsc}\\s*=\\s*(?:"[^"]*"|'[^']*')`,
    "i"
  );
  let newAttrs = open.attrs;

  if (value === null || !value.trim()) {
    if (!attrRe.test(newAttrs)) return content;
    newAttrs = newAttrs.replace(attrRe, "");
  } else {
    const escaped = escapeAttrValue(value.trim());
    if (attrRe.test(newAttrs)) {
      newAttrs = newAttrs.replace(attrRe, `$1${name}="${escaped}"`);
    } else {
      const sep = attrSeparator(newAttrs);
      const trimmed = newAttrs.replace(/\s+$/, "");
      const leading =
        trimmed.length === 0 || /^\s/.test(trimmed) ? "" : sep.startsWith("\n") ? "" : " ";
      // If attrs are empty, use a single space; if multi-line, append with sep.
      if (!trimmed) {
        newAttrs = ` ${name}="${escaped}"`;
      } else if (/\n/.test(sep)) {
        newAttrs = `${trimmed}${sep}${name}="${escaped}"`;
      } else {
        newAttrs = `${trimmed}${leading || " "}${name}="${escaped}"`;
      }
    }
  }

  const newOpen = open.selfClosing
    ? `<svg${newAttrs}/>`
    : `<svg${newAttrs}>`;
  return content.slice(0, open.start) + newOpen + content.slice(open.end);
}

/** Prefer registry `prefix`; else sanitize vendor to an NCName-ish token. */
export function resolveStandardPrefix(entry: RegistryEntry): string {
  const fromEntry = entry.prefix?.trim();
  if (fromEntry && /^[A-Za-z_][\w.-]*$/.test(fromEntry)) return fromEntry;
  const vendor = entry.vendor.trim().replace(/[^A-Za-z0-9_.-]+/g, "");
  if (vendor && /^[A-Za-z_]/.test(vendor)) return vendor;
  if (vendor) return `ns_${vendor}`;
  return "vendor";
}

function profileVersion(entry: RegistryEntry): string {
  const m = /:(\d+(?:\.\d+)*)\s*$/.exec(entry.namespace.trim());
  return m?.[1] ?? "1.0";
}

function profileSpecPath(entry: RegistryEntry): string {
  const spec = entry.spec.trim().replace(/^\/+/, "");
  if (!spec) return "";
  if (/^namespaces\//i.test(spec)) return spec;
  return `namespaces/${spec}`;
}

export type RootNamespaceBinding = {
  prefix: string;
  namespace: string;
};

/** List non-default `xmlns:prefix` bindings on the root `<svg>`. */
export function listRootNamespaceBindings(
  content: string
): RootNamespaceBinding[] {
  const open = findRootSvgOpen(content);
  if (!open) return [];
  const map = parseAttrMap(open.attrs);
  const out: RootNamespaceBinding[] = [];
  for (const [name, value] of Object.entries(map)) {
    const m = /^xmlns:(.+)$/i.exec(name);
    if (!m) continue;
    const prefix = m[1]!;
    const namespace = value.trim();
    if (!namespace) continue;
    out.push({ prefix, namespace });
  }
  return out;
}

function findDocumentMetadataBlock(
  content: string
): { start: number; end: number; openTag: string; inner: string } | null {
  const open = findRootSvgOpen(content);
  if (!open || open.selfClosing) return null;
  // First direct-ish <metadata>…</metadata> after root open (document-level).
  const after = content.slice(open.end);
  const m = /(<metadata\b[^>]*>)([\s\S]*?)<\/metadata>/i.exec(after);
  if (!m) return null;
  // Reject if something other than whitespace/comments appears before it
  // at a nested depth — keep simple: must be among the first root children.
  const before = after.slice(0, m.index);
  if (/<(?!\/?(?:\?|--|!))/.test(before.replace(/<!--[\s\S]*?-->/g, ""))) {
    // There is a real element before metadata — still allow if metadata is
    // early; only skip when a non-metadata element clearly precedes it.
    const firstEl = /<([A-Za-z_][\w:.-]*)\b/.exec(
      before.replace(/<!--[\s\S]*?-->/g, "")
    );
    if (firstEl && localName(firstEl[1]!) !== "metadata") {
      // Document-level metadata should be near the top; if defs/model came
      // first we still insert a new block rather than reuse nested ones.
      return null;
    }
  }
  let start = open.end + m.index;
  const end = start + m[0].length;
  // Include same-line indent before `<metadata` so removal does not leave orphan spaces.
  while (start > open.end && /[ \t]/.test(content[start - 1]!)) start -= 1;
  return { start, end, openTag: m[1]!, inner: m[2] ?? "" };
}

function localName(raw: string): string {
  const i = raw.indexOf(":");
  return (i >= 0 ? raw.slice(i + 1) : raw).toLowerCase();
}

function upsertDocumentProfile(
  content: string,
  prefix: string,
  entry: RegistryEntry
): string {
  const nl = lineEnding(content);
  const version = profileVersion(entry);
  const spec = profileSpecPath(entry);
  const profileAttrs = [
    `version="${version}"`,
    spec ? `spec="${spec.replace(/"/g, "&quot;")}"` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const profileTag = `<${prefix}:profile ${profileAttrs}/>`;

  const block = findDocumentMetadataBlock(content);
  if (block) {
    const profileRe = new RegExp(
      `<${escapeRegExp(prefix)}:profile\\b[^>]*\\/?>`,
      "i"
    );
    let inner = block.inner;
    if (profileRe.test(inner)) {
      inner = inner.replace(profileRe, profileTag);
    } else {
      const trimmed = inner.replace(/^\s*/, "");
      inner = `${nl}    ${profileTag}${trimmed ? trimmed : nl + "  "}`;
    }
    const replacement = `${block.openTag}${inner}</metadata>`;
    return content.slice(0, block.start) + replacement + content.slice(block.end);
  }

  const open = findRootSvgOpen(content);
  if (!open || open.selfClosing) return content;
  const insert = `${nl}  <metadata>${nl}    ${profileTag}${nl}  </metadata>`;
  return content.slice(0, open.end) + insert + content.slice(open.end);
}

function removeDocumentProfile(content: string, prefix: string): string {
  const block = findDocumentMetadataBlock(content);
  if (!block) return content;
  const profileRe = new RegExp(
    `\\s*<${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:profile\\b[^>]*\\/?>\\s*`,
    "gi"
  );
  const inner = block.inner.replace(profileRe, "");
  if (!inner.trim()) {
    // Drop the whole indented block and the newline that introduced it;
    // keep the following sibling's leading newline (`\n  <defs>`).
    let start = block.start;
    const end = block.end;
    if (content.slice(start - 2, start) === "\r\n") start -= 2;
    else if (content[start - 1] === "\n") start -= 1;
    return content.slice(0, start) + content.slice(end);
  }
  const replacement = `${block.openTag}${inner}</metadata>`;
  return content.slice(0, block.start) + replacement + content.slice(block.end);
}

/**
 * Declare a vendor standard on the document root and ensure a profile stub
 * under document-level `<metadata>`.
 */
export function introduceVendorStandard(
  content: string,
  entry: RegistryEntry
): string {
  // Empty editor has no `<svg>` root — same bootstrap as add-group / add-model.
  const base = ensureSvgShell(content);
  const prefix = resolveStandardPrefix(entry);
  const xmlnsName = `xmlns:${prefix}`;
  let next = patchRootAttr(base, xmlnsName, entry.namespace);
  next = upsertDocumentProfile(next, prefix, entry);
  return next;
}

/** Prefixes that are never treated as removable vendor standards. */
export function isReservedXmlPrefix(prefix: string): boolean {
  const p = prefix.trim().toLowerCase();
  return (
    p === "s3dx" ||
    p === "svg" ||
    p === "xml" ||
    p === "xmlns" ||
    p === "xlink"
  );
}

/** Core / official bindings that must stay on the document root. */
export function isCoreNamespaceBinding(binding: RootNamespaceBinding): boolean {
  const ns = binding.namespace.trim().toLowerCase();
  if (binding.prefix.toLowerCase() === "s3dx") return true;
  if (ns.startsWith("urn:s3dx:")) return true;
  if (ns === "http://www.w3.org/2000/svg") return true;
  if (ns === "http://www.w3.org/1999/xlink") return true;
  return isReservedXmlPrefix(binding.prefix);
}

/**
 * Count elements / attributes that use `prefix:` (excluding root `xmlns:prefix`).
 * Used when asking whether to strip standard-defined node data on remove.
 */
export function countVendorPrefixedNodes(
  content: string,
  prefix: string
): number {
  const esc = escapeRegExp(prefix.trim());
  if (!esc) return 0;
  let count = 0;
  const openTag = new RegExp(`<${esc}:[\\w.-]+\\b`, "gi");
  const attr = new RegExp(
    `(?:^|\\s)${esc}:[\\w.-]+\\s*=\\s*(?:"[^"]*"|'[^']*')`,
    "gi"
  );
  count += content.match(openTag)?.length ?? 0;
  // Attributes on other elements (not xmlns:prefix on root).
  for (const m of content.matchAll(attr)) {
    const token = m[0]!.trim();
    if (/^xmlns:/i.test(token)) continue;
    count += 1;
  }
  return count;
}

/** Count `prefix:*` usage excluding document `<prefix:profile>` stubs. */
export function countVendorBodyUsage(content: string, prefix: string): number {
  const total = countVendorPrefixedNodes(content, prefix);
  if (total === 0) return 0;
  const esc = escapeRegExp(prefix.trim());
  const profiles =
    content.match(new RegExp(`<${esc}:profile\\b`, "gi"))?.length ?? 0;
  return Math.max(0, total - profiles);
}

/** Collect element/attribute prefixes used in the document body. */
export function collectUsedXmlPrefixes(content: string): Set<string> {
  const out = new Set<string>();
  for (const m of content.matchAll(/<\/?([A-Za-z_][\w.-]*):[\w.-]+\b/g)) {
    out.add(m[1]!);
  }
  for (const m of content.matchAll(
    /(?:^|\s)([A-Za-z_][\w.-]*):[\w.-]+\s*=\s*(?:"[^"]*"|'[^']*')/g
  )) {
    const prefix = m[1]!;
    if (prefix.toLowerCase() === "xmlns") continue;
    out.add(prefix);
  }
  return out;
}

export type StandardOptimizeStats = {
  removedOrphanStandardNodes: number;
  removedUnusedStandards: number;
};

/**
 * Strip `prefix:*` markup whose prefix is not declared on the root `<svg>`.
 * Typical leftovers after unbinding a vendor standard without stripping nodes.
 */
export function removeOrphanStandardNodes(content: string): {
  content: string;
  removed: number;
} {
  const declared = new Set(
    listRootNamespaceBindings(content).map((b) => b.prefix.toLowerCase())
  );
  let out = content;
  let removed = 0;
  for (const prefix of collectUsedXmlPrefixes(out)) {
    if (isReservedXmlPrefix(prefix) || declared.has(prefix.toLowerCase()))
      continue;
    const before = countVendorPrefixedNodes(out, prefix);
    if (before === 0) continue;
    out = stripVendorPrefixedMarkup(out, prefix);
    out = removeDocumentProfile(out, prefix);
    removed += before;
  }
  return { content: out, removed };
}

/**
 * Drop vendor `xmlns:prefix` (+ metadata profile) with no body usage.
 * Does not remove official `s3dx` / SVG / xlink bindings.
 */
export function removeUnusedStandards(content: string): {
  content: string;
  removed: number;
} {
  let out = content;
  let removed = 0;
  for (const binding of listRootNamespaceBindings(out)) {
    if (isCoreNamespaceBinding(binding)) continue;
    if (countVendorBodyUsage(out, binding.prefix) > 0) continue;
    out = removeDocumentProfile(out, binding.prefix);
    out = patchRootAttr(out, `xmlns:${binding.prefix}`, null);
    removed += 1;
  }
  return { content: out, removed };
}

/**
 * Remove elements and attributes in the vendor prefix, then clean empty
 * `<metadata>` wrappers left behind.
 */
export function stripVendorPrefixedMarkup(
  content: string,
  prefix: string
): string {
  const rawPrefix = prefix.trim();
  if (!rawPrefix) return content;
  const esc = escapeRegExp(rawPrefix);
  let out = content;
  let guard = 0;
  while (guard++ < 64) {
    const before = out;
    // Self-closing (allows multiline attrs and space before />).
    out = out.replace(
      new RegExp(`<${esc}:[\\w.-]+\\b[^>]*?\\/\\s*>`, "gi"),
      ""
    );
    // Paired tags whose body has no nested same-prefix element opens.
    out = out.replace(
      new RegExp(
        `<${esc}:([\\w.-]+)\\b[^>]*>(?:(?!<${esc}:)[\\s\\S])*?<\\/${esc}:\\1\\s*>`,
        "gi"
      ),
      ""
    );
    if (out === before) break;
  }
  // Prefixed attributes on foreign elements (not xmlns:prefix).
  out = out.replace(
    new RegExp(`\\s+${esc}:[\\w.-]+\\s*=\\s*(?:"[^"]*"|'[^']*')`, "gi"),
    ""
  );
  // Drop empty metadata blocks (and their leading newline/indent).
  out = out.replace(/\n?[ \t]*<metadata\b[^>]*>\s*<\/metadata>/gi, "");
  return out;
}

export type RemoveVendorStandardOptions = {
  /** Also strip `prefix:*` elements/attributes from the document body. */
  stripNodes?: boolean;
};

/**
 * Unbind a vendor standard from the document.
 * - Always drops root `xmlns:prefix` when it matches this namespace.
 * - Only when `stripNodes` is true: remove `prefix:*` elements/attrs (incl. profile).
 */
export function removeVendorStandard(
  content: string,
  entry: Pick<RegistryEntry, "namespace" | "prefix" | "vendor">,
  options: RemoveVendorStandardOptions = {}
): string {
  const prefix = resolveStandardPrefix(entry as RegistryEntry);
  let next = content;
  if (options.stripNodes) {
    next = stripVendorPrefixedMarkup(next, prefix);
    next = removeDocumentProfile(next, prefix);
  }
  const xmlnsName = `xmlns:${prefix}`;
  // Only remove xmlns if it still points at this namespace (or is empty).
  const open = findRootSvgOpen(next);
  const map = open ? parseAttrMap(open.attrs) : {};
  const current = map[xmlnsName]?.trim();
  if (!current || current === entry.namespace) {
    next = patchRootAttr(next, xmlnsName, null);
  }
  return next;
}
