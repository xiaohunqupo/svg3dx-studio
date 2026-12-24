import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

/** Prefer the installed package; fall back to a sibling checkout for local stacks. */
function firstExisting(...candidates: string[]): string {
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]!;
}

const viewerPkg = path.resolve(__dirname, "node_modules/svg3dx-viewer");
const viewerSibling = path.resolve(__dirname, "../svg3dx-viewer");

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // svg3dx-viewer dist imports this three example font (trajectoryProxy → viewer).
      "three/examples/fonts/helvetiker_regular.typeface.json": firstExisting(
        path.join(viewerPkg, "src/assets/helvetiker_regular.typeface.json"),
        path.join(viewerSibling, "src/assets/helvetiker_regular.typeface.json")
      ),
      // Viewer dist imports opentype.js; CI has no sibling checkout.
      "opentype.js": firstExisting(
        path.resolve(__dirname, "node_modules/opentype.js"),
        path.join(viewerSibling, "node_modules/opentype.js")
      ),
    },
  },
  test: {
    // Match viewer: Vite transforms JSON (helvetiker) pulled via svg3dx-viewer.
    environment: "happy-dom",
    include: ["tests/**/*.test.ts"],
    server: {
      deps: {
        inline: ["svg3dx-viewer"],
      },
    },
  },
});
