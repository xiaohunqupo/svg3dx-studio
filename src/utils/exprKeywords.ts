/**
 * Reserved identifiers for svg3dx expressions (draft §2.6).
 * Shared by preview eval, param tokenization, and colored mirror.
 */

/**
 * CSS Values Level 4 math function names (lowercase).
 * Longer names first where one prefixes another (`atan2` / `atan`) — keep in sync
 * with svg3dx-core `MATH_FUNCS`.
 */
export const MATH_FUNC_NAMES = [
  "calc",
  "min",
  "max",
  "clamp",
  "round",
  "mod",
  "rem",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan2",
  "atan",
  "pow",
  "sqrt",
  "hypot",
  "log",
  "exp",
  "abs",
  "sign",
] as const;

export const MATH_FUNC_SET: ReadonlySet<string> = new Set(MATH_FUNC_NAMES);

export const EXPR_CONSTANTS: ReadonlySet<string> = new Set([
  "pi",
  "e",
  "infinity",
  "nan",
]);

export const ROUND_STRATEGIES: ReadonlySet<string> = new Set([
  "nearest",
  "up",
  "down",
  "to-zero",
]);

export const LOGIC_KEYWORDS: ReadonlySet<string> = new Set([
  "and",
  "or",
  "not",
  "true",
  "false",
]);

/**
 * Names injected by `loop-range` / `loop-points` (not in `:root`).
 * Editor simplify/expand must treat these as params so `var(--loop-value)`
 * is not permanently stripped to a bare ident the core cannot resolve.
 */
export const LOOP_INJECTED_PARAMS = [
  "loop-index",
  "loop-value",
  "loop-value-x",
  "loop-value-y",
  "loop-value-z",
] as const;

export const LOOP_INJECTED_PARAM_SET: ReadonlySet<string> = new Set(
  LOOP_INJECTED_PARAMS
);

/** All idents that must not be treated as parameter names. */
export const EXPR_RESERVED: ReadonlySet<string> = new Set([
  ...MATH_FUNC_NAMES,
  ...EXPR_CONSTANTS,
  ...ROUND_STRATEGIES,
  ...LOGIC_KEYWORDS,
  "var",
]);

export function isExprReservedIdent(name: string): boolean {
  return EXPR_RESERVED.has(name.toLowerCase());
}

function nameBoundaryAt(s: string, i: number): boolean {
  if (i <= 0) return true;
  const prev = s[i - 1]!;
  if (/[a-z0-9_]/i.test(prev)) return false;
  if (prev === "-") {
    if (i >= 2) {
      const before = s[i - 2]!;
      if (/[a-z0-9_]/i.test(before) || before === "-") return false;
    }
    return true; // unary `-sin(`
  }
  return true;
}

/**
 * True if `raw` embeds `var(` or a math function call (not a plain literal).
 * Blocks dashed-ident false hits (`foo-sin(`, `cosign(`) but allows unary `-sin(`.
 */
export function containsExprCall(raw: string): boolean {
  const lower = raw.toLowerCase();
  const names = ["var", ...MATH_FUNC_NAMES];
  for (const name of names) {
    let from = 0;
    while (from < lower.length) {
      const i = lower.indexOf(name + "(", from);
      if (i < 0) break;
      if (nameBoundaryAt(lower, i)) return true;
      from = i + 1;
    }
  }
  return false;
}
