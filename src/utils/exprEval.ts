/**
 * Lightweight preview for inspector labels.
 * Substitutes known params, then evaluates arithmetic, CSS Values L4 math
 * functions, and condition syntax (`=` `<` `>` `<=` `>=` `<>`, `and` / `or` / `not`)
 * matching draft §2.6 (unitless trig args = degrees).
 */

import { EXPR_RESERVED, LOOP_INJECTED_PARAMS } from "@/utils/exprKeywords";

function formatPreviewNum(n: number): string {
  if (!Number.isFinite(n)) return "";
  const t = Math.round(n * 1e6) / 1e6;
  if (Number.isInteger(t)) return String(t);
  return String(t)
    .replace(/(\.\d*?[1-9])0+$/, "$1")
    .replace(/\.$/, "");
}

/** Recursively expand `var(--*)` with a call-stack cycle guard (DAG-safe). */
function expandVarParams(
  raw: string,
  params: ReadonlyMap<string, string>,
  stack: string[]
): string {
  return raw.replace(
    /var\(\s*--([A-Za-z_][\w-]*)\s*\)/gi,
    (_, name: string) => {
      if (stack.includes(name)) return "NaN";
      const v = params.get(name);
      if (v == null || String(v).trim() === "") return "NaN";
      stack.push(name);
      const out = expandVarParams(`(${String(v).trim()})`, params, stack);
      stack.pop();
      return out;
    }
  );
}

/**
 * Expand editor-simplified bare param names (`(2 * D)`).
 * Must run on text that has no unresolved `var(--*)`, or after vars inside
 * a substituted value — never rewrite `P2` inside `var(--P2)`.
 */
function expandBareParams(
  raw: string,
  params: ReadonlyMap<string, string>,
  stack: string[]
): string {
  return raw.replace(/\b([A-Za-z_][\w-]*)\b/g, (id) => {
    if (EXPR_RESERVED.has(id.toLowerCase())) return id;
    if (!params.has(id)) return id;
    if (stack.includes(id)) return "NaN";
    const v = params.get(id)!;
    if (v.trim() === "") return "NaN";
    stack.push(id);
    let out = `(${v.trim()})`;
    out = expandVarParams(out, params, stack);
    out = expandBareParams(out, params, stack);
    stack.pop();
    return out;
  });
}

/** Substitute `var(--name)` / bare param names (nested derived props too). */
function substituteParams(
  raw: string,
  params: ReadonlyMap<string, string>
): string {
  const stack: string[] = [];
  let expr = expandVarParams(raw, params, stack);
  expr = expandBareParams(expr, params, stack);
  return expr;
}

/** Convert angle unit suffixes to degrees (svg3dx convention). */
function rewriteAngleUnits(expr: string): string {
  return expr.replace(
    /(\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(deg|rad|grad|turn)\b/gi,
    (_, num: string, unit: string) => {
      const n = Number(num);
      switch (unit.toLowerCase()) {
        case "deg":
          return String(n);
        case "rad":
          return `(${n}*180/Math.PI)`;
        case "grad":
          return `(${n}*0.9)`;
        case "turn":
          return `(${n}*360)`;
        default:
          return num;
      }
    }
  );
}

/** Split top-level comma args (respect nested parentheses). */
function splitTopLevelArgs(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < args.length; i++) {
    const c = args[i]!;
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(args.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(args.slice(start).trim());
  return out;
}

/** Rewrite `name(...)` with balanced parens; skip already-rewritten `Math.name(`. */
function rewriteCall(
  expr: string,
  name: string,
  wrap: (args: string) => string
): string {
  const re = new RegExp(`(?<!Math\\.)\\b${name}\\s*\\(`, "gi");
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  const s = expr;
  while ((m = re.exec(s)) !== null) {
    const startArgs = m.index + m[0].length;
    let depth = 1;
    let i = startArgs;
    while (i < s.length && depth > 0) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")") depth--;
      i++;
    }
    if (depth !== 0) break;
    const args = s.slice(startArgs, i - 1);
    out += s.slice(last, m.index);
    out += wrap(args);
    last = i;
    re.lastIndex = i;
  }
  return out + s.slice(last);
}

