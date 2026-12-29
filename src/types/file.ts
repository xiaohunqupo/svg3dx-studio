import type { StudioDocument } from "@/repos/types";

/** @deprecated Prefer StudioDocument — kept as alias for existing imports. */
export type StudioFile = StudioDocument;

/** Insertable geometry kinds (svg3dx draft 0.2, frame-first). */
export type GeometryKind =
  | "box"
  | "cylinder"
  | "sphere"
  | "cone"
  | "torus"
  | "wedge"
  | "pyramid"
  | "prism"
  | "sector-cylinder"
  | "line"
  | "arc"
  | "path"
  | "extrude"
  | "revolve"
  | "loft"
  | "sweep"
  | "pipe"
  | "gltf"
  | "svg3dx"
  /** Standalone planar face (also construct child under extrude/…). */
  | "section"
  | "text"
  | "label"
  | "dimension";

/** Bool / logic / loop containers (draft §5–7). */
export type ContainerKind =
  | "bool-union"
  | "bool-subtract"
  | "bool-intersect"
  | "if"
  | "if-not"
  | "loop-points"
  | "loop-range";

/** SMIL-shaped animation (draft §10) — insertable under groups / transform hosts. */
export type AnimationKind = "animate" | "animateTransform";

export type AddChildKind =
  | "group"
  | "locator"
  | GeometryKind
  | ContainerKind
  | AnimationKind;
