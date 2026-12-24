/**
 * Sidecar assets for a Studio document (e.g. `assets/foo.glb`).
 * IO goes through the configured AssetRepository; blob: URLs are cached in-memory.
 */

import type { AssetOrigin } from "@/repos/types";
import { getAssetRepository } from "@/repos/runtime";
import { bytesToBlob } from "@/utils/svg3dxz";

export type { AssetOrigin };

export type DocumentAssetRecord = {
  /** `${fileId}::${path}` */
  key: string;
  fileId: string;
  path: string;
  mime: string;
  blob: Blob;
  updatedAt: number;
  origin: AssetOrigin;
};

/** Path + provenance for the Resources tree (no blob). */
export type DocumentAssetEntry = {
  path: string;
  origin: AssetOrigin;
};

const objectUrlByKey = new Map<string, string>();

function assetKey(fileId: string, path: string): string {
  return `${fileId}::${normalizeAssetPath(path)}`;
}

/**
 * Normalize to forward-slash relative path without leading `./`.
 * Collapses in-tree `..` (e.g. `assets/../a.glb` → `a.glb`). Paths that
 * escape the document directory (`../x`) are returned as `""` (reject).
 */
export function normalizeAssetPath(path: string): string {
  const trimmed = path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!trimmed || trimmed.startsWith("/")) return "";
  const parts: string[] = [];
  for (const part of trimmed.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return "";
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.join("/");
}

export function defaultAssetHref(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, "") || "model.glb";
  return normalizeAssetPath(`assets/${base}`);
}

function revokeKey(key: string): void {
  const url = objectUrlByKey.get(key);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrlByKey.delete(key);
  }
}

export async function putDocumentAsset(
  fileId: string,
  path: string,
  file: Blob,
  mime?: string,
  origin: AssetOrigin = "external"
): Promise<string> {
  const normalized = normalizeAssetPath(path);
  if (!normalized) {
    throw new Error(
      `asset path escapes the document directory or is empty: ${path}`
    );
  }
  const resolvedMime =
    mime || file.type || mimeForAssetPath(normalized) || "application/octet-stream";
  await getAssetRepository().write(
    fileId,
    normalized,
    file,
    resolvedMime,
    origin
  );
  revokeKey(assetKey(fileId, normalized));
  return normalized;
}

export async function listDocumentAssets(
  fileId: string
): Promise<DocumentAssetRecord[]> {
  const assets = getAssetRepository();
  const listed = await assets.list(fileId);
  const out: DocumentAssetRecord[] = [];
  for (const item of listed) {
    const blob = await assets.read(fileId, item.path);
    if (!blob) continue;
    const path = normalizeAssetPath(item.path);
    out.push({
      key: assetKey(fileId, path),
      fileId,
      path,
      mime: item.mime || blob.type || "application/octet-stream",
      blob,
      updatedAt: Date.now(),
      origin: item.origin === "package" ? "package" : "external",
    });
  }
  return out;
}

/** Lightweight path + origin list for the Resources tree. */
export async function listDocumentAssetEntries(
  fileId: string
): Promise<DocumentAssetEntry[]> {
  const listed = await getAssetRepository().list(fileId);
  return listed
    .map((item) => {
      const path = normalizeAssetPath(item.path);
      if (!path) return null;
      return {
        path,
        origin: (item.origin === "package" ? "package" : "external") as AssetOrigin,
      };
    })
    .filter((e): e is DocumentAssetEntry => !!e)
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function deleteDocumentAssets(fileId: string): Promise<void> {
  const list = await listDocumentAssets(fileId);
  for (const rec of list) revokeKey(rec.key);
  await getAssetRepository().removeAll(fileId);
}

/** Build relative-path → blob: URL map for the viewer. */
export async function buildDocumentAssetUrls(
  fileId: string
): Promise<Record<string, string>> {
  const list = await listDocumentAssets(fileId);
  const map: Record<string, string> = {};
  for (const rec of list) {
    let url = objectUrlByKey.get(rec.key);
    if (!url) {
      url = URL.createObjectURL(rec.blob);
      objectUrlByKey.set(rec.key, url);
    }
    map[rec.path] = url;
  }
  return map;
}

/**
 * Keep assets whose relative path appears in the document markup
 * (avoids packing blobs left behind after undo / href edits).
 */
export function filterAssetsReferencedInContent(
  content: string,
  assets: DocumentAssetRecord[]
): DocumentAssetRecord[] {
  return assets.filter((a) => {
    if (content.includes(a.path)) return true;
    try {
      return content.includes(encodeURI(a.path));
    } catch {
      return false;
    }
  });
}

export function pickGltfFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".glb,.gltf,model/gltf-binary,model/gltf+json";
    input.onchange = () => {
      resolve(input.files?.[0] ?? null);
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export function isGltfFileName(name: string): boolean {
  return /\.(glb|gltf)$/i.test(name);
}

/**
 * Sidecar files that folder import should attach next to documents
 * (`s3dx:gltf`, `s3dx:texture fn=image`, glTF companions).
 * Keep in sync with official-sample shared asset patterns.
 */
export function isSidecarAssetFileName(name: string): boolean {
  return /\.(glb|gltf|bin|png|jpe?g|webp|ktx2|otf|ttf)$/i.test(name);
}

export function mimeForAssetPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".gltf")) return "model/gltf+json";
  if (lower.endsWith(".glb")) return "model/gltf-binary";
  if (lower.endsWith(".bin")) return "application/octet-stream";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".ktx2")) return "image/ktx2";
  if (lower.endsWith(".otf")) return "font/otf";
  if (lower.endsWith(".ttf")) return "font/ttf";
  if (lower.endsWith(".svg3dx") || lower.endsWith(".svg")) {
    return "image/svg+xml; charset=utf-8";
  }
  return "application/octet-stream";
}

