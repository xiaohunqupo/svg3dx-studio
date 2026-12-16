import { describe, expect, it } from "vitest";
import { planBrowserImport } from "@/utils/browserFileImport";
import {
  buildLibraryNestedRecipeUrls,
  listSvg3dxHrefs,
  revokeEphemeralNestedRecipeUrls,
} from "@/utils/nestedRecipeResolve";
import type { StudioDocument } from "@/repos/types";

function item(
  name: string,
  relativePath: string,
  content = `<svg xmlns:s3dx="urn:s3dx:draft:0.2">${name}</svg>`
): { file: File; relativePath: string } {
  return {
    file: new File([content], name, { type: "image/svg+xml" }),
    relativePath,
  };
}

const nestedParent = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs><g id="assembly">
    <s3dx:svg3dx href="parts/nested-child.svg3dx" model="solid-view"/>
  </g></defs>
</svg>`;

const nestedAnimateParent = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs><g id="assembly">
    <s3dx:svg3dx href="parts/nested-child-animate.svg3dx" model="solid-view"/>
  </g></defs>
</svg>`;

function doc(
  id: string,
  name: string,
  browseFolder: string,
  content: string
): StudioDocument {
  return {
    id,
    name,
    content,
    updatedAt: 0,
    meta: browseFolder ? { browseFolder } : undefined,
  };
}

describe("listSvg3dxHrefs", () => {
  it("extracts s3dx:svg3dx href paths", () => {
    expect(listSvg3dxHrefs(nestedParent)).toEqual([
      "parts/nested-child.svg3dx",
    ]);
    expect(listSvg3dxHrefs(nestedAnimateParent)).toEqual([
      "parts/nested-child-animate.svg3dx",
    ]);
  });
});

describe("planBrowserImport nested recipes", () => {
  it("imports parts as documents and does not attach them as sidecars", () => {
    const planned = planBrowserImport([
      item(
        "draft-0.2-nested-animate.svg3dx",
        "draft-0.2/draft-0.2-nested-animate.svg3dx",
        nestedAnimateParent
      ),
      item(
        "draft-0.2-nested-svg3dx.svg3dx",
        "draft-0.2/draft-0.2-nested-svg3dx.svg3dx",
        nestedParent
      ),
      item(
        "draft-0.2-box.svg3dx",
        "draft-0.2/draft-0.2-box.svg3dx",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"><s3dx:box/></svg>`
      ),
      item("nested-child.svg3dx", "draft-0.2/parts/nested-child.svg3dx"),
      item(
        "nested-child-animate.svg3dx",
        "draft-0.2/parts/nested-child-animate.svg3dx"
      ),
    ]);

    expect(planned.docs.map((d) => d.relativePath).sort()).toEqual([
      "draft-0.2/draft-0.2-box.svg3dx",
      "draft-0.2/draft-0.2-nested-animate.svg3dx",
      "draft-0.2/draft-0.2-nested-svg3dx.svg3dx",
      "draft-0.2/parts/nested-child-animate.svg3dx",
      "draft-0.2/parts/nested-child.svg3dx",
    ]);
    expect(planned.assets).toEqual([]);
  });

  it("does not attach peer .svg3dx in the same folder as nested sidecars", () => {
    const planned = planBrowserImport([
      item("a.svg3dx", "pack/a.svg3dx"),
      item("b.svg3dx", "pack/b.svg3dx"),
    ]);
    expect(planned.assets).toEqual([]);
  });
});

describe("buildLibraryNestedRecipeUrls", () => {
  it("resolves referenced parts from sibling library documents", () => {
    const files = [
      doc(
        "parent",
        "draft-0.2-nested-svg3dx.svg3dx",
        "draft-0.2",
        nestedParent
      ),
      doc(
        "peer",
        "draft-0.2-box.svg3dx",
        "draft-0.2",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"><s3dx:box/></svg>`
      ),
      doc(
        "child",
        "nested-child.svg3dx",
        "draft-0.2/parts",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"><s3dx:box/></svg>`
      ),
      doc(
        "animate",
        "nested-child-animate.svg3dx",
        "draft-0.2/parts",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"><s3dx:box/></svg>`
      ),
    ];

    const urls = buildLibraryNestedRecipeUrls(
      nestedParent,
      "draft-0.2",
      files
    );
    expect(Object.keys(urls)).toEqual(["parts/nested-child.svg3dx"]);
    expect(urls["parts/nested-child.svg3dx"]).toMatch(/^blob:/);

    // Peer sample must never appear as a nested recipe URL.
    expect(urls["draft-0.2-box.svg3dx"]).toBeUndefined();

    revokeEphemeralNestedRecipeUrls();
  });

  it("skips hrefs already present in persisted assetUrls", () => {
    const files = [
      doc("parent", "parent.svg3dx", "pack", nestedParent),
      doc(
        "child",
        "nested-child.svg3dx",
        "pack/parts",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"/>`
      ),
    ];
    const urls = buildLibraryNestedRecipeUrls(nestedParent, "pack", files, {
      "parts/nested-child.svg3dx": "blob:already",
    });
    expect(urls).toEqual({});
    revokeEphemeralNestedRecipeUrls();
  });
});
