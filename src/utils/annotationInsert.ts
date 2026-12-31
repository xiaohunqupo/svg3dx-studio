import { nodeKindAtPath, readAttrsAtPath } from "@/utils/nodeXmlEdit";
import { extractRootProps } from "@/utils/styleClasses";
import {
  DIMENSION_SNIPPETS,
  LABEL_LEADER_SNIPPET,
  snippetForPathInsert,
} from "@/utils/svgEdit";

function hasRootParam(content: string, name: string): boolean {
  const props = extractRootProps(content);
  return `--${name}` in props || name in props;
}

function withTransform(snippet: string, transform: string | undefined): string {
  const xf = transform?.trim();
  if (!xf) return snippet;
  if (snippet.includes("s3dx:transform=")) return snippet;
  return snippet.replace(/(\/?)>$/, ` s3dx:transform="${xf}"$1>`);
}

function selectedSolid(
  content: string,
  selectedPath: string | null
): { kind: string; attrs: Record<string, string> } | null {
  if (!selectedPath) return null;
  const kind = nodeKindAtPath(content, selectedPath)?.kind;
  if (!kind) return null;
  const attrs = readAttrsAtPath(content, selectedPath);
  if (!attrs) return null;
  return { kind, attrs };
}

/** Param-aware annotation snippets; selected solids supply measure points. */
export function contextualAnnotationSnippet(
  snippet: string | undefined,
  content: string,
  selectedPath: string | null
): string | undefined {
  if (!snippet) return snippet;
  const selected = selectedSolid(content, selectedPath);
  const xf = selected?.attrs["s3dx:transform"];

  if (snippet.includes('form="linear"')) {
    if (selected?.kind === "cylinder") {
      const height = selected.attrs.height?.trim() || "100";
      const diameter = selected.attrs.diameter?.trim() || "100";
      return withTransform(
        `<s3dx:dimension form="linear" from="0 0 0" to="0 0 ${height}" offset="calc(${diameter} / 2 + 20) 0 0"/>`,
        xf
      );
    }
    if (selected?.kind === "box") {
      const length = selected.attrs.length?.trim() || "100";
      return withTransform(
        `<s3dx:dimension form="linear" from="0 0 0" to="${length} 0 0" offset="0 20 0"/>`,
        xf
      );
    }
    if (hasRootParam(content, "L")) {
      return `<s3dx:dimension tag="L" form="linear" from="0 0 0" to="0 0 var(--L)" offset="0 20 0"/>`;
    }
    return snippet;
  }

  if (snippet.includes('form="diameter"') && snippet.includes('spherical="true"')) {
    if (selected?.kind === "sphere") {
      const radius = selected.attrs.radius?.trim() || "50";
      return withTransform(
        `<s3dx:dimension form="diameter" spherical="true" from="calc(${radius} * -1) 0 0" to="${radius} 0 0"/>`,
        xf
      );
    }
    if (hasRootParam(content, "Ds")) {
      return `<s3dx:dimension tag="Ds" form="diameter" spherical="true" from="calc(var(--Ds) / -2) 0 0" to="calc(var(--Ds) / 2) 0 0"/>`;
    }
    return snippet;
  }

  if (snippet.includes('form="diameter"')) {
    if (selected?.kind === "cylinder") {
      const diameter = selected.attrs.diameter?.trim() || "100";
      const height = selected.attrs.height?.trim() || "0";
      return withTransform(
        `<s3dx:dimension form="diameter" from="calc(${diameter} / -2) 0 ${height}" to="calc(${diameter} / 2) 0 ${height}"/>`,
        xf
      );
    }
    if (hasRootParam(content, "D")) {
      return `<s3dx:dimension tag="D" form="diameter" from="calc(var(--D) / -2) 0 0" to="calc(var(--D) / 2) 0 0"/>`;
    }
    return snippet;
  }

  if (snippet.includes('form="radius"') && snippet.includes('spherical="true"')) {
    if (selected?.kind === "sphere") {
      const radius = selected.attrs.radius?.trim() || "50";
      return withTransform(
        `<s3dx:dimension form="radius" spherical="true" center="0 0 0" to="${radius} 0 0"/>`,
        xf
      );
    }
    if (hasRootParam(content, "Ds")) {
      return `<s3dx:dimension tag="Ds" form="radius" spherical="true" center="0 0 0" to="calc(var(--Ds) / 2) 0 0"/>`;
    }
    return snippet;
  }

  if (snippet.includes('form="radius"')) {
    if (selected?.kind === "arc") {
      const radius = selected.attrs.radius?.trim() || "50";
      return withTransform(
        `<s3dx:dimension form="radius" center="0 0 0" to="${radius} 0 0"/>`,
        xf
      );
    }
    if (hasRootParam(content, "R")) {
      return `<s3dx:dimension tag="R" form="radius" center="0 0 0" to="var(--R) 0 0"/>`;
    }
    return snippet;
  }

  if (snippet.includes('form="angle"') || snippet.includes('form="arc"')) {
    const form = snippet.includes('form="arc"') ? "arc" : "angle";
    const place = form === "arc" ? "120" : "60";
    if (selected?.kind === "arc") {
      const radius = selected.attrs.radius?.trim() || "50";
      return withTransform(
        `<s3dx:dimension form="${form}" center="0 0 0" from="${radius} 0 0" to="0 ${radius} 0" radius="${place}"/>`,
        xf
      );
    }
    if (hasRootParam(content, "R")) {
      return `<s3dx:dimension tag="${form === "arc" ? "arc" : "R"}" form="${form}" center="0 0 0" from="var(--R) 0 0" to="0 var(--R) 0" radius="${place}"/>`;
    }
    return snippet;
  }

  if (snippet.includes("<s3dx:label") && snippet.includes("from=")) {
    if (selected?.kind === "cylinder") {
      const height = selected.attrs.height?.trim() || "100";
      return withTransform(
        `<s3dx:label tag="N1" from="0 0 ${height}" terminator="arrow" s3dx:transform="translate(40 0 calc(${height} + 20))">标签</s3dx:label>`,
        undefined
      );
    }
  }

  return snippet;
}

