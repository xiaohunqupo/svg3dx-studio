<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRef, watch } from "vue";
import type { EvaluationResult } from "svg3dx-viewer";
import {
  createInteract,
  type DrillCrumb,
  type InteractViewport,
  type TransformCommitPayload,
  type TransformMode,
} from "@/interact";
import { useHostDocumentLoad } from "@/composables/useHostDocumentLoad";
import { elementLabel, useI18n } from "@/i18n";
import { nodeKindAtPath } from "@/utils/nodeXmlEdit";
import { useTheme } from "@/theme";
import { readViewportBackground } from "@/utils/viewportTheme";
import TipIconButton from "@/components/TipIconButton.vue";
import {
  FrameHighlightIcon,
  TransformMoveIcon,
  TransformRotateIcon,
  TransformScaleIcon,
} from "@/components/icons/lucideIcons";

const props = withDefaults(
  defineProps<{
    content: string;
    /** Prefer this `s3dx:model` id when evaluating / displaying. */
    model?: string;
    paramsEl?: HTMLElement | null;
    /** Override scene background; default follows TDesign `--td-bg-color-page`. */
    background?: number | string;
    /** Base URL for relative `s3dx:gltf` hrefs. */
    documentBaseUrl?: string;
    /** Local sidecar map: relative href → blob URL. */
    documentAssetUrls?: Record<string, string>;
    /** Tree multi-select: tip crumb label becomes “多个”. */
    multiSelectTip?: boolean;
  }>(),
  {
    model: undefined,
    paramsEl: null,
    background: undefined,
    documentBaseUrl: undefined,
    documentAssetUrls: undefined,
    multiSelectTip: false,
  }
);

const { colorScheme } = useTheme();
const { locale, t } = useI18n();

const emit = defineEmits<{
  result: [EvaluationResult];
  error: [string];
  ready: [InteractViewport];
  /**
   * Three.js / interact viewport is mounted — hide viewport skeleton; the
   * in-viewer progress line covers document load.
   */
  spaceReady: [];
  /** Viewport pick → Studio tree path (null = empty click). */
  pick: [path: string | null];
  /** Live gizmo values while dragging (inspector preview only). */
  transformPreview: [payload: TransformCommitPayload];
  /** TransformControls drag finished → write `s3dx:transform`. */
  transform: [payload: TransformCommitPayload];
  /** Selection breadcrumb. Empty when nothing is selected and not drilled in. */
  drill: [crumbs: DrillCrumb[]];
  /** Double-click a section → open the profile editor. */
  editSection: [payload: { path: string }];
  /** Double-click a dimension value plate. */
  annotationValue: [payload: { path: string; tag: string; text: string; value: number }];
  /** Params bar / panel edited live params. */
  paramsChange: [];
}>();

const host = ref<HTMLElement | null>(null);
const gizmoActive = ref(false);
/** Positioning points only support translate (billboard markers). */
const pointGizmo = ref(false);
const transformMode = ref<TransformMode>("translate");
const frameOnHighlight = ref(true);
const drillCrumbs = ref<{ path: string; label: string; pending?: boolean }[]>([]);
let interact: InteractViewport | null = null;
/** HMR may replace the import binding; keep a mutable factory for remounts. */
let createInteractImpl = createInteract;
/** Drop overlapping ensureInteract() results from rapid HMR accepts. */
let ensureGen = 0;
/** Suppress re-entrant pick→select→highlight loops. */
let applyingHighlight = false;

function resolveBackground(): number | string {
  return props.background ?? readViewportBackground();
}

function syncBackground(): void {
  interact?.setBackground(resolveBackground());
}

function syncGizmoUi(): void {
  gizmoActive.value = Boolean(interact?.hasTransformGizmo());
  pointGizmo.value = Boolean(interact?.isPointSelection());
  if (interact) transformMode.value = interact.getTransformMode();
}

function onTransformModeChange(mode: TransformMode): void {
  // Mode (and coerced point → translate) comes back via onTransformModeChange.
  interact?.setTransformMode(mode);
}