/** Nested `<s3dx:svg3dx>` recipe files (not packages). */
export function isNestedRecipeFileName(name: string): boolean {
  return /\.(svg3dx|svg)$/i.test(name) && !/\.svg3dxz$/i.test(name);
}

export type PackageAssetInput = {
  path: string;
  bytes: Uint8Array | ArrayBuffer | Blob;
};

/** Canonical entry path inside a `.svg3dxz` package (matches core `MAIN_ENTRY`). */
export const PACKAGE_MAIN_ENTRY = "main.svg3dx";

/** One node in a package / sidecar path tree (folders have children). */
export type AssetPathTreeNode = {
  name: string;
  /** Relative path from package / document root. */
  path: string;
  children?: AssetPathTreeNode[];
};

/**
 * Build a folder tree from flat relative paths (e.g. `assets/bunny.glb`).
 * Folders sort before files; siblings are locale-sorted by name.
 */
export function buildAssetPathTree(paths: string[]): AssetPathTreeNode[] {
  type Mutable = {
    name: string;
    path: string;
    children?: Map<string, Mutable>;
  };
  const root = new Map<string, Mutable>();

  for (const raw of paths) {
    const parts = normalizeAssetPath(raw).split("/").filter(Boolean);
    if (!parts.length) continue;
    let cursor = root;
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      acc = acc ? `${acc}/${part}` : part;
      let node = cursor.get(part);
      if (!node) {
        node = { name: part, path: acc };
        cursor.set(part, node);
      }
      if (i < parts.length - 1) {
        if (!node.children) node.children = new Map();
        cursor = node.children;
      }
    }
  }

  function toList(map: Map<string, Mutable>): AssetPathTreeNode[] {
    return [...map.values()]
      .sort((a, b) => {
        const aDir = !!a.children;
        const bDir = !!b.children;
        if (aDir !== bDir) return aDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map((n) => ({
        name: n.name,
        path: n.path,
        children: n.children ? toList(n.children) : undefined,
      }));
  }

  return toList(root);
}

/**
 * Paths shown under the Resources tree for a document.
 * Packages always include `main.svg3dx`; sidecars follow in path order.
 */
export function packageTreePaths(
  assetPaths: string[],
  isPackage: boolean
): string[] {
  const sidecars = [
    ...new Set(assetPaths.map(normalizeAssetPath).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  if (!isPackage) return sidecars;
  return [
    PACKAGE_MAIN_ENTRY,
    ...sidecars.filter((p) => p !== PACKAGE_MAIN_ENTRY),
  ];
}

/** Replace all sidecars for a document with the given package / sample assets. */
export async function ingestPackageAssets(
  fileId: string,
  assets: PackageAssetInput[],
  origin: AssetOrigin = "package"
): Promise<void> {
  await deleteDocumentAssets(fileId);
  for (const asset of assets) {
    const mime = mimeForAssetPath(asset.path);
    let blob: Blob;
    if (asset.bytes instanceof Blob) {
      blob = asset.bytes;
    } else if (asset.bytes instanceof Uint8Array) {
      blob = bytesToBlob(asset.bytes, mime);
    } else {
      blob = bytesToBlob(new Uint8Array(asset.bytes), mime);
    }
    await putDocumentAsset(fileId, asset.path, blob, mime, origin);
  }
}
