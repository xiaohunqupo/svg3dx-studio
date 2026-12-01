import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import {
  OFFICIAL_STANDARD,
  OFFICIAL_STANDARD_NAMESPACE,
} from "@/standards/official";
import {
  fetchText,
  loadRegistry,
  normalizeStandardsBase,
  resolveSpecUrl,
} from "@/standards/registry";
import type {
  IntroducedStandard,
  IntroducedStandardView,
  RegistryEntry,
} from "@/standards/types";

const BASE_KEY = "svg3dx-studio-vendor-standards-base";
const INTRO_KEY = "svg3dx-studio-introduced-standards";

/** Official svg3dx namespaces root (registry.xml + vendor nsdefs). */
export const DEFAULT_VENDOR_STANDARDS_BASE =
  "https://raw.githubusercontent.com/xiaohunqupo/svg3dx/main/namespaces";

function readBase(): string {
  try {
    // Missing key → official default; explicit "" means user cleared the field.
    if (localStorage.getItem(BASE_KEY) === null) {
      return DEFAULT_VENDOR_STANDARDS_BASE;
    }
    return normalizeStandardsBase(localStorage.getItem(BASE_KEY) ?? "");
  } catch {
    return DEFAULT_VENDOR_STANDARDS_BASE;
  }
}

function readVendorIntroduced(): IntroducedStandard[] {
  try {
    const raw = localStorage.getItem(INTRO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: IntroducedStandard[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const row = item as Partial<IntroducedStandard>;
      const namespace = String(row.namespace ?? "").trim();
      const vendor = String(row.vendor ?? "").trim();
      const spec = String(row.spec ?? "").trim();
      if (!namespace || !vendor || !spec) continue;
      if (namespace === OFFICIAL_STANDARD_NAMESPACE) continue;
      if (vendor === "svg3dx") continue;
      out.push({
        namespace,
        vendor,
        title: String(row.title ?? namespace).trim() || namespace,
        status: String(row.status ?? "draft").trim() || "draft",
        spec,
        prefix: row.prefix ? String(row.prefix) : undefined,
        normativeSpec: row.normativeSpec
          ? String(row.normativeSpec)
          : undefined,
        source: "vendor",
      });
    }
    return out;
  } catch {
    return [];
  }
}

export const useStandardsStore = defineStore("standards", () => {
  const vendorBaseUrl = ref(readBase());
  const vendorIntroduced = ref<IntroducedStandard[]>(readVendorIntroduced());
  /** namespace → valid; official always true. */
  const validity = ref<Record<string, boolean>>({
    [OFFICIAL_STANDARD_NAMESPACE]: true,
  });
  const validating = ref(false);
  const catalogLoading = ref(false);
  const catalogError = ref("");
  const vendorCatalog = ref<RegistryEntry[]>([]);

  const introduced = computed<IntroducedStandardView[]>(() => {
    const rows: IntroducedStandardView[] = [
      { ...OFFICIAL_STANDARD, valid: true },
      ...vendorIntroduced.value.map((row) => ({
        ...row,
        valid: validity.value[row.namespace] !== false,
      })),
    ];
    return rows;
  });

  function persistBase(): void {
    try {
      localStorage.setItem(BASE_KEY, vendorBaseUrl.value);
    } catch {
      /* ignore */
    }
  }

  function persistIntroduced(): void {
    try {
      localStorage.setItem(
        INTRO_KEY,
        JSON.stringify(vendorIntroduced.value)
      );
    } catch {
      /* ignore */
    }
  }

  function setVendorBaseUrl(next: string): void {
    vendorBaseUrl.value = normalizeStandardsBase(next);
    persistBase();
  }

  function isIntroduced(namespace: string): boolean {
    if (namespace === OFFICIAL_STANDARD_NAMESPACE) return true;
    return vendorIntroduced.value.some((row) => row.namespace === namespace);
  }

  function addFromCatalog(entry: RegistryEntry): boolean {
    if (entry.vendor === "svg3dx") return false;
    if (entry.namespace === OFFICIAL_STANDARD_NAMESPACE) return false;
    if (isIntroduced(entry.namespace)) return false;
    vendorIntroduced.value = [
      ...vendorIntroduced.value,
      { ...entry, source: "vendor" },
    ];
    persistIntroduced();
    void validateAll();
    return true;
  }

  function remove(namespace: string): boolean {
    if (namespace === OFFICIAL_STANDARD_NAMESPACE) return false;
    const next = vendorIntroduced.value.filter(
      (row) => row.namespace !== namespace
    );
    if (next.length === vendorIntroduced.value.length) return false;
    vendorIntroduced.value = next;
    const { [namespace]: _removed, ...rest } = validity.value;
    validity.value = rest;
    persistIntroduced();
    return true;
  }

  async function probeSpec(base: string, spec: string): Promise<boolean> {
    const url = resolveSpecUrl(base, spec);
    if (!url) return false;
    try {
      const text = await fetchText(url);
      return text.trim().length > 0;
    } catch {
      return false;
    }
  }

  async function validateAll(): Promise<void> {
    validating.value = true;
    const next: Record<string, boolean> = {
      [OFFICIAL_STANDARD_NAMESPACE]: true,
    };
    const base = vendorBaseUrl.value;
    try {
      if (!base) {
        for (const row of vendorIntroduced.value) {
          next[row.namespace] = false;
        }
        return;
      }
      let registry: RegistryEntry[] | null = null;
      try {
        registry = await loadRegistry(base);
      } catch {
        registry = null;
      }
      await Promise.all(
        vendorIntroduced.value.map(async (row) => {
          if (
            registry &&
            !registry.some((e) => e.namespace === row.namespace)
          ) {
            next[row.namespace] = false;
            return;
          }
          next[row.namespace] = await probeSpec(base, row.spec);
        })
      );
    } finally {
      validity.value = next;
      validating.value = false;
    }
  }

  async function refreshVendorCatalog(): Promise<RegistryEntry[]> {
    catalogLoading.value = true;
    catalogError.value = "";
    vendorCatalog.value = [];
    const base = vendorBaseUrl.value;
    if (!base) {
      catalogLoading.value = false;
      catalogError.value = "empty";
      return [];
    }
    try {
      const entries = await loadRegistry(base);
      vendorCatalog.value = entries.filter(
        (e) =>
          e.vendor !== "svg3dx" && e.namespace !== OFFICIAL_STANDARD_NAMESPACE
      );
      return vendorCatalog.value;
    } catch (err) {
      catalogError.value =
        err instanceof Error ? err.message : String(err);
      return [];
    } finally {
      catalogLoading.value = false;
    }
  }

  /** Available catalog rows not yet introduced. */
  const addableCatalog = computed(() =>
    vendorCatalog.value.filter((e) => !isIntroduced(e.namespace))
  );

  watch(vendorBaseUrl, () => {
    void validateAll();
  });

  void validateAll();

  return {
    vendorBaseUrl,
    vendorIntroduced,
    introduced,
    validity,
    validating,
    catalogLoading,
    catalogError,
    vendorCatalog,
    addableCatalog,
    setVendorBaseUrl,
    isIntroduced,
    addFromCatalog,
    remove,
    validateAll,
    refreshVendorCatalog,
  };
});
