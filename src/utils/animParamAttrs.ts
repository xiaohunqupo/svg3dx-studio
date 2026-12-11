/**
 * `<s3dx:animate attributeName>` picker choices — host scope custom properties.
 */

import {
  collectParamSourceGroups,
} from "@/utils/paramScope";
import { extractRootProps } from "@/utils/styleClasses";

function parentTreePath(path: string): string | null {
  const i = path.lastIndexOf(".");
  if (i < 0) return null;
  return path.slice(0, i);
}

/** `:root` custom props as dashed-ident choices (`--H`, …). */
export function rootParamAttrNames(content: string): string[] {
  const names = new Set<string>();
  for (const key of Object.keys(extractRootProps(content))) {
    const dashed = key.startsWith("--") ? key : `--${key}`;
    names.add(dashed);
  }
  return [...names].sort();
}

/**
 * Param `attributeName` choices for `<s3dx:animate>`:
 * - Root `anim:N` → `:root` props only
 * - Nested under a defs host → cascade visible on the parent host (group-scoped)
 */
export function animateParamAttrNames(
  content: string,
  animatePath: string
): string[] {
  if (animatePath.startsWith("anim:")) {
    return rootParamAttrNames(content);
  }
  const host = parentTreePath(animatePath);
  if (!host) return rootParamAttrNames(content);
  const names = new Set<string>();
  for (const g of collectParamSourceGroups(content, host)) {
    for (const it of g.items) {
      if (it.overridden) continue;
      names.add(it.dashed.startsWith("--") ? it.dashed : `--${it.dashed}`);
    }
  }
  if (names.size === 0) return rootParamAttrNames(content);
  return [...names].sort();
}
