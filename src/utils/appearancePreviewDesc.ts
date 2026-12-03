/**
 * Build viewer MaterialDesc / TextureDesc from document XML + inspector draft.
 */

import type { MaterialDesc, TextureDesc } from "svg3dx-viewer";
import {
  extractDocumentMaterials,
  type DocMaterial,
} from "@/utils/documentMaterials";
import {
  extractDocumentTextures,
  type DocTexture,
} from "@/utils/documentTextures";

const TEXTURE_PARAM_KEYS = [
  "scale",
  "octaves",
  "persistence",
  "lacunarity",
  "seed",
  "contrast",
  "colorA",
  "colorB",
  "axis",
  "duty",
  "ease",
  "radius",
  "source",
  "strength",
  "color",
] as const;

function numOr(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function color4(
  raw: string | undefined,
  fallback: [number, number, number, number] = [1, 1, 1, 1]
): [number, number, number, number] {
  if (!raw?.trim()) return fallback;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
    const a =
      parts.length >= 4 && Number.isFinite(parts[3]!) ? parts[3]! : 1;
    return [parts[0]!, parts[1]!, parts[2]!, a];
  }
  return fallback;
}

function color3(
  raw: string | undefined,
  fallback: [number, number, number] = [0, 0, 0]
): [number, number, number] {
  if (!raw?.trim()) return fallback;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
    return [parts[0]!, parts[1]!, parts[2]!];
  }
  return fallback;
}

function uv2(
  raw: string | undefined,
  fallback: [number, number]
): [number, number] {
  if (!raw?.trim()) return fallback;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length >= 2 && parts.slice(0, 2).every((n) => Number.isFinite(n))) {
    return [parts[0]!, parts[1]!];
  }
  if (parts.length === 1 && Number.isFinite(parts[0]!)) {
    return [parts[0]!, parts[0]!];
  }
  return fallback;
}

/** Parse `url(#id)` → id; bare / empty → null. */
export function parseMapTextureId(raw: string | undefined): string | null {
  const token = (raw ?? "").trim();
  if (!token) return null;
  const m = /^url\(\s*#([^)\s]+)\s*\)$/i.exec(token);
  return m?.[1] ?? null;
}

function mergeDocTexture(
  base: DocTexture | undefined,
  draft: Record<string, string> | undefined,
  id: string
): DocTexture {
  const out: DocTexture = { id, ...(base ?? {}) };
  if (!draft) return out;
  for (const [k, v] of Object.entries(draft)) {
    if (k === "id" || k === "type") continue;
    const t = v.trim();
    if (!t) delete out[k];
    else out[k] = t;
  }
  return out;
}

function mergeDocMaterial(
  base: DocMaterial | undefined,
  draft: Record<string, string> | undefined,
  id: string
): DocMaterial {
  const out: DocMaterial = { id, ...(base ?? {}) };
  if (!draft) return out;
  for (const [k, v] of Object.entries(draft)) {
    if (k === "id" || k === "type") continue;
    const t = v.trim();
    if (!t) delete (out as Record<string, string | undefined>)[k];
    else (out as Record<string, string>)[k] = t;
  }
  return out;
}

export function docTextureToDesc(tex: DocTexture): TextureDesc {
  const fn = (tex.fn ?? "constant").trim().toLowerCase() || "constant";
  const hrefRaw = tex.href?.trim() || "";
  let href: string | null = hrefRaw || null;
  let valid = true;
  if (fn === "image") {
    if (!href || href.toLowerCase().startsWith("data:")) {
      href = null;
      valid = false;
    }
  } else {
    href = null;
  }
  const params: Record<string, string> = {};
  if (fn !== "image") {
    for (const key of TEXTURE_PARAM_KEYS) {
      const v = tex[key]?.trim();
      if (v) params[key] = v;
    }
  }
  const wrapRaw = (tex.wrap ?? "repeat").trim();
  const wrap =
    wrapRaw === "clamp" || wrapRaw === "mirror" ? wrapRaw : "repeat";
  const cs = tex.colorSpace?.trim().toLowerCase();
  const color_space =
    cs === "srgb" || cs === "linear" ? cs : null;
  return {
    id: tex.id,
    fn_name: fn,
    href,
    resolution: Math.round(
      Math.max(16, Math.min(2048, numOr(tex.resolution, 256)))
    ),
    wrap,
    offset: uv2(tex.offset, [0, 0]),
    repeat: uv2(tex.repeat, [1, 1]),
    rotation: numOr(tex.rotation, 0),
    color_space,
    params,
    valid,
  };
}

export function docMaterialToDesc(mat: DocMaterial): MaterialDesc {
  return {
    id: mat.id,
    color: color4(mat.color, [1, 1, 1, 1]),
    metalness: numOr(mat.metalness, 0),
    roughness: numOr(mat.roughness, 0.5),
    emissive: color3(mat.emissive, [0, 0, 0]),
    emissive_intensity: numOr(mat.emissiveIntensity, 1),
    ior: numOr(mat.ior, 1.5),
    transmission: numOr(mat.transmission, 0),
    thickness: numOr(mat.thickness, 0),
    clearcoat: numOr(mat.clearcoat, 0),
    clearcoat_roughness: numOr(mat.clearcoatRoughness, 0),
    occlusion: numOr(mat.occlusion, 1),
    normal_scale: uv2(mat.normalScale, [1, 1]),
    color_map: parseMapTextureId(mat.colorMap),
    metalness_map: parseMapTextureId(mat.metalnessMap),
    roughness_map: parseMapTextureId(mat.roughnessMap),
    emissive_map: parseMapTextureId(mat.emissiveMap),
    normal_map: parseMapTextureId(mat.normalMap),
    occlusion_map: parseMapTextureId(mat.occlusionMap),
    orm_map: parseMapTextureId(mat.ormMap),
  };
}

/** All textures in the document, with `overrideId` replaced by draft attrs. */
export function buildPreviewTextureLibrary(
  content: string,
  overrideId: string | null,
  draft?: Record<string, string>
): TextureDesc[] {
  const docs = extractDocumentTextures(content);
  const out: TextureDesc[] = [];
  const seen = new Set<string>();
  for (const d of docs) {
    const merged =
      overrideId && d.id === overrideId
        ? mergeDocTexture(d, draft, d.id)
        : d;
    out.push(docTextureToDesc(merged));
    seen.add(d.id);
  }
  if (overrideId && !seen.has(overrideId) && draft) {
    out.push(
      docTextureToDesc(mergeDocTexture(undefined, draft, overrideId))
    );
  }
  return out;
}

/** Material desc for preview; draft overlays the document entry. */
export function buildPreviewMaterialDesc(
  content: string,
  materialId: string,
  draft?: Record<string, string>
): MaterialDesc {
  const docs = extractDocumentMaterials(content);
  const base = docs.find((m) => m.id === materialId);
  return docMaterialToDesc(mergeDocMaterial(base, draft, materialId));
}
