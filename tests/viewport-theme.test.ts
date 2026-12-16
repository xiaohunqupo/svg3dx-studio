import { describe, expect, it } from "vitest";
import { readViewportBackground } from "../src/utils/viewportTheme";

describe("readViewportBackground", () => {
  it("never returns a bare var() (THREE.Color cannot parse those)", () => {
    document.documentElement.style.setProperty("--td-gray-color-2", "#e8eef2");
    document.documentElement.style.setProperty(
      "--td-bg-color-page",
      "var(--td-gray-color-2)"
    );
    const value = readViewportBackground();
    expect(value.startsWith("var(")).toBe(false);
    expect(value.length).toBeGreaterThan(0);
  });

  it("uses a concrete token when the page color is already a hex", () => {
    document.documentElement.style.setProperty("--td-bg-color-page", "#112233");
    expect(readViewportBackground()).toBe("#112233");
  });
});
