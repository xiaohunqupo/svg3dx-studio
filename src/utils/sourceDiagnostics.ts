/**
 * Source-gutter diagnostics: semantic validateDocument issues plus basic
 * XML / unknown-element checks. Caps per line so mapping + UI stay cheap.
 */

import {
  isKnownDocumentElement,
  validateDocument,
  type DocumentIssue,
  type IssueRepair,
} from "@/chat/documentQuery";
import { attrLabel, elementLabel, t } from "@/i18n";
import { messages, type MessageTree } from "@/i18n/messages";
import {
  isCoreNamespaceBinding,
  listRootNamespaceBindings,
} from "@/utils/documentStandards";
import { findRangeForTreePath } from "@/utils/nodeXmlEdit";

/** Max errors shown / mapped for a single source line. */
export const MAX_SOURCE_ERRORS_PER_LINE = 5;

export type SourceLineIssue = {
  handle: string;
  attribute: string;
  code: string;
  /** English / machine fallback (AI tools & missing i18n keys). */
  message: string;
  /** Human hint from validateDocument (may not be an auto-apply). */
  fix: string;
  /** Interpolation values for `app.sourceDiag.{code}`. */
  params?: Record<string, string | number>;
  repair?: IssueRepair;
  from: number;
  to: number;
  /** 1-based line number in LF-normalized source. */
  line: number;
};

function lookupMessage(tree: MessageTree, path: string): string | undefined {
  const parts = path.split(".");
  let cur: string | MessageTree | undefined = tree;
  for (const p of parts) {
    if (!cur || typeof cur === "string") return undefined;
    cur = cur[p];
  }
  return typeof cur === "string" ? cur : undefined;
}

/** Localized label for the source gutter hover tooltip. */
export function formatSourceDiagMessage(issue: SourceLineIssue): string {
  const key = `app.sourceDiag.${issue.code}`;
  if (
    lookupMessage(messages.zh, key) === undefined &&
    lookupMessage(messages.en, key) === undefined
  ) {
    return issue.message;
  }
  const rawKind =
    (typeof issue.params?.kind === "string" && issue.params.kind) ||
    "";
  const rawAttr =
    (typeof issue.params?.attribute === "string" && issue.params.attribute) ||
    issue.attribute;
  return t(key, {
    handle: issue.handle,
    fix: issue.fix,
    name: issue.attribute,
    detail: issue.message,
    id: "",
    ...(issue.params ?? {}),
    // Localized after raw params so UI shows 旋转体 / 角度, not revolve / angle.
    kind: rawKind ? elementLabel(rawKind) : "",
    attribute: rawAttr ? attrLabel(rawAttr) : issue.attribute,
  });
}

/** One clickable fix in the error gutter menu (not the error description). */
export type SourceFixAction = {
  id: string;
  labelKey: string;
  labelParams: Record<string, string | number>;
} & (
  | { kind: "repair"; repair: IssueRepair }
  | { kind: "patch"; patch: { from: number; to: number; insert: string } }
);

/** Localized menu label for a fix action. */
export function formatSourceFixLabel(action: SourceFixAction): string {
  return t(`app.sourceFix.${action.labelKey}`, action.labelParams);
}

function expandAttrRemoveRange(
  content: string,
  from: number,
  to: number
): { from: number; to: number } {
  let start = from;
  while (start > 0 && /\s/.test(content.charAt(start - 1))) start--;
  // Prefer dropping the leading space so neighbors stay separated.
  if (start < from) return { from: start, to };
  let end = to;
  while (end < content.length && /\s/.test(content.charAt(end))) end++;
  if (end > to) return { from, to: end };
  return { from, to };
}

