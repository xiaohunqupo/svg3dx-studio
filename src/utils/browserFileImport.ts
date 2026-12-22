/**
 * Browser file / folder import helpers for the Browse page.
 * Preserves webkitRelativePath (or entry-API paths) so sibling assets can
 * attach relative to each document directory.
 */

import type { StudioDocument } from "@/repos/types";
import {
  defaultAssetHref,
  isGltfFileName,
  isSidecarAssetFileName,
  normalizeAssetPath,
} from "@/utils/documentAssets";
import { normalizeGltfSidecarUri } from "@/utils/gltfSidecarRefs";
import { isSvg3dxzFileName, packageDisplayName } from "@/utils/svg3dxz";

export const BROWSE_FOLDER_META_KEY = "browseFolder";

export type BrowserImportItem = {
  file: File;
  /** Posix path relative to the import root (may be basename-only). */
  relativePath: string;
};

export type PlannedDocImport = {
  file: File;
  relativePath: string;
  /** Parent directory of the document within the import root. */
  browseFolder: string;
  displayName: string;
};

export type PlannedAssetImport = {
  file: File;
  relativePath: string;
  /** Relative paths of documents that should receive this asset (empty → active doc). */
  targetDocRelativePaths: string[];
  assetHref: string;
};

export type PlannedBrowserImport = {
  docs: PlannedDocImport[];
  assets: PlannedAssetImport[];
  /** Unmatched `.glb` / `.gltf` files opened as browse-only preview items. */
  gltfPreviews: PlannedDocImport[];
};

export type BrowseTreeNode = {
  value: string;
  label: string;
  children?: BrowseTreeNode[];
  meta: {
    kind: "folder" | "file";
    fileId?: string;
    folderPath?: string;
    dirty?: boolean;
    updatedAt?: number;
    /** `.svg3dxz` package — show archive icon in the browse tree. */
    isPackage?: boolean;
  };
};

export function normalizeBrowseFolder(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+|\/+$/g, "");
}

export function getBrowseFolder(doc: StudioDocument): string {
  const raw = doc.meta?.[BROWSE_FOLDER_META_KEY];
  return typeof raw === "string" ? normalizeBrowseFolder(raw) : "";
}

export function withBrowseFolder(
  meta: Record<string, unknown> | undefined,
  folder: string | undefined
): Record<string, unknown> | undefined {
  const next = { ...(meta ?? {}) };
  const normalized = folder !== undefined ? normalizeBrowseFolder(folder) : "";
  if (normalized) next[BROWSE_FOLDER_META_KEY] = normalized;
  else delete next[BROWSE_FOLDER_META_KEY];
  return Object.keys(next).length ? next : undefined;
}

/**
 * Standalone glTF previews that reference this sidecar.
 * Nested companions resolve against the deepest preview folder that contains them.
 * A texture meant for an svg3dx document is left unmatched here.
 */
export function libraryGltfPreviewsForAsset(
  files: readonly StudioDocument[],
  assetRelativePath: string,
  urisByPreviewId: ReadonlyMap<string, readonly string[]>
): { ids: string[]; href: string } | null {
  const relativePath = assetRelativePath.replace(/\\/g, "/");
  const assetDir = normalizeBrowseFolder(dirnamePath(relativePath));
  const containing = files.filter((file) => {
    if (!isGltfFileName(file.name)) return false;
    const folder = getBrowseFolder(file);
    if (!folder) return true;
    return assetDir === folder || assetDir.startsWith(`${folder}/`);
  });
  if (!containing.length) return null;
  const maxLen = Math.max(
    ...containing.map((file) => getBrowseFolder(file).length)
  );
  const deepest = containing.filter(
    (file) => getBrowseFolder(file).length === maxLen
  );
  const folder = getBrowseFolder(deepest[0]!);
  const href = assetHrefForDoc(relativePath, folder);
  const wanted = normalizeGltfSidecarUri(href);
  if (!wanted) return null;
  const ids = deepest
    .filter((file) => {
      const uris = urisByPreviewId.get(file.id) ?? [];
      return uris.some((uri) => normalizeGltfSidecarUri(uri) === wanted);
    })
    .map((file) => file.id);
  if (!ids.length) return null;
  return { ids, href };
}

export function dirnamePath(path: string): string {
  const norm = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const i = norm.lastIndexOf("/");
  return i <= 0 ? "" : norm.slice(0, i);
}

