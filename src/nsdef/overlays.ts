/**
 * Studio-only AttrField overlays (placeholders + visibleWhen + label keys).
 * nsdef remains the authority for names / types / enums / default=;
 * overlays only fill gaps (no nsdef default) and UI visibility rules.
 */

import type { NsdefAttrField } from "@/nsdef/types";

/**
 * Placeholder fallbacks when nsdef has no `default=`.
 * Prefer putting recommended / when-omitted values on the nsdef attr itself.
 */
const PLACEHOLDERS: Record<string, Record<string, string>> = {
  // Optional with no evaluator default (omit = solid pipe); UI example only.
  pipe: {
    innerRadius: "16",
    path: "0 0 0  100 0 0  100 0 100",
  },
  path: { form: "segments" },
  gltf: { href: "assets/model.glb" },
  material: { color: "#808080", metalness: "0", roughness: "0.5" },
};

type VisibleWhen = NonNullable<NsdefAttrField["visibleWhen"]>;

const VISIBLE_WHEN: Record<string, Record<string, VisibleWhen>> = {
  line: {
    length: { name: "form", values: ["length"], whenEmpty: "length" },
    from: { name: "form", values: ["ends"], whenEmpty: "length" },
    to: { name: "form", values: ["ends"], whenEmpty: "length" },
  },
  arc: {
    radius: { name: "form", values: ["angles"], whenEmpty: "angles" },
    startAngle: { name: "form", values: ["angles"], whenEmpty: "angles" },
    angle: { name: "form", values: ["angles"], whenEmpty: "angles" },
    center: { name: "form", values: ["ends"], whenEmpty: "angles" },
    from: {
      name: "form",
      values: ["ends", "three"],
      whenEmpty: "angles",
    },
    mid: { name: "form", values: ["three"], whenEmpty: "angles" },
    to: {
      name: "form",
      values: ["ends", "three"],
      whenEmpty: "angles",
    },
    major: { name: "form", values: ["ends"], whenEmpty: "angles" },
  },
  path: {
    points: { name: "form", values: ["polyline"], whenEmpty: "segments" },
  },
  sweep: {
    refDir: {
      name: "orient",
      values: ["fixed", "parallel"],
      whenEmpty: "frenet",
    },
    outerCornerRadius: {
      name: "outerCorner",
      values: ["round"],
      whenEmpty: "round",
    },
    innerCornerRadius: {
      name: "innerCorner",
      values: ["round"],
      whenEmpty: "round",
    },
  },
  pipe: {
    outerCornerRadius: {
      name: "outerCorner",
      values: ["round"],
      whenEmpty: "round",
    },
    innerCornerRadius: {
      name: "innerCorner",
      values: ["round"],
      whenEmpty: "round",
    },
    path: { name: "form", values: ["inline"], whenEmpty: "child" },
  },
};

const LABEL_KEYS: Record<string, Record<string, string>> = {
  animate: {
    from: "animFrom",
    to: "animTo",
    fill: "animFill",
  },
  animateTransform: {
    from: "animFrom",
    to: "animTo",
    fill: "animFill",
  },
};

/** Form-side required attrs (still `use=optional` in nsdef; required when visible). */
const REQUIRED_ATTRS: Record<string, ReadonlySet<string>> = {
  // length: length; ends: to required (from optional — path join may omit).
  line: new Set(["length", "to"]),
  // angles: radius+startAngle+angle; ends: to (center/from optional — defaults /
  // path join); three: mid+to (from seeded on form switch, not statically required
  // because the same field is optional under ends).
  arc: new Set(["radius", "startAngle", "angle", "mid", "to"]),
};

/** Apply studio overlays onto an nsdef-derived field list. */
export function applyAttrOverlays(
  kind: string,
  fields: NsdefAttrField[]
): NsdefAttrField[] {
  const ph = PLACEHOLDERS[kind] ?? {};
  const vw = VISIBLE_WHEN[kind] ?? {};
  const labels = LABEL_KEYS[kind] ?? {};
  const req = REQUIRED_ATTRS[kind];
  return fields.map((f) => {
    const next: NsdefAttrField = { ...f };
    if (ph[f.name] != null && next.placeholder == null) {
      next.placeholder = ph[f.name];
    }
    if (vw[f.name] && !next.visibleWhen) next.visibleWhen = vw[f.name];
    if (labels[f.name] && !next.labelKey) next.labelKey = labels[f.name];
    if (req?.has(f.name)) next.required = true;
    return next;
  });
}
