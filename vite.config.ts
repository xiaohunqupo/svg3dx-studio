import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import wasm from "vite-plugin-wasm";
import AutoImport from "unplugin-auto-import/vite";
import Components from "unplugin-vue-components/vite";
import { TDesignResolver } from "@tdesign-vue-next/auto-import-resolver";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  needsCoreFsAccess,
  resolveAliases,
  studioPaths,
  useLocalStack,
} from "./scripts/localStack.mjs";

const studioRoot = path.dirname(fileURLToPath(import.meta.url));
const { viewerRoot, coreRoot, svg3dxRoot } = studioPaths(studioRoot);
const local = useLocalStack();
const allowCoreFs = needsCoreFsAccess(studioRoot);

function resolveSamplePath(): string | null {
  const candidates = [
    path.join(svg3dxRoot, "samples", "draft-0.2", "draft-0.2-example.svg3dx"),
    path.join(svg3dxRoot, "samples", "draft-0.2", "draft-0.2-point-ref.svg3dx"),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

// GitHub Pages project site: https://<user>.github.io/svg3dx-studio/
// Local / custom hosts: leave unset (defaults to "/").
const base = process.env.VITE_BASE || "/";

/** Published viewer emits `dist/createViewer.js` importing `./vendor/ViewHelper.js`, which tsc does not copy. The file ships in `src/vendor`. */
function resolveViewerViewHelper() {
  return {
    name: "svg3dx-viewer-view-helper",
    resolveId(source: string, importer?: string) {
      if (source !== "./vendor/ViewHelper.js" || !importer) return null;
      const normalized = importer.replaceAll("\\", "/");
      if (!normalized.includes("/svg3dx-viewer/dist/")) return null;
      const file = path.resolve(
        path.dirname(importer),
        "../src/vendor/ViewHelper.js"
      );
      return fs.existsSync(file) ? file : null;
    },
  };
}

/**
 * Dev dep prebundling resolves this import inside esbuild, which skips the
 * Vite plugin above. `vite build` (CI) does not use optimizeDeps.
 */
function viewHelperEsbuildPlugin() {
  return {
    name: "svg3dx-viewer-view-helper-dev",
    setup(build: {
      onResolve: (
        options: { filter: RegExp },
        callback: (args: { path: string; importer: string }) => {
          path: string;
        } | null
      ) => void;
    }) {
      build.onResolve({ filter: /^\.\/vendor\/ViewHelper\.js$/ }, (args) => {
        const normalized = args.importer.replaceAll("\\", "/");
        if (!normalized.includes("/svg3dx-viewer/dist/")) return null;
        const file = path.resolve(
          path.dirname(args.importer),
          "../src/vendor/ViewHelper.js"
        );
        return fs.existsSync(file) ? { path: file } : null;
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  base,
  plugins: [
    resolveViewerViewHelper(),
    vue(),
    wasm(),
    AutoImport({
      resolvers: [TDesignResolver({ library: "vue-next" })],
      dts: "src/auto-imports.d.ts",
    }),
    Components({
      resolvers: [TDesignResolver({ library: "vue-next" })],
      dts: "src/components.d.ts",
    }),
    {
      name: "svg3dx-sample-api",
      configureServer(server) {
        const samplesDir = path.join(svg3dxRoot, "samples");
        server.middlewares.use("/api/sample", (_req, res) => {
          const sample = resolveSamplePath();
          if (!sample) {
            res.statusCode = 404;
            res.end(
              JSON.stringify({
                error: `missing sample under ${samplesDir}`,
              })
            );
            return;
          }
          res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
          fs.createReadStream(sample).pipe(res);
        });
        // Local loose `.svg3dx` + relative `assets/*.glb` during `vite dev`.
        server.middlewares.use("/svg3dx-samples", (req, res, next) => {
          const url = new URL(req.url ?? "/", "http://local");
          const rel = decodeURIComponent(url.pathname);
          // Directory listing for local official-sample fetch (draft track).
          const listMode = url.searchParams.get("list");
          if (listMode === "1" || listMode === "assets" || listMode === "parts") {
            const draft = url.searchParams.get("draft") || "0.2";
            const draftDir = path.join(samplesDir, `draft-${draft}`);
            const dir =
              listMode === "assets"
                ? path.join(draftDir, "assets")
                : listMode === "parts"
                  ? path.join(draftDir, "parts")
                  : draftDir;
            if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: `missing ${dir}` }));
              return;
            }
            const names = fs
              .readdirSync(dir)
              .filter((n) =>
                listMode === "assets"
                  ? /\.(glb|gltf|png|jpe?g|webp|otf|ttf)$/i.test(n)
                  : listMode === "parts"
                    ? /\.(svg3dx|svg)$/i.test(n)
                    : /\.(svg3dx|svg|svg3dxz)$/i.test(n)
              )
              .sort();
            const urlPrefix =
              listMode === "assets"
                ? `/svg3dx-samples/draft-${draft}/assets`
                : listMode === "parts"
                  ? `/svg3dx-samples/draft-${draft}/parts`
                  : `/svg3dx-samples/draft-${draft}`;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify(
                names.map((name) => ({
                  name,
                  type: "file",
                  download_url: `${urlPrefix}/${name}`,
                }))
              )
            );
            return;
          }
          const filePath = path.normalize(path.join(samplesDir, rel));
          if (
            !filePath.startsWith(samplesDir) ||
            !fs.existsSync(filePath) ||
            !fs.statSync(filePath).isFile()
          ) {
            res.statusCode = 404;
            res.end("not found");
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          const type =
            ext === ".glb"
              ? "model/gltf-binary"
              : ext === ".gltf"
                ? "model/gltf+json"
                : ext === ".svg" || ext === ".svg3dx"
                  ? "image/svg+xml; charset=utf-8"
                  : ext === ".png"
                    ? "image/png"
                    : ext === ".jpg" || ext === ".jpeg"
                      ? "image/jpeg"
                      : ext === ".webp"
                        ? "image/webp"
                        : "application/octet-stream";
          res.setHeader("Content-Type", type);
          fs.createReadStream(filePath).pipe(res);
        });
        // Local vendor standards root (`registry.xml` + nsdefs) during `vite dev`.
        const namespacesDir = path.join(svg3dxRoot, "namespaces");
        server.middlewares.use("/svg3dx-namespaces", (req, res, next) => {
          const rel = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
          const filePath = path.normalize(path.join(namespacesDir, rel));
          if (
            !filePath.startsWith(namespacesDir) ||
            !fs.existsSync(filePath) ||
            !fs.statSync(filePath).isFile()
          ) {
            res.statusCode = 404;
            res.end("not found");
            return;
          }
          const ext = path.extname(filePath).toLowerCase();
          res.setHeader(
            "Content-Type",
            ext === ".xml"
              ? "application/xml; charset=utf-8"
              : "application/octet-stream"
          );
          fs.createReadStream(filePath).pipe(res);
        });
      },
    },
  ],
  resolve: {
    alias: resolveAliases(studioRoot),
  },
  server: {
    fs: {
      allow: local
        ? [studioRoot, viewerRoot, coreRoot, svg3dxRoot]
        : allowCoreFs
          ? [studioRoot, coreRoot, svg3dxRoot]
          : [studioRoot, svg3dxRoot],
    },
    // CopilotKit Runtime (`npm run copilot`) — chat + LLM settings API.
    proxy: {
      "/api/copilotkit": {
        target: "http://127.0.0.1:8200",
        changeOrigin: true,
      },
      "/api/studio-llm-config": {
        target: "http://127.0.0.1:8200",
        changeOrigin: true,
      },
    },
  },
  build: {
    target: "esnext",
    // Entry `import()`s (Browse / AiChat) would otherwise preload AI and 3D
    // graphs. Only TDesign is on the critical path.
    modulePreload: {
      resolveDependencies(_filename, deps) {
        return deps.filter((d) =>
          d.replaceAll("\\", "/").includes("tdesign-")
        );
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          const n = id.replaceAll("\\", "/");
          if (
            n.includes("/node_modules/tdesign-vue-next/") ||
            n.includes("/node_modules/tdesign-icons-vue-next/")
          ) {
            return "tdesign";
          }
        },
      },
    },
  },
  optimizeDeps: {
    // Keep viewer + CSG peers out of the dep optimizer so npm `overrides` on
    // `three-mesh-bvh` (pin 0.9.18 for three-bvh-csg) take effect without a
    // stale prebundle that swiss-cheeses boolean results.
    exclude: ["svg3dx-ffi-wasm", "svg3dx-viewer", "three-bvh-csg", "three-mesh-bvh"],
    ...(command === "serve"
      ? { esbuildOptions: { plugins: [viewHelperEsbuildPlugin()] } }
      : {}),
  },
}));