function crumbLabel(path: string): string {
  const info = nodeKindAtPath(props.content, path);
  if (!info) return path;
  if (info.id) return info.id;
  return elementLabel(info.kind);
}

function onDrillCrumb(path: string): void {
  interact?.focusDrill(path);
}

function onTransformModeRadio(value: string | number | boolean): void {
  const mode = String(value);
  if (mode === "translate" || mode === "rotate" || mode === "scale") {
    onTransformModeChange(mode);
  }
}

function onFrameOnHighlightToggle(): void {
  frameOnHighlight.value = !frameOnHighlight.value;
  interact?.setFrameOnHighlight(frameOnHighlight.value);
}

async function ensureInteract(): Promise<InteractViewport | null> {
  if (interact) return interact;
  if (!host.value) return null;
  const gen = ++ensureGen;
  const created = await createInteractImpl(host.value, {
    paramsEl: props.paramsEl ?? undefined,
    background: resolveBackground(),
    model: props.model,
    locale: locale.value,
    onResult: (r) => emit("result", r),
    onWarnings: (w) => w.forEach((m) => console.warn("[svg3dx]", m)),
    onParamsChange: () => emit("paramsChange"),
    onPick: (path) => {
      if (applyingHighlight) return;
      emit("pick", path);
      syncGizmoUi();
    },
    onTransformPreview: (payload) => emit("transformPreview", payload),
    onTransformCommit: (payload) => emit("transform", payload),
    onTransformModeChange: (mode) => {
      transformMode.value = mode;
    },
    onDrillChange: (crumbs: DrillCrumb[]) => {
      applyDrillCrumbs(crumbs);
      emit("drill", crumbs);
    },
    onEditSection: (path: string) => {
      emit("editSection", { path });
    },
    onAnnotationValue: (detail) => {
      emit("annotationValue", detail);
    },
  });
  if (!host.value || gen !== ensureGen) {
    created.dispose();
    return null;
  }
  interact = created;
  interact.setFrameOnHighlight(frameOnHighlight.value);
  emit("ready", interact);
  emit("spaceReady");
  syncGizmoUi();
  return interact;
}

/** Last non-pending crumb is the selection tip (or “多个” when multi-selecting). */
function applyDrillCrumbs(crumbs: DrillCrumb[]): void {
  let tipIdx = -1;
  for (let i = crumbs.length - 1; i >= 0; i--) {
    if (!crumbs[i]?.pending) {
      tipIdx = i;
      break;
    }
  }
  drillCrumbs.value = crumbs.map((c, i) => ({
    path: c.path,
    label: c.pending
      ? "?"
      : props.multiSelectTip && i === tipIdx
        ? t("app.multiNodes")
        : crumbLabel(c.nodePath),
    pending: c.pending,
  }));
}

watch(
  () => props.multiSelectTip,
  () => {
    if (!drillCrumbs.value.length) return;
    // Remap tip label without waiting for the next pick.
    const crumbs: DrillCrumb[] = drillCrumbs.value.map((c) => ({
      path: c.path,
      nodePath: c.pending ? "" : c.path,
      pending: c.pending,
    }));
    applyDrillCrumbs(crumbs);
  }
);

const docLoad = useHostDocumentLoad({
  content: toRef(props, "content"),
  documentBaseUrl: toRef(props, "documentBaseUrl"),
  documentAssetUrls: toRef(props, "documentAssetUrls"),
  getApi: () =>
    interact
      ? {
          loadSvg: (text, opts) =>
            interact!.loadSvg(text, { ...opts, resetExtraDefs: true }),
          applySvg: (text, opts) => interact!.applySvg(text, opts),
          setDocument: (text) => interact!.setDocument(text),
          hasSceneContent: () =>
            interact!.viewer.viewer.root.children.length > 0,
        }
      : null,
  onError: (message) => emit("error", message),
  afterLoad: () => syncGizmoUi(),
});

async function loadContent(
  text: string,
  options: { soft?: boolean; skip?: boolean } = {}
): Promise<void> {
  if (!(await ensureInteract())) return;
  await docLoad.loadContent(text, options);
}

