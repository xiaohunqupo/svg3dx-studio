/**
 * Official svg3dx optimize via svg3dx-core WASM.
 * Structural cleanup + explicit-`form` exclusivity (no reverse form inference).
 */

type WasmPkg = {
  default?: (module_or_path?: unknown) => Promise<unknown>;
  optimizeXml: (input: string) => string;
};

export type OptimizeStats = {
  removedUses: number;
  removedGroups: number;
  removedContainers: number;
  removedMaterials: number;
  removedParams: number;
  removedStyles: number;
  removedClassAttrs: number;
  removedFormAttrs: number;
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
  };
}

/** Optimize document XML through svg3dx-core. */
export async function optimizeSvg3dxContent(
  content: string
): Promise<OptimizeResult> {
  if (!content) {
    return { content, stats: emptyStats(), changed: false };
  }
  const wasm = await ensureWasm();
  const raw = wasm.optimizeXml(content);
  const parsed = JSON.parse(raw) as {
    xml?: string;
    changed?: boolean;
    stats?: unknown;
  };
  const xml = typeof parsed.xml === "string" ? parsed.xml : content;
  const changed =
    typeof parsed.changed === "boolean" ? parsed.changed : xml !== content;
  return { content: xml, stats: readStats(parsed.stats), changed };
}
