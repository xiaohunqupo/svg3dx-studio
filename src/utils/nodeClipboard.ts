/**
 * In-memory node clipboard for Studio tree copy / cut / paste.
 * Paste inserts as the last child of the selected (or menu) path — no parent
 * fallback when the anchor cannot host the clipboard payload.
 */

import {
  canMount,
  canMountAnimation,
  effectiveChildren,
  elementOf,
} from "@/nsdef/index";
import {
  findRangeForTreePath,
  insertXmlAfterPath,
  insertXmlAtPath,
  isSyntheticTreePath,
  listChildOpensAtPath,
  nodeKindAtPath,
  parseTreePath,
  readAttrsAtPath,
} from "@/utils/nodeXmlEdit";
import {
  allocateElementId,
  collectElementIds,
} from "@/utils/svgEdit";

/** Clipboard family derived from the copied tree path. */
export type NodeClipboardSlot =
  | "defs-group"
  | "defs-child"
  | "model"
  | "use"
  | "material"
  | "texture"
  | "anim";

export type NodeClipboardPayload = {
  xml: string;
  /** Root element local name (e.g. `g`, `box`, `model`). */
  kind: string;
  slot: NodeClipboardSlot;
};

const SECTION_ROOTS = new Set([
  "defs",
  "models",
  "materials",
  "textures",
  "animations",
]);

let clipboard: NodeClipboardPayload | null = null;
let clipboardEpoch = 0;

/** Normalize tree / clipboard kinds to nsdef mount tokens. */
function pasteKindToken(kind: string): string {
  const k = kind.trim();
  if (!k) return k;
  if (k === "group" || k === "g") return "svg:g";
  if (k.toLowerCase() === "animatetransform") return "animateTransform";
  return k;
}

/**
 * Whether `childKind` may be inserted under `parentKind`, matching Add Child
 * (nsdef `canMount` / `canMountAnimation`). Unknown vendor locals stay allowed
 * on open hosts (`svg:g` or `children="*"`) so copy/paste of extension nodes
 * is not blocked when only the core nsdef is loaded.
 */
function canPasteChildOnto(
  childKind: string,
  parentKind: string,
  parentAttrs: Record<string, string> = {}
): boolean {
  const child = pasteKindToken(childKind);
  const parent = pasteKindToken(parentKind);
  if (!child || !parent) return false;

  if (child === "animate" || child === "animateTransform") {
    return canMountAnimation(child, parent);
  }

  if (canMount(child, parent, parentAttrs)) return true;

  // Known core element rejected by canMount → deny (e.g. section under g).
  if (child === "svg:g" || elementOf(child)) return false;

  // Unknown / vendor: only onto open structural hosts.
  const kids = effectiveChildren(parent, parentAttrs);
  return parent === "svg:g" || kids.includes("*");
}

export function getClipboard(): NodeClipboardPayload | null {
  return clipboard;
}

export function getClipboardEpoch(): number {
  return clipboardEpoch;
}

export function clearClipboard(): void {
  clipboard = null;
  clipboardEpoch += 1;
}

export function setClipboard(payload: NodeClipboardPayload): void {
  clipboard = payload;
  clipboardEpoch += 1;
}

/** Slot for an entity tree path, or null when the path is not copyable. */
export function slotFromPath(path: string): NodeClipboardSlot | null {
  if (!path || SECTION_ROOTS.has(path)) return null;
  if (path.startsWith("style:") || path.startsWith("standard:")) return null;
  if (path.startsWith("resource:") || path.startsWith("resources")) return null;

  if (path.startsWith("model:")) {
    const loc = parseTreePath(path);
    if (!loc || loc.kind !== "model") return null;
    return loc.useIndex !== undefined ? "use" : "model";
  }
  if (path.startsWith("material:")) return "material";
  if (path.startsWith("texture:")) return "texture";
  if (path.startsWith("anim:")) return "anim";
  if (path.startsWith("defs:")) {
    const loc = parseTreePath(path);
    if (!loc || loc.kind !== "group") return null;
    return loc.indices.length === 0 ? "defs-group" : "defs-child";
  }
  return null;
}

/** Slot accepted when pasting onto a section root (Add/More row). */
export function sectionPasteSlot(section: string): NodeClipboardSlot | null {
  switch (section) {
    case "defs":
      return "defs-group";
    case "models":
      return "model";
    case "materials":
      return "material";
    case "textures":
      return "texture";
    case "animations":
      return "anim";
    default:
      return null;
  }
}

/**
 * Parent path that would receive a sibling duplicate of `path`, or a section
 * root (`defs` / `models` / …). Null when the path cannot be duplicated in place.
 */
