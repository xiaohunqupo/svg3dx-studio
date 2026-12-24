/** Host default face when `font-family` is unset or the requested face is missing. */
export const DEFAULT_FONT_FAMILY = "Noto Sans SC";

function localName(el: Element): string {
  return (el.localName || el.tagName || "").toLowerCase();
}

/**
 * Families offered by the font picker: host default first, then each
 * `<s3dx:font family>` in document order. Later duplicates are dropped.
 */
export function documentFontFamilies(content: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const family = raw.trim();
    if (!family || seen.has(family)) return;
    seen.add(family);
    out.push(family);
  };
  add(DEFAULT_FONT_FAMILY);
  if (!content.trim()) return out;
  const doc = new DOMParser().parseFromString(content, "image/svg+xml");
  if (doc.querySelector("parsererror")) return out;
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    if (localName(el) !== "font") continue;
    if (localName(el.parentElement ?? el) !== "fonts") continue;
    add(el.getAttribute("family") ?? "");
  }
  return out;
}

/** Document `<s3dx:font>` entries for the viewer font loader. */
export function documentFontDescs(content: string): Array<{
  family: string;
  href: string;
  valid: boolean;
}> {
  if (!content.trim()) return [];
  const doc = new DOMParser().parseFromString(content, "image/svg+xml");
  if (doc.querySelector("parsererror")) return [];
  const out: Array<{ family: string; href: string; valid: boolean }> = [];
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    if (localName(el) !== "font") continue;
    if (localName(el.parentElement ?? el) !== "fonts") continue;
    const family = (el.getAttribute("family") ?? "").trim();
    const href = (el.getAttribute("href") ?? "").trim();
    if (!family || !href) continue;
    out.push({ family, href, valid: true });
  }
  return out;
}

/** Picker options, keeping an authored value that is not in the document list. */
export function fontFamilyChoices(content: string, current: string): string[] {
  const opts = documentFontFamilies(content);
  const cur = current.trim();
  if (cur && !opts.includes(cur)) opts.push(cur);
  return opts;
}
