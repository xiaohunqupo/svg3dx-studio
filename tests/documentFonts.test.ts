import { describe, expect, it } from "vitest";
import {
  documentFontFamilies,
  fontFamilyChoices,
} from "../src/utils/documentFonts";

const DOC = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <s3dx:fonts>
    <s3dx:font family="Noto Sans SC" href="assets/NotoSansSC-Regular.otf"/>
    <s3dx:font family="Studio Sans" href="assets/studio.otf"/>
  </s3dx:fonts>
  <defs>
    <s3dx:fonts>
      <s3dx:font family="Studio Sans" href="assets/studio-dup.otf"/>
      <s3dx:font family="Label Face" href="assets/label.otf"/>
    </s3dx:fonts>
  </defs>
</svg>`;

describe("document font families", () => {
  it("lists the default face and document families once", () => {
    expect(documentFontFamilies(DOC)).toEqual([
      "Noto Sans SC",
      "Studio Sans",
      "Label Face",
    ]);
  });

  it("keeps an authored family that is not declared", () => {
    expect(fontFamilyChoices(DOC, "MissingFace")).toEqual([
      "Noto Sans SC",
      "Studio Sans",
      "Label Face",
      "MissingFace",
    ]);
  });
});
