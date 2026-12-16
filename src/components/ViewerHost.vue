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

function resolveBackground(): number | string {
  return props.background ?? readViewportBackground();
}

function syncBackground(): void {
  embed?.setBackground(resolveBackground());
}

async function ensureViewer(): Promise<EmbedViewer | null> {
  if (embed) return embed;
  if (!host.value) return null;
  const created = await createViewer(host.value, {
    paramsEl: props.paramsEl ?? undefined,
    background: resolveBackground(),
    model: props.model,
    locale: locale.value,
    onResult: (r) => emit("result", r),
    onWarnings: (w) => w.forEach((m) => console.warn("[svg3dx]", m)),
  });
  // File switch may unmount while createViewer is still awaiting.
  if (!host.value) {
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
  await ensureViewer();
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
// dispose and recreate so paint/ViewHelper fixes (and local viewer swaps) apply.
// Edit's InteractHost already remounts; Browse keeps a standing host otherwise.
if (import.meta.hot) {
  const remountViewer = () => {
    const text = props.content;
    embed?.dispose();
    embed = null;
    void loadContent(text, { soft: false });
  };
  import.meta.hot.accept("svg3dx-viewer", remountViewer);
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
