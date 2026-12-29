import { describe, expect, it } from "vitest";
import { appearanceFieldsForKind } from "../src/utils/nodeSchema";

describe("appearanceFieldsForKind", () => {
  it("omits opacity for text and keeps it for other drawables", () => {
    expect(appearanceFieldsForKind("text").map((f) => f.name)).toEqual([
      "fill",
      "material",
    ]);
    expect(appearanceFieldsForKind("label").map((f) => f.name)).toEqual([
      "fill",
      "material",
    ]);
    expect(appearanceFieldsForKind("box").map((f) => f.name)).toEqual([
      "fill",
      "material",
      "opacity",
    ]);
    expect(appearanceFieldsForKind("section").map((f) => f.name)).toEqual([
      "fill",
      "material",
      "opacity",
    ]);
  });
});
