<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { AddIcon, FolderOpenIcon } from "tdesign-icons-vue-next";
import { MessagePlugin } from "tdesign-vue-next";
import FileDropZone from "@/components/FileDropZone.vue";
import FileListPanel from "@/components/FileListPanel.vue";
import AiChatHeaderButton from "@/components/AiChatHeaderButton.vue";
import AboutMenu from "@/components/AboutMenu.vue";
import SettingsMenu from "@/components/SettingsMenu.vue";
import BrowsePageSkeleton from "@/components/skeletons/BrowsePageSkeleton.vue";
import ViewportSkeleton from "@/components/skeletons/ViewportSkeleton.vue";
import ViewerHost from "@/components/ViewerHost.vue";
import { useStudioAiAssistantEnabled } from "@/composables/useStudioAiAssistant";
import { useI18n } from "@/i18n";
import { useChatStore } from "@/stores/chat";
import { useFilesStore } from "@/stores/files";
import type { StudioDocument } from "@/repos/types";
import {
  collectDataTransferFiles,
  dirnamePath,
  getBrowseFolder,
  libraryGltfPreviewsForAsset,
  normalizeBrowseFolder,
  planBrowserImport,
  toImportItems,
  type BrowserImportItem,
} from "@/utils/browserFileImport";
import {
  buildDocumentAssetUrls,
  defaultAssetHref,
  ingestPackageAssets,
  isGltfFileName,
  listDocumentAssets,
  normalizeAssetPath,
  putDocumentAsset,
} from "@/utils/documentAssets";
import {
  gltfExternalUris,
  standaloneGltfPreviewUrl,
} from "@/utils/gltfSidecarRefs";
import {
  buildLibraryNestedRecipeUrls,
  revokeEphemeralNestedRecipeUrls,
} from "@/utils/nestedRecipeResolve";
import {
  fetchOfficialSamples,
  preferredSampleName,
} from "@/utils/officialSamples";
import { isSvg3dxzFileName } from "@/utils/svg3dxz";
import { clearGltfCache } from "svg3dx-viewer";
import { asGltfViewer } from "@/utils/gltfViewerApi";
import { STUDIO_PAGE_ISLAND_CLASS, syncIslandTheme } from "@/theme";

const props = withDefaults(
  defineProps<{
    /** Show official-samples fetch UI. */
    showOfficialSamples?: boolean;
    showAboutMenu?: boolean;
    showSettingsMenu?: boolean;
    /** Hide built-in AI chrome on this page. Install `showAiAssistant: false` disables globally. */
    showAiAssistant?: boolean;
  }>(),
  {
    showOfficialSamples: true,
    showAboutMenu: true,
    showSettingsMenu: true,
    showAiAssistant: true,
  }
);

const SIDEBAR_W_KEY = "svg3dx.studio.browseSidebarWidth";
const SIDEBAR_W_MIN = 200;
const SIDEBAR_W_MAX = 480;
const SIDEBAR_W_DEFAULT = 280;

function readStoredWidth(
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isFinite(n)) return Math.min(max, Math.max(min, n));
  } catch {
    /* ignore */
  }
  return fallback;
}

const store = useFilesStore();
const chatStore = useChatStore();
const showAiAssistant = useStudioAiAssistantEnabled(() => props.showAiAssistant);
const { t } = useI18n();
const dragOverMain = ref(false);
const loadingSamples = ref(false);
const sidebarWidth = ref(
  readStoredWidth(SIDEBAR_W_KEY, SIDEBAR_W_DEFAULT, SIDEBAR_W_MIN, SIDEBAR_W_MAX)
);
const resizing = ref<"files" | "ai" | null>(null);
const workspaceEl = ref<HTMLElement | null>(null);
const browsePageEl = ref<HTMLElement | null>(null);
const aiMountEl = ref<HTMLElement | null>(null);

/**
 * Deferred preview surface — selection updates immediately; assets load async.
 * ViewerHost stays mounted for the workspace lifetime (hide + clear when idle).
 */
const previewReady = ref(false);
const previewContent = ref("");
const previewGltfUrl = ref("");
const previewGltfClip = ref("");
const previewGltfClips = ref<string[]>([]);
const previewBaseUrl = ref<string | undefined>(undefined);
const previewAssets = ref<Record<string, string>>({});
const viewerHostRef = ref<{ getViewer: () => import("svg3dx-viewer").EmbedViewer | null } | null>(null);
/** Active preview file id; empty string = cleared scene (no selection). */
const previewFileId = ref("");
let previewSeq = 0;
/** `previewSeq` that may reveal the viewer once `@result` arrives (0 = none). */
let revealSeq = 0;

