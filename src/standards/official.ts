/**
 * Bundled official svg3dx core nsdef for this Studio draft track.
 * Keep in sync with OFFICIAL_SAMPLES_DRAFT / emptyDocument namespace URI.
 * Vendor profiles are never bundled here — hosts add them via settings.
 *
 * The XML under `official/` is gitignored; run `npm run sync:official-standard`
 * (hooked from dev/build) to copy from sibling svg3dx or fetch from GitHub.
 */

import officialNsdefXml from "@/standards/official/svg3dx.draft.0.2.xml?raw";
import { OFFICIAL_SAMPLES_DRAFT } from "@/utils/officialSamples";
import type { IntroducedStandard } from "@/standards/types";

export const OFFICIAL_STANDARD_NAMESPACE = `urn:s3dx:draft:${OFFICIAL_SAMPLES_DRAFT}`;

export type OfficialStandard = IntroducedStandard & {
  /** Immutable bundled nsdef body. */
  nsdefXml: string;
};

export const OFFICIAL_STANDARD: OfficialStandard = {
  namespace: OFFICIAL_STANDARD_NAMESPACE,
  vendor: "svg3dx",
  title: "svg3dx core",
  status: "draft",
  spec: `svg3dx/svg3dx.draft.${OFFICIAL_SAMPLES_DRAFT}.xml`,
  prefix: "s3dx",
  normativeSpec: `docs/svg3dx-spec-draft-${OFFICIAL_SAMPLES_DRAFT}.md`,
  source: "official",
  nsdefXml: officialNsdefXml,
};

/** Display title; zh uses the nsdef `title-zh` when present. */
export function officialStandardTitle(locale: "zh" | "en"): string {
  return locale === "zh" ? "svg3dx 核心" : OFFICIAL_STANDARD.title;
}

/** Immutable bundled nsdef body (editors / validation can read later). */
export function officialNsdef(): string {
  return OFFICIAL_STANDARD.nsdefXml;
}
