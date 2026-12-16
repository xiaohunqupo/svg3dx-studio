/**
 * Preview-time resolution of `<s3dx:svg3dx href>` against sibling library
 * documents (folder import). Does **not** persist sidecars — ephemeral blob
 * URLs only for the current preview / edit bind.
 */

import type { StudioDocument } from "@/repos/types";
import {
  basenamePath,
  getBrowseFolder,
  normalizeBrowseFolder,
} from "@/utils/browserFileImport";
import { isSvg3dxzFileName } from "@/utils/svg3dxz";

const SVG3DX_HREF_RE =
  /<(?:[\w.-]+:)?svg3dx\b[^>]*?\bhref\s*=\s*(["'])([^"']+)\1/gi;

const MAX_NEST_DOCS = 64;

/** Ephemeral blob: URLs created for the last resolve — revoked on next call. */
const ephemeralByHref = new Map<string, string>();

export function listSvg3dxHrefs(content: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  SVG3DX_HREF_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SVG3DX_HREF_RE.exec(content))) {
    const href = (m[2] ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (!href || seen.has(href)) continue;
    if (href.startsWith("#") && !href.includes("/")) continue;
    if (/^(data:|https?:|blob:|file:|\/\/)/i.test(href)) continue;
    if (href.toLowerCase().endsWith(".svg3dxz")) continue;
    if (href.split("/").includes("..")) continue;
    seen.add(href);
    out.push(href);
  }
  return out;
}

function joinDocRelative(baseDocFolder: string, href: string): string {
  const folder = normalizeBrowseFolder(baseDocFolder);
  const rel = href.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!folder) return rel;
  return `${folder}/${rel}`;
}

function findLibraryDoc(
  files: StudioDocument[],
  absoluteRelPath: string
): StudioDocument | null {
  const norm = absoluteRelPath.replace(/\\/g, "/");
  const name = basenamePath(norm);
  const folder = norm.includes("/")
    ? norm.slice(0, norm.lastIndexOf("/"))
    : "";
  for (const f of files) {
    if (isSvg3dxzFileName(f.name)) continue;
    if (f.name !== name) continue;
    if (getBrowseFolder(f) === folder) return f;
  }
  return null;
}

export function revokeEphemeralNestedRecipeUrls(): void {
  for (const url of ephemeralByHref.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* already revoked */
    }
  }
  ephemeralByHref.clear();
}

/**
 * Build href → blob: URL for nested recipes found in `content`, resolved from
 * other Studio library documents under the same browse tree.
 * Skips hrefs already present in `existingUrls` (package / attached sidecars).
 */
export function buildLibraryNestedRecipeUrls(
  content: string,
  browseFolder: string,
  files: StudioDocument[],
  existingUrls: Record<string, string> = {}
): Record<string, string> {
  revokeEphemeralNestedRecipeUrls();
  const out: Record<string, string> = {};
  const queue: { folder: string; xml: string }[] = [
    { folder: normalizeBrowseFolder(browseFolder), xml: content },
  ];
  const queued = new Set<string>();

  while (queue.length && Object.keys(out).length < MAX_NEST_DOCS) {
    const item = queue.shift()!;
    for (const href of listSvg3dxHrefs(item.xml)) {
      if (existingUrls[href] || out[href]) continue;
      const abs = joinDocRelative(item.folder, href);
      if (queued.has(abs)) continue;
      queued.add(abs);
      const doc = findLibraryDoc(files, abs);
      if (!doc?.content?.trim()) continue;
      const blob = new Blob([doc.content], {
        type: "image/svg+xml;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      ephemeralByHref.set(href, url);
      out[href] = url;
      if (Object.keys(out).length >= MAX_NEST_DOCS) break;
      queue.push({ folder: getBrowseFolder(doc), xml: doc.content });
    }
  }

  return out;
}
