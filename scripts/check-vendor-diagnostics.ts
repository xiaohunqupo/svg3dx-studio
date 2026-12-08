import assert from "node:assert/strict";
import {
  isCoreNamespaceBinding,
  listRootNamespaceBindings,
  removeOrphanStandardNodes,
} from "../src/utils/documentStandards.ts";

/** Mirrors sourceDiagnostics isRecognizedOpenTag (core locals stubbed). */
function recognized(content: string, rawName: string): boolean {
  const colon = rawName.indexOf(":");
  const local = (colon >= 0 ? rawName.slice(colon + 1) : rawName).toLowerCase();
  const core = new Set([
    "svg",
    "defs",
    "style",
    "script",
    "metadata",
    "title",
    "desc",
    "g",
    "text",
    "tspan",
    "cylinder",
    "box",
    "model",
    "use",
  ]);
  if (core.has(local)) return true;
  if (colon <= 0) return false;
  const prefix = rawName.slice(0, colon);
  const binding = listRootNamespaceBindings(content).find(
    (b) => b.prefix.toLowerCase() === prefix.toLowerCase()
  );
  if (!binding) return false;
  if (isCoreNamespaceBinding(binding)) return false;
  return true;
}

const OEM = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:s3dx="urn:s3dx:draft:0.2" xmlns:acme="urn:acme:equipment:1.0">
  <metadata><acme:profile version="1.0" spec="x"/></metadata>
  <acme:equipment tag="V-101"/>
  <s3dx:cylinder diameter="1" height="1"/>
  <s3dx:notAThing/>
</svg>`;

assert.equal(recognized(OEM, "acme:profile"), true);
assert.equal(recognized(OEM, "acme:equipment"), true);
assert.equal(recognized(OEM, "s3dx:cylinder"), true);
assert.equal(recognized(OEM, "s3dx:notAThing"), false);
assert.equal(
  recognized(OEM.replace(/\s*xmlns:acme="[^"]*"/, ""), "acme:profile"),
  false
);

const mixed = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:Acme="urn:acme:equipment:1.0">
  <metadata><acme:profile version="1.0" spec="x"/></metadata>
</svg>`;
assert.equal(removeOrphanStandardNodes(mixed).removed, 0);

console.log("vendor diagnostics checks passed");
