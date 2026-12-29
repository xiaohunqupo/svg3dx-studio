/**
 * Primitive `form` attribute — mutually exclusive parameter systems (§3.2).
 * Shared vocabulary across kinds; each kind only exposes its own values.
 */

export type PrimitiveFormSpec = {
  /** Allowed `form` values (XML identifiers). */
  values: readonly string[];
  /** Default when omitted / for new inserts. */
  default: string;
  /** Attrs kept for every form. */
  shared: readonly string[];
  /** Attrs exclusive to each form value (stripped when inactive). */
  byForm: Readonly<Record<string, readonly string[]>>;
};

/** `form` specs keyed by primitive local name. */
export const PRIMITIVE_FORMS: Readonly<Record<string, PrimitiveFormSpec>> = {
  line: {
    values: ["length", "ends"],
    default: "length",
    shared: [],
    byForm: {
      length: ["length"],
      ends: ["from", "to"],
    },
  },
  arc: {
    values: ["angles", "ends", "three"],
    default: "angles",
    shared: [],
    byForm: {
      // angles: radius + startAngle + angle all required.
      angles: ["radius", "startAngle", "angle"],
      // ends: center+from+to; optional major; no radius.
      ends: ["center", "from", "to", "major"],
      // three: from+mid+to all required (rec. 100 0 0 / 70.71… / 0 100 0).
      three: ["from", "mid", "to"],
    },
  },
  path: {
    values: ["polyline", "segments"],
    default: "segments",
    shared: [],
    byForm: {
      polyline: ["points"],
      segments: [],
    },
  },
  // `sweep` has no `form`: trajectory is always a child `<s3dx:path>`.
  pipe: {
    values: ["inline", "child"],
    default: "child",
    shared: [],
    byForm: {
      inline: ["path"],
      child: [],
    },
  },
  dimension: {
    values: ["linear", "diameter", "radius", "angle", "arc"],
    default: "linear",
    shared: ["form", "precision", "unit"],
    byForm: {
      linear: ["from", "to", "offset"],
      diameter: ["from", "to", "center", "offset", "spherical"],
      radius: ["center", "to", "offset", "spherical"],
      angle: ["center", "from", "to", "radius", "major"],
      arc: ["center", "from", "to", "radius", "major"],
    },
  },
};

export function primitiveFormSpec(kind: string): PrimitiveFormSpec | null {
  return PRIMITIVE_FORMS[kind] ?? null;
}

function attrNonEmpty(
  attrs: Record<string, string> | null | undefined,
  name: string
): boolean {
  if (!attrs) return false;
  const direct = attrs[name];
  if (direct?.trim()) return true;
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(attrs)) {
    if (k.toLowerCase() === lower && v.trim()) return true;
  }
  return false;
}

/**
 * UI default when `form` is omitted (inspector / insert drafts).
 * Official optimize does **not** reverse-infer or write `form` — only strips
 * inactive sides when `form` is already explicit (svg3dx-core).
 */
export function inferPrimitiveForm(
  kind: string,
  attrs: Record<string, string> | null | undefined,
  opts?: { hasPathChild?: boolean; hasCurveChildren?: boolean }
): string {
  const spec = primitiveFormSpec(kind);
  if (!spec) return "";
  const written = attrs
    ? (attrs.form ?? attrs.Form ?? "").trim()
    : "";
  if (written && (spec.values as readonly string[]).includes(written)) {
    return written;
  }

  if (kind === "dimension") {
    const hasCenter = attrNonEmpty(attrs, "center");
    const hasFrom = attrNonEmpty(attrs, "from");
    const hasTo = attrNonEmpty(attrs, "to");
    if (hasCenter && hasFrom && hasTo) return "angle";
    if (hasCenter && hasTo && !hasFrom) return "radius";
    return "linear";
  }
  if (kind === "line") {
    if (attrNonEmpty(attrs, "to")) return "ends";
    return "length";
  }
  if (kind === "arc") {
    if (
      attrNonEmpty(attrs, "mid") &&
      attrNonEmpty(attrs, "from") &&
      attrNonEmpty(attrs, "to")
    ) {
      return "three";
    }
    // ends: to required; center defaults to origin; from may be omitted (path join).
    if (
      attrNonEmpty(attrs, "to") &&
      (attrNonEmpty(attrs, "from") || attrNonEmpty(attrs, "center"))
    ) {
      return "ends";
    }
    return "angles";
  }
  if (kind === "path") {
    if (opts?.hasCurveChildren) return "segments";
    if (attrNonEmpty(attrs, "points")) return "polyline";
    return spec.default;
  }
  if (kind === "pipe") {
    if (opts?.hasPathChild) return "child";
    if (attrNonEmpty(attrs, "path")) return "inline";
    return spec.default;
  }
  return spec.default;
}

/** Attr names active for `form` (shared + that side’s exclusives). */
export function activeFormAttrNames(kind: string, form: string): string[] {
  const spec = primitiveFormSpec(kind);
  if (!spec) return [];
  return [...spec.shared, ...(spec.byForm[form] ?? [])];
}

/** Attr names that belong to other forms and should be cleared. */
export function inactiveFormAttrNames(
  kind: string,
  form: string
): string[] {
  const spec = primitiveFormSpec(kind);
  if (!spec) return [];
  const active = new Set<string>([
    ...spec.shared,
    ...(spec.byForm[form] ?? []),
    "form",
  ]);
  const out: string[] = [];
  for (const [f, names] of Object.entries(spec.byForm)) {
    if (f === form) continue;
    for (const n of names) {
      if (!active.has(n)) out.push(n);
    }
  }
  return out;
}

/** Whether an attr should show for the current form (shared always). */
export function isAttrActiveForForm(
  kind: string,
  form: string,
  attrName: string
): boolean {
  const spec = primitiveFormSpec(kind);
  if (!spec) return true;
  if (attrName === "form") return true;
  if (spec.shared.includes(attrName)) return true;
  const exclusive = spec.byForm[form] ?? [];
  if (exclusive.includes(attrName)) return true;
  // Attr not listed in form system → always show (e.g. sweep refDir).
  const allExclusive = new Set(
    Object.values(spec.byForm).flatMap((xs) => [...xs])
  );
  return !allExclusive.has(attrName);
}
