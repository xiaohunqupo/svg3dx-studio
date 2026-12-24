import { describe, expect, it } from "vitest";
import { canMount, elementOf } from "../src/nsdef/index";

describe("section shape mount", () => {
  it("does not treat svg:path or svg:text as the core elements of the same local name", () => {
    expect(elementOf("svg:path")).toBeNull();
    expect(elementOf("svg:text")).toBeNull();
    expect(elementOf("path")?.name).toBe("path");
    expect(elementOf("text")?.name).toBe("text");
  });

  it("allows SVG profile shapes, including text, under a section", () => {
    expect(canMount("svg:circle", "section")).toBe(true);
    expect(canMount("svg:path", "section")).toBe(true);
    expect(canMount("svg:text", "section")).toBe(true);
    expect(canMount("text", "section")).toBe(false);
    expect(canMount("text", "svg:g")).toBe(true);
  });
});