function elementRemoveRange(
  content: string,
  from: number,
  to: number
): { from: number; to: number } | null {
  const open = content.slice(from, to);
  if (!open.startsWith("<") || open.startsWith("</")) return null;
  if (/\/\s*>$/.test(open)) {
    let end = to;
    if (content[end] === "\n") end += 1;
    else if (content.slice(end, end + 2) === "\r\n") end += 2;
    let start = from;
    const lineStart = content.lastIndexOf("\n", from - 1) + 1;
    if (content.slice(lineStart, from).trim() === "") start = lineStart;
    return { from: start, to: end };
  }
  // Non-self-closing: only remove when the element body is empty.
  const nameMatch = /^<\/?([A-Za-z_][\w:.-]*)/.exec(open);
  if (!nameMatch) return null;
  const rawName = nameMatch[1]!;
  const closeRe = new RegExp(
    `^\\s*<\\/${rawName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*>`,
    "i"
  );
  const after = content.slice(to);
  const close = closeRe.exec(after);
  if (!close) return null;
  let end = to + close[0].length;
  if (content[end] === "\n") end += 1;
  let start = from;
  const lineStart = content.lastIndexOf("\n", from - 1) + 1;
  if (content.slice(lineStart, from).trim() === "") start = lineStart;
  return { from: start, to: end };
}

function repairFixAction(issue: SourceLineIssue): SourceFixAction | null {
  if (!issue.repair) return null;
  const entries = Object.entries(issue.repair.updates);
  if (entries.length === 1) {
    const [name, value] = entries[0]!;
    if (!value.trim()) {
      return {
        id: `repair-remove-${issue.code}-${name}`,
        labelKey: "removeAttribute",
        labelParams: { name },
        kind: "repair",
        repair: issue.repair,
      };
    }
    return {
      id: `repair-set-${issue.code}-${name}`,
      labelKey: "setAttribute",
      labelParams: { name, value },
      kind: "repair",
      repair: issue.repair,
    };
  }
  return {
    id: `repair-${issue.code}-${issue.from}`,
    labelKey: "applyHint",
    labelParams: { fix: issue.fix },
    kind: "repair",
    repair: issue.repair,
  };
}

/** Build actionable fixes for one diagnostic (empty = no menu entry). */
export function fixActionsForIssue(
  issue: SourceLineIssue,
  content: string
): SourceFixAction[] {
  if (issue.code === "xml.bad-attribute") {
    const name = String(issue.params?.name ?? issue.attribute);
    if (!name) return [];
    const remove = expandAttrRemoveRange(content, issue.from, issue.to);
    return [
      {
        id: `remove-attr-${issue.from}-${name}`,
        labelKey: "removeAttribute",
        labelParams: { name },
        kind: "patch",
        patch: { ...remove, insert: "" },
      },
      {
        id: `empty-attr-${issue.from}-${name}`,
        labelKey: "setAttributeEmpty",
        labelParams: { name },
        kind: "patch",
        patch: { from: issue.from, to: issue.to, insert: `${name}=""` },
      },
    ];
  }

  if (issue.code === "xml.unknown-element") {
    const name = String(issue.params?.name ?? "");
    const range = elementRemoveRange(content, issue.from, issue.to);
    if (!range) return [];
    return [
      {
        id: `remove-el-${issue.from}`,
        labelKey: "removeElement",
        labelParams: { name },
        kind: "patch",
        patch: { ...range, insert: "" },
      },
    ];
  }

  const fromRepair = repairFixAction(issue);
  return fromRepair ? [fromRepair] : [];
}

/**
 * Collect fix actions for a line (cap at max). Returns empty when nothing is
 * actionable — callers should not open the menu.
 */
export function fixActionsForLine(
  issues: SourceLineIssue[],
  content: string,
  maxActions: number = MAX_SOURCE_ERRORS_PER_LINE
): { actions: SourceFixAction[]; truncated: boolean } {
  const actions: SourceFixAction[] = [];
  let truncated = false;
  for (const issue of issues) {
    for (const action of fixActionsForIssue(issue, content)) {
      if (actions.length >= maxActions) {
        truncated = true;
        return { actions, truncated };
      }
      actions.push(action);
    }
  }
  return { actions, truncated };
}

export type LineDiagnostics = {
  /** 1-based. */
  line: number;
  /** Document offset of the first issue on this line (for scroll/reveal). */
  from: number;
  issues: SourceLineIssue[];
  /** True when more errors exist on this line beyond {@link MAX_SOURCE_ERRORS_PER_LINE}. */
  truncated: boolean;
};

