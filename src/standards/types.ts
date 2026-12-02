/** Machine-readable namespace profile entry (registry.xml / bundled official). */

export type StandardSource = "official" | "vendor";

export type RegistryEntry = {
  namespace: string;
  vendor: string;
  title: string;
  /** Optional Chinese title from registry / nsdef. */
  titleZh?: string;
  status: string;
  /** Relative path under the standards root (e.g. `acme/acme.equipment.1.0.xml`). */
  spec: string;
  prefix?: string;
  normativeSpec?: string;
};

export type IntroducedStandard = RegistryEntry & {
  source: StandardSource;
};

export type IntroducedStandardView = IntroducedStandard & {
  /** False when the configured vendor root can no longer resolve this entry. */
  valid: boolean;
};
