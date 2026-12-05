<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  applyAppearanceMaps,
  materialLibraryFromResult,
  resolveAppearance,
  TextureRuntime,
  toThreeMaterial,
  type MaterialDesc,
} from "svg3dx-viewer";
import { useI18n } from "@/i18n";
import {
  buildPreviewMaterialDesc,
  buildPreviewTextureLibrary,
} from "@/utils/appearancePreviewDesc";

const props = defineProps<{
  mode: "material" | "texture";
  materialId?: string | null;
  textureId?: string | null;
  draft: Record<string, string>;
  content?: string;
  documentBaseUrl?: string;
  documentAssetUrls?: Record<string, string>;
}>();

const { t } = useI18n();
const host = ref<HTMLDivElement | null>(null);

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let envMap: THREE.Texture | null = null;
let pmrem: THREE.PMREMGenerator | null = null;
let mesh: THREE.Mesh | null = null;
let textureRuntime: TextureRuntime | null = null;
let disposed = false;
let rebuildTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;

function clearMesh(): void {
  if (!mesh || !scene) return;
  scene.remove(mesh);
  mesh.geometry.dispose();
  const mat = mesh.material;
  if (Array.isArray(mat)) {
    for (const m of mat) m.dispose();
  } else {
    mat.dispose();
  }
  mesh = null;
}

function ensureScene(el: HTMLDivElement): void {
  if (renderer) return;
  const w = Math.max(1, el.clientWidth);
  const h = Math.max(1, el.clientHeight);
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(w, h, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  el.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, w / h, 0.1, 100);

  pmrem = new THREE.PMREMGenerator(renderer);
  envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envMap;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.55);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.1);
  key.position.set(2.5, 3.5, 2);
  scene.add(key);

  textureRuntime = new TextureRuntime();
  // Preview is small / low-power — keep AF modest from GPU caps.
  const maxAf = renderer.capabilities.getMaxAnisotropy();
  textureRuntime.setAnisotropy(Math.min(8, maxAf));
  textureRuntime.setOnUpdated(() => {
    if (!disposed) renderOnce();
  });
}

function syncTextureContext(): void {
  textureRuntime?.setDocumentContext({
    documentBaseUrl: props.documentBaseUrl,
    assetUrls: props.documentAssetUrls,
  });
}

function renderOnce(): void {
  if (!renderer || !scene || !camera || disposed) return;
  renderer.render(scene, camera);
}

function placeTextureCamera(): void {
  if (!camera) return;
  camera.position.set(0, 0, 2.2);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}

function placeMaterialCamera(): void {
  if (!camera) return;
  camera.position.set(1.55, 1.05, 1.9);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}

async function rebuild(): Promise<void> {
  const el = host.value;
  if (!el || disposed) return;
  ensureScene(el);
  if (!renderer || !scene || !camera || !textureRuntime) return;

  syncTextureContext();
  clearMesh();

  const content = props.content ?? "";
  const textures = buildPreviewTextureLibrary(
    content,
    props.mode === "texture" ? props.textureId ?? null : null,
    props.mode === "texture" ? props.draft : undefined
  );
  textureRuntime.syncFromDescs(textures);

  if (props.mode === "texture") {
    placeTextureCamera();
    const id = props.textureId?.trim() || "";
    let map: THREE.Texture | null = id ? textureRuntime.get(id) : null;
    if (id && !map) {
      try {
        map = await textureRuntime.ensure(id);
      } catch {
        map = null;
      }
    }
    if (disposed) return;
    const geo = new THREE.PlaneGeometry(1.5, 1.5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: map ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
    });
    if (!map) {
      mat.color.setRGB(0.55, 0.55, 0.58);
    }
    mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);
    renderOnce();
    return;
  }

  placeMaterialCamera();
  const materialId = props.materialId?.trim() || "";
  if (!materialId) {
    renderOnce();
    return;
  }
  const desc: MaterialDesc = buildPreviewMaterialDesc(
    content,
    materialId,
    props.draft
  );
  // Ensure image maps referenced by the material are loaded.
  const mapIds = [
    desc.color_map,
    desc.metalness_map,
    desc.roughness_map,
    desc.emissive_map,
    desc.normal_map,
    desc.occlusion_map,
    desc.orm_map,
  ].filter((x): x is string => !!x);
  await Promise.all(
    mapIds.map(async (id) => {
      try {
        await textureRuntime!.ensure(id);
      } catch {
        /* ignore */
      }
    })
  );
  if (disposed) return;

  const library = materialLibraryFromResult([desc]);
  const appearance = resolveAppearance(
    {
      fill: "1 1 1 1",
      "--material": `url(#${materialId})`,
    },
    library
  );
  const threeMat = toThreeMaterial(appearance, "solid", {
    textures: textureRuntime,
  });
  // toThreeMaterial already applies maps via activeTextures or opts; ensure maps.
  if (threeMat instanceof THREE.MeshPhysicalMaterial) {
    applyAppearanceMaps(threeMat, appearance, textureRuntime);
  }
  const geo = new THREE.SphereGeometry(0.72, 48, 32);
  mesh = new THREE.Mesh(geo, threeMat);
  scene.add(mesh);
  renderOnce();
}

function scheduleRebuild(): void {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null;
    void rebuild();
  }, 50);
}

function onResize(): void {
  const el = host.value;
  if (!el || !renderer || !camera) return;
  const w = Math.max(1, el.clientWidth);
  const h = Math.max(1, el.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  renderOnce();
}

onMounted(() => {
  disposed = false;
  const el = host.value;
  if (el) {
    ensureScene(el);
    resizeObserver = new ResizeObserver(() => onResize());
    resizeObserver.observe(el);
  }
  scheduleRebuild();
});

onBeforeUnmount(() => {
  disposed = true;
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
  clearMesh();
  textureRuntime?.dispose();
  textureRuntime = null;
  if (envMap) {
    envMap.dispose();
    envMap = null;
  }
  pmrem?.dispose();
  pmrem = null;
  if (renderer) {
    renderer.dispose();
    renderer.domElement.remove();
    renderer = null;
  }
  scene = null;
  camera = null;
});

watch(
  () => [
    props.mode,
    props.materialId,
    props.textureId,
    props.content,
    props.documentBaseUrl,
    props.documentAssetUrls,
    // Draft fingerprint for live preview before commit.
    Object.entries(props.draft)
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join("\n"),
  ],
  () => scheduleRebuild()
);
</script>

<template>
  <div
    ref="host"
    class="appearance-preview"
    role="img"
    :aria-label="
      mode === 'material'
        ? t('app.appearancePreview.materialBall')
        : t('app.appearancePreview.textureRect')
    "
  />
</template>

<style scoped>
.appearance-preview {
  width: 100%;
  height: 160px;
  margin: 0;
  border-radius: 0;
  border: 1px solid var(--td-component-border);
  border-left: none;
  border-right: none;
  background: var(--td-bg-color-page);
  overflow: hidden;
}

.appearance-preview :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
}
</style>
