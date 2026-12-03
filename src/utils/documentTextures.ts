/**
 * Document `<s3dx:texture>` entries for map pickers / texture inspector.
 */

export type DocTexture = {
  id: string;
  fn?: string;
  href?: string;
  resolution?: string;
  wrap?: string;
  colorSpace?: string;
  scale?: string;
  octaves?: string;
  seed?: string;
  [key: string]: string | undefined;
};

const TEXTURE_ATTRS = [
  "fn",
  "href",
  "resolution",
  "wrap",
  "offset",
  "repeat",
  "rotation",
  "colorSpace",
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

/** Parse `<s3dx:texture id="…" …>` from SVG text. */
export function extractDocumentTextures(svg: string): DocTexture[] {
  if (!svg) return [];
  const out: DocTexture[] = [];
  const seen = new Set<string>();
  const re = /<s3dx:texture\b([^>]*)\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    const attrs = m[1] ?? "";
    const id = attrOf(attrs, "id");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const entry: DocTexture = { id };
    for (const name of TEXTURE_ATTRS) {
      const v = attrOf(attrs, name);
      if (v != null) entry[name] = v;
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

/** Rewrite `url(#old)` after a texture id rename (material maps + texture source). */
export function rewriteTextureIdRefs(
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
