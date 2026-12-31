import { describe, expect, it } from "vitest";
import { canMount } from "../src/nsdef/index";
import {
  DIMENSION_SNIPPETS,
  insertChildIntoGroup,
  LABEL_LEADER_SNIPPET,
} from "../src/utils/svgEdit";
import { primitiveAttrFields } from "../src/utils/nodeSchema";
import {
  contextualAnnotationSnippet,
  snippetForAnnotationInsert,
} from "../src/utils/annotationInsert";
import { DIMENSION_SNIPPETS as SNIPS } from "../src/utils/svgEdit";

const shell = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs>
    <g id="main">
    </g>
  </defs>
  <s3dx:model id="solid-view" mode="solid" active="true">
    <s3dx:use href="#main"/>
  </s3dx:model>
</svg>`;

describe("annotation insert", () => {
  it("mounts labels and dimensions on assembly groups", () => {
    expect(canMount("label", "svg:g")).toBe(true);
    expect(canMount("dimension", "svg:g")).toBe(true);
    expect(canMount("label", "section")).toBe(false);
  });

  it("inserts a leader label and each dimension form", () => {
    let doc = insertChildIntoGroup(shell, "main", "label").content;
    expect(doc).toContain("<s3dx:label");
    doc = insertChildIntoGroup(doc, "main", "label", {
      snippet: LABEL_LEADER_SNIPPET,
    }).content;
    expect(doc).toContain('from="0 0 0"');
    for (const snippet of Object.values(DIMENSION_SNIPPETS)) {
      doc = insertChildIntoGroup(doc, "main", "dimension", { snippet }).content;
    }
    expect(doc).toContain('form="linear"');
    expect(doc).toContain('form="diameter"');
    expect(doc).toContain('form="radius"');
    expect(doc).toContain('form="angle"');
    expect(doc).toContain('form="arc"');
    expect(doc).toContain('spherical="true"');
  });

  it("shows dimension fields for the active form", () => {
    const fields = primitiveAttrFields("dimension");
    const radius = fields.find((f) => f.name === "radius");
    expect(radius?.visibleWhen?.values).toEqual(["angle", "arc"]);
    const labelFields = primitiveAttrFields("label");
    expect(labelFields.some((f) => f.name === "from")).toBe(true);
    expect(labelFields.some((f) => f.name === "terminator")).toBe(true);
    const to = fields.find((f) => f.name === "to");
    expect(to?.pointAttr || to?.attrType === "point").toBe(true);
    expect(fields.some((f) => f.name === "precision")).toBe(true);
    expect(fields.find((f) => f.name === "form")?.enumValues).toEqual([
      "linear",
      "diameter",
      "radius",
      "angle",
      "arc",
    ]);
    expect(fields.find((f) => f.name === "center")?.visibleWhen?.values).toContain(
      "diameter"
    );
  });

  it("rewrites insert snippets from root params and the selected solid", () => {
    const parametric = shell.replace(
      "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:s3dx=\"urn:s3dx:draft:0.2\">",
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <style>:root { --D: 80; --L: 120; --R: 36; --Ds: 48; }</style>`
    );
    expect(
      contextualAnnotationSnippet(SNIPS.linear, parametric, null)
    ).toContain("var(--L)");
    expect(
      contextualAnnotationSnippet(SNIPS.diameter, parametric, null)
    ).toContain("var(--D)");
    const withCyl = parametric.replace(
      '<g id="main">',
      `<g id="main">
    <s3dx:cylinder diameter="90" height="140" s3dx:transform="translate(10 0 0)"/>`
    );
    const linear = contextualAnnotationSnippet(
      SNIPS.linear,
      withCyl,
      "defs:main.0"
    );
    expect(linear).toContain('to="0 0 140"');
    expect(linear).toContain("translate(10 0 0)");
  });

  it("picks a leader or form-specific snippet for AI insert attrs", () => {
    expect(snippetForAnnotationInsert("label", "group", { from: "0 0 10" }, shell, null)).toContain(
      'from="'
    );
    expect(
      snippetForAnnotationInsert("dimension", "group", { form: "diameter" }, shell, null)
    ).toContain('form="diameter"');
  });
});
