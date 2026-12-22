import { ref, watch, type Ref } from "vue";
import { MessagePlugin } from "tdesign-vue-next";
import type { StudioDocument } from "@/repos/types";
import { t } from "@/i18n";
import {
  buildDocumentAssetUrls,
  defaultAssetHref,
  filterAssetsReferencedInContent,
  isGltfFileName,
  listDocumentAssetEntries,
  listDocumentAssets,
  pickGltfFile,
  putDocumentAsset,
  type DocumentAssetEntry,
  type DocumentAssetRecord,
} from "@/utils/documentAssets";
import { getBrowseFolder } from "@/utils/browserFileImport";
import {
  buildLibraryNestedRecipeUrls,
  revokeEphemeralNestedRecipeUrls,
} from "@/utils/nestedRecipeResolve";

export type DocumentAssetsNestContext = {
  /** Draft / document XML used to discover `<s3dx:svg3dx href>`. */
  content: () => string;
  /** Full library — sibling docs supply nested recipes at preview time. */
  files: () => StudioDocument[];
};

/**
 * Blob-URL map + attach/export helpers for the active Studio document.
 * Clears the map synchronously when `fileId` changes so hosts never bind the
 * previous document's sidecars during the async refresh window.
 *
 * When `nest` is provided, nested `<s3dx:svg3dx>` recipes are resolved to
 * ephemeral blob URLs from sibling library documents (not persisted sidecars).
 */
export function useDocumentAssets(
  fileId: Ref<string | null | undefined>,
  nest?: DocumentAssetsNestContext
) {
  const documentAssetUrls = ref<Record<string, string>>({});
  const documentAssetEntries = ref<DocumentAssetEntry[]>([]);
  let refreshSeq = 0;

  async function refreshDocumentAssetUrls(): Promise<void> {
    const id = fileId.value;
    const seq = ++refreshSeq;
    if (!id) {
      revokeEphemeralNestedRecipeUrls();
      documentAssetUrls.value = {};
      documentAssetEntries.value = [];
      return;
    }
    const [persisted, entries] = await Promise.all([
      buildDocumentAssetUrls(id),
      listDocumentAssetEntries(id),
    ]);
    // Ignore stale refreshes after a fast file switch.
    if (seq !== refreshSeq || fileId.value !== id) return;

    let next = persisted;
    if (nest) {
      const files = nest.files();
      const doc = files.find((f) => f.id === id);
      const nested = buildLibraryNestedRecipeUrls(
        nest.content(),
        doc ? getBrowseFolder(doc) : "",
        files,
        persisted
      );
      if (Object.keys(nested).length) {
        next = { ...persisted, ...nested };
      }
    }

    documentAssetUrls.value = next;
    documentAssetEntries.value = entries;
  }

  function clearDocumentAssetUrls(): void {
    refreshSeq++;
    revokeEphemeralNestedRecipeUrls();
    documentAssetUrls.value = {};
    documentAssetEntries.value = [];
  }

  watch(
    fileId,
    (id, prev) => {
      if (id === prev) return;
      // Drop previous map immediately; refresh fills the new one.
      clearDocumentAssetUrls();
      if (id) void refreshDocumentAssetUrls();
    }
  );

  /** Pick a local .glb/.gltf, store beside the document, return relative href. */
  async function pickAndAttachGltf(): Promise<string | null> {
    const id = fileId.value;
    if (!id) return null;
    const picked = await pickGltfFile();
    if (!picked) return null;
    if (!isGltfFileName(picked.name)) {
      MessagePlugin.warning(t("app.gltfPickHint"));
      return null;
    }
    const href = defaultAssetHref(picked.name);
    await putDocumentAsset(id, href, picked);
    await refreshDocumentAssetUrls();
    return href;
  }

  async function listReferencedAssets(
    content: string
  ): Promise<DocumentAssetRecord[]> {
    const id = fileId.value;
    if (!id) return [];
    const all = await listDocumentAssets(id);
    return filterAssetsReferencedInContent(content, all);
  }

  return {
    documentAssetUrls,
    documentAssetEntries,
    refreshDocumentAssetUrls,
    clearDocumentAssetUrls,
    pickAndAttachGltf,
    listReferencedAssets,
  };
}
