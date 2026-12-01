/**
 * Official svg3dx optimize via svg3dx-core WASM, plus studio standard cleanups.
 * Structural cleanup + explicit-`form` exclusivity (no reverse form inference).
 */

import {
  removeOrphanStandardNodes,
  removeUnusedStandards,
} from "@/utils/documentStandards";

type WasmPkg = {
  default?: (module_or_path?: unknown) => Promise<unknown>;
  optimizeXml: (input: string, optionsJson?: string | null) => string;
};

/** Which optimize passes to run (all on by default for AI / tools). */
export type OptimizeOptions = {
  removeUnsetUses: boolean;
  removeUnreferencedGroups: boolean;
  removeEmptyNodes: boolean;
  removeUnusedMaterials: boolean;
  removeUnusedParams: boolean;
  removeEmptyStyles: boolean;
  removeInvalidClasses: boolean;
  normalizeForms: boolean;
  removeOrphanStandardNodes: boolean;
  removeUnusedStandards: boolean;
};

export type OptimizeOptionKey = keyof OptimizeOptions;

/** Options handled by svg3dx-core WASM. */
export const WASM_OPTIMIZE_OPTION_KEYS = [
  "removeUnsetUses",
  "removeUnreferencedGroups",
  "removeEmptyNodes",
  "removeUnusedMaterials",
  "removeUnusedParams",
  "removeEmptyStyles",
  "removeInvalidClasses",
  "normalizeForms",
] as const satisfies readonly OptimizeOptionKey[];

export const OPTIMIZE_OPTION_KEYS: OptimizeOptionKey[] = [
  ...WASM_OPTIMIZE_OPTION_KEYS,
  "removeOrphanStandardNodes",
  "removeUnusedStandards",
];

export function defaultOptimizeOptions(): OptimizeOptions {
  return {
    removeUnsetUses: true,
    removeUnreferencedGroups: true,
    removeEmptyNodes: true,
    removeUnusedMaterials: true,
    removeUnusedParams: true,
    removeEmptyStyles: true,
    removeInvalidClasses: true,
    normalizeForms: true,
    removeOrphanStandardNodes: true,
    removeUnusedStandards: true,
  };
}

/** Dialog initial state: nothing selected until the user opts in. */
export function emptyOptimizeOptions(): OptimizeOptions {
  return {
    removeUnsetUses: false,
    removeUnreferencedGroups: false,
    removeEmptyNodes: false,
    removeUnusedMaterials: false,
    removeUnusedParams: false,
    removeEmptyStyles: false,
    removeInvalidClasses: false,
    normalizeForms: false,
    removeOrphanStandardNodes: false,
    removeUnusedStandards: false,
  };
}

export function anyOptimizeOptionEnabled(opts: OptimizeOptions): boolean {
  return OPTIMIZE_OPTION_KEYS.some((key) => opts[key]);
}

function anyWasmOptimizeOptionEnabled(opts: OptimizeOptions): boolean {
  return WASM_OPTIMIZE_OPTION_KEYS.some((key) => opts[key]);
}

export type OptimizeStats = {
  removedUses: number;
  removedGroups: number;
  removedContainers: number;
  removedMaterials: number;
  removedParams: number;
  removedStyles: number;
  removedClassAttrs: number;
  removedFormAttrs: number;
  removedOrphanStandardNodes: number;
  removedUnusedStandards: number;
};

export type OptimizeResult = {
  content: string;
  stats: OptimizeStats;
  changed: boolean;
};

let pkg: WasmPkg | null = null;
let initPromise: Promise<void> | null = null;

async function ensureWasm(): Promise<WasmPkg> {
  if (pkg) return pkg;
  if (!initPromise) {
    initPromise = (async () => {
      const loaded = (await import("svg3dx-ffi-wasm")) as unknown as WasmPkg;
      if (typeof loaded.default === "function") {
        await loaded.default();
      }
      pkg = loaded;
    })();
  }
  await initPromise;
  return pkg!;
}

function emptyStats(): OptimizeStats {
  return {
    removedUses: 0,
    removedGroups: 0,
    removedContainers: 0,
    removedMaterials: 0,
    removedParams: 0,
    removedStyles: 0,
    removedClassAttrs: 0,
    removedFormAttrs: 0,
    removedOrphanStandardNodes: 0,
    removedUnusedStandards: 0,
  };
}

function readStats(raw: unknown): OptimizeStats {
  if (!raw || typeof raw !== "object") return emptyStats();
  const s = raw as Record<string, unknown>;
  const n = (k: string) => {
    const v = s[k];
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  };
  return {
    removedUses: n("removedUses"),
    removedGroups: n("removedGroups"),
    removedContainers: n("removedContainers"),
    removedMaterials: n("removedMaterials"),
    removedParams: n("removedParams"),
    removedStyles: n("removedStyles"),
    removedClassAttrs: n("removedClassAttrs"),
    removedFormAttrs: n("removedFormAttrs"),
    removedOrphanStandardNodes: 0,
    removedUnusedStandards: 0,
  };
}

function wasmOptionsJson(options: OptimizeOptions): string {
  const payload: Record<string, boolean> = {};
  for (const key of WASM_OPTIMIZE_OPTION_KEYS) {
    payload[key] = options[key];
  }
  return JSON.stringify(payload);
}

export function totalOptimizeRemoved(stats: OptimizeStats): number {
  return (
    stats.removedUses +
    stats.removedGroups +
    stats.removedContainers +
    stats.removedMaterials +
    stats.removedParams +
    stats.removedStyles +
    stats.removedClassAttrs +
    stats.removedFormAttrs +
    stats.removedOrphanStandardNodes +
    stats.removedUnusedStandards
  );
}

/** Optimize document XML through svg3dx-core (+ optional studio standard passes). */
export async function optimizeSvg3dxContent(
  content: string,
  options: OptimizeOptions = defaultOptimizeOptions()
): Promise<OptimizeResult> {
  if (!content || !anyOptimizeOptionEnabled(options)) {
    return { content, stats: emptyStats(), changed: false };
  }

  let next = content;
  const stats = emptyStats();

  // Orphan prefixed markup can make the document invalid XML — strip first.
  if (options.removeOrphanStandardNodes) {
    const orphan = removeOrphanStandardNodes(next);
    next = orphan.content;
    stats.removedOrphanStandardNodes = orphan.removed;
  }

  if (options.removeUnusedStandards) {
    const unused = removeUnusedStandards(next);
    next = unused.content;
    stats.removedUnusedStandards = unused.removed;
  }

  if (anyWasmOptimizeOptionEnabled(options)) {
    const wasm = await ensureWasm();
    const raw = wasm.optimizeXml(next, wasmOptionsJson(options));
    const parsed = JSON.parse(raw) as {
      xml?: string;
      changed?: boolean;
      stats?: unknown;
    };
    const xml = typeof parsed.xml === "string" ? parsed.xml : next;
    const wasmStats = readStats(parsed.stats);
    next = xml;
    stats.removedUses = wasmStats.removedUses;
    stats.removedGroups = wasmStats.removedGroups;
    stats.removedContainers = wasmStats.removedContainers;
    stats.removedMaterials = wasmStats.removedMaterials;
    stats.removedParams = wasmStats.removedParams;
    stats.removedStyles = wasmStats.removedStyles;
    stats.removedClassAttrs = wasmStats.removedClassAttrs;
    stats.removedFormAttrs = wasmStats.removedFormAttrs;
  }

  const changed = next !== content || totalOptimizeRemoved(stats) > 0;
  return { content: next, stats, changed };
}