const showEmpty = computed(() => store.ready && store.isEmpty);
const showPreviewSkeleton = computed(
  () => !!store.activeId && !previewReady.value
);
const showViewerSurface = computed(
  () => !!store.activeId && previewReady.value
);
const workspaceStyle = computed(() =>
  showEmpty.value
    ? { gridTemplateColumns: "minmax(0, 1fr)" }
    : {
        gridTemplateColumns: `${sidebarWidth.value}px 0px minmax(0, 1fr)`,
      }
);

async function yieldPreviewPaint(): Promise<void> {
  await nextTick();
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * Async browse preview: hide first, then load/clear on the standing ViewerHost
 * (no remount). Empty library still keeps the host warm under the drop overlay.
 * Reveal only on `@result` so a prior scene is never shown under the new id.
 */
async function schedulePreviewLoad(fileId: string | null): Promise<void> {
  const seq = ++previewSeq;
  revealSeq = 0;
  // Hide immediately so the next frame can paint overlay / skeleton first.
  previewReady.value = false;
  await yieldPreviewPaint();
  if (seq !== previewSeq) return;

  if (!fileId) {
    // Clear scene after hide; EmbedViewer stays mounted for the next selection.
    revokeEphemeralNestedRecipeUrls();
    previewContent.value = "";
    previewGltfUrl.value = "";
    previewGltfClip.value = "";
    previewGltfClips.value = [];
    previewFileId.value = "";
    previewAssets.value = {};
    previewBaseUrl.value = undefined;
    return;
  }

  if (store.activeId !== fileId) return;

  // Viewer loadSvg/reload clears the glTF module cache; no extra clear here.

  const file = store.files.find((f) => f.id === fileId);
  if (!file) {
    // Selection vanished (deleted mid-flight) — don't leave the skeleton up.
    if (seq === previewSeq) previewReady.value = true;
    return;
  }

  let assets: Record<string, string> = {};
  try {
    assets = await buildDocumentAssetUrls(fileId);
  } catch (e) {
    if (seq !== previewSeq) return;
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
    // Avoid an infinite skeleton when sidecars fail; show the standing host.
    if (seq === previewSeq) previewReady.value = true;
    return;
  }
  if (seq !== previewSeq || store.activeId !== fileId) return;

  if (isGltfFileName(file.name)) {
    const url = standaloneGltfPreviewUrl(file.name, assets);
    previewFileId.value = fileId;
    previewBaseUrl.value = file.documentBaseUrl;
    previewAssets.value = assets;
    previewContent.value = "";
    previewGltfUrl.value = url;
    previewGltfClip.value = "";
    previewGltfClips.value = [];
    revealSeq = seq;
    if (!url) {
      MessagePlugin.error(t("browse.gltfPreviewMissing"));
      if (seq === previewSeq) previewReady.value = true;
    }
    return;
  }

  previewGltfUrl.value = "";
  previewGltfClip.value = "";
  previewGltfClips.value = [];

  // Nested <s3dx:svg3dx> recipes: ephemeral blob URLs from sibling library docs.
  const nested = buildLibraryNestedRecipeUrls(
    file.content,
    getBrowseFolder(file),
    store.files,
    assets
  );
  if (Object.keys(nested).length) {
    assets = { ...assets, ...nested };
  }

  // documentKey + content change → hard loadSvg on the existing EmbedViewer.
  previewFileId.value = fileId;
  previewBaseUrl.value = file.documentBaseUrl;
  previewAssets.value = assets;
  previewContent.value = file.content;
  revealSeq = seq;
}

/** Show viewer only after the standing host finishes the load for `revealSeq`. */
function onPreviewResult(): void {
  if (!revealSeq || revealSeq !== previewSeq) return;
  if (!store.activeId || previewFileId.value !== store.activeId) return;
  if (!previewContent.value && !previewGltfUrl.value) return;
  previewGltfClips.value =
    asGltfViewer(viewerHostRef.value?.getViewer())?.listGltfClips?.() ?? [];
  previewReady.value = true;
}

function onPreviewGltfClip(clip: string): void {
  previewGltfClip.value = clip;
}

/** Same reveal gate as `@result` — load errors must not leave the skeleton up. */
function onPreviewError(message: string): void {
  MessagePlugin.error(message);
  if (revealSeq && revealSeq === previewSeq) previewReady.value = true;
}

async function refreshPreviewAssets(): Promise<void> {
  await schedulePreviewLoad(store.activeId);
}

const aiDockOpen = computed(
  () => showAiAssistant.value && chatStore.open
);

/** AI column is page-level: right of topbar + body (cross-route chrome). */
const browsePageStyle = computed(() => {
  if (!aiDockOpen.value) return undefined;
  return {
    gridTemplateColumns: `minmax(0, 1fr) 0px ${chatStore.width}px`,
  };
});

function persistSidebarWidth(): void {
  try {
    localStorage.setItem(SIDEBAR_W_KEY, String(sidebarWidth.value));
  } catch {
    /* ignore */
  }
}

function onResizeMove(ev: PointerEvent): void {
  if (!resizing.value) return;
  if (resizing.value === "ai") {
    const rect = browsePageEl.value?.getBoundingClientRect();
    if (!rect) return;
    chatStore.setWidth(rect.right - ev.clientX);
    return;
  }
  if (!workspaceEl.value) return;
  const rect = workspaceEl.value.getBoundingClientRect();
  sidebarWidth.value = Math.min(
    SIDEBAR_W_MAX,
    Math.max(SIDEBAR_W_MIN, ev.clientX - rect.left)
  );
}

function stopResize(): void {
  if (!resizing.value) return;
  const wasFiles = resizing.value === "files";
  resizing.value = null;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  if (wasFiles) persistSidebarWidth();
}

function startResize(ev: PointerEvent): void {
  ev.preventDefault();
  resizing.value = "files";
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

function startAiResize(ev: PointerEvent): void {
  ev.preventDefault();
  resizing.value = "ai";
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
}

watch(
  [aiMountEl, aiDockOpen],
  ([el, open]) => {
    chatStore.setMountEl(open && el ? el : null);
  },
  { flush: "post" }
);

onMounted(async () => {
  syncIslandTheme(browsePageEl.value);
  window.addEventListener("pointermove", onResizeMove);
  window.addEventListener("pointerup", stopResize);
  window.addEventListener("pointercancel", stopResize);
  if (!store.ready) await store.hydrate();
  // Hydrate may set activeId (watch already ran); always sync preview after files exist.
  await schedulePreviewLoad(store.activeId);
});

onBeforeUnmount(() => {
  previewSeq += 1;
  revokeEphemeralNestedRecipeUrls();
  window.removeEventListener("pointermove", onResizeMove);
  window.removeEventListener("pointerup", stopResize);
  window.removeEventListener("pointercancel", stopResize);
  stopResize();
  chatStore.setMountEl(null);
  clearGltfCache();
});

// Keep this page mounted when the viewer package hot-updates; ViewerHost
// remounts the EmbedViewer. Without this accept, Vite reloads BrowseView and
// races the host recreate.
if (import.meta.hot) {
  import.meta.hot.accept("svg3dx-viewer", () => {});
}

watch(
  () => store.activeId,
  (id) => {
    void schedulePreviewLoad(id);
  }
);

async function importItems(items: BrowserImportItem[]): Promise<void> {
  const planned = planBrowserImport(items);
  if (
    !planned.docs.length &&
    !planned.assets.length &&
    !planned.gltfPreviews.length
  ) {
    MessagePlugin.warning(t("browse.noSvgFiles"));
    return;
  }

  const createdByRel = new Map<string, string>();
  if (planned.docs.length) {
    for (const doc of planned.docs) {
      const file = await store.importBrowserDocument({
        file: doc.file,
        displayName: doc.displayName,
        browseFolder: doc.browseFolder,
        select: false,
      });
      createdByRel.set(doc.relativePath, file.id);
    }
    const firstId = createdByRel.values().next().value as string | undefined;
    if (firstId) await store.select(firstId);
    MessagePlugin.success(
      t("browse.filesAdded", { n: planned.docs.length })
    );
  }

  if (planned.gltfPreviews.length) {
    let firstPreviewId: string | undefined;
    for (const preview of planned.gltfPreviews) {
      const file = await store.importBrowserDocument({
        file: preview.file,
        displayName: preview.displayName,
        browseFolder: preview.browseFolder,
        select: false,
      });
      createdByRel.set(preview.relativePath, file.id);
      if (!firstPreviewId) firstPreviewId = file.id;
    }
    if (!planned.docs.length && firstPreviewId) {
      await store.select(firstPreviewId);
    }
    MessagePlugin.success(
      t("browse.filesAdded", { n: planned.gltfPreviews.length })
    );
  }

  if (planned.assets.length) {
    let attached = 0;
    const attachedNames: string[] = [];
    const previewUris = new Map<string, string[]>();
    async function urisForPreview(file: StudioDocument): Promise<string[]> {
      const cached = previewUris.get(file.id);
      if (cached) return cached;
      let uris: string[] = [];
      try {
        const assets = await listDocumentAssets(file.id);
        const record =
          assets.find((item) => item.path === file.name) ??
          assets.find((item) => isGltfFileName(item.path));
        if (record) {
          uris = gltfExternalUris(file.name, await record.blob.arrayBuffer());
        }
      } catch {
        uris = [];
      }
      previewUris.set(file.id, uris);
      return uris;
    }

    for (const asset of planned.assets) {
      let ids = asset.targetDocRelativePaths
        .map((rel) => createdByRel.get(rel))
        .filter((id): id is string => !!id);

      let href = asset.assetHref;

      // Folder re-drop / asset-only drop: attach only to a preview that
      // references this sidecar. Skip `.svg3dxz` — packages already embed
      // sidecars via ingest.
      if (!ids.length) {
        const urisByPreviewId = new Map<string, string[]>();
        for (const file of store.files) {
          if (!isGltfFileName(file.name)) continue;
          urisByPreviewId.set(file.id, await urisForPreview(file));
        }
        const preview = libraryGltfPreviewsForAsset(
          store.files,
          asset.relativePath,
          urisByPreviewId
        );
        if (preview) {
          ids = preview.ids;
          href = preview.href;
        }
      }

      if (!ids.length && asset.relativePath.includes("/")) {
        const assetDir = dirnamePath(asset.relativePath);
        const candidates = store.files.filter((f) => {
          if (isSvg3dxzFileName(f.name) || isGltfFileName(f.name)) return false;
          const folder = getBrowseFolder(f);
          if (!folder) return false;
          return assetDir === folder || assetDir.startsWith(`${folder}/`);
        });
        if (candidates.length) {
          const maxLen = Math.max(
            ...candidates.map((f) => getBrowseFolder(f).length)
          );
          const matched = candidates.filter(
            (f) => getBrowseFolder(f).length === maxLen
          );
          ids = matched.map((f) => f.id);
          const folder = getBrowseFolder(matched[0]!);
          const prefix = `${normalizeBrowseFolder(folder)}/`;
          const rel = asset.relativePath.startsWith(prefix)
            ? asset.relativePath.slice(prefix.length)
            : asset.relativePath;
          href =
            normalizeAssetPath(rel) || defaultAssetHref(asset.file.name);
        }
      }

      if (!ids.length && store.activeId) {
        const active = store.files.find((f) => f.id === store.activeId);
        if (active && !isSvg3dxzFileName(active.name)) {
          ids = [store.activeId];
        }
      }
      if (!ids.length) {
        MessagePlugin.warning(t("browse.gltfNeedsDocument"));
        continue;
      }
      for (const id of ids) {
        const doc = store.files.find((f) => f.id === id);
        if (doc && isSvg3dxzFileName(doc.name)) continue;
        await putDocumentAsset(id, href, asset.file);
        attached += 1;
      }
      attachedNames.push(asset.file.name);
    }
    if (attached > 0) {
      const unique = [...new Set(attachedNames)];
      const names =
        unique.length <= 8
          ? unique.join(", ")
          : `${unique.slice(0, 8).join(", ")}…`;
      MessagePlugin.success(
        t("browse.assetsAttached", { n: unique.length, names })
      );
    }
  }

  await refreshPreviewAssets();
}

async function onFiles(list: FileList | File[]): Promise<void> {
  try {
    await importItems(toImportItems(list));
  } catch (e) {
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
  }
}

async function createEmptyFile(): Promise<void> {
  try {
    const file = await store.createDocument();
    await refreshPreviewAssets();
    MessagePlugin.success(t("browse.fileCreated", { name: file.name }));
  } catch (e) {
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
  }
}

async function loadSample(): Promise<void> {
  if (loadingSamples.value) return;
  loadingSamples.value = true;
  try {
    const samples = await fetchOfficialSamples();
    for (const sample of samples) {
      const file = await store.upsertFromText(sample.name, sample.content, {
        select: false,
        // Explicit empty clears a previous HTTP base when replacing with a package.
        documentBaseUrl: sample.documentBaseUrl ?? "",
      });
      const sidecars = (sample.packageAssets ?? []).map((a) => ({
        path: a.path,
        bytes: a.blob,
      }));
      // Packages → origin package; loose samples with shared assets/ → external.
      await ingestPackageAssets(
        file.id,
        sidecars,
        isSvg3dxzFileName(sample.name) ? "package" : "external"
      );
    }
    const preferred = preferredSampleName(samples);
    const active = store.files.find((f) => f.name === preferred);
    if (active) store.select(active.id);
    await refreshPreviewAssets();
    MessagePlugin.success(t("browse.samplesLoaded", { n: samples.length }));
  } catch (e) {
    MessagePlugin.error(e instanceof Error ? e.message : String(e));
  } finally {
    loadingSamples.value = false;
  }
}

async function onMainDrop(e: DragEvent): Promise<void> {
  dragOverMain.value = false;
  try {
    const items = await collectDataTransferFiles(e.dataTransfer);
    if (items.length) await importItems(items);
  } catch (err) {
    MessagePlugin.error(err instanceof Error ? err.message : String(err));
  }
}
</script>

<template>
  <div
    ref="browsePageEl"
    class="browse-page"
    :class="[
      STUDIO_PAGE_ISLAND_CLASS,
      { 'browse-page--ai-open': aiDockOpen, resizing: resizing === 'ai' },
    ]"
    :style="browsePageStyle"
  >
    <div class="browse-shell">
      <header class="topbar">
        <slot name="topbar-start">
          <div class="brand">
            <img class="logo" src="/logo-nav.png" alt="svg3dx studio" width="22" height="22" />
            <span class="product">svg3dx Studio</span>
          </div>
        </slot>
        <div class="right">
          <slot name="topbar-end">
            <AiChatHeaderButton v-if="showAiAssistant" />
            <AboutMenu v-if="showAboutMenu" />
            <SettingsMenu v-if="showSettingsMenu" />
          </slot>
        </div>
      </header>

      <div class="browse-body">
        <div class="browse-main">
          <BrowsePageSkeleton v-if="!store.ready" />

          <div
            v-else
            ref="workspaceEl"
            class="workspace"
            :class="{
              'drag-over': dragOverMain,
              resizing: resizing === 'files',
            }"
            :style="workspaceStyle"
            @dragenter.prevent="dragOverMain = true"
            @dragover.prevent="dragOverMain = true"
            @dragleave.prevent="dragOverMain = false"
            @drop.prevent="onMainDrop"
          >
            <slot v-if="!showEmpty" name="sidebar">
              <FileListPanel
                class="sidebar"
                :files="store.files"
                :active-id="store.activeId"
                :loading-samples="loadingSamples"
                :show-official-samples="showOfficialSamples"
                @select="store.select"
                @files="onFiles"
                @create="createEmptyFile"
                @fetch-samples="loadSample"
              />
            </slot>
            <div
              v-if="!showEmpty"
              class="resize-handle"
              role="separator"
              aria-orientation="vertical"
              :aria-valuenow="sidebarWidth"
              :title="t('app.resizePanel')"
              @pointerdown="startResize"
            />
            <main class="viewport">
              <slot name="viewport-chrome">
                <div v-if="dragOverMain" class="drop-mask">{{ t("browse.dropToAdd") }}</div>
                <ViewportSkeleton v-if="showPreviewSkeleton" />
                <!--
                  Always mounted once store is ready (incl. empty library): keep
                  layout size with visibility hide so WebGL can warm async.
                -->
                <ViewerHost
                  ref="viewerHostRef"
                  class="viewport-viewer"
                  :class="{ 'is-hidden': !showViewerSurface }"
                  :content="previewContent"
                  :gltf-url="previewGltfUrl"
                  :gltf-clip="previewGltfClip"
                  :document-key="previewFileId"
                  :document-base-url="previewBaseUrl"
                  :document-asset-urls="previewAssets"
                  @error="onPreviewError"
                  @result="onPreviewResult"
                />
                <div
                  v-if="previewGltfUrl && previewGltfClips.length"
                  class="gltf-clip-bar"
                >
                  <span>{{ t("browse.gltfClip") }}</span>
                  <t-select
                    :value="previewGltfClip"
                    :placeholder="t('app.gltfClipNone')"
                    clearable
                    size="small"
                    style="width: 160px"
                    @change="
                      (v: unknown) =>
                        onPreviewGltfClip(typeof v === 'string' ? v : '')
                    "
                  >
                    <t-option value="" :label="t('app.gltfClipNone')" />
                    <t-option
                      v-for="name in previewGltfClips"
                      :key="name"
                      :value="name"
                      :label="name"
                    />
                  </t-select>
                </div>
                <div v-if="showEmpty" class="empty-stage">
                  <slot name="empty">
                    <FileDropZone @files="onFiles" />
                    <div class="empty-extra">
                      <t-button theme="primary" variant="outline" @click="createEmptyFile">
                        <template #icon><AddIcon /></template>
                        {{ t("browse.createFile") }}
                      </t-button>
                      <t-link
                        v-if="showOfficialSamples"
                        theme="primary"
                        :disabled="loadingSamples"
                        @click="loadSample"
                      >
                        <template #prefix-icon><FolderOpenIcon /></template>
                        {{
                          loadingSamples
                            ? t("browse.fetchingSamples")
                            : t("browse.fetchSamples")
                        }}
                      </t-link>
                    </div>
                  </slot>
                </div>
                <div v-else-if="!store.activeId" class="viewport-empty">
                  <t-empty :title="t('browse.selectToPreview')" />
                </div>
              </slot>
            </main>
          </div>
        </div>
      </div>
    </div>

    <template v-if="aiDockOpen">
      <div
        class="resize-handle resize-handle--ai"
        role="separator"
        aria-orientation="vertical"
        :aria-valuenow="chatStore.width"
        :title="t('app.resizePanel')"
        @pointerdown="startAiResize"
      />
      <div ref="aiMountEl" class="ai-mount" />
    </template>
  </div>