export function clipboardParentPath(path: string): string | null {
  if (!path || SECTION_ROOTS.has(path)) return null;
  if (isSyntheticTreePath(path)) return null;
  if (path.startsWith("defs:")) {
    const loc = parseTreePath(path);
    if (!loc || loc.kind !== "group") return null;
    if (loc.indices.length === 0) return "defs";
    const parentIdx = loc.indices.slice(0, -1);
    if (!parentIdx.length) return `defs:${loc.groupId}`;
    return `defs:${loc.groupId}.${parentIdx.join(".")}`;
  }
  if (path.startsWith("model:")) {
    const loc = parseTreePath(path);
    if (!loc || loc.kind !== "model") return null;
    if (loc.useIndex !== undefined) return `model:${loc.modelId}`;
    return "models";
  }
  if (path.startsWith("material:")) return "materials";
  if (path.startsWith("texture:")) return "textures";
  if (path.startsWith("anim:")) return "animations";
  return null;
}

/**
 * True when `path` can be duplicated as the next sibling under its parent.
 * Nested children are gated by the same nsdef mount rules as Add Child — so
 * leaves / closed hosts that cannot accept another of this kind stay off.
 */
export function canDuplicateAt(path: string, content: string): boolean {
  const slot = slotFromPath(path);
  if (!slot || !content) return false;
  const parent = clipboardParentPath(path);
  if (!parent) return false;

  if (SECTION_ROOTS.has(parent)) {
    if (parent === "defs") return slot === "defs-group";
    return sectionPasteSlot(parent) === slot;
  }

  const parentLoc = parseTreePath(parent);
  if (parentLoc?.kind === "model" && parentLoc.useIndex === undefined) {
    return slot === "use";
  }

  if (parentLoc?.kind === "group" || parent.startsWith("defs:")) {
    if (slot !== "defs-group" && slot !== "defs-child") return false;
    const xml = extractNodeXml(content, path);
    if (!xml) return false;
    const info = nodeKindAtPath(content, parent);
    if (!info) return false;
    // Top-level `<g>` parent — treat as svg:g.
    const parentKind =
      parentLoc?.kind === "group" && parentLoc.indices.length === 0
        ? "svg:g"
        : info.kind;
    const attrs = readAttrsAtPath(content, parent) ?? {};
    return canPasteChildOnto(rootTagKind(xml), parentKind, attrs);
  }

  return false;
}

/**
 * Insert a remapped clone of `path` immediately after it. Does not touch the
 * in-memory clipboard.
 */
export function duplicateNodeAt(
  content: string,
  path: string
): PasteResult | null {
  if (!canDuplicateAt(path, content)) return null;
  const slot = slotFromPath(path);
  const xmlRaw = extractNodeXml(content, path);
  if (!slot || !xmlRaw) return null;
  const remapped = remapSnippetIds(xmlRaw, content);
  const xml = ensureTrailingNl(
    remapped.xml,
    content.includes("\r\n") ? "\r\n" : "\n"
  );
  const next = insertXmlAfterPath(content, path, xml);
  if (!next) return null;
  return {
    content: next,
    selectPath: selectPathAfterDuplicate(path, remapped.rootId, slot),
  };
}

function selectPathAfterDuplicate(
  path: string,
  rootId: string,
  slot: NodeClipboardSlot
): string {
  if (rootId) {
    if (slot === "defs-group") return `defs:${rootId}`;
    if (slot === "model") return `model:${rootId}`;
    if (slot === "material") return `material:${rootId}`;
    if (slot === "texture") return `texture:${rootId}`;
  }
  const dotted = /^(.*)\.(\d+)$/.exec(path);
  if (dotted) return `${dotted[1]}.${Number(dotted[2]) + 1}`;
  if (path.startsWith("anim:")) {
    const n = Number(path.slice("anim:".length));
    if (Number.isFinite(n)) return `anim:${n + 1}`;
  }
  return path;
}

/**
 * True when `anchorPath` can host `payload` as a **child** (last child insert).
 * Pass `content` so nested hosts can be checked with nsdef mount rules.
 */
export function canPasteAt(
  anchorPath: string,
  payload: NodeClipboardPayload | null = clipboard,
  content?: string
): boolean {
  if (!payload || !anchorPath) return false;
  if (SECTION_ROOTS.has(anchorPath)) {
    return sectionPasteSlot(anchorPath) === payload.slot;
  }

  const loc = parseTreePath(anchorPath);
  if (loc?.kind === "model" && loc.useIndex === undefined) {
    return payload.slot === "use";
  }

  if (loc?.kind === "group") {
    if (payload.slot !== "defs-group" && payload.slot !== "defs-child") {
      return false;
    }
    // Top-level `<g>` under defs — same mount rules as Add Child on svg:g.
    if (loc.indices.length === 0) {
      return canPasteChildOnto(payload.kind, "svg:g");
    }
    if (!content) return false;
    const info = nodeKindAtPath(content, anchorPath);
    if (!info) return false;
    const attrs = readAttrsAtPath(content, anchorPath) ?? {};
    return canPasteChildOnto(payload.kind, info.kind, attrs);
  }

  return false;
}

