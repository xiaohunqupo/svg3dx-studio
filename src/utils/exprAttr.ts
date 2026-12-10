/**
 * Display / edit helpers for expression-capable scalar attrs
 * (`var(--name)`, `calc(...)`, math functions, literals).
 * Multi-component vectors are expanded / simplified per token.
 */

import {
  EXPR_CONSTANTS,
  EXPR_RESERVED,
  LOGIC_KEYWORDS,
  LOOP_INJECTED_PARAM_SET,
  MATH_FUNC_SET,
  ROUND_STRATEGIES,
  containsExprCall,
  isExprReservedIdent,
} from "@/utils/exprKeywords";
import { splitVecTokens } from "@/utils/nodeSchema";

/** `:root` params plus loop-injected names used when expanding editor display. */
export function withLoopInjectedNames(
  effectiveBareNames: ReadonlySet<string>
): ReadonlySet<string> {
  let missing = false;
  for (const n of LOOP_INJECTED_PARAM_SET) {
    if (!effectiveBareNames.has(n)) {
      missing = true;
      break;
    }
  }
  if (!missing) return effectiveBareNames;
  const merged = new Set(effectiveBareNames);
  for (const n of LOOP_INJECTED_PARAM_SET) merged.add(n);
  return merged;
}

const PURE_VAR_RE = /^var\(\s*(--([A-Za-z_][\w-]*))\s*\)$/i;
const PURE_CALC_VAR_RE =
  /^calc\(\s*var\(\s*(--([A-Za-z_][\w-]*))\s*\)\s*\)$/i;
const BARE_IDENT_RE = /^[A-Za-z_][\w-]*$/;
const DASHED_IDENT_RE = /^--([A-Za-z_][\w-]*)$/;
const ANGLE_UNIT_RE = /^(deg|rad|grad|turn)$/i;

/** Bare param name without `--`, or null if not a pure var / calc(var) form. */
export function bareNameFromPureVarExpr(stored: string): string | null {
  const s = stored.trim();
  if (!s) return null;
  const calc = PURE_CALC_VAR_RE.exec(s);
  if (calc) return calc[2]!;
  const v = PURE_VAR_RE.exec(s);
  if (v) return v[2]!;
  return null;
}

/**
 * Spaced operators (`R * cos(...)`) must stay one vector component when joined
 * into `x y z`. Wrap so `splitVecTokens` does not break on inner spaces.
 */
export function asSingleVecToken(expr: string): string {
  const s = expr.trim();
  if (!s) return s;
  if (splitVecTokens(s).length <= 1) return s;
  return `(${s})`;
}

/**
 * Split a stored/display expression into editable component rows
 * (scalar → one row; vec/matrix → one row per token).
 */
export function splitExprComponentDisplays(displayOrStored: string): string[] {
  const display = simplifyExprDisplay(displayOrStored);
  const toks = splitVecTokens(display);
  return toks.length > 0 ? toks : [""];
}

/**
 * Build editor rows for the expand dialog.
 * `maxComponents` (or placeholder arity) pads/truncates so vec/matrix
 * fields always show one row per component.
 */
export function seedExprComponentDisplays(
  displayOrStored: string,
  placeholder = "",
  maxComponents = 0
): string[] {
  const trimmed = (displayOrStored ?? "").trim();
  const fromValue = trimmed ? splitExprComponentDisplays(trimmed) : [];
  const fromPh = splitVecTokens(placeholder ?? "");
  const n =
    maxComponents > 0
      ? maxComponents
      : Math.max(fromValue.length, fromPh.length, 1);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(fromValue[i] ?? "");
  }
  return out;
}

/**
 * Join per-component editor displays back into one scalar/vector string.
 * Empty middle components become `0` so vector arity is preserved.
 */
export function joinExprComponentDisplays(parts: readonly string[]): string {
  if (parts.length <= 1) return (parts[0] ?? "").trim();
  return parts.map((p) => asSingleVecToken(p.trim() || "0")).join(" ");
}

function simplifyExprDisplayOne(stored: string): string {
  const bare = bareNameFromPureVarExpr(stored);
  if (bare) return bare;
  let s = stored.trim();
  if (!s) return "";
  const calcBody = /^calc\s*\(([\s\S]*)\)\s*$/i.exec(s);
  if (calcBody) s = calcBody[1]!.trim();
  const beforeVars = s;
  s = s.replace(/var\(\s*--([A-Za-z_][\w-]*)\s*\)/gi, "$1");
  // Mixed arithmetic → spaced operators (`60+angle` → `60 + angle`).
  if (needsCalcWrapper(s)) {
    return asSingleVecToken(beautifyCalcBody(s));
  }
  // Unwrapped calc / math call with simplified vars, or unchanged literal.
  if (calcBody || s !== beforeVars) return asSingleVecToken(s);
  return stored.trim();
}

