/**
 * Studio attr default / placeholder normalization.
 *
 * Aligns with nsdef / spec §3.2:
 * - optional + `default` → omit from XML when empty or equal to default
 * - required + `default` → always write the default when empty or equal;
 *   UI may still *display* as unset (placeholder) when equal to default
 */

import {
  isIdentityTransformDisplay,
  splitVecTokens,
  vecEqualsDefault,
} from "@/utils/nodeSchema";

/** Attrs where an explicit value must stay even if it matches a hint. */
const SKIP_DEFAULT_BLANK = new Set([
  "id",
  "class",
  "type",
  "form",
  "mode",
  "active",
  "href",
  "xlink:href",
  "fill",
  "color",
  "material",
  "selector",
  "label",
  // Animation §10 — attributeName/dur/from/to are semantic keyframes; placeholders
  // are examples, not omit-defaults. (Geometry line/arc also use from/to names, so
  // those stay visible when equal to the recommended default — acceptable.)
  "attributeName",
  "from",
  "to",
  "dur",
]);

function bothNumericEqual(a: string, b: string): boolean {
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(a)) return false;
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(b)) return false;
  const na = Number(a);
  const nb = Number(b);
  return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 1e-9;
}

function tokensEqualDefault(value: string, identity: string): boolean {
  const vToks = splitVecTokens(value);
  const iToks = splitVecTokens(identity);
  if (!vToks.length || vToks.length !== iToks.length) return false;
  if (vToks.length === 3) return vecEqualsDefault(value, identity);
  for (let i = 0; i < vToks.length; i++) {
    const a = vToks[i]!;
    const b = iToks[i]!;
    if (bothNumericEqual(a, b) || a === b) continue;
    return false;
  }
  return true;
}

function equalsDefaultHint(value: string, defaultHint: string): boolean {
  const v = value.trim();
  const d = defaultHint.trim();
  if (!v || !d) return false;
  if (
    splitVecTokens(d).length === 12 &&
    splitVecTokens(v).length === 12 &&
    isIdentityTransformDisplay(v) &&
    isIdentityTransformDisplay(d)
  ) {
    return true;
  }
  if (bothNumericEqual(v, d) || v === d) return true;
  if (tokensEqualDefault(v, d)) return true;
  return false;
}

/**
 * Editor display: value equal to placeholder/default → "" (show as unset).
 * Applies to both required and optional so recommended defaults look unused.
 */
export function blankIfEqualsDefault(
  value: string,
  defaultHint: string | undefined | null,
  attrName?: string,
  _required?: boolean
): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  if (attrName && SKIP_DEFAULT_BLANK.has(attrName)) return v;

  const d = (defaultHint ?? "").trim();
  if (!d) return v;
  if (equalsDefaultHint(v, d)) return "";
  return v;
}

/**
 * Commit / store: what to write into XML.
 * - optional: empty or equals default → omit ("")
 * - required: empty or equals default → write the default string (must stay in XML)
 */
export function normalizeAttrCommit(
  value: string,
  defaultHint: string | undefined | null,
  attrName?: string,
  required?: boolean
): string {
  const v = (value ?? "").trim();
  const d = (defaultHint ?? "").trim();

  if (required) {
    if (attrName && SKIP_DEFAULT_BLANK.has(attrName)) return v;
    if (!v) return d;
    if (d && equalsDefaultHint(v, d)) return d;
    return v;
  }

  return blankIfEqualsDefault(v, d, attrName, false);
}

export function shouldBlankDefault(attrName: string): boolean {
  return !SKIP_DEFAULT_BLANK.has(attrName);
}
