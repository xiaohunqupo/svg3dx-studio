<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRef, watch } from "vue";
import {
  createViewer,
  type EmbedViewer,
  type EvaluationResult,
} from "svg3dx-viewer";
import { useHostDocumentLoad } from "@/composables/useHostDocumentLoad";
import { useI18n } from "@/i18n";
import { useTheme } from "@/theme";
import { readViewportBackground } from "@/utils/viewportTheme";

const props = withDefaults(
  defineProps<{
    content: string;
    /**
     * Stable document id. When it changes, hard-reload via `loadSvg` so hosts
     * can reuse one EmbedViewer across file switches (keeps display settings).
     */
    documentKey?: string | null;
    /** Prefer this `s3dx:model` id when evaluating / displaying. */
    model?: string;
    paramsEl?: HTMLElement | null;
    /** Override scene background; default follows TDesign `--td-bg-color-page`. */
    background?: number | string;
    /** Base URL for relative `s3dx:gltf` hrefs. */
    documentBaseUrl?: string;
    /** Local sidecar map: relative href → blob URL. */
    documentAssetUrls?: Record<string, string>;
  }>(),
  {
    documentKey: undefined,
    model: undefined,
    paramsEl: null,
    background: undefined,
    documentBaseUrl: undefined,
    documentAssetUrls: undefined,
  }
);

const { colorScheme } = useTheme();
const { locale } = useI18n();

const emit = defineEmits<{
  result: [EvaluationResult];
  error: [string];
  ready: [EmbedViewer];
  /**
   * Three.js / EmbedViewer is mounted — hide viewport skeleton; the in-viewer
   * progress line covers document load.
   */
  spaceReady: [];
}>();

const host = ref<HTMLElement | null>(null);
let embed: EmbedViewer | null = null;
/** HMR may replace the import binding; keep a mutable factory for remounts. */
let createViewerImpl = createViewer;
/** Drop overlapping ensureViewer() results from rapid HMR accepts. */
let ensureGen = 0;

function resolveBackground(): number | string {
  return props.background ?? readViewportBackground();
}

function syncBackground(): void {
  embed?.setBackground(resolveBackground());
}

async function ensureViewer(): Promise<EmbedViewer | null> {
  if (embed) return embed;
  if (!host.value) return null;
  const gen = ++ensureGen;
  const created = await createViewerImpl(host.value, {
    paramsEl: props.paramsEl ?? undefined,
    background: resolveBackground(),
    model: props.model,
    locale: locale.value,
    onResult: (r) => emit("result", r),
    onWarnings: (w) => w.forEach((m) => console.warn("[svg3dx]", m)),
  });
  // File switch / newer HMR accept may unmount while createViewer is awaiting.
  if (!host.value || gen !== ensureGen) {
    created.dispose();
    return null;
  }
  embed = created;
  emit("ready", embed);
  emit("spaceReady");
  return embed;
}

const docLoad = useHostDocumentLoad({
  content: toRef(props, "content"),
  documentKey: toRef(props, "documentKey"),
  documentBaseUrl: toRef(props, "documentBaseUrl"),
  documentAssetUrls: toRef(props, "documentAssetUrls"),
  getApi: () =>
    embed
      ? {
          loadSvg: (text, opts) => embed!.loadSvg(text, opts),
          applySvg: (text, opts) => embed!.applySvg(text, opts),
          hasSceneContent: () => embed!.viewer.root.children.length > 0,
        }
      : null,
  onError: (message) => emit("error", message),
});

async function loadContent(
  text: string,
  options: { soft?: boolean; skip?: boolean } = {}
): Promise<void> {
  if (!(await ensureViewer())) return;
  await docLoad.loadContent(text, options);
}

onMounted(() => {
  // createViewer is async: parent may assign content/key while it is still
  // in flight (watch would see getApi() === null and drop the load). Always
  // finish with the latest props after the embed exists.
  void (async () => {
    await ensureViewer();
    if (!host.value || !embed) return;
    await docLoad.loadContent(props.content, { soft: false });
  })();
});

docLoad.watchContent();
docLoad.watchAssetsAndBase();

watch(
  () => props.model,
  (model) => {
    if (!embed) return;
    void embed.setModel(model || undefined, { fitCamera: true });
  }
);

watch(
  [colorScheme, () => props.background],
  () => {
    syncBackground();
  }
);

watch(locale, (loc) => {
  embed?.setLocale(loc);
});

onBeforeUnmount(() => {
  embed?.dispose();
  embed = null;
});

// EmbedViewer methods are not patched onto the live instance by Vite HMR —
// take the new module's createViewer and recreate. Browse keeps a standing
// host across file switches, so without this it would keep the old paint path.
if (import.meta.hot) {
  import.meta.hot.accept("svg3dx-viewer", (mod) => {
    if (mod?.createViewer) createViewerImpl = mod.createViewer;
    const text = props.content;
    embed?.dispose();
    embed = null;
    docLoad.resetFit();
    void loadContent(text, { soft: false });
  });
}

defineExpose({
  async reload() {
    await ensureViewer();
    await docLoad.reloadHard();
  },
  getResult(): EvaluationResult | null {
    return embed?.getResult() ?? null;
  },
  getViewer(): EmbedViewer | null {
    return embed;
  },
});
</script>

<template>
  <!--
    Mount node is host-owned (Vue may rewrite className for Browse is-hidden).
    createViewer keeps `.svg3dx-viewer-root` on an internal child so chrome CSS
    stays scoped when the host class changes.
  -->
  <div ref="host" class="viewer-host" />
</template>

<style scoped>
.viewer-host {
  width: 100%;
  height: 100%;
  min-height: 240px;
  position: relative;
  overflow: hidden;
}
</style>
