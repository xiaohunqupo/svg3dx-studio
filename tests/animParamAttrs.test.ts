import { describe, expect, it } from "vitest";
import {
  animateParamAttrNames,
  rootParamAttrNames,
} from "../src/utils/animParamAttrs";

const doc = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <style>
    :root { --H: 10; --W: 20; }
  </style>
  <defs>
    <g id="box" style="--local: 1; --H: 99">
      <s3dx:box length="1" width="1" height="1"/>
      <s3dx:animate attributeName="--local" from="0" to="1" dur="1s"/>
    </g>
  </defs>
</svg>`;

describe("rootParamAttrNames / animateParamAttrNames", () => {
  it("lists :root dashed idents", () => {
    expect(rootParamAttrNames(doc)).toEqual(["--H", "--W"]);
  });

  it("root anim:N paths use :root only", () => {
    expect(animateParamAttrNames(doc, "anim:0")).toEqual(["--H", "--W"]);
  });

  it("nested animate lists host-scope cascade (incl. group --local)", () => {
    const names = animateParamAttrNames(doc, "defs:box.1");
    expect(names).toContain("--local");
    expect(names).toContain("--H");
    expect(names).toContain("--W");
  });
});
