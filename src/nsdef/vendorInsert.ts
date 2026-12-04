/**
 * Vendor nsdef → Studio insert menus (document / host metadata + structural).
 */

import { expandMountTokens, resolvedAttrs } from "@/nsdef/parse";
import type { NsdefElement, ParsedNsdef } from "@/nsdef/types";

export type VendorInsertMode =
  | "document-metadata"
  | "host-metadata"
  | "structural";

export type VendorInsertable = {
  namespace: string;
  vendor: string;
  prefix: string;
  standardTitle: string;
  standardTitleZh?: string;
  localName: string;
  title?: string;
  titleZh?: string;
  mode: VendorInsertMode;
};

export type VendorNsdefSource = {
  namespace: string;
  vendor: string;
  prefix: string;
  title: string;
  titleZh?: string;
  nsdef: ParsedNsdef;
};

function isAnimationName(name: string): boolean {
  return name === "animate" || name === "animateTransform";
}

function mountsOf(nsdef: ParsedNsdef, el: NsdefElement): Set<string> {
  return expandMountTokens(nsdef, el.mount);
}

/** Elements that may live in document-level `<metadata>`. */
export function listDocumentMetadataInsertables(
  sources: VendorNsdefSource[]
): VendorInsertable[] {
  return listForMountToken(sources, "document-metadata", "document-metadata");
}

/** Elements that may live in a host’s `<metadata>` child. */
export function listHostMetadataInsertables(
  sources: VendorNsdefSource[]
): VendorInsertable[] {
  return listForMountToken(sources, "host-metadata", "host-metadata");
}

/**
 * Structural vendor children under a parent token (`svg:g`, `box`, …).
 * Excludes metadata-only mounts and animations.
 */
export function listStructuralVendorInsertables(
  sources: VendorNsdefSource[],
  parentToken: string
): VendorInsertable[] {
  const parentKey = parentToken === "g" ? "svg:g" : parentToken;
  const parentLocal = parentKey.includes(":")
    ? parentKey.split(":").pop()!
    : parentKey;
  const out: VendorInsertable[] = [];
  for (const src of sources) {
    for (const el of Object.values(src.nsdef.elements)) {
      if (isAnimationName(el.name)) continue;
      const mounts = mountsOf(src.nsdef, el);
      if (mounts.has("document-metadata") || mounts.has("host-metadata")) {
        // Pure metadata payloads are handled by the metadata menus.
        if (
          ![...mounts].some(
            (m) =>
              m !== "document-metadata" &&
              m !== "host-metadata" &&
              (m === parentKey || m === parentLocal)
          )
        ) {
          continue;
        }
      }
      if (!mounts.has(parentKey) && !mounts.has(parentLocal)) continue;
      out.push(toInsertable(src, el, "structural"));
    }
  }
  return out;
}

/** Host-node menu: host-metadata + structural mounts for this parent. */
export function listVendorInsertablesForHost(
  sources: VendorNsdefSource[],
  parentToken: string
): VendorInsertable[] {
  return [
    ...listHostMetadataInsertables(sources),
    ...listStructuralVendorInsertables(sources, parentToken),
  ];
}

function listForMountToken(
  sources: VendorNsdefSource[],
  mountToken: string,
  mode: VendorInsertMode
): VendorInsertable[] {
  const out: VendorInsertable[] = [];
  for (const src of sources) {
    for (const el of Object.values(src.nsdef.elements)) {
      if (isAnimationName(el.name)) continue;
      const mounts = mountsOf(src.nsdef, el);
      if (!mounts.has(mountToken)) continue;
      out.push(toInsertable(src, el, mode));
    }
  }
  return out;
}

function toInsertable(
  src: VendorNsdefSource,
  el: NsdefElement,
  mode: VendorInsertMode
): VendorInsertable {
  return {
    namespace: src.namespace,
    vendor: src.vendor,
    prefix: src.prefix || src.nsdef.prefix,
    standardTitle: src.title,
    standardTitleZh: src.titleZh,
    localName: el.name,
    title: el.title,
    titleZh: el.titleZh,
    mode,
  };
}

/** Display label for an insertable (locale-aware). */
export function vendorInsertableLabel(
  item: VendorInsertable,
  locale: "zh" | "en" = "en"
): string {
  if (locale === "zh" && item.titleZh?.trim()) return item.titleZh.trim();
  if (item.title?.trim()) return item.title.trim();
  return `${item.prefix}:${item.localName}`;
}

export function vendorStandardLabel(
  item: Pick<VendorInsertable, "vendor" | "standardTitle" | "standardTitleZh">,
  locale: "zh" | "en" = "en"
): string {
  const title =
    locale === "zh" && item.standardTitleZh?.trim()
      ? item.standardTitleZh.trim()
      : item.standardTitle.trim() || item.vendor;
  return `${item.vendor} / ${title}`;
}

/**
 * Build a minimal XML snippet for a vendor element (required attrs stubbed).
 */
export function buildVendorElementSnippet(
  nsdef: ParsedNsdef,
  prefix: string,
  localName: string
): string | null {
  const el = nsdef.elements[localName];
  if (!el) return null;
  const p = (prefix || nsdef.prefix || "vendor").trim();
  if (!/^[A-Za-z_][\w.-]*$/.test(p)) return null;

  const attrs = resolvedAttrs(nsdef, el);
  const parts: string[] = [];
  // Write required attrs only (default or stub). Optional equals-default → omit.
  for (const a of attrs) {
    if (a.use !== "required") continue;
    let value: string | undefined = a.defaultValue;
    if (value == null || value === "") {
      if (a.type === "enum" && a.enumValues?.length) {
        value = a.enumValues[0]!;
      } else if (a.type === "boolean") {
        value = "false";
      } else if (a.type === "number") {
        value = "0";
      } else {
        value = "";
      }
    }
    const escaped = value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    parts.push(`${a.name}="${escaped}"`);
  }
  const attrText = parts.length ? ` ${parts.join(" ")}` : "";
  if (el.content === "text") {
    return `<${p}:${localName}${attrText}></${p}:${localName}>`;
  }
  return `<${p}:${localName}${attrText}/>`;
}

/** Encode a menu value for vendor insert actions. */
export function encodeVendorInsertValue(item: VendorInsertable): string {
  return `vinsert|${item.mode}|${encodeURIComponent(item.namespace)}|${item.localName}`;
}

export function parseVendorInsertValue(value: unknown): {
  mode: VendorInsertMode;
  namespace: string;
  localName: string;
} | null {
  if (typeof value !== "string" || !value.startsWith("vinsert|")) return null;
  const parts = value.split("|");
  if (parts.length !== 4) return null;
  const mode = parts[1] as VendorInsertMode;
  if (
    mode !== "document-metadata" &&
    mode !== "host-metadata" &&
    mode !== "structural"
  ) {
    return null;
  }
  const namespace = decodeURIComponent(parts[2] ?? "");
  const localName = parts[3] ?? "";
  if (!namespace || !localName) return null;
  return { mode, namespace, localName };
}