function lineAtOffset(content: string, offset: number): number {
  let line = 1;
  const end = Math.max(0, Math.min(offset, content.length));
  for (let i = 0; i < end; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

function offsetOfLine(content: string, line: number): number {
  if (line <= 1) return 0;
  let current = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      current++;
      if (current === line) return i + 1;
    }
  }
  return content.length;
}

function semanticParams(
  issue: DocumentIssue
): Record<string, string | number> {
  const params: Record<string, string | number> = {
    attribute: issue.attribute,
    kind: issue.kind,
    handle: issue.handle,
    id: issue.id ?? "",
    fix: issue.fix,
    name: issue.attribute || issue.id || issue.kind,
  };
  if (issue.code === "material.unknown-url") {
    const m = /url\(#([^)]+)\)/.exec(issue.message);
    if (m?.[1]) params.id = m[1];
  }
  if (
    issue.code === "material.unknown-keyword" ||
    issue.code === "material.bare-document-id" ||
    issue.code === "material.unparsed"
  ) {
    const m = /material '([^']+)'/.exec(issue.message);
    if (m?.[1]) {
      params.name = m[1];
      params.id = m[1];
    }
  }
  if (issue.code === "id.duplicate") {
    const m = /already used at (.+)\.$/.exec(issue.message);
    if (m?.[1]) params.handle = m[1];
  }
  return params;
}

function toSourceIssue(
  issue: DocumentIssue,
  from: number,
  to: number,
  line: number
): SourceLineIssue {
  return {
    handle: issue.handle,
    attribute: issue.attribute,
    code: issue.code,
    message: issue.message,
    fix: issue.fix,
    params: semanticParams(issue),
    ...(issue.repair ? { repair: issue.repair } : {}),
    from,
    to,
    line,
  };
}

function pushLineIssue(
  byLine: Map<number, LineDiagnostics>,
  issue: SourceLineIssue,
  maxPerLine: number
): void {
  const bucket = byLine.get(issue.line);
  if (bucket && bucket.issues.length >= maxPerLine) {
    bucket.truncated = true;
    return;
  }
  if (!bucket) {
    byLine.set(issue.line, {
      line: issue.line,
      from: issue.from,
      issues: [issue],
      truncated: false,
    });
    return;
  }
  bucket.issues.push(issue);
}

/**
 * Blank style/script bodies so CSS / JS `{` / `<` do not look like tags,
 * while keeping absolute offsets stable.
 */
function blankStyleAndScriptBodies(content: string): string {
  return content.replace(
    /(<(style|script)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi,
    (_m, open: string, _tag: string, body: string, close: string) =>
      open + " ".repeat(body.length) + close
  );
}

function localOfRawName(rawName: string): string {
  const i = rawName.indexOf(":");
  return (i >= 0 ? rawName.slice(i + 1) : rawName).toLowerCase();
}

function prefixOfRawName(rawName: string): string | null {
  const i = rawName.indexOf(":");
  if (i <= 0) return null;
  return rawName.slice(0, i);
}

/**
 * Root `xmlns:prefix` → namespace URI (prefix key lowercased).
 * Vendor metadata tags are recognized by declaration, not by core KIND_ATTRS.
 */
function declaredNamespaceByPrefix(
  content: string
): Map<string, { prefix: string; namespace: string }> {
  const map = new Map<string, { prefix: string; namespace: string }>();
  for (const binding of listRootNamespaceBindings(content)) {
    map.set(binding.prefix.toLowerCase(), binding);
  }
  return map;
}

/**
 * Core SVG / s3dx locals, or foreign elements whose prefix is declared on
 * `<svg>` and is not a core binding (vendor / OEM nsdef payloads).
 */
function isRecognizedOpenTag(
  tag: OpenTagHit,
  declared: Map<string, { prefix: string; namespace: string }>
): boolean {
  if (isKnownDocumentElement(tag.local)) return true;
  const prefix = prefixOfRawName(tag.rawName);
  if (!prefix) return false;
  const binding = declared.get(prefix.toLowerCase());
  if (!binding) return false;
  // Unknown `s3dx:*` / `svg:*` locals must still flag.
  if (isCoreNamespaceBinding(binding)) return false;
  return true;
}

type OpenTagHit = {
  rawName: string;
  local: string;
  /** Absolute start of `<`. */
  start: number;
  /** Absolute end after `>`. */
  end: number;
  /** Raw attribute text between name and `>` / `/>`. */
  attrs: string;
  attrsStart: number;
};

function scanOpenTags(content: string): OpenTagHit[] {
  const masked = blankStyleAndScriptBodies(content);
  const hits: OpenTagHit[] = [];
  const re = /<([A-Za-z_][\w:.-]*)\b([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked))) {
    const full = m[0];
    if (full.startsWith("</")) continue;
    // Skip comments / PI / CDATA leftovers if the regex somehow hits them.
    if (full.startsWith("<!--") || full.startsWith("<?") || full.startsWith("<![")) {
      continue;
    }
    const rawName = m[1] ?? "";
    const attrs = m[2] ?? "";
    const start = m.index;
    const nameEnd = start + 1 + rawName.length;
    hits.push({
      rawName,
      local: localOfRawName(rawName),
      start,
      end: start + full.length,
      attrs,
      attrsStart: nameEnd,
    });
  }
  return hits;
}

