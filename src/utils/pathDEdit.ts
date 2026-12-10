/**
 * Structured edit helpers for SVG path `d` — split commands so each number
 * can be edited (and take an expression) independently.
 */

import { splitVecTokens } from "@/utils/nodeSchema";

export type PathSeg = {
  /** Command letter (preserved case). */
  cmd: string;
  /** Operand tokens as raw strings (may be expressions). */
  values: string[];
};

/** Numbers consumed by one repetition of a command (0 = Z). */
export function pathCmdArity(cmd: string): number {
  switch (cmd.toUpperCase()) {
    case "Z":
      return 0;
    case "H":
    case "V":
      return 1;
    case "M":
    case "L":
    case "T":
      return 2;
    case "S":
    case "Q":
      return 4;
    case "C":
      return 6;
    case "A":
      return 7;
    default:
      return 0;
  }
}

/** Operand labels for UI rows (cycled for multi-pair commands). */
export function pathValueLabels(cmd: string): string[] {
  switch (cmd.toUpperCase()) {
    case "M":
    case "L":
    case "T":
      return ["x", "y"];
    case "H":
      return ["x"];
    case "V":
      return ["y"];
    case "C":
      return ["x1", "y1", "x2", "y2", "x", "y"];
    case "S":
      return ["x2", "y2", "x", "y"];
    case "Q":
      return ["x1", "y1", "x", "y"];
    case "A":
      return ["rx", "ry", "rot", "large", "sweep", "x", "y"];
    default:
      return [];
  }
}

const PATH_CMD_LETTER = /^[MmLlHhVvCcSsQqTtAaZz]$/;

function isIdentStart(c: string): boolean {
  return /[A-Za-z_]/.test(c);
}

/** Index just past the matching `)` for `s[openIdx] === '('`. */
function endOfBalancedParen(s: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return s.length;
}

/**
 * Lex path `d` into command letters and operand tokens.
 * Operands may be plain numbers or expressions (`calc(...)`, `var(--x)`,
 * `sqrt(...)`, bare params). Command letters must not steal the leading
 * letter of `calc` / `cos` / etc. (previous regex did that and broke profiles).
 */
export function tokenizePathD(d: string): string[] {
  const s = d.trim();
  if (!s) return [];
  const tokens: string[] = [];
  let i = 0;
  const n = s.length;

  const skipSep = () => {
    while (i < n && /[\s,]/.test(s[i]!)) i += 1;
  };

  while (i < n) {
    skipSep();
    if (i >= n) break;
    const c = s[i]!;

    // Number (optional sign). Signs before idents are rare; keep classic SVG form.
    if (
      /[0-9.]/.test(c) ||
      ((c === "+" || c === "-") && i + 1 < n && /[0-9.]/.test(s[i + 1]!))
    ) {
      const start = i;
      if (s[i] === "+" || s[i] === "-") i += 1;
      while (i < n && /[0-9]/.test(s[i]!)) i += 1;
      if (i < n && s[i] === ".") {
        i += 1;
        while (i < n && /[0-9]/.test(s[i]!)) i += 1;
      }
      if (i < n && (s[i] === "e" || s[i] === "E")) {
        let j = i + 1;
        if (j < n && (s[j] === "+" || s[j] === "-")) j += 1;
        if (j < n && /[0-9]/.test(s[j]!)) {
          i = j;
          while (i < n && /[0-9]/.test(s[i]!)) i += 1;
        }
      }
      tokens.push(s.slice(start, i));
      continue;
    }

    // Path command letter, or ident / function call / bare param.
    if (isIdentStart(c)) {
      // `M10` → cmd M + number 10. `calc(...)` / `var(--x)` stay whole tokens
      // because the next char after a cmd letter is another letter.
      if (
        PATH_CMD_LETTER.test(c) &&
        (i + 1 >= n || !/[A-Za-z_]/.test(s[i + 1]!))
      ) {
        tokens.push(c);
        i += 1;
        continue;
      }
      const start = i;
      i += 1;
      while (i < n && /[A-Za-z0-9_]/.test(s[i]!)) i += 1;
      if (i < n && s[i] === "(") {
        // calc(...), var(--x), sqrt(...), max(...), …
        i = endOfBalancedParen(s, i);
      }
      tokens.push(s.slice(start, i));
      continue;
    }

    // Legacy `{expr}` operand.
    if (c === "{") {
      const start = i;
      i += 1;
      while (i < n && s[i] !== "}") i += 1;
      if (i < n) i += 1;
      tokens.push(s.slice(start, i));
      continue;
    }

    // Unknown character — skip so a bad glyph does not stall the scan.
    i += 1;
  }
  return tokens;
}

