/**
 * Sync draft-0.2 nsdef exploration data into src/nsdef/data/ (gitignored optional copies).
 * Official core for Vite remains under standards/official/ (sync-official-standard).
 * This script also stages registry.xml + acme sample for offline/registry tooling.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { studioPaths } from "./localStack.mjs";

const studioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(studioRoot, "src", "nsdef", "data");
const { svg3dxRoot } = studioPaths(studioRoot);

const files = [
  ["namespaces/svg3dx/svg3dx.draft.0.2.xml", "svg3dx.draft.0.2.xml"],
  ["namespaces/registry.xml", "registry.xml"],
  ["namespaces/acme/acme.equipment.1.0.xml", "acme.equipment.1.0.xml"],
];

fs.mkdirSync(outDir, { recursive: true });
for (const [rel, name] of files) {
  const src = path.join(svg3dxRoot, rel);
  if (!fs.existsSync(src)) {
    console.warn(`[sync-nsdef-data] skip missing ${src}`);
    continue;
  }
  const dest = path.join(outDir, name);
  fs.copyFileSync(src, dest);
  console.log(`[sync-nsdef-data] copied ${src} → ${dest}`);
}
