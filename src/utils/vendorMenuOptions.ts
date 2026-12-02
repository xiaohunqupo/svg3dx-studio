/**
 * Shared TDesign dropdown options for vendor insert menus
 * (厂商 → vendor name → element type).
 */

import type { Component } from "vue";
import type { DropdownOption } from "tdesign-vue-next";
import {
  encodeVendorInsertValue,
  vendorInsertableLabel,
  type VendorInsertable,
} from "@/nsdef/vendorInsert";
import { menuPrefixIcon } from "@/utils/menuIcon";

export function buildVendorInsertMenuOptions(
  items: VendorInsertable[],
  opts: {
    locale: "zh" | "en";
    icon: Component;
    /** Top-level label, e.g. 厂商 — omit to return vendor rows only. */
    topLabel?: string;
    topValue?: string;
  }
): DropdownOption[] {
  if (!items.length) return [];

  const byVendor = new Map<string, VendorInsertable[]>();
  for (const item of items) {
    const vendor = item.vendor.trim() || item.prefix || "vendor";
    const list = byVendor.get(vendor);
    if (list) list.push(item);
    else byVendor.set(vendor, [item]);
  }

  const vendorRows: DropdownOption[] = [...byVendor.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([vendor, rows]) => ({
      content: vendor,
      value: `__add-vendor:${vendor}`,
      prefixIcon: menuPrefixIcon(opts.icon),
      children: rows.map((item) => ({
        content: vendorInsertableLabel(item, opts.locale),
        value: encodeVendorInsertValue(item),
        prefixIcon: menuPrefixIcon(opts.icon),
      })),
    }));

  if (!opts.topLabel) return vendorRows;

  return [
    {
      content: opts.topLabel,
      value: opts.topValue ?? "__add-vendor",
      prefixIcon: menuPrefixIcon(opts.icon),
      children: vendorRows,
    },
  ];
}

export function isVendorMenuCategoryValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return (
    value === "__add-vendor" ||
    value.startsWith("__add-vendor:") ||
    value.startsWith("__add-vendor-std:")
  );
}
