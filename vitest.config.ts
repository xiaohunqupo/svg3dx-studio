import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // svg3dx-viewer dist imports this three example font (trajectoryProxy → viewer).
      "three/examples/fonts/helvetiker_regular.typeface.json": path.resolve(
        __dirname,
        "../svg3dx-viewer/src/assets/helvetiker_regular.typeface.json"
      ),
      // Viewer dist imports opentype.js; Studio does not install that package.
      "opentype.js": path.resolve(
        __dirname,
        "../svg3dx-viewer/node_modules/opentype.js"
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
