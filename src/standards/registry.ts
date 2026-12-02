import type { RegistryEntry } from "@/standards/types";

function attr(el: Element, name: string): string {
  return (el.getAttribute(name) ?? "").trim();
}

/** Parse a namespace `registry.xml` document into entries. */
export function parseRegistryXml(xml: string): RegistryEntry[] {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("invalid registry.xml");
  }
  const root = doc.documentElement;
  if (!root || root.localName !== "registry") {
    throw new Error("registry root missing");
  }
  const out: RegistryEntry[] = [];
  for (const el of Array.from(root.children)) {
    if (el.localName !== "entry") continue;
    const namespace = attr(el, "namespace");
    const vendor = attr(el, "vendor");
    const title = attr(el, "title") || namespace;
    const titleZh = attr(el, "title-zh") || undefined;
    const status = attr(el, "status") || "draft";
    const spec = attr(el, "spec");
    if (!namespace || !vendor || !spec) continue;
    out.push({
      namespace,
      vendor,
      title,
      titleZh,
      status,
      spec,
      prefix: attr(el, "prefix") || undefined,
      normativeSpec: attr(el, "normativeSpec") || undefined,
    });
  }
  return out;
}

/** Normalize a host-configured vendor standards root URL/path. */
export function normalizeStandardsBase(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Resolve `registry.xml` and a relative `spec` against the vendor standards root.
 * Accepts a directory URL (`…/namespaces`) or a direct `…/registry.xml` URL.
 */
export function resolveRegistryUrl(base: string): string {
  const root = normalizeStandardsBase(base);
  if (!root) return "";
  if (/registry\.xml$/i.test(root)) return root;
  return `${root}/registry.xml`;
}

export function resolveSpecUrl(base: string, spec: string): string {
  const root = normalizeStandardsBase(base);
  if (!root || !spec.trim()) return "";
  const registry = resolveRegistryUrl(root);
  const dir = registry.replace(/\/?registry\.xml$/i, "");
  const rel = spec.replace(/^\/+/, "");
  return `${dir}/${rel}`;
}

export async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { credentials: "omit" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.text();
}

export async function loadRegistry(base: string): Promise<RegistryEntry[]> {
  const url = resolveRegistryUrl(base);
  if (!url) throw new Error("empty standards base");
  const xml = await fetchText(url);
  return parseRegistryXml(xml);
}