/**
 * Stored → editor display.
 * `calc(var(--length))` / `var(--length)` → `length`;
 * `calc(60 + var(--radius))` / `60+radius` → `60 + radius`.
 * Vectors: simplify each component independently.
 */
export function simplifyExprDisplay(stored: string): string {
  const s = stored.trim();
  if (!s) return "";
  const toks = splitVecTokens(s);
  if (toks.length <= 1) return simplifyExprDisplayOne(s);
  return toks.map(simplifyExprDisplayOne).join(" ");
}

export type ExprDisplayKind = "empty" | "literal" | "param-ok" | "param-bad" | "raw";

export function classifyExprDisplay(
  displayOrStored: string,
  effectiveBareNames: ReadonlySet<string>
): ExprDisplayKind {
  const names = withLoopInjectedNames(effectiveBareNames);
  const s = displayOrStored.trim();
  if (!s) return "empty";
  const fromPure = bareNameFromPureVarExpr(s);
  if (fromPure) {
    return names.has(fromPure) ? "param-ok" : "param-bad";
  }
  if (BARE_IDENT_RE.test(s)) {
    if (isExprReservedIdent(s)) return "literal";
    return names.has(s) ? "param-ok" : "param-bad";
  }
  if (DASHED_IDENT_RE.test(s)) {
    const bare = s.slice(2);
    return names.has(bare) ? "param-ok" : "param-bad";
  }
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:deg|rad|grad|turn)?$/i.test(s)) {
    return "literal";
  }
  return "raw";
}

/** True when `expr` has arithmetic ops outside of `var(...)` / math calls. */
function needsCalcWrapper(expr: string): boolean {
  const s = expr.trim();
  // Bare angle-unit literal (`90deg`) must be stored as `calc(90deg)` (§2.6 geometry attrs).
  if (
    /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?(?:deg|rad|grad|turn)$/i.test(s)
  ) {
    return true;
  }
  // Signed numeric literal (`-1`, `+.5`) is not arithmetic — do not wrap as calc().
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/i.test(s)) {
    return false;
  }
  // Standalone math call / constant — no calc() wrapper required.
  if (!/[+\-*/]/.test(s) && !s.includes("(")) return false;

  let stripped = stripProtectedCalls(s, "0");
  stripped = stripped.replace(/var\s*\(\s*--[A-Za-z_][\w-]*\s*\)/gi, "0");
  return /[+\-*/]/.test(stripped);
}

/** Walk balanced `name(...)` for known math funcs; `replace` returns the new span text. */
function mapMathCalls(
  expr: string,
  replace: (call: string) => string
): string {
  let s = expr;
  let changed = true;
  while (changed) {
    changed = false;
    const re = /[A-Za-z_][\w-]*/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const name = m[0].toLowerCase();
      if (!MATH_FUNC_SET.has(name)) continue;
      if (m[0].includes("\0")) continue;
      const open = m.index + m[0].length;
      if (s[open] !== "(") continue;
      let depth = 1;
      let i = open + 1;
      while (i < s.length && depth > 0) {
        if (s[i] === "(") depth++;
        else if (s[i] === ")") depth--;
        i++;
      }
      if (depth !== 0) break;
      const call = s.slice(m.index, i);
      s = s.slice(0, m.index) + replace(call) + s.slice(i);
      changed = true;
      break;
    }
  }
  return s;
}

/** Replace balanced `name(...)` for known math funcs with `placeholder`. */
function stripProtectedCalls(expr: string, placeholder: string): string {
  return mapMathCalls(expr, () => placeholder);
}

/** Expand bare / `--name` param tokens to `var(--name)` (skip existing var()). */
function expandParamsInExpr(
  text: string,
  effectiveBareNames: ReadonlySet<string>
): string {
  const tokens = findParamTokens(text);
  let out = "";
  let i = 0;
  for (const t of tokens) {
    out += text.slice(i, t.start);
    if (
      (t.kind === "bare" || t.kind === "dashed") &&
      effectiveBareNames.has(t.bare)
    ) {
      out += `var(--${t.bare})`;
    } else {
      out += text.slice(t.start, t.end);
    }
    i = t.end;
  }
  out += text.slice(i);
  return out;
}