function prepareJsExpr(expr: string): string {
  let s = rewriteAngleUnits(expr);

  // Constants before any `Math.PI` / `Math.E` injection (avoid rewriting inside them).
  s = s.replace(/\bpi\b/gi, "Math.PI");
  s = s.replace(/\be\b/gi, "Math.E");
  s = s.replace(/\binfinity\b/gi, "Infinity");
  s = s.replace(/-infinity\b/gi, "-Infinity");
  s = s.replace(/\bnan\b/gi, "NaN");
  s = s.replace(/\bcalc\s*\(/gi, "(");

  s = rewriteCall(s, "asin", (a) => `((180/Math.PI)*Math.asin(${a}))`);
  s = rewriteCall(s, "acos", (a) => `((180/Math.PI)*Math.acos(${a}))`);
  s = rewriteCall(s, "atan2", (a) => `((180/Math.PI)*Math.atan2(${a}))`);
  s = rewriteCall(s, "atan", (a) => `((180/Math.PI)*Math.atan(${a}))`);

  // Forward trig: degrees → radians (skip `Math.sin` etc. via lookbehind in rewriteCall)
  s = rewriteCall(s, "sin", (a) => `Math.sin((Math.PI/180)*(${a}))`);
  s = rewriteCall(s, "cos", (a) => `Math.cos((Math.PI/180)*(${a}))`);
  s = rewriteCall(s, "tan", (a) => `Math.tan((Math.PI/180)*(${a}))`);

  s = s.replace(/\babs\s*\(/gi, "Math.abs(");
  s = s.replace(/\bsign\s*\(/gi, "Math.sign(");
  s = s.replace(/\bsqrt\s*\(/gi, "Math.sqrt(");
  s = s.replace(/\bpow\s*\(/gi, "Math.pow(");
  s = s.replace(/\bhypot\s*\(/gi, "Math.hypot(");
  s = s.replace(/\bexp\s*\(/gi, "Math.exp(");
  s = s.replace(/\bmin\s*\(/gi, "Math.min(");
  s = s.replace(/\bmax\s*\(/gi, "Math.max(");

  s = rewriteCall(s, "clamp", (a) => {
    const parts = splitTopLevelArgs(a);
    if (parts.length !== 3) return `clamp(${a})`;
    return `Math.max(${parts[0]},Math.min(${parts[1]},${parts[2]}))`;
  });

  s = rewriteCall(s, "log", (a) => {
    const parts = splitTopLevelArgs(a);
    if (parts.length === 2) {
      return `(Math.log(${parts[0]})/Math.log(${parts[1]}))`;
    }
    return `Math.log(${a})`;
  });

  s = rewriteCall(s, "mod", (a) => {
    const parts = splitTopLevelArgs(a);
    if (parts.length !== 2) return `mod(${a})`;
    return `((${parts[0]})%(${parts[1]})+(${parts[1]}))%(${parts[1]})`;
  });
  s = rewriteCall(s, "rem", (a) => {
    const parts = splitTopLevelArgs(a);
    if (parts.length !== 2) return `rem(${a})`;
    return `((${parts[0]})%(${parts[1]}))`;
  });

  s = rewriteCall(s, "round", (a) => {
    const parts = splitTopLevelArgs(a);
    let strategy = "nearest";
    let value: string;
    let step: string | undefined;
    if (
      parts[0] &&
      /^(nearest|up|down|to-zero)$/i.test(parts[0]) &&
      parts.length >= 2
    ) {
      strategy = parts[0].toLowerCase();
      value = parts[1]!;
      step = parts[2];
    } else {
      value = parts[0] ?? "0";
      step = parts[1];
    }
    const op =
      strategy === "up"
        ? "ceil"
        : strategy === "down"
          ? "floor"
          : strategy === "to-zero"
            ? "trunc"
            : "round";
    if (step) return `(Math.${op}((${value})/(${step}))*(${step}))`;
    return `Math.${op}(${value})`;
  });

  return s;
}

function charsetOk(js: string, allowLogic: boolean): boolean {
  const stripped = js
    .replace(/\bMath\.[A-Za-z]+/g, "0")
    .replace(/\b__eq\b/g, "0")
    .replace(/\b__ne\b/g, "0")
    .replace(/\bInfinity\b/g, "0")
    .replace(/\bNaN\b/g, "0")
    .replace(/\btrue\b/gi, "1")
    .replace(/\bfalse\b/gi, "0");
  const re = allowLogic
    ? /^[\d\s.+\-*/()eE&|!<=>,_]+$/
    : /^[\d\s.+\-*/()eE,]+$/;
  return re.test(stripped);
}

/** Spec §2.6: numeric `=` / `<>` use absolute tolerance 1e-9. */
function findEqualityOp(
  s: string
): { index: number; op: "=" | "<>" } | null {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (depth === 0) {
      if (s.startsWith("<>", i)) return { index: i, op: "<>" };
      if (c === "<" || c === ">") {
        if (s[i + 1] === "=") {
          i++;
          continue;
        }
        continue;
      }
      if (c === "=") return { index: i, op: "=" };
    }
  }
  return null;
}

function findOperandStart(s: string, opIndex: number): number {
  let depth = 0;
  for (let i = opIndex - 1; i >= 0; i--) {
    const c = s[i]!;
    if (c === ")") depth++;
    else if (c === "(") {
      if (depth === 0) return i + 1;
      depth--;
    } else if (depth === 0 && c === ",") {
      return i + 1;
    } else if (depth === 0) {
      const before = s.slice(0, i + 1);
      const m = before.match(/\b(and|or|not)(\s*)$/i);
      if (m && m.index !== undefined && m.index + m[0].length - 1 === i) {
        return m.index + m[0].length;
      }
    }
  }
  return 0;
}

function findOperandEnd(s: string, from: number): number {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i]!;
    if (c === "(") depth++;
    else if (c === ")") {
      if (depth === 0) return i;
      depth--;
    } else if (depth === 0 && c === ",") {
      return i;
    } else if (depth === 0) {
      const rest = s.slice(i);
      const m = rest.match(/^\s*\b(and|or)\b/i);
      if (m) return i;
    }
  }
  return s.length;
}

function rewriteEqualityWithTolerance(expr: string): string {
  let s = expr;
  for (let n = 0; n < 64; n++) {
    const hit = findEqualityOp(s);
    if (!hit) break;
    const leftStart = findOperandStart(s, hit.index);
    const rightEnd = findOperandEnd(s, hit.index + hit.op.length);
    const left = s.slice(leftStart, hit.index).trim();
    const right = s.slice(hit.index + hit.op.length, rightEnd).trim();
    const call =
      hit.op === "=" ? `__eq(${left},${right})` : `__ne(${left},${right})`;
    s = s.slice(0, leftStart) + call + s.slice(rightEnd);
  }
  return s;
}

/** Loop-injected names are not in `:root`; preview assumes the first iteration. */
const LOOP_PREVIEW_DEFAULTS: ReadonlyMap<string, string> = new Map(
  LOOP_INJECTED_PARAMS.map((k) => [k, "0"])
);

function paramsWithLoopDefaults(
  params: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  let merged: Map<string, string> | null = null;
  for (const [k, v] of LOOP_PREVIEW_DEFAULTS) {
    if (!params.has(k)) {
      if (!merged) merged = new Map(params);
      merged.set(k, v);
    }
  }
  return merged ?? params;
}

/**
 * Resolve an attr draft value to a preview string, or null if unknown.
 * Returns a number string for arithmetic, or `true` / `false` for conditions.
 */
export function previewExprResult(
  raw: string,
  params: ReadonlyMap<string, string>
): string | null {
  const s = raw.trim();
  if (!s) return null;

  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(s)) {
    return formatPreviewNum(Number(s));
  }
  if (/^(true|false)$/i.test(s)) return s.toLowerCase();

  const expr = substituteParams(s, paramsWithLoopDefaults(params));
  const arithJs = prepareJsExpr(expr);
  if (charsetOk(arithJs, false)) {
    try {
      // eslint-disable-next-line no-new-func
      const n = Function(`"use strict"; return (${arithJs});`)();
      if (typeof n === "number" && Number.isFinite(n)) {
        return formatPreviewNum(n);
      }
    } catch {
      /* fall through */
    }
  }

  let js = rewriteEqualityWithTolerance(arithJs);
  js = js.replace(/<=/g, "\0LE\0");
  js = js.replace(/>=/g, "\0GE\0");
  js = js.replace(/\0LE\0/g, "<=");
  js = js.replace(/\0GE\0/g, ">=");
  js = js.replace(/\band\b/gi, "&&");
  js = js.replace(/\bor\b/gi, "||");
  js = js.replace(/\bnot\b/gi, "!");

  if (!charsetOk(js, true)) return null;

  try {
    // eslint-disable-next-line no-new-func
    const v = Function(
      `"use strict";
      const __eq=(a,b)=>{a=Number(a);b=Number(b);if(Number.isNaN(a)||Number.isNaN(b))return false;if(!Number.isFinite(a)||!Number.isFinite(b))return a===b;return Math.abs(a-b)<1e-9;};
      const __ne=(a,b)=>{a=Number(a);b=Number(b);if(Number.isNaN(a)||Number.isNaN(b))return false;if(!Number.isFinite(a)||!Number.isFinite(b))return a!==b;return Math.abs(a-b)>=1e-9;};
      return (${js});`
    )();
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number" && Number.isFinite(v)) return formatPreviewNum(v);
    return null;
  } catch {
    return null;
  }
}