export function basenamePath(path: string): string {
  const norm = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const i = norm.lastIndexOf("/");
  return i < 0 ? norm : norm.slice(i + 1);
}

export function isBrowserDocumentFileName(name: string): boolean {
  return /\.(svg|svg3dx)$/i.test(name) || isSvg3dxzFileName(name);
}

export function fileRelativePath(file: File): string {
  const rel = (
    file as File & { webkitRelativePath?: string }
  ).webkitRelativePath?.trim();
  if (rel) return rel.replace(/\\/g, "/");
  return file.name;
}

export function toImportItems(list: FileList | File[]): BrowserImportItem[] {
  return Array.from(list).map((file) => ({
    file,
    relativePath: fileRelativePath(file),
  }));
}

function readAllDirectoryEntries(
  reader: FileSystemDirectoryReader
): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const all: FileSystemEntry[] = [];
    const readBatch = (): void => {
      reader.readEntries((batch) => {
        if (!batch.length) {
          resolve(all);
          return;
        }
        all.push(...batch);
        readBatch();
      }, reject);
    };
    readBatch();
  });
}

async function collectEntry(
  entry: FileSystemEntry,
  pathPrefix: string,
  out: BrowserImportItem[]
): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    const relativePath = pathPrefix
      ? `${pathPrefix}/${file.name}`
      : file.name;
    out.push({ file, relativePath });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children = await readAllDirectoryEntries(reader);
  const nextPrefix = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
  for (const child of children) {
    await collectEntry(child, nextPrefix, out);
  }
}

/** Prefer File System Entry API so dropped folders retain relative paths. */
export async function collectDataTransferFiles(
  dt: DataTransfer | null | undefined
): Promise<BrowserImportItem[]> {
  if (!dt) return [];
  const items = dt.items;
  if (items?.length) {
    const entries: FileSystemEntry[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i]?.webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
    if (entries.length) {
      const out: BrowserImportItem[] = [];
      for (const entry of entries) {
        // Dropped file at root: no prefix; dropped folder: child paths start with folder name.
        await collectEntry(entry, "", out);
      }
      return out;
    }
  }
  return toImportItems(dt.files ?? []);
}

function assetHrefForDoc(
  assetRelativePath: string,
  docBrowseFolder: string
): string {
  const folder = normalizeBrowseFolder(docBrowseFolder);
  let rel = assetRelativePath.replace(/\\/g, "/");
  if (folder) {
    const prefix = `${folder}/`;
    if (rel.startsWith(prefix)) rel = rel.slice(prefix.length);
    else if (rel === folder) rel = basenamePath(assetRelativePath);
  }
  const normalized = normalizeAssetPath(rel);
  return normalized || defaultAssetHref(basenamePath(assetRelativePath));
}

function matchingDocsForAsset(
  docs: PlannedDocImport[],
  assetRelativePath: string
): PlannedDocImport[] {
  const assetDir = dirnamePath(assetRelativePath);
  const candidates = docs.filter((doc) => {
    // Packages already carry embedded sidecars — do not attach folder siblings.
    if (isSvg3dxzFileName(doc.displayName) || isSvg3dxzFileName(doc.file.name)) {
      return false;
    }
    const folder = doc.browseFolder;
    if (!folder) {
      // Root-level documents own assets that are also under the import root.
      return true;
    }
    return assetDir === folder || assetDir.startsWith(`${folder}/`);
  });
  if (!candidates.length) return [];
  const maxLen = Math.max(...candidates.map((d) => d.browseFolder.length));
  return candidates.filter((d) => d.browseFolder.length === maxLen);
}

/**
 * Plan folder / multi-file import.
 * Only real sidecars (glTF / images / …) are attached here.
 * Nested `<s3dx:svg3dx>` recipes stay as library documents and are resolved
 * at preview time (see `nestedRecipeResolve.ts`).
 */