export function extractNodeXml(
  content: string,
  path: string
): string | null {
  if (!slotFromPath(path)) return null;
  const range = findRangeForTreePath(content, path);
  if (!range) return null;
  const xml = content.slice(range.start, range.end).trim();
  return xml || null;
}

function rootTagKind(xml: string): string {
  const m = /<([A-Za-z_][\w:.-]*)\b/.exec(xml);
  if (!m?.[1]) return "node";
  const tag = m[1];
  const local = tag.includes(":") ? tag.slice(tag.lastIndexOf(":") + 1) : tag;
  return local === "g" ? "group" : local;
}

/** Copy path into the clipboard. Returns false when path is not copyable. */
export function copyNodeFromPath(content: string, path: string): boolean {
  const slot = slotFromPath(path);
  if (!slot) return false;
  const xml = extractNodeXml(content, path);
  if (!xml) return false;
  setClipboard({ xml, kind: rootTagKind(xml), slot });
  return true;
}

/**
 * Remap every `id` in `xml` that collides with `documentContent`, and rewrite
 * fragment-local `href="#id"` / `href='#id'` to the new ids.
 */
export function remapSnippetIds(
  xml: string,
  documentContent: string
): { xml: string; rootId: string } {
  const used = collectElementIds(documentContent);
  const idMap = new Map<string, string>();
  const idAttrRe = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = idAttrRe.exec(xml))) {
    const id = (m[1] ?? m[2] ?? "").trim();
    if (!id || idMap.has(id)) continue;
    if (!used.has(id)) {
      used.add(id);
      idMap.set(id, id);
      continue;
    }
    const base =
      id.replace(/-\d+$/, "") || rootTagKind(xml).toLowerCase() || "node";
    const next = allocateElementId(used, base);
    idMap.set(id, next);
  }

  let out = xml;
  for (const [from, to] of idMap) {
    if (from === to) continue;
    const idRe = new RegExp(
      `(\\bid\\s*=\\s*)(["'])${escapeRegExp(from)}\\2`,
      "gi"
    );
    out = out.replace(idRe, `$1$2${to}$2`);
    const hrefRe = new RegExp(
      `(href\\s*=\\s*)(["'])#${escapeRegExp(from)}\\2`,
      "gi"
    );
    out = out.replace(hrefRe, `$1$2#${to}$2`);
  }

  const rootIdMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(out);
  const rootId = (rootIdMatch?.[1] ?? rootIdMatch?.[2] ?? "").trim();
  return { xml: out, rootId };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function ensureTrailingNl(xml: string, nl: string): string {
  const trimmed = xml.replace(/\s+$/, "");
  return `${trimmed}${nl}`;
}

function indentBlock(xml: string, indent: string, nl: string): string {
  const lines = xml
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim()
    .split("\n");
  const firstPad = /^[ \t]*/.exec(lines[0] ?? "")?.[0] ?? "";
  return (
    lines
      .map((line) => {
        if (!line.trim()) return "";
        const stripped =
          firstPad && line.startsWith(firstPad)
            ? line.slice(firstPad.length)
            : line.trimStart();
        return `${indent}${stripped}`;
      })
      .join(nl) + nl
  );
}