onMounted(() => {
  void loadContent(props.content);
});

docLoad.watchContent();
docLoad.watchAssetsAndBase();

watch(
  () => props.model,
  (model) => {
    if (!interact) return;
    void interact.setModel(model || undefined, { fitCamera: true }).then(() => {
      syncGizmoUi();
    });
  }
);

watch(
  [colorScheme, () => props.background],
  () => {
    syncBackground();
  }
);

watch(locale, (loc) => {
  interact?.viewer.setLocale(loc);
});

onBeforeUnmount(() => {
  interact?.dispose();
  interact = null;
});

// Class methods on InteractViewport are not patched onto the live instance by
// Vite HMR — take the new module's createInteract and recreate.
if (import.meta.hot) {
  const remountInteract = (mod?: unknown) => {
    const next = mod as { createInteract?: typeof createInteract } | undefined;
    if (next?.createInteract) createInteractImpl = next.createInteract;
    const text = props.content;
    interact?.dispose();
    interact = null;
    docLoad.resetFit();
    void loadContent(text);
  };
  import.meta.hot.accept("@/interact", remountInteract);
  import.meta.hot.accept("@/interact/createInteract", remountInteract);
}

defineExpose({
  async reload() {
    await ensureInteract();
    await docLoad.reloadHard();
  },
  getResult(): EvaluationResult | null {
    return interact?.getResult() ?? null;
  },
  getInteract(): InteractViewport | null {
    return interact;
  },
  setHighlight(path: string | null | undefined) {
    if (!interact) return;
    applyingHighlight = true;
    try {
      interact.setHighlight(path);
    } finally {
      applyingHighlight = false;
    }
    syncGizmoUi();
  },
  exitDrill(options?: { select?: string | null }) {
    interact?.exitDrill(options);
    syncGizmoUi();
  },
});
</script>

<template>
  <div
    class="interact-host"
    :class="{ 'interact-host--drill': drillCrumbs.length > 0 }"
  >
    <div ref="host" class="interact-canvas" />
    <nav
      v-if="drillCrumbs.length"
      class="drill-crumbs"
      :aria-label="t('app.drillPath')"
      :title="t('app.drillExitHint')"
    >
      <template v-for="(crumb, index) in drillCrumbs" :key="`${index}:${crumb.path}`">
        <span v-if="index > 0" class="drill-sep" aria-hidden="true">/</span>
        <span
          v-if="crumb.pending"
          class="drill-crumb current pending"
          aria-current="page"
          :title="t('app.drillNoSelection')"
        >
          <span class="drill-crumb-label">{{ crumb.label }}</span>
        </span>
        <button
          v-else
          type="button"
          class="drill-crumb"
          :class="{ current: index === drillCrumbs.length - 1 }"
          :aria-current="index === drillCrumbs.length - 1 ? 'page' : undefined"
          @click="onDrillCrumb(crumb.path)"
        >
          <span class="drill-crumb-label">{{ crumb.label }}</span>
          <span class="drill-crumb-index">{{ index + 1 }}</span>
        </button>
      </template>
    </nav>
    <t-radio-group
      v-if="gizmoActive"
      class="xform-toolbar"
      role="toolbar"
      :aria-label="t('app.transform')"
      :value="transformMode"
      variant="default-filled"
      size="small"
      @change="onTransformModeRadio"
    >
      <t-radio-button value="translate">
        <t-tooltip theme="light" placement="bottom" show-arrow destroy-on-close>
          <template #content>
            <div class="tip-icon-btn__content">{{
              `${t("app.transformTranslate")}\n${t("app.transformTranslateHint")}`
            }}</div>
          </template>
          <span class="xform-tip-hit">
            <TransformMoveIcon :size="16" />
          </span>
        </t-tooltip>
      </t-radio-button>
      <t-radio-button v-if="!pointGizmo" value="rotate">
        <t-tooltip theme="light" placement="bottom" show-arrow destroy-on-close>
          <template #content>
            <div class="tip-icon-btn__content">{{
              `${t("app.transformRotate")}\n${t("app.transformRotateHint")}`
            }}</div>
          </template>
          <span class="xform-tip-hit">
            <TransformRotateIcon :size="16" />
          </span>
        </t-tooltip>
      </t-radio-button>
      <t-radio-button v-if="!pointGizmo" value="scale">
        <t-tooltip theme="light" placement="bottom" show-arrow destroy-on-close>
          <template #content>
            <div class="tip-icon-btn__content">{{
              `${t("app.transformScale")}\n${t("app.transformScaleHint")}`
            }}</div>
          </template>
          <span class="xform-tip-hit">
            <TransformScaleIcon :size="16" />
          </span>
        </t-tooltip>
      </t-radio-button>
    </t-radio-group>
    <TipIconButton
      class="frame-toggle"
      variant="base"
      shape="square"
      size="small"
      :theme="frameOnHighlight ? 'primary' : 'default'"
      :aria-pressed="frameOnHighlight"
      :tip="t('app.frameOnHighlight')"
      @click="onFrameOnHighlightToggle"
    >
      <FrameHighlightIcon :size="16" />
    </TipIconButton>
  </div>
