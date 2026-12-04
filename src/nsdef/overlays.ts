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
  arc: {
    startAngle: { name: "form", values: ["angles"], whenEmpty: "angles" },
    angle: { name: "form", values: ["angles"], whenEmpty: "angles" },
    from: { name: "form", values: ["ends"], whenEmpty: "angles" },
    to: { name: "form", values: ["ends"], whenEmpty: "angles" },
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

/** Apply studio overlays onto an nsdef-derived field list. */
export function applyAttrOverlays(
  kind: string,
  fields: NsdefAttrField[]
): NsdefAttrField[] {
  const ph = PLACEHOLDERS[kind] ?? {};
  const vw = VISIBLE_WHEN[kind] ?? {};
  const labels = LABEL_KEYS[kind] ?? {};
  return fields.map((f) => {
    const next: NsdefAttrField = { ...f };
    if (ph[f.name] != null && next.placeholder == null) {
      next.placeholder = ph[f.name];
    }
    if (vw[f.name] && !next.visibleWhen) next.visibleWhen = vw[f.name];
    if (labels[f.name] && !next.labelKey) next.labelKey = labels[f.name];
    return next;
  });
}
