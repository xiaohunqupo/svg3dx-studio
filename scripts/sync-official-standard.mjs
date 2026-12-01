/**
 * Sync the bundled official svg3dx nsdef into src/standards/official/.
 * That directory is gitignored — authoritative source is the svg3dx repo.
 *
 * Prefer sibling ../svg3dx (or SVG3DX_ROOT); else fetch from GitHub raw.
 * Keep DRAFT in sync with OFFICIAL_SAMPLES_DRAFT in src/utils/officialSamples.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { studioPaths } from "./localStack.mjs";

const DRAFT = "0.2";
const REL_SPEC = path.join("namespaces", "svg3dx", `svg3dx.draft.${DRAFT}.xml`);
const RAW_URL =
  `https://raw.githubusercontent.com/xiaohunqupo/svg3dx/main/namespaces/svg3dx/svg3dx.draft.${DRAFT}.xml`;

const studioRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(studioRoot, "src", "standards", "official");
const outFile = path.join(outDir, `svg3dx.draft.${DRAFT}.xml`);

async function main() {
  fs.mkdirSync(outDir, { recursive: true });

  const { svg3dxRoot } = studioPaths(studioRoot);
  const localFile = path.join(svg3dxRoot, REL_SPEC);

  if (fs.existsSync(localFile)) {
    fs.copyFileSync(localFile, outFile);
    console.log(`[sync-official-standard] copied ${localFile} → ${outFile}`);
    return;
  }

  const res = await fetch(RAW_URL);
  if (!res.ok) {
    throw new Error(
      `[sync-official-standard] missing sibling ${localFile} and fetch failed: HTTP ${res.status} ${RAW_URL}`
    );
  }
  const text = await res.text();
  if (!text.trim().startsWith("<")) {
    throw new Error(`[sync-official-standard] unexpected body from ${RAW_URL}`);
  }
  fs.writeFileSync(outFile, text, "utf8");
  console.log(`[sync-official-standard] fetched ${RAW_URL} → ${outFile}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
