/**
 * Studio-only AttrField overlays (placeholders + visibleWhen).
 * nsdef remains the authority for names / types / enums; these do not invent kinds.
 */

import type { NsdefAttrField } from "@/nsdef/types";

const PLACEHOLDERS: Record<string, Record<string, string>> = {
  box: {
    length: "100",
    width: "100",
    height: "100",
    lengthVec: "1 0 0",
    widthVec: "0 1 0",
  },
  cylinder: {
    diameter: "100",
    bottomCenterPt: "0 0 0",
    topCenterPt: "0 0 100",
  },
  sphere: { radius: "50", center: "0 0 0" },
  cone: {
    bottomDiameter: "100",
    topDiameter: "40",
    bottomCenterPt: "0 0 0",
    topCenterPt: "0 0 100",
  },
  torus: {
    diameter1: "100",
    diameter2: "25",
    angle: "360",
    torusCenterPt: "0 0 0",
    normal: "0 0 1",
  },
  wedge: {
    length: "100",
    width: "100",
    height: "100",
    lengthVec: "1 0 0",
    widthVec: "0 1 0",
    topLength: "0",
  },
  pyramid: {
    length: "100",
    width: "100",
    height: "100",
    lengthVec: "1 0 0",
    widthVec: "0 1 0",
    topLength: "0",
  },
  prism: {
    points: "0 0 0  100 0 0  100 100 0  0 100 0",
    height: "100",
  },
  "sector-cylinder": {
    diameter: "100",
    bottomCenterPt: "0 0 0",
    topCenterPt: "0 0 100",
    angle: "90",
  },
  point: { at: "0 0 0" },
  line: { from: "0 0 0", to: "100 0 0" },
  arc: {
    form: "angles",
    center: "0 0 0",
    normal: "0 0 1",
    radius: "100",
    xDir: "1 0 0",
    startAngle: "0",
    angle: "90",
    from: "0 0 0",
    to: "100 0 0",
  },
  path: {
    form: "segments",
    points: "0 0 0  100 0 0  100 0 100",
  },
  extrude: {
    origin: "0 0 0",
    normal: "0 0 1",
    xDir: "1 0 0",
    dir: "0 0 1",
    length: "100",
  },
  revolve: { angle: "360", solid: "true" },
  section: { origin: "0 0 0", normal: "0 0 1", xDir: "1 0 0" },
  loft: { solid: "true", blend: "linear" },
  sweep: {
    orient: "frenet",
    refDir: "0 0 1",
    solid: "true",
    outerCorner: "round",
    outerCornerRadius: "50",
    innerCorner: "round",
    innerCornerRadius: "50",
    miterLimit: "4",
  },
  pipe: {
    form: "child",
    radius: "20",
    innerRadius: "16",
    outerCorner: "round",
    outerCornerRadius: "50",
    innerCorner: "round",
    innerCornerRadius: "50",
    miterLimit: "4",
    path: "0 0 0  100 0 0  100 0 100",
  },
  gltf: { href: "assets/model.glb" },
  if: { test: "true" },
  "if-not": { test: "true" },
  "loop-points": { points: "0 0 0  100 0 0  100 100 0  0 100 0" },
  "loop-range": { start: "0", end: "3", step: "1" },
  animate: {
    attributeName: "--H",
    from: "0",
    to: "100",
    begin: "0s",
    dur: "2s",
    repeat: "1",
    fill: "remove",
    calcMode: "linear",
  },
  animateTransform: {
    attributeName: "transform",
    type: "rotate",
    from: "0 0 0",
    to: "0 0 90",
    begin: "0s",
    dur: "2s",
    repeat: "1",
    fill: "remove",
    calcMode: "linear",
  },
  model: { mode: "solid" },
  material: { color: "#808080", metalness: "0", roughness: "0.5" },
};

type VisibleWhen = NonNullable<NsdefAttrField["visibleWhen"]>;

const VISIBLE_WHEN: Record<string, Record<string, VisibleWhen>> = {
  arc: {
    xDir: { name: "form", values: ["angles"], whenEmpty: "angles" },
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