</template>

<style scoped>
.interact-host {
  width: 100%;
  height: 100%;
  min-height: 240px;
  position: relative;
  overflow: hidden;
}

.interact-canvas {
  width: 100%;
  height: 100%;
}

/* Leave room under crumbs for viewer left chrome (model / params / …). */
.interact-host--drill {
  --svg3dx-left-chrome-top: 52px;
}

.drill-crumbs {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 4px;
  /* Grow rightward; keep clear of top-right settings / ViewHelper. */
  max-width: min(42rem, calc(100% - 3.5rem));
  overflow-x: auto;
  margin: 0;
  padding: 4px 10px;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  font-size: var(--td-font-size-body-small);
  line-height: var(--td-line-height-body-small);
  pointer-events: auto;
}

.drill-sep {
  color: var(--td-text-color-placeholder);
}

.drill-crumb {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  margin: 0;
  padding: 0 2px;
  border: none;
  background: none;
  color: var(--td-brand-color);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}

.drill-crumb-label {
  line-height: 1.2;
}

.drill-crumb-index {
  font-size: 10px;
  line-height: 1.2;
  color: var(--td-text-color-placeholder);
}

.drill-crumb.current .drill-crumb-index {
  color: var(--td-text-color-secondary);
}

.drill-crumb.current {
  color: var(--td-text-color-primary);
  cursor: default;
}

.drill-crumb.pending {
  cursor: default;
}

/*
 * Slots match .frame-toggle (28×28); filled chrome is a bit taller via pad
 * so the track insets around the buttons.
 */
.xform-toolbar {
  --xform-toolbar-slot: 28px;
  --xform-toolbar-pad: var(--td-comp-paddingTB-xxs, 2px);

  position: absolute;
  left: 12px;
  bottom: 12px;
  z-index: 2;
  box-sizing: border-box;
  height: calc(var(--xform-toolbar-slot) + (var(--xform-toolbar-pad) * 2));
  padding: var(--xform-toolbar-pad) var(--td-comp-paddingLR-xxs, 2px);
}

.xform-toolbar :deep(.t-radio-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: var(--xform-toolbar-slot);
  min-width: var(--xform-toolbar-slot);
  padding: 0;
  line-height: 1;
}

.xform-tip-hit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.xform-toolbar :deep(.t-radio-button svg) {
  display: block;
  width: 16px;
  height: 16px;
}

/* Hide filled-segment dividers between icon-only buttons. */
.xform-toolbar :deep(.t-radio-button::before) {
  display: none;
}

/* Match viewer .svg3dx-settings-bar__btn (28×28, 16px icon). */
.frame-toggle {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 2;
  width: 28px;
  height: 28px;
  min-width: 28px;
  padding: 0;
}

.frame-toggle :deep(svg) {
  display: block;
  width: 16px;
  height: 16px;
}
</style>
