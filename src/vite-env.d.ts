/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

declare module "*.png" {
  const src: string;
  export default src;
}

/**
 * Legacy SVGPathSeg DOM API (removed from lib.dom; still used via svgcanvas).
 * Minimal surface for path node insert/split.
 */
interface SVGPathSeg {
  readonly pathSegType: number;
  readonly pathSegTypeAsLetter: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

interface SVGPathSegList {
  readonly numberOfItems: number;
  clear(): void;
  initialize(newItem: SVGPathSeg): SVGPathSeg;
  getItem(index: number): SVGPathSeg;
  insertItemBefore(newItem: SVGPathSeg, index: number): SVGPathSeg;
  replaceItem(newItem: SVGPathSeg, index: number): SVGPathSeg;
  removeItem(index: number): SVGPathSeg;
  appendItem(newItem: SVGPathSeg): SVGPathSeg;
}

interface SVGPathElement {
  readonly pathSegList: SVGPathSegList;
  createSVGPathSegLinetoAbs(x: number, y: number): SVGPathSeg;
  createSVGPathSegCurvetoCubicAbs(
    x: number,
    y: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): SVGPathSeg;
}
