<script setup lang="ts">
import { computed, ref } from "vue";
import { FileAddIcon, FolderOpenIcon, UploadIcon } from "tdesign-icons-vue-next";
import type { UploadFile } from "tdesign-vue-next";
import { useI18n } from "@/i18n";
import { pickFolderFiles } from "@/utils/browserFileImport";

const props = withDefaults(
  defineProps<{
    compact?: boolean;
    hint?: string;
  }>(),
  {
    compact: false,
  }
);

const emit = defineEmits<{
  files: [FileList | File[]];
}>();

const { t } = useI18n();
const uploadFiles = ref<UploadFile[]>([]);
const uploadRef = ref<{ triggerUpload?: () => void } | null>(null);
const pickingFolder = ref(false);

const title = computed(() =>
  props.compact ? t("browse.dropCompact") : t("browse.openTitle")
);
const resolvedHint = computed(() => props.hint ?? t("browse.dropHint"));
// Extensions only — MIME extras like text/xml / octet-stream flood the OS picker.
const accept =
  ".svg,.svg3dx,.svg3dxz,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp";

function onSelectChange(files: File[]): void {
  if (!files.length) return;
  emit("files", files);
  uploadFiles.value = [];
}

async function onChooseFolder(): Promise<void> {
  if (pickingFolder.value) return;
  pickingFolder.value = true;
  try {
    const files = await pickFolderFiles();
    if (files.length) emit("files", files);
  } finally {
    pickingFolder.value = false;
  }
}

defineExpose({
  openPicker() {
    uploadRef.value?.triggerUpload?.();
  },
  openFolderPicker() {
    void onChooseFolder();
  },
});
</script>

<template>
  <t-upload
    ref="uploadRef"
    v-model="uploadFiles"
    class="dropzone-upload"
    :class="{ compact }"
    theme="custom"
    :draggable="true"
    :auto-upload="false"
    :multiple="true"
    :accept="accept"
    :show-upload-progress="false"
    @select-change="onSelectChange"
  >
    <template #dragContent>
      <div class="drag-content" :class="{ compact }">
        <template v-if="!compact">
          <UploadIcon class="drag-icon" size="40px" />
          <div class="text">
            <div class="title">{{ title }}</div>
            <div class="hint">{{ resolvedHint }}</div>
          </div>
          <div class="actions" @click.stop>
            <t-button
              theme="primary"
              variant="base"
              @click="uploadRef?.triggerUpload?.()"
            >
              {{ t("browse.chooseFiles") }}
            </t-button>
            <t-button
              theme="default"
              variant="outline"
              :loading="pickingFolder"
              @click="onChooseFolder"
            >
              <template #icon><FolderOpenIcon /></template>
              {{ t("browse.chooseFolder") }}
            </t-button>
          </div>
        </template>
        <template v-else>
          <div class="compact-head">
            <FileAddIcon class="drag-icon" size="20px" />
            <div class="title">{{ title }}</div>
          </div>
          <div class="compact-actions" @click.stop>
            <t-button
              size="small"
              theme="primary"
              variant="text"
              @click="uploadRef?.triggerUpload?.()"
            >
              {{ t("browse.chooseFiles") }}
            </t-button>
            <t-button
              size="small"
              theme="primary"
              variant="text"
              :loading="pickingFolder"
              @click="onChooseFolder"
            >
              <template #icon><FolderOpenIcon /></template>
              {{ t("browse.chooseFolder") }}
            </t-button>
          </div>
        </template>
      </div>
    </template>
  </t-upload>
</template>

<style scoped>
.dropzone-upload {
  width: min(520px, 92%);
}

.dropzone-upload.compact {
  width: 100%;
}

.dropzone-upload :deep(.t-upload__dragger) {
  width: 100%;
  height: auto;
  min-height: 280px;
  padding: 36px 28px;
}

.dropzone-upload.compact :deep(.t-upload__dragger) {
  height: auto;
  min-height: 64px;
  padding: 8px 10px;
  overflow: visible;
}

.drag-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  color: var(--td-text-color-primary);
}

.drag-content.compact {
  gap: 2px;
}

.drag-icon {
  color: var(--td-brand-color);
  flex-shrink: 0;
}

.text {
  min-width: 0;
  text-align: center;
}

.title {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.compact-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

.compact-head .title {
  font-size: 13px;
  font-weight: 500;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hint {
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}

.compact-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px 4px;
  width: 100%;
}
</style>
