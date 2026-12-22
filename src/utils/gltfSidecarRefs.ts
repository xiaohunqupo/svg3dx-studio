/**
 * External buffer / image URIs referenced by a standalone `.gltf` or `.glb`.
 * Used to attach a later sidecar drop to the preview that actually loads it.
 */

import { normalizeAssetPath } from "@/utils/documentAssets";

const GLB_MAGIC = 0x46546c67;
const GLB_JSON_CHUNK = 0x4e4f534a;

/** Normalize a glTF `uri` to a document-relative asset path, or null when embedded. */
export function normalizeGltfSidecarUri(uri: string): string | null {
  const trimmed = uri.trim().replace(/\\/g, "/");
  if (!trimmed || /^(data|blob|https?):/i.test(trimmed)) return null;
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    /* keep the raw uri when it is not valid percent-encoding */
  }
  const path = normalizeAssetPath(decoded.split(/[?#]/, 1)[0] ?? "");
  return path || null;
}

function collectUris(json: unknown): string[] {
  if (!json || typeof json !== "object") return [];
  const root = json as Record<string, unknown>;
  const out: string[] = [];
  for (const key of ["buffers", "images"] as const) {
    const list = root[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const uri = (item as { uri?: unknown }).uri;
      if (typeof uri !== "string") continue;
      const path = normalizeGltfSidecarUri(uri);
      if (path) out.push(path);
    }
  }
  return out;
}

function glbJsonText(bytes: ArrayBuffer): string | null {
  if (bytes.byteLength < 20) return null;
  const view = new DataView(bytes);
  if (view.getUint32(0, true) !== GLB_MAGIC) return null;
  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== GLB_JSON_CHUNK) return null;
  const start = 20;
  const end = start + chunkLength;
  if (end > bytes.byteLength) return null;
  return new TextDecoder().decode(bytes.slice(start, end)).trim();
}

/** External sidecar paths referenced by one glTF file. */
export function gltfExternalUris(
  fileName: string,
  bytes: ArrayBuffer
): string[] {
  const lower = fileName.toLowerCase();
  let text: string | null = null;
  if (lower.endsWith(".gltf")) {
    text = new TextDecoder().decode(bytes);
  } else if (lower.endsWith(".glb")) {
    text = glbJsonText(bytes);
  }
  if (!text) return [];
  return collectUris(JSON.parse(text) as unknown);
}

/** Blob URL for the standalone glTF itself. Companion blobs are ignored. */
export function standaloneGltfPreviewUrl(
  fileName: string,
  assets: Record<string, string>
): string {
  const base = fileName.replace(/^.*[/\\]/, "");
  return assets[fileName] ?? assets[base] ?? "";
}
