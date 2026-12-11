import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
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