/** Spaces around binary + - * /; keep `var(--x)`, math calls, and dashed idents intact. */
function beautifyCalcBody(expr: string): string {
  const parts: string[] = [];
  const protect = (m: string) => {
    parts.push(m.replace(/\s+/g, ""));
    return `\0${parts.length - 1}\0`;
  };

  let protectedExpr = expr.replace(
    /var\s*\(\s*--[A-Za-z_][\w-]*\s*\)/gi,
    (m) => protect(m)
  );
  protectedExpr = mapMathCalls(protectedExpr, (call) => protect(call));
  // Dashed bare / `--name` params (`loop-value`) must stay one token. Without
  // this, stripping spaces then spacing `-` turns them into subtraction
  // (`loop - value`), and expand writes `calc(loop - value * …)`.
  protectedExpr = protectedExpr.replace(
    /--[A-Za-z_][\w-]*|[A-Za-z_][\w-]*-[\w-]*/g,
    (m) => protect(m)
  );

  let t = protectedExpr.replace(/\s+/g, "");
  t = t.replace(/([+*/])/g, " $1 ");
  // Do not split scientific-notation exponents (`1e-3`).
  t = t.replace(/(^|[^eE])-/g, "$1 - ");
  t = t.replace(/^\s*-\s+/, "-");
  t = t.replace(/\(\s*-\s+/g, "(-");
  t = t.replace(/\s+/g, " ").trim();
  // Nested protects (math call wrapping a prior `var()` protect) need repeated restore.
  for (let n = 0; n < parts.length + 2; n++) {
    if (!/\0\d+\0/.test(t)) break;
    t = t.replace(/\0(\d+)\0/g, (_, idx: string) => parts[Number(idx)]!);
  }
  return t;
}

function expandExprInputOne(
  display: string,
  effectiveBareNames: ReadonlySet<string>
): string {
  const s = display.trim();
  if (!s) return "";

  const pureBare = bareNameFromPureVarExpr(s);
  if (pureBare) return `var(--${pureBare})`;

  if (DASHED_IDENT_RE.test(s)) {
    const bare = s.slice(2);
    if (effectiveBareNames.has(bare)) return `var(--${bare})`;
    return s;
  }
  if (BARE_IDENT_RE.test(s)) {
    if (isExprReservedIdent(s)) return s;
    return effectiveBareNames.has(s) ? `var(--${s})` : s;
  }

  // Already a full calc(...): still expand bare params inside.
  const calcMatch = /^calc\s*\(([\s\S]*)\)\s*$/i.exec(s);
  if (calcMatch) {
    const inner = expandParamsInExpr(calcMatch[1]!, effectiveBareNames);
    return `calc(${beautifyCalcBody(unwrapBalancedOuterParens(inner))})`;
  }

  const expanded = expandParamsInExpr(s, effectiveBareNames);
  if (needsCalcWrapper(expanded)) {
    return `calc(${beautifyCalcBody(unwrapBalancedOuterParens(expanded))})`;
  }
  return expanded;
}

/** `(1 + x)` → `1 + x` so we don't store `calc((1 + x))`. */
function unwrapBalancedOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!;
      if (c === "(") depth += 1;
      else if (c === ")") {
        depth -= 1;
        if (depth === 0 && i < s.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll || depth !== 0) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Editor display → stored attribute value.
 * - Bare name → `var(--name)` when it matches an effective param
 * - Mixed math with params → `calc(60 + var(--radius))`
 * - Standalone math calls stay unwrapped (`sin(var(--A))`)
 * - Literals / unknown text kept as typed
 * - Vectors: expand each component independently
 */
export function expandExprInput(
  display: string,
  effectiveBareNames: ReadonlySet<string>
): string {
  const names = withLoopInjectedNames(effectiveBareNames);
  const s = display.trim();
  if (!s) return "";
  const toks = splitVecTokens(s);
  if (toks.length <= 1) return expandExprInputOne(s, names);
  return toks.map((tok) => expandExprInputOne(tok, names)).join(" ");
}

export function bareParamName(dashedOrBare: string): string {
  const t = dashedOrBare.trim();
  return t.startsWith("--") ? t.slice(2) : t;
}

/** A parameter-like span inside the editor display text. */
export type ParamTokenSpan = {
  start: number;
  end: number;
  bare: string;
  /** `var(--x)` vs bare `x` vs `--x`. */
  kind: "var" | "bare" | "dashed";
};

const VAR_TOKEN_RE = /var\(\s*(--([A-Za-z_][\w-]*))\s*\)/gi;
const IDENT_TOKEN_RE = /--[A-Za-z_][\w-]*|[A-Za-z_][\w-]*/g;

/**
 * Find parameter tokens in editor text.
 * Includes `var(--name)`, `--name`, and bare idents
 * (skips math / logic / constant reserved words).
 */
export function findParamTokens(text: string): ParamTokenSpan[] {
  const tokens: ParamTokenSpan[] = [];
  VAR_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VAR_TOKEN_RE.exec(text))) {
    tokens.push({
      start: m.index,
      end: m.index + m[0].length,
      bare: m[2]!,
      kind: "var",
    });
  }

  IDENT_TOKEN_RE.lastIndex = 0;
  while ((m = IDENT_TOKEN_RE.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (tokens.some((t) => start >= t.start && end <= t.end)) continue;
    const raw = m[0];
    if (raw.startsWith("--")) {
      tokens.push({
        start,
        end,
        bare: raw.slice(2),
        kind: "dashed",
      });
      continue;
    }
    if (isExprReservedIdent(raw)) continue;
    // Angle unit immediately after a number is not a param.
    if (ANGLE_UNIT_RE.test(raw)) {
      const before = text.slice(0, start).trimEnd();
      if (/\d(?:\.\d*)?(?:[eE][+-]?\d+)?$/.test(before)) continue;
    }
    tokens.push({ start, end, bare: raw, kind: "bare" });
  }

  tokens.sort((a, b) => a.start - b.start);
  return tokens;
}

/**
 * Token under caret. Caret at token start / middle / end all count
 * (range is inclusive on both ends).
 */
export function paramTokenAtCaret(
  text: string,
  caret: number
): ParamTokenSpan | null {
  const tokens = findParamTokens(text);
  for (const t of tokens) {
    if (caret >= t.start && caret <= t.end) return t;
  }
  return null;
}

/** Replace a token with a new bare param, preserving token form. */
export function replaceParamToken(
  text: string,
  token: ParamTokenSpan,
  newBare: string
): { text: string; caret: number } {
  const piece =
    token.kind === "var"
      ? `var(--${newBare})`
      : token.kind === "dashed"
        ? `--${newBare}`
        : newBare;
  const next = text.slice(0, token.start) + piece + text.slice(token.end);
  return { text: next, caret: token.start + piece.length };
}

function paramPieceForContext(text: string, newBare: string): string {
  const useVarForm = containsExprCall(text);
  return useVarForm ? `var(--${newBare})` : newBare;
}

/**
 * Insert a param at caret. Inside `var(` / math-function expressions use
 * `var(--name)`; otherwise insert the bare name (matches simplified editor).
 */
export function insertParamAtCaret(
  text: string,
  caret: number,
  newBare: string
): { text: string; caret: number } {
  const piece = paramPieceForContext(text, newBare);
  const next = text.slice(0, caret) + piece + text.slice(caret);
  return { text: next, caret: caret + piece.length };
}

/** Replace an explicit selection range with a param. */
export function replaceSelectionWithParam(
  text: string,
  start: number,
  end: number,
  newBare: string
): { text: string; caret: number } {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  const piece = paramPieceForContext(text, newBare);
  const next = text.slice(0, a) + piece + text.slice(b);
  return { text: next, caret: a + piece.length };
}

/** Any ident span under caret (params, constants, functions). */
export function identSpanAtCaret(
  text: string,
  caret: number
): { start: number; end: number; raw: string } | null {
  IDENT_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = IDENT_TOKEN_RE.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (caret >= start && caret <= end) {
      return { start, end, raw: m[0] };
    }
  }
  return null;
}