/**
 * XML forbids attribute names without `=value`. Also catches truncated quotes.
 */
function findMalformedAttributes(
  attrs: string,
  attrsStart: number
): { name: string; from: number; to: number }[] {
  const out: { name: string; from: number; to: number }[] = [];
  let i = 0;
  while (i < attrs.length) {
    while (i < attrs.length && /\s/.test(attrs[i]!)) i++;
    if (i >= attrs.length) break;
    if (attrs[i] === "/") break;

    const nameStart = i;
    while (i < attrs.length && /[\w:.-]/.test(attrs[i]!)) i++;
    if (i === nameStart) {
      // Unexpected char — skip one to avoid infinite loop.
      i++;
      continue;
    }
    const name = attrs.slice(nameStart, i);
    const nameFrom = attrsStart + nameStart;
    const nameTo = attrsStart + i;

    while (i < attrs.length && /\s/.test(attrs[i]!)) i++;
    if (i >= attrs.length || attrs[i] !== "=") {
      out.push({ name, from: nameFrom, to: nameTo });
      continue;
    }
    i++; // =
    while (i < attrs.length && /\s/.test(attrs[i]!)) i++;
    if (i >= attrs.length) {
      out.push({ name, from: nameFrom, to: nameTo });
      break;
    }
    const quote = attrs[i];
    if (quote === '"' || quote === "'") {
      i++;
      const close = attrs.indexOf(quote, i);
      if (close < 0) {
        out.push({
          name,
          from: nameFrom,
          to: attrsStart + attrs.length,
        });
        break;
      }
      i = close + 1;
      continue;
    }
    // Unquoted value — allowed in HTML, not in XML; still accept for leniency
    // until whitespace / end, but flag as malformed for Studio XML source.
    const valueStart = i;
    while (i < attrs.length && !/\s/.test(attrs[i]!) && attrs[i] !== "/") i++;
    if (i === valueStart) {
      out.push({ name, from: nameFrom, to: nameTo });
    }
  }
  return out;
}

