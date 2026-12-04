/** Parsed nsdef types (draft 0.2 exploration track). */

export const SVG_NS = "http://www.w3.org/2000/svg";
export const NSDEF_NS = "urn:s3dx:nsdef:0.1";
export const S3DX_DRAFT_02 = "urn:s3dx:draft:0.2";

export type NsdefAttrType =
  | "string"
  | "number"
  | "boolean"
  | "enum"
  | "point"
  | "vector"
  | "matrix12"
  | "path"
  | "color"
  | "href";

/** nsdef types whose values hosts may resolve with the expression API. */
export const EXPR_CAPABLE_ATTR_TYPES: ReadonlySet<NsdefAttrType> = new Set([
  "number",
  "point",
  "vector",
  "matrix12",
]);

export function isExprCapableAttrType(
  type: NsdefAttrType | string | undefined
): boolean {
  return !!type && EXPR_CAPABLE_ATTR_TYPES.has(type as NsdefAttrType);
}

export type NsIdentity = {
  uri: string;
  local: string;
};

export type NsdefAttr = {
  name: string;
  type: NsdefAttrType;
  use: "required" | "optional";
  enumValues?: string[];
  /** Parallel to `enumValues` from `enum-display`. */
  enumDisplays?: string[];
  /** Parallel to `enumValues` from `enum-display-zh`. */
  enumDisplaysZh?: string[];
  /** From `default="…"` — scaffold / placeholder literal. */
  defaultValue?: string;
  title?: string;
  titleZh?: string;
  description?: string;
  descriptionZh?: string;
};

export type ConditionalChildren = {
  whenAttr: string;
  whenValue: string;
  children: string[];
};

export type NsdefElement = {
  name: string;
  title?: string;
  titleZh?: string;
  mount: string[];
  /** Default structural children tokens (`none` | `*` | names). */
  defaultChildren: string[];
  conditionalChildren: ConditionalChildren[];
  extends?: string;
  attrs: NsdefAttr[];
  /** Element body model from nsdef `@content` (e.g. text note). */
  content?: "text" | "empty";
  /** Element usage hint (`document` = document-level declaration). */
  use?: string;
};

export type NsdefShared = {
  name: string;
  attrs: NsdefAttr[];
};

/** Structure-contract allowlist under a require. */
export type StructureAllow = {
  metadata?: string[];
  geometry?: string[];
};

/** Nested structure requirement (model / group / role). */
export type StructureRequire = {
  kind: string;
  id?: string;
  idPattern?: string;
  role?: string;
  host?: string;
  mode?: string;
  active?: string;
  min: number;
  /** null = unbounded (`*` or omitted). */
  max: number | null;
  uses: string[];
  allow: StructureAllow[];
  children: StructureRequire[];
};

/** Named document structure contract from `<template>`. */
export type StructureTemplate = {
  name: string;
  title?: string;
  titleZh?: string;
  requires: StructureRequire[];
};

export type ParsedNsdef = {
  uri: string;
  prefix: string;
  version: string;
  title: string;
  titleZh: string;
  parentSets: Record<string, string[]>;
  shared: Record<string, NsdefShared>;
  elements: Record<string, NsdefElement>;
  templates: StructureTemplate[];
};

/** Studio AttrField-compatible shape produced from nsdef (+ overlays). */
export type NsdefAttrField = {
  name: string;
  labelKey?: string;
  /** Often seeded from nsdef `default`. */
  placeholder?: string;
  /** From nsdef `use="required"`. */
  required?: boolean;
  description?: string;
  descriptionZh?: string;
  enumValues?: readonly string[];
  enumDisplays?: readonly string[];
  enumDisplaysZh?: readonly string[];
  boolean?: boolean;
  pointAttr?: boolean;
  /** matrix12 / color / href hints for inspector widgets. */
  attrType?: NsdefAttrType;
  title?: string;
  titleZh?: string;
  visibleWhen?: {
    name: string;
    values: readonly string[];
    whenEmpty?: string;
  };
};
