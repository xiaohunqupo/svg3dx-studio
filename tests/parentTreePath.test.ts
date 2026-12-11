import { describe, expect, it } from "vitest";
import { parentTreePath } from "../src/interact/sectionProxy";

describe("parentTreePath", () => {
  it("strips the last index segment", () => {
    expect(parentTreePath("defs:box.1")).toBe("defs:box");
    expect(parentTreePath("defs:box.0.2")).toBe("defs:box.0");
  });

  it("returns null for root segments", () => {
    expect(parentTreePath("defs:box")).toBeNull();
    expect(parentTreePath("anim:0")).toBeNull();
  });
});