/** Insert arbitrary text at caret; `caretOffset` is relative to `piece`. */
export function insertTextAtCaret(
  text: string,
  caret: number,
  piece: string,
  caretOffset = piece.length
): { text: string; caret: number } {
  const next = text.slice(0, caret) + piece + text.slice(caret);
  return { text: next, caret: caret + caretOffset };
}

/** Replace `[start, end)` with `piece`; `caretOffset` is relative to `piece`. */
export function replaceRangeWithText(
  text: string,
  start: number,
  end: number,
  piece: string,
  caretOffset = piece.length
): { text: string; caret: number } {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  const next = text.slice(0, a) + piece + text.slice(b);
  return { text: next, caret: a + caretOffset };
}

/** Catalog row kind shared by inline picker and expand dialog. */
export type ExprCatalogInsertKind = "param" | "constant" | "function";

/**
 * Insert/replace a catalog choice at the current selection or caret.
 * Shared by ExprAttrInput and ExprExpandDialog.
 */
export function insertExprCatalogChoice(
  text: string,
  start: number,
  end: number,
  bare: string,
  kind: ExprCatalogInsertKind
): { text: string; caret: number } {
  if (kind === "constant") {
    if (start !== end) return replaceRangeWithText(text, start, end, bare);
    const ident = identSpanAtCaret(text, start);
    if (ident) return replaceRangeWithText(text, ident.start, ident.end, bare);
    return insertTextAtCaret(text, start, bare);
  }

  if (kind === "function") {
    if (start !== end) {
      const piece = `${bare}()`;
      return replaceRangeWithText(text, start, end, piece, bare.length + 1);
    }
    const ident = identSpanAtCaret(text, start);
    if (ident) {
      // Rename existing call (`sin(x)` → `cos(x)`); otherwise replace with `name()`.
      if (text[ident.end] === "(") {
        return replaceRangeWithText(text, ident.start, ident.end, bare);
      }
      const piece = `${bare}()`;
      return replaceRangeWithText(
        text,
        ident.start,
        ident.end,
        piece,
        bare.length + 1
      );
    }
    const piece = `${bare}()`;
    return insertTextAtCaret(text, start, piece, bare.length + 1);
  }

  // param
  if (start !== end) {
    return replaceSelectionWithParam(text, start, end, bare);
  }
  const token = paramTokenAtCaret(text, start);
  if (token) return replaceParamToken(text, token, bare);
  const ident = identSpanAtCaret(text, start);
  if (ident) {
    return replaceSelectionWithParam(text, ident.start, ident.end, bare);
  }
  return insertParamAtCaret(text, start, bare);
}