/**
 * Tokenize `d` into command segments. Number-like tokens and expression
 * operands (`calc(...)`, `var(--x)`, math calls, bare params) stay intact.
 */
export function parsePathD(d: string): PathSeg[] {
  const tokens = tokenizePathD(d);
  if (!tokens.length) return [];
  const segs: PathSeg[] = [];
  let cmd = "";
  let values: string[] = [];

  const flush = () => {
    if (!cmd) return;
    segs.push({ cmd, values });
    cmd = "";
    values = [];
  };

  for (const tok of tokens) {
    if (tok.length === 1 && PATH_CMD_LETTER.test(tok)) {
      flush();
      cmd = tok;
      values = [];
      continue;
    }
    if (!cmd) continue;
    values.push(tok);
  }
  flush();
  return segs;
}

export function serializePathD(segs: PathSeg[]): string {
  return segs
    .map((s) => {
      if (!s.values.length) return s.cmd;
      return `${s.cmd} ${s.values.join(" ")}`;
    })
    .join(" ")
    .trim();
}

/** Group path operands into xy pairs (and leftover scalars) for VecRgb editors. */
export function pathSegXyPairs(seg: PathSeg): {
  pairs: Array<[string, string]>;
  scalars: string[];
} {
  const upper = seg.cmd.toUpperCase();
  if (upper === "A") {
    const v = seg.values;
    return {
      pairs: [
        [v[0] ?? "", v[1] ?? ""],
        [v[5] ?? "", v[6] ?? ""],
      ],
      scalars: [v[2] ?? "", v[3] ?? "", v[4] ?? ""],
    };
  }
  if (upper === "H" || upper === "V") {
    return { pairs: [], scalars: [...seg.values] };
  }
  if (upper === "Z") {
    return { pairs: [], scalars: [] };
  }
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i + 1 < seg.values.length; i += 2) {
    pairs.push([seg.values[i]!, seg.values[i + 1]!]);
  }
  const scalars =
    seg.values.length % 2 === 1
      ? [seg.values[seg.values.length - 1]!]
      : [];
  return { pairs, scalars };
}

/** Write xy pairs (+ optional arc scalars) back onto a segment. */
export function applyPathSegXyPairs(
  seg: PathSeg,
  pairs: Array<[string, string]>,
  scalars: string[] = []
): PathSeg {
  const upper = seg.cmd.toUpperCase();
  if (upper === "A") {
    return {
      cmd: seg.cmd,
      values: [
        pairs[0]?.[0] ?? "",
        pairs[0]?.[1] ?? "",
        scalars[0] ?? "",
        scalars[1] ?? "",
        scalars[2] ?? "",
        pairs[1]?.[0] ?? "",
        pairs[1]?.[1] ?? "",
      ],
    };
  }
  if (upper === "H" || upper === "V") {
    return { cmd: seg.cmd, values: [...scalars] };
  }
  if (upper === "Z") {
    return { cmd: seg.cmd, values: [] };
  }
  return {
    cmd: seg.cmd,
    values: pairs.flatMap(([x, y]) => [x, y]),
  };
}

const PLAIN_NUMBER_RE =
  /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

function isPlainNumberToken(raw: string): boolean {
  return PLAIN_NUMBER_RE.test(raw.trim());
}

/** Evaluate one operand; keep original when `evalToken` fails. */
function evalPathOperand(
  raw: string,
  evalToken: (raw: string) => string | null
): string {
  const s = raw.trim();
  if (!s || isPlainNumberToken(s)) return s;
  const ev = evalToken(s);
  return ev != null && isPlainNumberToken(ev) ? ev : s;
}

/**
 * Resolve expression operands in path `d` to plain numbers (SvgCanvas /
 * parseSvgPath2D / inspector preview). Returns authored `d` if any token fails.
 */
export function pathDForCanvas(
  d: string,
  evalToken: (raw: string) => string | null
): string {
  const segs = parsePathD(d);
  if (!segs.length) return d;
  const next: PathSeg[] = segs.map((seg) => ({
    cmd: seg.cmd,
    values: seg.values.map((v) => evalPathOperand(v, evalToken)),
  }));
  if (!next.every((seg) => seg.values.every((v) => isPlainNumberToken(v)))) {
    return d;
  }
  const serialized = serializePathD(next);
  return serialized === d.trim() ? d : serialized;
}

/**
 * Resolve expression tokens in polygon/polyline `points` to plain numbers.
 */
export function pointsForCanvas(
  points: string,
  evalToken: (raw: string) => string | null
): string {
  const toks = splitVecTokens(points);
  if (!toks.length) return points;
  const next = toks.map((v) => evalPathOperand(v, evalToken));
  if (!next.every((v) => isPlainNumberToken(v))) return points;
  const serialized = next.join(" ");
  return serialized === points.trim() ? points : serialized;
}
