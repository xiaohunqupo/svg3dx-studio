/**
 * Build inspector property-name tooltip content:
 * description (nsdef), input rules (type / required / default / enums), errors.
 */

import { nsdefAttrDescription } from "@/nsdef/index";
import { isExprCapableAttrType, type NsdefAttrType } from "@/nsdef/types";
import { enumDisplayLabel } from "@/nsdef/parse";
import { attrValueLabel } from "@/i18n";
import type { HandleAttrError } from "@/utils/sourceDiagnostics";
import { formatHandleAttrError } from "@/utils/sourceDiagnostics";

export type AttrTipField = {
  name: string;
  description?: string;
  descriptionZh?: string;
  attrType?: NsdefAttrType | string;
  required?: boolean;
  placeholder?: string;
  enumValues?: readonly string[];
  enumDisplays?: readonly string[];
  enumDisplaysZh?: readonly string[];
  boolean?: boolean;
  pointAttr?: boolean;
};

export type AttrTipContent = {
  description: string;
  specLines: string[];
  error: string;
};

type Translate = (
  key: string,
  fallbackOrParams?: string | Record<string, string | number>
) => string;

function resolveAttrType(field: AttrTipField): string {
  if (field.boolean || field.attrType === "boolean") return "boolean";
  if (field.pointAttr || field.attrType === "point") return "point";
  if (field.enumValues?.length || field.attrType === "enum") return "enum";
  if (field.attrType) return field.attrType;
  return "string";
}

/** Locale-aware nsdef description, or an explicit help override (metadata). */
export function fieldDescription(
  field: AttrTipField | undefined,
  locale: string,
  helpOverride?: string,
  /** Element kind for nsdef lookup when the field object has no description. */
  kind?: string
): string {
  const override = helpOverride?.trim();
  if (override) return override;
  if (field) {
    if (locale === "zh" && field.descriptionZh?.trim()) {
      return field.descriptionZh.trim();
    }
    if (field.description?.trim()) return field.description.trim();
  }
  const name = field?.name?.trim();
  if (name) return nsdefAttrDescription(kind, name, locale);
  return "";
}

/** Input-rule lines derived from AttrField metadata. */
export function fieldInputSpecLines(
  field: AttrTipField | undefined,
  t: Translate,
  locale: string
): string[] {
  if (!field) return [];
  const lines: string[] = [];
  const type = resolveAttrType(field);

  if (field.name !== "__textBody") {
    lines.push(t("app.attrTipXmlName", { name: field.name }));
  }

  const typeLabel = t(`app.attrTipTypes.${type}`, type);
  lines.push(t("app.attrTipType", { type: typeLabel }));

  lines.push(
    field.required ? t("app.attrTipRequired") : t("app.attrTipOptional")
  );

  const ph = field.placeholder?.trim();
  if (ph) lines.push(t("app.attrTipDefault", { value: ph }));

  if (field.enumValues?.length) {
    const labels = field.enumValues.map((v) => {
      const fromVocab = attrValueLabel(field.name, v);
      const shown =
        fromVocab !== v ? fromVocab : enumDisplayLabel(field, v, locale);
      return shown !== v ? `${shown} (${v})` : v;
    });
    lines.push(t("app.attrTipEnums", { values: labels.join(", ") }));
  }

  const formatKey = `app.attrTipFormat.${type}`;
  const format = t(formatKey);
  if (format && format !== formatKey) lines.push(format);

  if (isExprCapableAttrType(type)) {
    lines.push(t("app.attrTipExprOk"));
  }

  return lines;
}

export function buildAttrTipContent(opts: {
  field?: AttrTipField;
  help?: string;
  error?: HandleAttrError | null;
  /** Element kind for nsdef description fallback. */
  kind?: string;
  locale: string;
  t: Translate;
}): AttrTipContent {
  const description = fieldDescription(
    opts.field,
    opts.locale,
    opts.help,
    opts.kind
  );
  const specLines = fieldInputSpecLines(opts.field, opts.t, opts.locale);
  const error = opts.error ? formatHandleAttrError(opts.error) : "";
  return { description, specLines, error };
}

export function attrTipHasContent(content: AttrTipContent): boolean {
  return !!(
    content.description ||
    content.specLines.length ||
    content.error
  );
}
