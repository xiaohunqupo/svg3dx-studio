/**
 * Insert a path vertex on the nearest segment to a click (SVG user space).
 * Used by the section profile editor — SvgCanvas clonePathNode only splits the
 * currently selected segment at its midpoint.
 */

export type PathSegLike = {
  index: number;
  type: number;
  item: {
    x: number;
    y: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  };
  prev?: PathSegLike | null;
};

export type PathObjLike = {
  elem: SVGPathElement;
  segs: PathSegLike[];
  storeD?: () => void;
  init: () => PathObjLike;
  selectPt: (pt: number, ctrlNum?: number) => void;
  endChanges?: (text: string) => void;
};

const SEG_LINETO_ABS = 4;
const SEG_CURVETO_CUBIC_ABS = 6;

type Hit = {
  segIndex: number;
  t: number;
  x: number;
  y: number;
  dist2: number;
};

function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** Closest point on segment A→B; t in [0,1]. */
function closestOnLine(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number
): { t: number; x: number; y: number; dist2: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-12) {
    return { t: 0, x: ax, y: ay, dist2: dist2(px, py, ax, ay) };
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = ax + abx * t;
  const y = ay + aby * t;
  return { t, x, y, dist2: dist2(px, py, x, y) };
}

function cubicPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  return {
    x: uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x,
    y: uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y,
  };
}

/** Sample cubic for closest point; returns t in [0,1]. */
function closestOnCubic(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  px: number,
  py: number
): { t: number; x: number; y: number; dist2: number } {
  let bestT = 0;
  let best = { x: p0.x, y: p0.y };
  let bestD = dist2(px, py, p0.x, p0.y);
  const coarse = 24;
  for (let i = 0; i <= coarse; i++) {
    const t = i / coarse;
    const p = cubicPoint(p0, p1, p2, p3, t);
    const d = dist2(px, py, p.x, p.y);
    if (d < bestD) {
      bestD = d;
      bestT = t;
      best = p;
    }
  }
  // Local refine
  let lo = Math.max(0, bestT - 1 / coarse);
  let hi = Math.min(1, bestT + 1 / coarse);
  for (let k = 0; k < 12; k++) {
    const mid1 = lo + (hi - lo) / 3;
    const mid2 = hi - (hi - lo) / 3;
    const a = cubicPoint(p0, p1, p2, p3, mid1);
    const b = cubicPoint(p0, p1, p2, p3, mid2);
    if (dist2(px, py, a.x, a.y) < dist2(px, py, b.x, b.y)) hi = mid2;
    else lo = mid1;
  }
  bestT = (lo + hi) / 2;
  best = cubicPoint(p0, p1, p2, p3, bestT);
  bestD = dist2(px, py, best.x, best.y);
  return { t: bestT, x: best.x, y: best.y, dist2: bestD };
}

/** Nearest editable segment (L or C) to (px, py) in path user space. */
export function findNearestPathSegment(
  pathObj: PathObjLike,
  px: number,
  py: number
): Hit | null {
  let best: Hit | null = null;
  for (const seg of pathObj.segs) {
    const prev = seg.prev;
    if (!prev) continue;
    if (seg.type === SEG_LINETO_ABS) {
      const hit = closestOnLine(
        prev.item.x,
        prev.item.y,
        seg.item.x,
        seg.item.y,
        px,
        py
      );
      // Ignore near-endpoints (would duplicate a grip)
      if (hit.t < 0.02 || hit.t > 0.98) continue;
      if (!best || hit.dist2 < best.dist2) {
        best = {
          segIndex: seg.index,
          t: hit.t,
          x: hit.x,
          y: hit.y,
          dist2: hit.dist2,
        };
      }
    } else if (seg.type === SEG_CURVETO_CUBIC_ABS) {
      const p0 = { x: prev.item.x, y: prev.item.y };
      const p1 = { x: seg.item.x1 ?? prev.item.x, y: seg.item.y1 ?? prev.item.y };
      const p2 = { x: seg.item.x2 ?? seg.item.x, y: seg.item.y2 ?? seg.item.y };
      const p3 = { x: seg.item.x, y: seg.item.y };
      const hit = closestOnCubic(p0, p1, p2, p3, px, py);
      if (hit.t < 0.02 || hit.t > 0.98) continue;
      if (!best || hit.dist2 < best.dist2) {
        best = {
          segIndex: seg.index,
          t: hit.t,
          x: hit.x,
          y: hit.y,
          dist2: hit.dist2,
        };
      }
    }
  }
  return best;
}