/** Insert remapped XML as the last child of a section root. */
export function insertXmlIntoSection(
  content: string,
  section: string,
  xml: string
): string | null {
  const nl = content.includes("\r\n") ? "\r\n" : "\n";
  if (section === "defs") {
    const block = indentBlock(xml, "    ", nl);
    if (/<\/defs>/i.test(content)) {
      return content.replace(/<\/defs>/i, `${block}  </defs>`);
    }
    if (/<defs[^>]*>/i.test(content)) {
      return content.replace(/<defs([^>]*)>/i, `<defs$1>${nl}${block}`);
    }
    return content.replace(
      /<svg([^>]*)>/i,
      `<svg$1>${nl}  <defs>${nl}${block}  </defs>${nl}`
    );
  }
  if (section === "models") {
    const block = indentBlock(xml, "  ", nl);
    if (/<\/svg>/i.test(content)) {
      return content.replace(/<\/svg>/i, `${block}</svg>`);
    }
    return `${content}${nl}${block}`;
  }
  if (section === "materials") {
    const block = indentBlock(xml, "    ", nl);
    if (/<\/s3dx:materials>/i.test(content)) {
      return content.replace(
        /<\/s3dx:materials>/i,
        `${block}  </s3dx:materials>`
      );
    }
    const selfClose = /<s3dx:materials\b([^>]*)\/>/i.exec(content);
    if (selfClose && selfClose.index !== undefined) {
      const open = selfClose[0].replace(/\/\s*>$/, ">");
      const replacement = `${open}${nl}${block}  </s3dx:materials>`;
      return (
        content.slice(0, selfClose.index) +
        replacement +
        content.slice(selfClose.index + selfClose[0].length)
      );
    }
    const wrap = `  <s3dx:materials>${nl}${block}  </s3dx:materials>${nl}`;
    if (/<defs\b/i.test(content)) {
      return content.replace(/<defs\b/i, `${wrap}<defs`);
    }
    if (/<\/svg>/i.test(content)) {
      return content.replace(/<\/svg>/i, `${wrap}</svg>`);
    }
    return `${content}${nl}${wrap}`;
  }
  if (section === "textures") {
    const block = indentBlock(xml, "    ", nl);
    if (/<\/s3dx:textures>/i.test(content)) {
      return content.replace(
        /<\/s3dx:textures>/i,
        `${block}  </s3dx:textures>`
      );
    }
    const selfClose = /<s3dx:textures\b([^>]*)\/>/i.exec(content);
    if (selfClose && selfClose.index !== undefined) {
      const open = selfClose[0].replace(/\/\s*>$/, ">");
      const replacement = `${open}${nl}${block}  </s3dx:textures>`;
      return (
        content.slice(0, selfClose.index) +
        replacement +
        content.slice(selfClose.index + selfClose[0].length)
      );
    }
    const wrap = `  <s3dx:textures>${nl}${block}  </s3dx:textures>${nl}`;
    if (/<s3dx:materials\b/i.test(content)) {
      return content.replace(/<s3dx:materials\b/i, `${wrap}<s3dx:materials`);
    }
    if (/<defs\b/i.test(content)) {
      return content.replace(/<defs\b/i, `${wrap}<defs`);
    }
    if (/<\/svg>/i.test(content)) {
      return content.replace(/<\/svg>/i, `${wrap}</svg>`);
    }
    return `${content}${nl}${wrap}`;
  }
  if (section === "animations") {
    const block = indentBlock(xml, "  ", nl);
    if (/<\/svg>/i.test(content)) {
      return content.replace(/<\/svg>/i, `${block}</svg>`);
    }
    return `${content}${nl}${block}`;
  }
  return null;
}

export type PasteResult = {
  content: string;
  /** Tree path to select after paste when known. */
  selectPath: string;
};

function lastChildPath(content: string, parentPath: string): string | null {
  const kids = listChildOpensAtPath(content, parentPath);
  if (!kids.length) return null;
  return `${parentPath}.${kids.length - 1}`;
}

/**
 * Paste clipboard as the last child of `anchorPath` (or of a section root).
 * Returns null when the anchor is not a valid parent for the clipboard.
 */
export function pasteClipboardAt(
  content: string,
  anchorPath: string,
  payload: NodeClipboardPayload | null = clipboard
): PasteResult | null {
  if (!canPasteAt(anchorPath, payload, content) || !payload) return null;
  const remapped = remapSnippetIds(payload.xml, content);
  const xml = ensureTrailingNl(
    remapped.xml,
    content.includes("\r\n") ? "\r\n" : "\n"
  );

  if (SECTION_ROOTS.has(anchorPath)) {
    const next = insertXmlIntoSection(content, anchorPath, xml);
    if (!next) return null;
    const selectPath = selectPathAfterSectionPaste(
      anchorPath,
      remapped.rootId,
      payload.slot
    );
    return { content: next, selectPath };
  }

  const next = insertXmlAtPath(content, anchorPath, xml);
  if (!next) return null;
  return {
    content: next,
    selectPath: selectPathAfterChildPaste(
      next,
      anchorPath,
      remapped.rootId,
      payload.slot
    ),
  };
}

function selectPathAfterSectionPaste(
  section: string,
  rootId: string,
  slot: NodeClipboardSlot
): string {
  if (rootId) {
    if (slot === "defs-group") return `defs:${rootId}`;
    if (slot === "model") return `model:${rootId}`;
    if (slot === "material") return `material:${rootId}`;
    if (slot === "texture") return `texture:${rootId}`;
  }
  return section;
}

function selectPathAfterChildPaste(
  content: string,
  parentPath: string,
  rootId: string,
  slot: NodeClipboardSlot
): string {
  // Nested group under defs keeps an id — prefer id path when top-level paste
  // into a group still yields an index child handle.
  if (slot === "defs-group" && rootId && parentPath === "defs") {
    return `defs:${rootId}`;
  }
  if (slot === "model" && rootId) return `model:${rootId}`;
  if (slot === "material" && rootId) return `material:${rootId}`;
  if (slot === "texture" && rootId) return `texture:${rootId}`;
  return lastChildPath(content, parentPath) ?? parentPath;
}
