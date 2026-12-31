import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyNodeUpdates,
  getNodeSchema,
  listDocumentNodes,
  validateDocument,
  validateNodeAttrs,
} from "../src/chat/documentQuery";
import { applyDocumentEdits } from "../src/chat/documentEdits";
import { snippetForAnnotationInsert } from "../src/utils/annotationInsert";

const DOC = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2">
  <defs>
    <g id="main">
      <s3dx:cylinder id="pipe" diameter="90" height="140"/>
    </g>
  </defs>
  <s3dx:model id="solid-view" mode="solid" active="true">
    <s3dx:use href="#main"/>
  </s3dx:model>
</svg>`;

describe("AI annotation wiring", () => {
  it("exposes label and dimension schema, including caption text and enums", () => {
    const list = getNodeSchema("list");
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    const kinds = list.schema.params.map((p) => p.name);
    expect(kinds).toContain("label");
    expect(kinds).toContain("dimension");

    const label = getNodeSchema("label");
    expect(label.ok).toBe(true);
    if (!label.ok) return;
    expect(label.schema.params.some((p) => p.name === "text")).toBe(true);
    expect(label.schema.coords).toMatch(/parent-assembly/);
    expect(label.schema.params.find((p) => p.name === "from")?.type).toBe("xyz");
    expect(label.schema.params.find((p) => p.name === "via")?.type).toBe("xyz");
    expect(label.schema.params.find((p) => p.name === "terminator")?.values).toEqual([
      "arrow",
      "dot",
      "none",
    ]);

    const dimension = getNodeSchema("dimension");
    expect(dimension.ok).toBe(true);
    if (!dimension.ok) return;
    expect(dimension.schema.params.find((p) => p.name === "form")?.values).toEqual([
      "linear",
      "diameter",
      "radius",
      "angle",
      "arc",
    ]);
    expect(dimension.schema.params.find((p) => p.name === "offset")?.type).toBe("xyz");
    expect(dimension.schema.params.find((p) => p.name === "text-plane")?.values).toEqual([
      "line",
      "local",
    ]);
    expect(dimension.schema.params.find((p) => p.name === "text")?.name).toBe("text");
    expect(dimension.schema.params.find((p) => p.name === "spherical")?.type).toBe(
      "boolean"
    );
    expect(dimension.schema.params.find((p) => p.name === "major")?.type).toBe(
      "boolean"
    );
    expect(dimension.schema.params.find((p) => p.name === "precision")?.type).toBe(
      "number"
    );
  });

  it("keeps insert tag and offset, writes captions, and lists the body", () => {
    const inserted = applyDocumentEdits(DOC, [
      {
        op: "insert",
        parent: "main",
        kind: "label",
        attrs: {
          tag: "N1",
          from: "0 0 140",
          terminator: "arrow",
          text: "进气口",
        },
      },
      {
        op: "insert",
        parent: "main",
        kind: "dimension",
        attrs: {
          tag: "L",
          form: "linear",
          from: "0 0 0",
          to: "0 0 140",
          offset: "0 20 0",
          "text-plane": "local",
        },
      },
    ]);
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    expect(inserted.content).toContain('tag="N1"');
    expect(inserted.content).toContain("进气口");
    expect(inserted.content).toContain('offset="0 20 0"');
    expect(inserted.content).toContain('text-plane="local"');
    expect(inserted.results[0]?.text).toBe("进气口");

    const labels = listDocumentNodes(inserted.content, { kind: "label" });
    expect(labels.nodes[0]?.text).toBe("进气口");
    const dims = listDocumentNodes(inserted.content, { kind: "dimension" });
    expect(dims.nodes[0]?.text).toBe("");

    const updated = applyNodeUpdates(inserted.content, [
      { handle: labels.nodes[0]!.id!, updates: { text: "壳体" } },
      { handle: dims.nodes[0]!.id!, updates: { text: "H 140" } },
    ]);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.content).toContain(">壳体</s3dx:label>");
    expect(updated.content).toContain(">H 140</s3dx:dimension>");
    expect(updated.results[0]?.text).toBe("壳体");
  });

  it("inserts radius and arc snippets instead of leftover linear points", () => {
    const radius = snippetForAnnotationInsert(
      "dimension",
      "group",
      { form: "radius" },
      DOC,
      null
    );
    expect(radius).toContain('form="radius"');
    expect(radius).toContain("center=");
    expect(radius).not.toContain('form="linear"');

    const arc = applyDocumentEdits(DOC, [
      {
        op: "insert",
        parent: "main",
        kind: "dimension",
        attrs: {
          form: "arc",
          center: "0 0 0",
          from: "50 0 0",
          to: "0 50 0",
          radius: "70",
        },
      },
    ]);
    expect(arc.ok).toBe(true);
    if (!arc.ok) return;
    expect(arc.content).toContain('form="arc"');
    expect(arc.content).toContain('center="0 0 0"');
    expect(arc.content).not.toContain('offset="0 20 0"');
    expect(validateDocument(arc.content).documentValid).toBe(true);
  });

  it("uses the selected cylinder when inserting a linear dimension", () => {
    const inserted = applyDocumentEdits(
      DOC,
      [{ op: "insert", parent: "main", kind: "dimension", attrs: { form: "linear" } }],
      { selectedPath: "defs:main.0" }
    );
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    expect(inserted.content).toContain('to="0 0 140"');
  });

  it("infers radius from center and to when form is omitted", () => {
    const inserted = applyDocumentEdits(DOC, [
      {
        op: "insert",
        parent: "main",
        kind: "dimension",
        attrs: { center: "0 0 0", to: "50 0 0" },
      },
    ]);
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    const dim = inserted.content.match(/<s3dx:dimension\b[^>]*>/)?.[0] ?? "";
    expect(dim).toContain('form="radius"');
    expect(dim).toContain('center="0 0 0"');
    expect(dim).toContain('to="50 0 0"');
    expect(dim).not.toMatch(/\sfrom="/);
    expect(validateDocument(inserted.content).documentValid).toBe(true);
  });

  it("keeps authored measure points when a transformed cylinder is selected", () => {
    const withXf = DOC.replace(
      '<s3dx:cylinder id="pipe" diameter="90" height="140"/>',
      '<s3dx:cylinder id="pipe" diameter="90" height="140" s3dx:transform="translate(10 0 0)"/>'
    );
    const inserted = applyDocumentEdits(
      withXf,
      [
        {
          op: "insert",
          parent: "main",
          kind: "dimension",
          attrs: { form: "linear", from: "10 0 0", to: "10 0 50" },
        },
      ],
      { selectedPath: "defs:main.0" }
    );
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    const dim = inserted.content.match(/<s3dx:dimension\b[^>]*>/)?.[0] ?? "";
    expect(dim).toContain('from="10 0 0"');
    expect(dim).toContain('to="10 0 50"');
    expect(dim).not.toContain("translate(10 0 0)");
    expect(dim).not.toContain("calc(90 / 2 + 20)");
  });

  it("keeps a written sector-cylinder angle that differs from the evaluator default", () => {
    const inserted = applyDocumentEdits(DOC, [
      {
        op: "insert",
        parent: "main",
        kind: "sector-cylinder",
        attrs: { diameter: "80", height: "40", angle: "90" },
      },
    ]);
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    expect(inserted.content).toContain('angle="90"');
  });

  it("rejects an unknown dimension form", () => {
    const inserted = applyDocumentEdits(DOC, [
      {
        op: "insert",
        parent: "main",
        kind: "dimension",
        attrs: { form: "wedge", from: "0 0 0", to: "10 0 0" },
      },
    ]);
    expect(inserted.ok).toBe(false);
  });

  it("accepts the official label-dimension sample", () => {
    const sample = resolve(
      __dirname,
      "../../svg3dx/samples/draft-0.2/draft-0.2-label-dimension.svg3dx"
    );
    if (!existsSync(sample)) return;
    const report = validateDocument(readFileSync(sample, "utf8"));
    expect(report.issues.filter((issue) => issue.severity === "error")).toEqual(
      []
    );
    expect(report.documentValid).toBe(true);
  });

  it("reports a dimension that is missing measure points", () => {
    const broken = DOC.replace(
      "</g>",
      `  <s3dx:dimension id="bad" form="arc" from="50 0 0" to="0 50 0"/>
    </g>`
    );
    const report = validateDocument(broken);
    expect(report.documentValid).toBe(false);
    expect(report.issues.some((i) => i.code === "dimension.measure-missing")).toBe(
      true
    );
  });

  it("accepts text as a body update and rejects it on a box", () => {
    const ok = validateNodeAttrs(DOC, "label", null, { text: "  Inlet  " });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.updates.__textBody).toBe("Inlet");
    const bad = validateNodeAttrs(DOC, "box", null, { text: "nope" });
    expect(bad.ok).toBe(false);
  });
});
