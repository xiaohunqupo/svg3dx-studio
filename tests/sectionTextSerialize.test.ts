import { describe, expect, it } from "vitest";
import {
  applySectionTextUprightDisplay,
  bakeSectionTextCanvasPose,
  buildSectionProfilePreviewSvg,
  buildShapeXml,
  extractShapesFromSvg,
  parseElementAttrs,
  parseSectionShapeDrafts,
  sectionTextUprightTransform,
  serializeSectionShapeDrafts,
} from "../src/utils/shapeSvgEditor";

describe("section text serialization", () => {
  it("keeps SVG text bodies when round-tripping a section", () => {
    const xml = `<s3dx:section>
      <text x="4" y="8" font-size="12">A8中</text>
      <circle cx="0" cy="0" r="10"/>
    </s3dx:section>`;
    const drafts = parseSectionShapeDrafts(xml);
    expect(drafts.some((d) => d.tag === "text")).toBe(true);
    const text = drafts.find((d) => d.tag === "text");
    expect(text?.xml).toContain("A8中");
    const joined = serializeSectionShapeDrafts(drafts);
    expect(joined).toContain(">A8中</text>");
  });

  it("keeps the text body when rebuilding shape markup from attrs", () => {
    const attrs = parseElementAttrs(
      `<text x="0" y="0" font-size="36">截面中文</text>`
    );
    expect(attrs.__textBody).toBe("截面中文");
    attrs.x = "4";
    expect(buildShapeXml("text", attrs)).toContain(">截面中文</text>");
  });

  it("flips preview text around the baseline and drops that transform on extract", () => {
    const svg = buildSectionProfilePreviewSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
        <defs>
          <g id="main">
            <s3dx:section>
              <text x="0" y="8" font-size="36">截面中文</text>
            </s3dx:section>
          </g>
        </defs>
      </svg>`,
      "defs:main.0"
    );
    expect(svg).toContain(`transform="${sectionTextUprightTransform(8)}"`);
    expect(svg).toContain(">截面中文</text>");

    const host = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", "4");
    text.setAttribute("y", "10");
    text.textContent = "截面中文";
    host.appendChild(text);
    applySectionTextUprightDisplay(text);
    // Drag composed onto the display flip: baseline (4, 10) lands at (14, 16).
    text.setAttribute("transform", "matrix(1 0 0 -1 10 26)");
    bakeSectionTextCanvasPose(text);
    expect(text.getAttribute("x")).toBe("14");
    expect(text.getAttribute("y")).toBe("16");
    expect(text.getAttribute("transform")).toBeNull();

    applySectionTextUprightDisplay(text);
    const extracted = extractShapesFromSvg(
      `<svg xmlns="http://www.w3.org/2000/svg">${text.outerHTML}</svg>`
    );
    expect(extracted).toHaveLength(1);
    expect(extracted[0]?.xml).toContain('x="14"');
    expect(extracted[0]?.xml).toContain('y="16"');
    expect(extracted[0]?.xml).not.toContain("transform");
    expect(extracted[0]?.xml).toContain(">截面中文</text>");
  });

  it("skips display-only glyph outlines when extracting shapes", () => {
    const extracted = extractShapesFromSvg(
      `<svg xmlns="http://www.w3.org/2000/svg">
        <text x="0" y="0" font-size="16">A</text>
        <g data-s3dx-text-outline="1"><path d="M 0 0 L 4 0 L 4 4 Z"/></g>
      </svg>`
    );
    expect(extracted).toHaveLength(1);
    expect(extracted[0]?.tag).toBe("text");
    expect(extracted[0]?.xml).toContain(">A</text>");
  });
});
