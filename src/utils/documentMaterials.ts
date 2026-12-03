/**
 * Document `<s3dx:material>` entries for the material attribute picker.
 */

export type DocMaterial = {
  id: string;
  /** Raw `color` attr when present (RGBA floats). */
  color?: string;
  metalness?: string;
  roughness?: string;
  emissive?: string;
  emissiveIntensity?: string;
  ior?: string;
  transmission?: string;
  thickness?: string;
  clearcoat?: string;
  clearcoatRoughness?: string;
  occlusion?: string;
  normalScale?: string;
  colorMap?: string;
  metalnessMap?: string;
  roughnessMap?: string;
  emissiveMap?: string;
  normalMap?: string;
  occlusionMap?: string;
  ormMap?: string;
};

const MATERIAL_ATTRS = [
  "color",
  "metalness",
  "roughness",
  "emissive",
  "emissiveIntensity",
  "ior",
  "transmission",
  "thickness",
  "clearcoat",
  "clearcoatRoughness",
  "occlusion",
  "normalScale",
  "colorMap",
  "metalnessMap",
  "roughnessMap",
  "emissiveMap",
  "normalMap",
  "occlusionMap",
  "ormMap",
] as const;

/** Parse `<s3dx:material id="…" …>` from SVG text. */
export function extractDocumentMaterials(svg: string): DocMaterial[] {
  if (!svg) return [];
  const out: DocMaterial[] = [];
  const seen = new Set<string>();
  const re = /<s3dx:material\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    const attrs = m[1] ?? "";
    const id = attrOf(attrs, "id");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const entry: DocMaterial = { id };
    for (const name of MATERIAL_ATTRS) {
      const v = attrOf(attrs, name);
      if (v != null) (entry as Record<string, string>)[name] = v;
    }
    out.push(entry);
  }
  return out;
}

function attrOf(attrs: string, name: string): string | null {
  const re = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i"
  );
  const m = re.exec(attrs);
  return m ? (m[1] ?? m[2] ?? "").trim() || null : null;
}

/**
 * Rewrite `url(#old)` after a document material id rename.
 * Bare names are built-in keywords, not document ids, so `material="old"` stays.
 */
export function rewriteMaterialIdRefs(
  content: string,
  oldId: string,
  newId: string
): string {
  if (!oldId || !newId || oldId === newId) return content;
  const esc = oldId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return content.replace(
    new RegExp(`url\\(\\s*#${esc}\\s*\\)`, "gi"),
    `url(#${newId})`
  );
}
