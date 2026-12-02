/**
 * Insert vendor payloads into document-level or host `<metadata>` containers.
 */

import { listRootNamespaceBindings } from "@/utils/documentStandards";
import {
  findOpenTagAtPath,
  findRangeForTreePath,
  insertXmlAtPath,
  listChildOpensAtPath,
  removeElementAtPath,
} from "@/utils/nodeXmlEdit";

export type HostMetadataEntry = {
  /** Index among element children of the host `<metadata>`. */
  childIndex: number;
  prefix: string;
  localName: string;
  qName: string;
  attrs: Record<string, string>;
  text: string;
};

/** Escape a value for use inside a double-quoted XML attribute. */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}

/**
 * Host tree slices omit root `xmlns:*`, so prefixed vendor payloads
 * (`acme:equipment`, …) fail XML parse. Reattach document namespace decls.
 */
function wrapHostXmlForParse(content: string, hostXml: string): string {
  const decls = ['xmlns="http://www.w3.org/2000/svg"'];
  for (const b of listRootNamespaceBindings(content)) {
    const p = b.prefix.trim();
    if (!p || !/^[A-Za-z_][\w.-]*$/.test(p)) continue;
    decls.push(`xmlns:${p}="${escapeAttr(b.namespace)}"`);
  }
  return `<__s3dx_host ${decls.join(" ")}>${hostXml}</__s3dx_host>`;
}

/**
 * List foreign-namespace payloads under a host’s `<metadata>` child.
 * Paths stay aligned with tree indices (`hostPath.metaIndex.childIndex`).
 */
export function listHostMetadataEntries(
  content: string,
  hostPath: string
): HostMetadataEntry[] {
  const range = findRangeForTreePath(content, hostPath);
  if (!range) return [];
  const xml = content.slice(range.start, range.end);
  const doc = new DOMParser().parseFromString(
    wrapHostXmlForParse(content, xml),
    "application/xml"
  );
  if (doc.querySelector("parsererror")) return [];
  const wrap = doc.documentElement;
  if (!wrap) return [];
  // First element child is the host (`g` / primitive / …).
  let root: Element | null = null;
  for (const c of Array.from(wrap.children)) {
    root = c;
    break;
  }
  if (!root) return [];

  let meta: Element | null = null;
  for (const c of Array.from(root.children)) {
    if ((c.localName || "").toLowerCase() === "metadata") {
      meta = c;
      break;
    }
  }
  if (!meta) return [];

  const out: HostMetadataEntry[] = [];
  let i = 0;
  for (const el of Array.from(meta.children)) {
    const local = el.localName || "";
    if (!local) continue;
    const prefix = el.prefix || "";
    const attrs: Record<string, string> = {};
    for (const a of Array.from(el.attributes)) {
      if (/^xmlns(?::|$)/i.test(a.name)) continue;
      attrs[a.name] = a.value;
    }
    out.push({
      childIndex: i,
      prefix,
      localName: local,
      qName: prefix ? `${prefix}:${local}` : local,
      attrs,
      text: (el.textContent ?? "").trim(),
    });
    i += 1;
  }
  return out;
}

/** Child tree path of the host `<metadata>` element, or null. */
export function hostMetadataPath(
  content: string,
  hostPath: string
): string | null {
  const kids = listChildOpensAtPath(content, hostPath);
  const metaIndex = kids.findIndex((k) => k.local === "metadata");
  if (metaIndex < 0) return null;
  return `${hostPath}.${metaIndex}`;
}

/** Remove one payload under host metadata; drops empty `<metadata>` wrapper. */
export function removeHostMetadataChild(
  content: string,
  hostPath: string,
  childIndex: number
): string | null {
  const metaPath = hostMetadataPath(content, hostPath);
  if (!metaPath) return null;
  const entryPath = `${metaPath}.${childIndex}`;
  let next = removeElementAtPath(content, entryPath);
  if (!next) return null;
  // If metadata is now empty, remove the wrapper too.
  const still = listHostMetadataEntries(next, hostPath);
  if (still.length === 0) {
    const metaAgain = hostMetadataPath(next, hostPath);
    if (metaAgain) {
      next = removeElementAtPath(next, metaAgain) ?? next;
    }
  }
  return next;
}

