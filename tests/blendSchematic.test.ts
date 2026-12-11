import { describe, expect, it } from "vitest";
import {
  approachWeight,
  blendCurveSchematicGeom,
  blendSchematicGeom,
  blendWeight,
} from "../src/utils/blendSchematic";

describe("blendSchematic weights (viewer-backed)", () => {
  it("matches linear / sine endpoints", () => {
    expect(blendWeight("linear", 0.5)).toBeCloseTo(0.5, 6);
    expect(blendWeight("sine", 0)).toBeCloseTo(0, 6);
    expect(blendWeight("sine", 1)).toBeCloseTo(1, 6);
  });

  it("approachWeight applies ease-out", () => {
    // linear f(x)=x → ease-out at 0.25 is 1-(1-0.25)=0.25
    expect(approachWeight("linear", 0.25, "out")).toBeCloseTo(0.25, 6);
    // quadratic via sine law still respects out mirroring at endpoints
    expect(approachWeight("sine", 0, "out")).toBeCloseTo(0, 6);
    expect(approachWeight("sine", 1, "out")).toBeCloseTo(1, 6);
  });

  it("builds schematic path strings", () => {
    const loft = blendSchematicGeom("linear");
    expect(loft.outline.startsWith("M")).toBe(true);
    expect(loft.startEdge).toContain("M");
    const curve = blendCurveSchematicGeom("cosine", 40, 24, 4, 4, 8, "in");
    expect(curve.curve.startsWith("M")).toBe(true);
  });
});
