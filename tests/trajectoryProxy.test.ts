import { describe, expect, it } from "vitest";
import {
  listPathChildPaths,
  pathValueFromDocument,
} from "../src/interact/trajectoryProxy";
import { previewExprResult } from "../src/utils/exprEval";

/** `:root` only — mimics session `resolveAttr` (class vars stay unresolved). */
function rootEval(svg: string): (tok: string) => number | null {
  const params = new Map<string, string>();
  const block = /:root\s*\{([^}]*)\}/.exec(svg)?.[1] ?? "";
  for (const m of block.matchAll(/--([A-Za-z0-9_-]+)\s*:\s*([^;]+);/g)) {
    params.set(m[1]!, m[2]!.trim());
  }
  return (tok: string) => {
    const s = previewExprResult(tok, params);
    if (s == null) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };
}

describe("trajectory pathValueFromDocument", () => {
  it("resolves class-scoped arc attrs when session eval is root-only", () => {
    // Elbow loft: --R/--X/--Y live on class `.model`, not `:root`.
    // Without ancestor class params, radius/angle stay non-numeric and the
    // guide group is empty while :root polylines still draw.
    const elbow = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <style>
    :root { --P1: 150; --P2: 100; --P3: 90; --angle: 90; }
    .model {
      --Q: calc(pi / 180);
      --W: calc(var(--angle) / 2);
      --SA: calc(var(--W) * var(--Q));
      --SB: calc(var(--SA) * 2);
      --C: calc(var(--P1) / sin(var(--SA) * 180 / pi));
      --R: sqrt(var(--C) * var(--C) - var(--P1) * var(--P1));
      --X: calc(var(--P1) * cos(var(--SB) * 180 / pi));
      --Y: calc(var(--P1) * sin(var(--SB) * 180 / pi));
    }
  </style>
  <defs>
    <g id="g-model" class="model">
      <s3dx:loft solid="true">
        <s3dx:section><circle cx="0" cy="0" r="45"/></s3dx:section>
        <s3dx:section><circle cx="0" cy="0" r="40"/></s3dx:section>
        <s3dx:path form="segments">
          <s3dx:arc form="angles" radius="calc(abs(var(--R)))" startAngle="0"
                    angle="atan2(abs((0 - var(--R)) * (var(--X) + var(--P1))), (0 - var(--R)) * (var(--Y) - var(--R)))"/>
        </s3dx:path>
      </s3dx:loft>
    </g>
  </defs>
</svg>`;
    const guide = listPathChildPaths(elbow, "defs:g-model.0")[0]!;
    expect(guide).toBe("defs:g-model.0.2");

    const value = pathValueFromDocument(elbow, guide, rootEval(elbow)) as {
      segments: Array<Record<string, unknown>>;
    } | null;
    expect(value?.segments).toHaveLength(1);
    const arc = value!.segments[0]!;
    expect(arc.tag).toBe("arc");
    // R = 150; studio atan2 returns degrees (draft §2.6); sampleArc expects °.
    expect(arc.radius).toBeCloseTo(150, 3);
    expect(Number(arc.angle)).toBeCloseTo(90, 3);
    expect(Number(arc.startAngle)).toBe(0);
  });

  it("infers form=segments when form is omitted but line/arc children exist", () => {
    const svg = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs>
    <g id="main">
      <s3dx:loft>
        <s3dx:section><circle r="10"/></s3dx:section>
        <s3dx:path>
          <s3dx:line form="ends" from="0 0 0" to="100 0 0"/>
        </s3dx:path>
      </s3dx:loft>
    </g>
  </defs>
</svg>`;
    const guide = listPathChildPaths(svg, "defs:main.0")[0]!;
    const value = pathValueFromDocument(svg, guide) as {
      segments: Array<Record<string, unknown>>;
    } | null;
    expect(value?.segments).toHaveLength(1);
    expect(value!.segments[0]!.tag).toBe("line");
    expect(value!.segments[0]!.to).toEqual([100, 0, 0]);
  });
});