function truthyAttr(value: string | undefined): boolean {
  return /^(true|1)$/i.test(value?.trim() ?? "");
}

/** Spec form inference, plus spherical → diameter/radius when those points are present. */
function dimensionInsertForm(attrs?: Record<string, string>): string {
  const written = attrs?.form?.trim();
  if (written) return written;
  const spherical = truthyAttr(attrs?.spherical);
  const hasCenter = Boolean(attrs?.center?.trim());
  const hasFrom = Boolean(attrs?.from?.trim());
  const hasTo = Boolean(attrs?.to?.trim());
  if (hasCenter && hasTo && !hasFrom) return "radius";
  if (hasCenter && hasFrom && hasTo) return "angle";
  if (spherical && hasFrom && hasTo) return "diameter";
  if (spherical && !hasFrom) return hasCenter ? "radius" : "diameter";
  return "linear";
}

function insertSpecifiesMeasure(
  kind: string,
  attrs?: Record<string, string>
): boolean {
  if (!attrs) return false;
  if (kind === "label") return Boolean(attrs.from?.trim());
  return Boolean(
    attrs.from?.trim() || attrs.to?.trim() || attrs.center?.trim()
  );
}

/** Default snippet for an AI/tree insert, using form, leader, and spherical flags. */
function annotationBaseSnippet(
  kind: string,
  attrs?: Record<string, string>
): string | null {
  if (kind === "label") {
    return attrs?.from?.trim()
      ? LABEL_LEADER_SNIPPET
      : snippetForPathInsert("label");
  }
  if (kind !== "dimension") return snippetForPathInsert(kind);
  const form = dimensionInsertForm(attrs);
  const spherical = truthyAttr(attrs?.spherical);
  if (form === "diameter") {
    return spherical
      ? DIMENSION_SNIPPETS.sphereDiameter
      : DIMENSION_SNIPPETS.diameter;
  }
  if (form === "radius") {
    return spherical ? DIMENSION_SNIPPETS.sphereRadius : DIMENSION_SNIPPETS.radius;
  }
  if (form === "angle") return DIMENSION_SNIPPETS.angle;
  if (form === "arc") return DIMENSION_SNIPPETS.arc;
  return DIMENSION_SNIPPETS.linear;
}

/**
 * Insert snippet for labels and dimensions: form-specific markup, then the
 * same selected-solid / root-parameter rewrite the editor menu uses.
 * Explicit measure points skip that rewrite so a selected solid cannot
 * stamp its transform or leftover offsets onto authored coordinates.
 */
export function snippetForAnnotationInsert(
  kind: string,
  parentKind: string | null | undefined,
  attrs: Record<string, string> | undefined,
  content: string,
  selectedPath: string | null
): string | null {
  if (kind !== "label" && kind !== "dimension") {
    return snippetForPathInsert(kind, parentKind);
  }
  const base = annotationBaseSnippet(kind, attrs);
  if (!base) return null;
  if (insertSpecifiesMeasure(kind, attrs)) return base;
  return contextualAnnotationSnippet(base, content, selectedPath) ?? base;
}