export function planBrowserImport(
  items: BrowserImportItem[]
): PlannedBrowserImport {
  const docs: PlannedDocImport[] = [];
  for (const item of items) {
    if (!isBrowserDocumentFileName(item.file.name)) continue;
    const browseFolder = dirnamePath(item.relativePath);
    const base = basenamePath(item.relativePath) || item.file.name;
    docs.push({
      file: item.file,
      relativePath: item.relativePath.replace(/\\/g, "/"),
      browseFolder: normalizeBrowseFolder(browseFolder),
      displayName: isSvg3dxzFileName(base)
        ? packageDisplayName(base)
        : base,
    });
  }

  const gltfPreviews: PlannedDocImport[] = [];
  for (const item of items) {
    if (!isGltfFileName(item.file.name)) continue;
    const relativePath = item.relativePath.replace(/\\/g, "/");
    const targets = matchingDocsForAsset(docs, relativePath);
    if (targets.length) continue;
    const browseFolder = dirnamePath(relativePath);
    const base = basenamePath(relativePath) || item.file.name;
    gltfPreviews.push({
      file: item.file,
      relativePath,
      browseFolder: normalizeBrowseFolder(browseFolder),
      displayName: base,
    });
  }

  const assets: PlannedAssetImport[] = [];
  for (const item of items) {
    if (!isSidecarAssetFileName(item.file.name)) continue;
    const relativePath = item.relativePath.replace(/\\/g, "/");
    const targets = matchingDocsForAsset(docs, relativePath);
    if (isGltfFileName(item.file.name) && !targets.length) continue;
    const matchedPreviews = targets.length
      ? []
      : matchingDocsForAsset(gltfPreviews, relativePath);
    // One preview owns the folder drop. Several previews are matched later
    // from each file's buffer and image URIs.
    const previewTargets = matchedPreviews.length === 1 ? matchedPreviews : [];
    const owners = targets.length ? targets : previewTargets;
    assets.push({
      file: item.file,
      relativePath,
      targetDocRelativePaths: owners.map((d) => d.relativePath),
      assetHref: owners.length
        ? assetHrefForDoc(relativePath, owners[0]!.browseFolder)
        : defaultAssetHref(item.file.name),
    });
  }

  return { docs, assets, gltfPreviews };
}

/**
 * Build a virtual folder tree from document `meta.browseFolder` values.
 * Folder nodes use `folder:<path>`; file leaves use `doc:<id>`.
 */
export function buildBrowseFileTree(files: StudioDocument[]): BrowseTreeNode[] {
  type Mutable = {
    value: string;
    label: string;
    meta: BrowseTreeNode["meta"];
    children?: Map<string, Mutable>;
  };

  const root = new Map<string, Mutable>();

  const ensureFolder = (folderPath: string): Map<string, Mutable> => {
    const parts = normalizeBrowseFolder(folderPath).split("/").filter(Boolean);
    let cursor = root;
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      let node = cursor.get(part);
      if (!node) {
        node = {
          value: `folder:${acc}`,
          label: part,
          meta: { kind: "folder", folderPath: acc },
          children: new Map(),
        };
        cursor.set(part, node);
      }
      if (!node.children) node.children = new Map();
      cursor = node.children;
    }
    return cursor;
  };

  for (const file of files) {
    const folder = getBrowseFolder(file);
    const bucket = folder ? ensureFolder(folder) : root;
    // Avoid clobbering a folder node that shares a basename with a file.
    const key = `doc:${file.id}`;
    bucket.set(key, {
      value: key,
      label: file.name,
      meta: {
        kind: "file",
        fileId: file.id,
        folderPath: folder || undefined,
        dirty: !!file.dirty,
        updatedAt: file.updatedAt,
        isPackage: isSvg3dxzFileName(file.name),
      },
    });
  }

  function toList(map: Map<string, Mutable>): BrowseTreeNode[] {
    return [...map.values()]
      .sort((a, b) => {
        const aDir = a.meta.kind === "folder";
        const bDir = b.meta.kind === "folder";
        if (aDir !== bDir) return aDir ? -1 : 1;
        return a.label.localeCompare(b.label, undefined, {
          sensitivity: "base",
        });
      })
      .map((n) => ({
        value: n.value,
        label: n.label,
        meta: n.meta,
        children: n.children ? toList(n.children) : undefined,
      }));
  }

  return toList(root);
}

/** Folder node values that should be expanded so `activeId` is visible. */
export function browseFoldersToExpand(
  files: StudioDocument[],
  activeId: string | null
): string[] {
  if (!activeId) return [];
  const active = files.find((f) => f.id === activeId);
  if (!active) return [];
  const folder = getBrowseFolder(active);
  if (!folder) return [];
  const parts = folder.split("/").filter(Boolean);
  const out: string[] = [];
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    out.push(`folder:${acc}`);
  }
  return out;
}

export function pickFolderFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.webkitdirectory = true;
    // Non-standard but still used by Chromium.
    (
      input as HTMLInputElement & { directory?: boolean }
    ).directory = true;
    input.onchange = () => {
      resolve(Array.from(input.files ?? []));
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}