/**
 * Split segment `segIndex` at parameter `t` / point (x,y).
 * Mutates the live SVGPathElement via pathSegList.
 */
export function insertNodeOnSegment(
  pathObj: PathObjLike,
  segIndex: number,
  t: number,
  x: number,
  y: number
): number | null {
  const seg = pathObj.segs[segIndex];
  if (!seg?.prev) return null;
  const prev = seg.prev;
  const list = pathObj.elem.pathSegList;
  const clampedT = Math.max(0.02, Math.min(0.98, t));

  pathObj.storeD?.();

  if (seg.type === SEG_LINETO_ABS) {
    const newseg = pathObj.elem.createSVGPathSegLinetoAbs(x, y);
    list.insertItemBefore(newseg, segIndex);
    return segIndex;
  }

  if (seg.type === SEG_CURVETO_CUBIC_ABS) {
    // de Casteljau split at clampedT
    const p0x = prev.item.x;
    const p0y = prev.item.y;
    const p1x = seg.item.x1 ?? p0x;
    const p1y = seg.item.y1 ?? p0y;
    const p2x = seg.item.x2 ?? seg.item.x;
    const p2y = seg.item.y2 ?? seg.item.y;
    const p3x = seg.item.x;
    const p3y = seg.item.y;
    const tt = clampedT;

    const q0x = p0x + (p1x - p0x) * tt;
    const q0y = p0y + (p1y - p0y) * tt;
    const q1x = p1x + (p2x - p1x) * tt;
    const q1y = p1y + (p2y - p1y) * tt;
    const q2x = p2x + (p3x - p2x) * tt;
    const q2y = p2y + (p3y - p2y) * tt;
    const r0x = q0x + (q1x - q0x) * tt;
    const r0y = q0y + (q1y - q0y) * tt;
    const r1x = q1x + (q2x - q1x) * tt;
    const r1y = q1y + (q2y - q1y) * tt;
    const sx = r0x + (r1x - r0x) * tt;
    const sy = r0y + (r1y - r0y) * tt;

    const first = pathObj.elem.createSVGPathSegCurvetoCubicAbs(
      sx,
      sy,
      q0x,
      q0y,
      r0x,
      r0y
    );
    const second = pathObj.elem.createSVGPathSegCurvetoCubicAbs(
      p3x,
      p3y,
      r1x,
      r1y,
      q2x,
      q2y
    );
    list.removeItem(segIndex);
    list.insertItemBefore(second, segIndex);
    list.insertItemBefore(first, segIndex);
    return segIndex;
  }

  return null;
}

/**
 * Activate the nearest segment to (px,py), insert a node there, rebuild grips,
 * select the new node. Returns the new grip index or null.
 */
export function addPathNodeAtPoint(
  pathObj: PathObjLike,
  px: number,
  py: number,
  maxDist = Infinity
): number | null {
  const hit = findNearestPathSegment(pathObj, px, py);
  if (!hit) return null;
  if (hit.dist2 > maxDist * maxDist) return null;

  // Highlight / activate the clicked edge (segment end grip).
  pathObj.selectPt(hit.segIndex);

  const newIndex = insertNodeOnSegment(
    pathObj,
    hit.segIndex,
    hit.t,
    hit.x,
    hit.y
  );
  if (newIndex == null) return null;

  pathObj.init();
  pathObj.selectPt(newIndex);
  pathObj.endChanges?.("Add path node at click");
  return newIndex;
}