function collectBasicSyntaxIssues(content: string): SourceLineIssue[] {
  const issues: SourceLineIssue[] = [];
  const declared = declaredNamespaceByPrefix(content);

  if (typeof DOMParser !== "undefined") {
    try {
      const doc = new DOMParser().parseFromString(content, "application/xml");
      const err = doc.getElementsByTagName("parsererror")[0];
      if (err) {
        const detail = (err.textContent ?? "Invalid XML").replace(/\s+/g, " ").trim();
        const lineMatch = /line(?:\s+number)?\s+(\d+)/i.exec(detail);
        const line = lineMatch ? Math.max(1, Number(lineMatch[1])) : 1;
        const from = offsetOfLine(content, line);
        const shortDetail = detail.slice(0, 240);
        issues.push({
          handle: "",
          attribute: "",
          code: "xml.parse",
          message: shortDetail,
          fix: "Fix the XML syntax at the reported location.",
          params: { detail: shortDetail },
          from,
          to: Math.min(content.length, from + 1),
          line,
        });
      }
    } catch {
      // Ignore — structural scan below still runs.
    }
  }

  for (const tag of scanOpenTags(content)) {
    for (const bad of findMalformedAttributes(tag.attrs, tag.attrsStart)) {
      const line = lineAtOffset(content, bad.from);
      issues.push({
        handle: "",
        attribute: bad.name,
        code: "xml.bad-attribute",
        message: `Invalid attribute syntax '${bad.name}' (XML requires name="value").`,
        fix: `Write ${bad.name}="…" or remove it.`,
        params: { name: bad.name },
        from: bad.from,
        to: bad.to,
        line,
      });
    }

    if (!isRecognizedOpenTag(tag, declared)) {
      const line = lineAtOffset(content, tag.start);
      issues.push({
        handle: "",
        attribute: "",
        code: "xml.unknown-element",
        message: `Unknown element <${tag.rawName}>.`,
        fix: "Remove it, or replace with a known svg / s3dx element.",
        params: { name: tag.rawName },
        from: tag.start,
        to: tag.end,
        line,
      });
    }
  }

  return issues;
}

function collectSemanticIssues(
  content: string,
  maxPerLine: number,
  byLine: Map<number, LineDiagnostics>
): void {
  const report = validateDocument(content);
  for (const issue of report.issues) {
    if (issue.severity !== "error") continue;
    if (!issue.handle) continue;

    const range = findRangeForTreePath(content, issue.handle);
    if (!range) continue;

    const line = lineAtOffset(content, range.start);
    pushLineIssue(
      byLine,
      toSourceIssue(issue, range.start, range.end, line),
      maxPerLine
    );
  }
}

/**
 * Run basic XML checks + document validation and group errors by source line.
 * Stops adding further issues once a line already has `maxPerLine` entries.
 */
export function collectLineDiagnostics(
  content: string,
  options?: { maxPerLine?: number }
): LineDiagnostics[] {
  const maxPerLine = options?.maxPerLine ?? MAX_SOURCE_ERRORS_PER_LINE;
  const byLine = new Map<number, LineDiagnostics>();

  for (const issue of collectBasicSyntaxIssues(content)) {
    pushLineIssue(byLine, issue, maxPerLine);
  }
  collectSemanticIssues(content, maxPerLine, byLine);

  return [...byLine.values()].sort((a, b) => a.line - b.line);
}

/** Per-attribute error on a tree path (node inspector / tree highlight). */
export type HandleAttrError = {
  attribute: string;
  code: string;
  message: string;
  fix: string;
  params?: Record<string, string | number>;
};

/**
 * Map tree path → attribute errors from `validateDocument` (errors only).
 * Used by the node tree (path red) and inspector (param name + X).
 */
export function collectHandleAttrErrors(
  content: string
): Map<string, HandleAttrError[]> {
  const out = new Map<string, HandleAttrError[]>();
  if (!content.trim()) return out;
  const report = validateDocument(content);
  for (const issue of report.issues) {
    if (issue.severity !== "error" || !issue.handle) continue;
    const attr = (issue.attribute ?? "").trim();
    if (!attr) continue;
    const row: HandleAttrError = {
      attribute: attr,
      code: issue.code,
      message: issue.message,
      fix: issue.fix,
      params: semanticParams(issue),
    };
    const list = out.get(issue.handle);
    if (list) list.push(row);
    else out.set(issue.handle, [row]);
  }
  return out;
}

/** Localized tooltip for a handle/attribute error (same keys as source gutter). */
export function formatHandleAttrError(err: HandleAttrError): string {
  return formatSourceDiagMessage({
    handle: "",
    attribute: err.attribute,
    code: err.code,
    message: err.message,
    fix: err.fix,
    params: err.params,
    from: 0,
    to: 0,
    line: 0,
  });
}