export type ExprColorKind =
  | "literal"
  | "param-ok"
  | "param-bad"
  | "fn"
  | "constant";

export type ExprColorToken = {
  text: string;
  kind: ExprColorKind;
};

type ColorSpan = { start: number; end: number; kind: ExprColorKind };

/**
 * Segment editor text for colored mirror:
 * `sin(A) * 100` → fn `sin` + literal `(` + param `A` + …
 */
export function colorizeExprDisplay(
  text: string,
  effectiveBareNames: ReadonlySet<string>
): ExprColorToken[] {
  if (!text) return [];

  const names = withLoopInjectedNames(effectiveBareNames);
  const spans: ColorSpan[] = [];

  for (const p of findParamTokens(text)) {
    spans.push({
      start: p.start,
      end: p.end,
      kind: names.has(p.bare) ? "param-ok" : "param-bad",
    });
  }

  // Reserved idents: math funcs, constants, logic, round strategies.
  IDENT_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = IDENT_TOKEN_RE.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (spans.some((s) => start < s.end && end > s.start)) continue;
    const raw = m[0];
    if (raw.startsWith("--")) continue;
    const lower = raw.toLowerCase();
    if (ANGLE_UNIT_RE.test(raw)) {
      const before = text.slice(0, start).trimEnd();
      if (/\d(?:\.\d*)?(?:[eE][+-]?\d+)?$/.test(before)) {
        spans.push({ start, end, kind: "literal" });
        continue;
      }
    }
    if (MATH_FUNC_SET.has(lower) || LOGIC_KEYWORDS.has(lower) || ROUND_STRATEGIES.has(lower)) {
      spans.push({ start, end, kind: "fn" });
    } else if (EXPR_CONSTANTS.has(lower)) {
      spans.push({ start, end, kind: "constant" });
    } else if (EXPR_RESERVED.has(lower)) {
      spans.push({ start, end, kind: "fn" });
    }
  }

  // `var` keyword in `var(--x)` — color the `var` part as fn, leave `--x` as param.
  const varKw = /var(?=\s*\()/gi;
  while ((m = varKw.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (spans.some((s) => start < s.end && end > s.start)) continue;
    spans.push({ start, end, kind: "fn" });
  }

  spans.sort((a, b) => a.start - b.start || b.end - a.end);

  // Drop fully nested spans (keep outer / earlier).
  const flat: ColorSpan[] = [];
  for (const s of spans) {
    if (flat.some((p) => s.start >= p.start && s.end <= p.end)) continue;
    flat.push(s);
  }

  const out: ExprColorToken[] = [];
  let i = 0;
  for (const s of flat) {
    if (s.start > i) {
      out.push({ text: text.slice(i, s.start), kind: "literal" });
    }
    if (s.start >= i) {
      out.push({ text: text.slice(s.start, s.end), kind: s.kind });
      i = s.end;
    }
  }
  if (i < text.length) {
    out.push({ text: text.slice(i), kind: "literal" });
  }
  return out;
}
