import { describe, expect, it } from "vitest";
import { documentChain, isDrillLeafPath } from "../src/interact/documentChain";

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs>
    <g id="main">
      <s3dx:section>
        <text x="0" y="0">截面中文</text>
      </s3dx:section>
      <s3dx:extrude length="18">
        <s3dx:section>
          <text x="0" y="0">A8</text>
        </s3dx:section>
      </s3dx:extrude>
      <s3dx:text font-size="24">空间标注回</s3dx:text>
      <s3dx:label tag="N1" s3dx:transform="translate(10 0 0)">进气口</s3dx:label>
      <s3dx:dimension tag="L" form="linear" from="0 0 0" to="0 0 40"/>
    </g>
  </defs>
  <s3dx:model id="solid-view" mode="solid" active="true">
    <s3dx:use href="#main"/>
  </s3dx:model>
</svg>
`;

describe("documentChain", () => {
  it("maps evaluator text node ids onto the assembly text element", () => {
    const chain = documentChain(SAMPLE, "model:solid-view.0", "main/text:0");
    expect(chain.map((step) => step.path)).toEqual([
      "model:solid-view.0",
      "defs:main",
      "defs:main.2",
    ]);
  });

  it("still maps section node ids after text is a chain primitive", () => {
    const chain = documentChain(SAMPLE, "model:solid-view.0", "main/section:0");
    expect(chain.map((step) => step.path)).toEqual([
      "model:solid-view.0",
      "defs:main",
      "defs:main.0",
    ]);
  });

  it("treats assembly text as a drill leaf", () => {
    expect(isDrillLeafPath(SAMPLE, "defs:main.2")).toBe(true);
  });

  it("maps evaluator label and dimension node ids onto those elements", () => {
    expect(
      documentChain(SAMPLE, "model:solid-view.0", "main/label:0").map(
        (step) => step.path
      )
    ).toEqual(["model:solid-view.0", "defs:main", "defs:main.3"]);
    expect(
      documentChain(SAMPLE, "model:solid-view.0", "main/dimension:0").map(
        (step) => step.path
      )
    ).toEqual(["model:solid-view.0", "defs:main", "defs:main.4"]);
  });
});
