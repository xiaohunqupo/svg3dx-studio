/**
 * One-shot **local** sibling stack build:
 *   svg3dx-core (wasm) → svg3dx-viewer → svg3dx-studio (local aliases)
 *
 * Usage (from svg3dx-studio):
 *   npm run build:all:local
 *   npm run build:all:local:dev    # stop after wasm + viewer
 *   npm run build:all:local:full   # + C DLL / header / dump_json
 *
 * For npm-only studio artifacts (CI-like): `npm run build:all`
 *
 * Flags:
 *   --skip-tests   skip `cargo test -p svg3dx-core`
 *   --full-core    also build C DLL + header + dump_json (cmake)
 *   --dev          stop after core wasm + viewer lib (then `npm run dev:local`)
 *
 * Env:
 *   SVG3DX_CORE_ROOT / SVG3DX_VIEWER_ROOT  override sibling paths
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const studioRoot = path.resolve(here, "..");
const args = new Set(process.argv.slice(2));
const skipTests = args.has("--skip-tests");
const fullCore = args.has("--full-core");
const devOnly = args.has("--dev");

const coreRoot = process.env.SVG3DX_CORE_ROOT
  ? path.resolve(process.env.SVG3DX_CORE_ROOT)
  : path.resolve(studioRoot, "../svg3dx-core");
const viewerRoot = process.env.SVG3DX_VIEWER_ROOT
  ? path.resolve(process.env.SVG3DX_VIEWER_ROOT)
  : path.resolve(studioRoot, "../svg3dx-viewer");

const cargoBin = path.join(
  process.env.USERPROFILE || process.env.HOME || "",
  ".cargo",
  "bin"
);
const pathEnv = [cargoBin, process.env.Path || process.env.PATH || ""]
  .filter(Boolean)
  .join(path.delimiter);

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function step(n, total, title) {
  console.log(`\n==> [${n}/${total}] ${title}`);
}

function run(cmd, cmdArgs, cwd, env = {}) {
  console.log(`    $ ${cmd} ${cmdArgs.join(" ")}`);
  const r = spawnSync(cmd, cmdArgs, {
    cwd,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, Path: pathEnv, PATH: pathEnv, ...env },
  });
  if ((r.status ?? 1) !== 0) {
    fail(`${cmd} failed (exit ${r.status ?? "?"}) in ${cwd}`);
  }
}

function requireDir(root, label) {
  if (!fs.existsSync(root)) {
    fail(`${label} not found: ${root}`);
  }
}

requireDir(coreRoot, "svg3dx-core");
requireDir(viewerRoot, "svg3dx-viewer");
requireDir(path.join(coreRoot, "crates", "svg3dx-ffi-wasm"), "svg3dx-ffi-wasm crate");

// Steps: optional tests; optional full-core×3; wasm; viewer; [studio app + lib] unless --dev
const total = fullCore
  ? devOnly
    ? 5
    : 7
  : devOnly
    ? 3
    : 5;
let n = 0;
const next = (title) => step(++n, total, title);

const coreTarget = path.join(coreRoot, "target");
const coreEnv = { CARGO_TARGET_DIR: coreTarget };

console.log("svg3dx build:all:local (sibling stack)");
console.log(`  core:   ${coreRoot}`);
console.log(`  viewer: ${viewerRoot}`);
console.log(`  studio: ${studioRoot}`);
console.log(
  `  flags:  ${[
    skipTests ? "skip-tests" : null,
    fullCore ? "full-core" : null,
    devOnly ? "dev" : null,
  ]
    .filter(Boolean)
    .join(", ") || "(default)"}`
);

// --- 1) core tests ---
if (!skipTests) {
  next("svg3dx-core: cargo test");
  run("cargo", ["test", "-p", "svg3dx-core"], coreRoot, coreEnv);
} else {
  console.log("\n(skip) svg3dx-core tests");
}

// --- 2) optional full core (DLL / header / dump_json) ---
if (fullCore) {
  next("svg3dx-core: release C ABI DLL");
  run("cargo", ["build", "-p", "svg3dx-ffi-c", "--release"], coreRoot, coreEnv);
  const dll = path.join(coreRoot, "target", "release", "svg3dx_core.dll");
  const so = path.join(coreRoot, "target", "release", "libsvg3dx_core.so");
  if (!fs.existsSync(dll) && !fs.existsSync(so)) {
    fail(`release library not found under ${path.join(coreRoot, "target", "release")}`);
  }

  next("svg3dx-core: cbindgen header");
  run(
    "powershell",
    ["-ExecutionPolicy", "Bypass", "-File", ".\\scripts\\generate-c-header.ps1"],
    coreRoot
  );

  next("svg3dx-core: dump_json (cmake)");
  const buildDir = path.join(coreRoot, "cpp", "build");
  fs.mkdirSync(buildDir, { recursive: true });
  run("cmake", ["-S", "cpp", "-B", "cpp/build"], coreRoot);
  run("cmake", ["--build", "cpp/build", "--config", "Release"], coreRoot);
}

// --- 3) core wasm (required by viewer/studio) ---
next("svg3dx-core: wasm-pack → pkg/");
run("rustup", ["target", "add", "wasm32-unknown-unknown"], coreRoot);
run(
  "wasm-pack",
  [
    "build",
    path.join(coreRoot, "crates", "svg3dx-ffi-wasm"),
    "--target",
    "bundler",
    "--out-dir",
    path.join(coreRoot, "pkg"),
    "--out-name",
    "svg3dx_ffi_wasm",
  ],
  coreRoot,
  coreEnv
);

// --- 4) viewer library (wasm already built) ---
next("svg3dx-viewer: tsc (build:lib)");
run("npm", ["run", "build:lib"], viewerRoot);

// Keep studio/node_modules/svg3dx-ffi-wasm in sync with the wasm just built so
// plain `npm run dev` (no SVG3DX_USE_LOCAL) can resolve the import.
console.log("\n==> svg3dx-studio: link local svg3dx-ffi-wasm from ../svg3dx-core/pkg");
run("npm", ["install", "--no-save", path.join(coreRoot, "pkg")], studioRoot);

if (devOnly) {
  console.log("\n✓ local stack ready for development.");
  console.log(`  cd ${studioRoot}`);
  console.log("  npm run dev:local   # sibling viewer + local wasm");
  console.log("  npm run dev         # npm packages (default)");
  process.exit(0);
}

const localEnv = { SVG3DX_USE_LOCAL: "1" };

// --- 5) studio production build (local sibling aliases) ---
next("svg3dx-studio: build:local (vue-tsc + vite, SVG3DX_USE_LOCAL=1)");
run("npm", ["run", "build:local"], studioRoot, localEnv);

// --- 6) studio library build (embeddable pages) ---
next("svg3dx-studio: build:lib:local → dist-lib/");
run("npm", ["run", "build:lib:local"], studioRoot, localEnv);

console.log("\n✓ done.");
console.log(`  studio dist:     ${path.join(studioRoot, "dist")}`);
console.log(`  studio dist-lib: ${path.join(studioRoot, "dist-lib")}`);
console.log(`  core wasm:       ${path.join(coreRoot, "pkg")}`);
console.log("  run SPA:         npm run dev:local");
if (fullCore) {
  console.log(`  core DLL:        ${path.join(coreRoot, "target", "release")}`);
}