function lineEnding(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function findRootSvgOpen(svg: string): {
  start: number;
  end: number;
  selfClosing: boolean;
} | null {
  const m = /<svg\b([^>]*)\/?>/i.exec(svg);
  if (!m) return null;
  return {
    start: m.index,
    end: m.index + m[0].length,
    selfClosing: /\/\s*>$/.test(m[0]),
  };
}

function localName(raw: string): string {
  const i = raw.indexOf(":");
  return (i >= 0 ? raw.slice(i + 1) : raw).toLowerCase();
}

function findDocumentMetadataBlock(
  content: string
): { start: number; end: number; openTag: string; inner: string } | null {
  const open = findRootSvgOpen(content);
  if (!open || open.selfClosing) return null;
  const after = content.slice(open.end);
  const m = /(<metadata\b[^>]*>)([\s\S]*?)<\/metadata>/i.exec(after);
  if (!m) return null;
  const before = after.slice(0, m.index);
  if (/<(?!\/?(?:\?|--|!))/.test(before.replace(/<!--[\s\S]*?-->/g, ""))) {
    const firstEl = /<([A-Za-z_][\w:.-]*)\b/.exec(
      before.replace(/<!--[\s\S]*?-->/g, "")
    );
    if (firstEl && localName(firstEl[1]!) !== "metadata") {
      return null;
    }
  }
  let start = open.end + m.index;
  const end = start + m[0].length;
  while (start > open.end && /[ \t]/.test(content[start - 1]!)) start -= 1;
  return { start, end, openTag: m[1]!, inner: m[2] ?? "" };
}

/**
 * Append a payload element under document-level `<metadata>`, creating the
 * block when missing (placed right after the root `<svg>` open tag).
 */
export function insertDocumentMetadataChild(
  content: string,
  childXml: string
): string {
  const nl = lineEnding(content);
  const trimmed = childXml.trim();
  if (!trimmed) return content;

  const block = findDocumentMetadataBlock(content);
  if (block) {
    const innerTrimmed = block.inner.replace(/\s+$/, "");
    const inner = `${innerTrimmed}${nl}    ${trimmed}${nl}  `;
    const replacement = `${block.openTag}${inner}</metadata>`;
    return content.slice(0, block.start) + replacement + content.slice(block.end);
  }

  const open = findRootSvgOpen(content);
  if (!open || open.selfClosing) return content;
  const insert = `${nl}  <metadata>${nl}    ${trimmed}${nl}  </metadata>`;
  return content.slice(0, open.end) + insert + content.slice(open.end);
}

/**
 * Append a payload under the host element’s `<metadata>` child.
 * Creates `<metadata>` as an early child when missing.
 * `hostPath` is a Studio tree path (`defs:id`, `defs:id.0`, …).
 */
export function insertHostMetadataChild(
  content: string,
  hostPath: string,
  childXml: string
): string | null {
  const trimmed = childXml.trim();
  if (!trimmed) return null;

  const host = findOpenTagAtPath(content, hostPath);
  if (!host) return null;

  const kids = listChildOpensAtPath(content, hostPath);
  const metaIndex = kids.findIndex((k) => k.local === "metadata");

  if (metaIndex >= 0) {
    // Insert into the existing metadata element via a child path.
    const metaPath = `${hostPath}.${metaIndex}`;
    return insertXmlAtPath(content, metaPath, `      ${trimmed}`);
  }

  // No metadata yet — insert a new block as the first child.
  const nl = lineEnding(content);
  const block = `<metadata>${nl}  ${trimmed}${nl}</metadata>`;
  return insertXmlAtPathAsFirstChild(content, hostPath, block);
}

/**
 * Like insertXmlAtPath, but places the child immediately after the host open
 * tag (first among children), matching SVG metadata guidance.
 */
function insertXmlAtPathAsFirstChild(
  content: string,
  path: string,
  childXml: string
): string | null {
  const open = findOpenTagAtPath(content, path);
  if (!open) return null;
  const nl = lineEnding(content);
  const padded = childXml.endsWith("\n") || childXml.endsWith("\r\n")
    ? childXml
    : `${childXml}${nl}`;

  if (open.selfClosing) {
    const tagNameMatch = /^<\/?([\w:.-]+)/.exec(
      content.slice(open.start, open.end)
    );
    const rawName = tagNameMatch?.[1] ?? open.local;
    const indentMatch = /(?:^|\n)([ \t]*)$/.exec(content.slice(0, open.start));
    const indent = indentMatch?.[1] ?? "";
    const innerIndent = `${indent}  `;
    const body = padded
      .split(/\r?\n/)
      .filter((line, i, arr) => !(i === arr.length - 1 && line === ""))
      .map((line) => (line.trim() ? `${innerIndent}${line.trimStart()}` : line))
      .join(nl);
    const replacement = `<${rawName}${open.attrs}>${nl}${body}${indent}</${rawName}>`;
    return content.slice(0, open.start) + replacement + content.slice(open.end);
  }

  // Right after open tag.
  const indentMatch = /(?:^|\n)([ \t]*)$/.exec(content.slice(0, open.start));
  const indent = indentMatch?.[1] ?? "";
  const innerIndent = `${indent}  `;
  const body = padded
    .split(/\r?\n/)
    .filter((line, i, arr) => !(i === arr.length - 1 && line === ""))
    .map((line) => (line.trim() ? `${innerIndent}${line.trimStart()}` : line))
    .join(nl);
  return (
    content.slice(0, open.end) +
    `${nl}${body}` +
    content.slice(open.end)
  );
}
