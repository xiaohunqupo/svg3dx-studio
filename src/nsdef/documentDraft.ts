import { isDraft02Namespace, S3DX_DRAFT_02 } from "@/nsdef/index";

const S3DX_DRAFT_01 = "urn:s3dx:draft:0.1";

/**
 * Read root `xmlns:s3dx` (or any prefix bound to an urn:s3dx:* URI).
 */
export function documentS3dxNamespace(content: string | null | undefined): string | null {
  if (!content) return null;
  // Prefer explicit xmlns:s3dx=
  const m = /\sxmlns:s3dx\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(content);
  if (m) return (m[1] ?? m[2] ?? "").trim() || null;
  // Any xmlns:* = urn:s3dx:…
  const any = /\sxmlns:[A-Za-z_][\w.-]*\s*=\s*(?:"(urn:s3dx:[^"]*)"|'(urn:s3dx:[^']*)')/i.exec(
    content
  );
  return (any?.[1] ?? any?.[2] ?? "").trim() || null;
}

export type DocumentDraftGate = {
  uri: string | null;
  /** Studio exploration track (0.2 nsdef-driven edit). */
  nsdefDriven: boolean;
  /** Opened a 0.1 (or other non-0.2) core document. */
  legacyCore: boolean;
  /** Human-facing hint key under i18n `app.*`. */
  hintKey: "editDraft01ReadonlyHint" | "editUnknownDraftHint" | null;
};

export function documentDraftGate(
  content: string | null | undefined
): DocumentDraftGate {
  const uri = documentS3dxNamespace(content);
  if (!uri) {
    return { uri: null, nsdefDriven: false, legacyCore: false, hintKey: null };
  }
  if (isDraft02Namespace(uri) || uri === S3DX_DRAFT_02) {
    return { uri, nsdefDriven: true, legacyCore: false, hintKey: null };
  }
  if (uri === S3DX_DRAFT_01 || uri.includes("draft:0.1")) {
    return {
      uri,
      nsdefDriven: false,
      legacyCore: true,
      hintKey: "editDraft01ReadonlyHint",
    };
  }
  if (uri.startsWith("urn:s3dx:")) {
    return {
      uri,
      nsdefDriven: false,
      legacyCore: true,
      hintKey: "editUnknownDraftHint",
    };
  }
  return { uri, nsdefDriven: false, legacyCore: false, hintKey: null };
}
