import { OFFICIAL_STANDARD_NAMESPACE } from "@/standards/official";
import type {
  IntroducedStandard,
  IntroducedStandardView,
  RegistryEntry,
} from "@/standards/types";
import {
  listRootNamespaceBindings,
  resolveStandardPrefix,
  type RootNamespaceBinding,
} from "@/utils/documentStandards";

/** Introduced vendor standard label: `厂商 / 标准名`. */
export function vendorStandardDisplayName(
  entry: Pick<RegistryEntry, "vendor" | "title" | "titleZh" | "namespace">,
  locale: "zh" | "en" = "en"
): string {
  const localized =
    locale === "zh" && entry.titleZh?.trim()
      ? entry.titleZh.trim()
      : entry.title?.trim();
  const title = localized || entry.namespace || entry.vendor;
  const vendor = entry.vendor?.trim();
  if (!vendor) return title;
  return `${vendor} / ${title}`;
}

function isCoreSvgBinding(binding: RootNamespaceBinding): boolean {
  return (
    binding.namespace === OFFICIAL_STANDARD_NAMESPACE ||
    binding.prefix.toLowerCase() === "s3dx"
  );
}

/** Lookup registry / remembered rows for a document xmlns binding. */
export function resolveVendorBinding(
  binding: RootNamespaceBinding,
  known: Array<RegistryEntry | IntroducedStandard>,
  validity: Record<string, boolean> = {}
): IntroducedStandardView {
  const hit =
    known.find((row) => row.namespace === binding.namespace) ??
    known.find(
      (row) => resolveStandardPrefix(row as RegistryEntry) === binding.prefix
    );
  if (hit) {
    return {
      namespace: hit.namespace,
      vendor: hit.vendor,
      title: hit.title,
      titleZh: hit.titleZh,
      status: hit.status,
      spec: hit.spec,
      prefix: hit.prefix ?? binding.prefix,
      normativeSpec: hit.normativeSpec,
      source: "vendor",
      valid: validity[hit.namespace] !== false,
    };
  }
  return {
    namespace: binding.namespace,
    vendor: binding.prefix,
    title: binding.prefix,
    status: "draft",
    spec: "",
    prefix: binding.prefix,
    source: "vendor",
    valid: true,
  };
}

/**
 * Vendor standards currently bound on the document root (`xmlns:prefix`).
 * Official `s3dx` is excluded — shown separately as the bundled core.
 */
export function listDocumentVendorStandards(
  content: string,
  known: Array<RegistryEntry | IntroducedStandard>,
  validity: Record<string, boolean> = {}
): IntroducedStandardView[] {
  return listRootNamespaceBindings(content)
    .filter((b) => !isCoreSvgBinding(b))
    .map((b) => resolveVendorBinding(b, known, validity));
}

/** Catalog entries not yet declared on this document. */
export function filterAddableCatalog(
  catalog: RegistryEntry[],
  content: string
): RegistryEntry[] {
  const bindings = listRootNamespaceBindings(content).filter(
    (b) => !isCoreSvgBinding(b)
  );
  const namespaces = new Set(bindings.map((b) => b.namespace));
  const prefixes = new Set(bindings.map((b) => b.prefix));
  return catalog.filter((entry) => {
    if (namespaces.has(entry.namespace)) return false;
    if (prefixes.has(resolveStandardPrefix(entry))) return false;
    return true;
  });
}

export type VendorCatalogTreeNode = {
  value: string;
  label: string;
  children?: VendorCatalogTreeNode[];
  /** Namespace URI for leaves (mirrors `value`). */
  namespace?: string;
};

/** Group flat registry rows into vendor → standard tree nodes. */
export function buildVendorCatalogTree(
  entries: RegistryEntry[],
  locale: "zh" | "en" = "en"
): VendorCatalogTreeNode[] {
  const byVendor = new Map<string, RegistryEntry[]>();
  for (const entry of entries) {
    const vendor = entry.vendor?.trim() || "unknown";
    const list = byVendor.get(vendor);
    if (list) list.push(entry);
    else byVendor.set(vendor, [entry]);
  }

  const labelOf = (entry: RegistryEntry) =>
    (locale === "zh" && entry.titleZh?.trim()
      ? entry.titleZh.trim()
      : entry.title?.trim()) || entry.namespace;

  return [...byVendor.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([vendor, rows]) => ({
      value: `vendor:${vendor}`,
      label: vendor,
      children: [...rows]
        .sort((a, b) =>
          labelOf(a).localeCompare(labelOf(b), undefined, {
            sensitivity: "base",
          })
        )
        .map((entry) => ({
          value: entry.namespace,
          label: labelOf(entry),
          namespace: entry.namespace,
        })),
    }));
}
