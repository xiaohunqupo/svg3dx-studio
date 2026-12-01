/**
 * Cosmetic XML formatting via Prettier + @prettier/plugin-xml.
 * Normalizes indentation, attribute spacing, and similar whitespace —
 * not a structural optimize (no unused-node removal).
 */

import * as prettier from "prettier/standalone";
import prettierPluginXml from "@prettier/plugin-xml";
import { normalizeXmlNewlines } from "@/utils/nodeXmlEdit";

/** `pretty` = wrap by width; `compact` = one tag per line (no attr wrap). */
export type FormatXmlMode = "pretty" | "compact";

export type FormatXmlOptions = {
  mode?: FormatXmlMode;
  /**
   * Effective column width for `pretty` mode (from the source editor).
   * Ignored in `compact` mode.
   */
  printWidth?: number;
};

export type FormatXmlResult =
  | { ok: true; content: string; changed: boolean }
  | { ok: false; error: string };

const COMPACT_PRINT_WIDTH = 1_000_000;
export const SOURCE_FORMAT_MODE_KEY = "svg3dx.studio.sourceFormatMode";

export function readSourceFormatMode(): FormatXmlMode {
  try {
    const raw = localStorage.getItem(SOURCE_FORMAT_MODE_KEY);
    if (raw === "compact" || raw === "pretty") return raw;
    // migrate old key value
    if (raw === "auto") return "pretty";
  } catch {
    /* ignore */
  }
  return "pretty";
}

export function persistSourceFormatMode(mode: FormatXmlMode): void {
  try {
    localStorage.setItem(SOURCE_FORMAT_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}

/** Split a CSS declaration block into `name: value` items (`;`-separated). */
function splitCssDeclarations(body: string): string[] {
  return body
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      // Normalize `name:value` → `name: value`
      const m = /^([^:]+):\s*(.*)$/.exec(s);
      if (!m) return s;
      return `${m[1]!.trim()}: ${m[2]!.trim()}`;
    });
}

/**
 * Format one `:root` / `.class` rule.
 * `ruleIndent` is the absolute indent of the selector line (e.g. `"    "`).
 */
export function formatSvg3dxStyleRule(
  selector: string,
  body: string,
  mode: FormatXmlMode,
  printWidth: number,
  ruleIndent: string
): string {
  const decls = splitCssDeclarations(body);
  const compactRule =
    decls.length === 0
      ? `${selector} { }`
      : `${selector} { ${decls.join("; ")}; }`;

  const shouldWrap =
    mode === "pretty" &&
    (decls.length > 1 ||
      (decls.length === 1 &&
        `${ruleIndent}${compactRule}`.length > printWidth));

  if (!shouldWrap) return compactRule;

  if (decls.length === 0) return `${selector} { }`;
  const propIndent = `${ruleIndent}  `;
  return `${selector} {\n${decls
    .map((d) => `${propIndent}${d};`)
    .join("\n")}\n${ruleIndent}}`;
}

/**
 * Format svg3dx `<style>` CSS (`:root` / `.class` rules).
 * Prettier's XML parser leaves these as opaque text and often collapses the
 * block onto the open tag — callers should wrap with newlines separately.
 */
export function formatSvg3dxStyleCss(
  css: string,
  mode: FormatXmlMode,
  printWidth: number,
  ruleIndent = "    "
): string {
  const ruleRe = /(:root|\.[\w-]+)\s*\{([^}]*)\}/g;
  const parts: string[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = ruleRe.exec(css))) {
    const gap = css.slice(last, m.index).trim();
    if (gap) parts.push(gap);
    parts.push(
      formatSvg3dxStyleRule(
        m[1]!,
        m[2] ?? "",
        mode,
        printWidth,
        ruleIndent
      )
    );
    last = m.index + m[0].length;
  }
  const trailing = css.slice(last).trim();
  if (trailing) parts.push(trailing);
  return parts.join("\n");
}

/**
 * Rebuild `<style>…</style>` so open/close tags sit on their own lines and
 * CSS rules are indented one level deeper — never `<style>:root {`.
 */
function formatStyleElements(
  xml: string,
  mode: FormatXmlMode,
  printWidth: number
): string {
  return xml.replace(
    /(^[ \t]*)(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gim,
    (
      _full,
      indent: string,
      open: string,
      css: string,
      close: string
    ) => {
      const ruleIndent = `${indent}  `;
      const formatted = formatSvg3dxStyleCss(
        css,
        mode,
        printWidth,
        ruleIndent
      ).trim();
      if (!formatted) {
        return `${indent}${open}\n${indent}${close}`;
      }
      const inner = formatted
        .split("\n")
        .map((line) => {
          if (!line.trim()) return "";
          // Multi-line rule bodies already include `ruleIndent` on nested lines.
          if (line.startsWith(ruleIndent)) return line.trimEnd();
          return `${ruleIndent}${line.trim()}`;
        })
        .join("\n");
      return `${indent}${open}\n${inner}\n${indent}${close}`;
    }
  );
}

/**
 * Pretty-print XML/SVG with Prettier.
 *
 * - `pretty`: wrap attributes when a line would exceed `printWidth`
 * - `compact`: keep each open/self-closing tag on one line (no attr wrapping)
 *
 * Also formats `:root` / `.class` rules inside `<style>` (XML prettier does not).
 */
export async function formatXml(
  text: string,
  options: FormatXmlOptions = {}
): Promise<FormatXmlResult> {
  const normalized = normalizeXmlNewlines(text);
  if (!normalized.trim()) {
    return { ok: true, content: normalized, changed: false };
  }

  const mode = options.mode ?? "pretty";
  const printWidth =
    mode === "compact"
      ? COMPACT_PRINT_WIDTH
      : Math.max(40, Math.min(500, Math.floor(options.printWidth ?? 100)));

  try {
    let content = await prettier.format(normalized, {
      parser: "xml",
      plugins: [prettierPluginXml],
      filepath: "document.svg3dx",
      tabWidth: 2,
      useTabs: false,
      printWidth,
      endOfLine: "lf",
      singleAttributePerLine: false,
      xmlWhitespaceSensitivity: "ignore",
      xmlSortAttributesByKey: false,
    });
    content = formatStyleElements(content, mode, printWidth);
    const before = normalized.endsWith("\n") ? normalized : `${normalized}\n`;
    return {
      ok: true,
      content,
      changed: content !== before && content !== normalized,
    };
  } catch {
    return { ok: false, error: "parse" };
  }
}