</template>

<style scoped>
.browse-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.browse-page--ai-open {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.browse-page.resizing {
  cursor: col-resize;
}

.browse-shell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.browse-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.browse-main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.ai-mount {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.topbar {
  height: var(--svg3dx-studio-topbar-height, 40px);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  background: var(--td-bg-color-container);
  border-bottom: 1px solid var(--td-component-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
}

.logo {
  width: 22px;
  height: 22px;
  object-fit: contain;
  border-radius: 4px;
}

.product {
  font-weight: 600;
  font-size: 13px;
}

.right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  margin-left: auto;
}

.empty-stage {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: var(--td-bg-color-page);
}

.empty-extra {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  font-size: 13px;
}

.workspace {
  flex: 1;
  display: grid;
  grid-template-columns: 280px 0px minmax(0, 1fr);
  min-height: 0;
  position: relative;
}

.workspace.resizing {
  cursor: col-resize;
}

.sidebar {
  min-width: 0;
  min-height: 0;
}

.resize-handle {
  position: relative;
  width: 0;
  margin: 0 -3px;
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
}

.resize-handle::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: -3px;
  width: 6px;
  background: transparent;
  transition: background 0.12s ease;
}

.resize-handle:hover::after,
.workspace.resizing .resize-handle::after,
.browse-page.resizing .resize-handle--ai::after {
  background: var(--td-brand-color-light);
}

.viewport {
  position: relative;
  min-width: 0;
  min-height: 0;
  background: var(--td-bg-color-page);
  overflow: hidden;
}

.viewport-viewer {
  position: absolute;
  inset: 0;
}

/* Keep box size for WebGL init; v-show/display:none would collapse to 0×0. */
.viewport-viewer.is-hidden {
  visibility: hidden;
  pointer-events: none;
}

.viewport-empty {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: grid;
  place-items: center;
  color: var(--td-text-color-secondary);
  background: var(--td-bg-color-page);
}

.drop-mask {
  position: absolute;
  inset: 12px;
  z-index: 5;
  display: grid;
  place-items: center;
  border: 2px dashed var(--td-brand-color);
  border-radius: var(--td-radius-large);
  background: color-mix(in srgb, var(--td-bg-color-container) 88%, transparent);
  color: var(--td-brand-color);
  font-weight: 600;
  pointer-events: none;
}

.workspace.drag-over .viewport {
  filter: brightness(0.98);
}

.gltf-clip-bar {
  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--td-bg-color-container);
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
  font-size: 12px;
}
</style>
