<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import {
  anyOptimizeOptionEnabled,
  defaultOptimizeOptions,
  emptyOptimizeOptions,
  OPTIMIZE_OPTION_KEYS,
  type OptimizeOptionKey,
  type OptimizeOptions,
} from "@/utils/optimizeContent";

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  "update:visible": [value: boolean];
  confirm: [options: OptimizeOptions];
}>();

const { t } = useI18n();

const options = ref<OptimizeOptions>(emptyOptimizeOptions());

const optionItems = computed(() =>
  OPTIMIZE_OPTION_KEYS.map((key) => ({
    key,
    label: t(`app.optimizeOption.${key}`),
    hint: t(`app.optimizeOptionHint.${key}`),
  }))
);

const selectedKeys = computed<OptimizeOptionKey[]>({
  get: () => OPTIMIZE_OPTION_KEYS.filter((key) => options.value[key]),
  set: (keys) => {
    const set = new Set(keys);
    for (const key of OPTIMIZE_OPTION_KEYS) {
      options.value[key] = set.has(key);
    }
  },
});

const canConfirm = computed(() => anyOptimizeOptionEnabled(options.value));

watch(
  () => props.visible,
  (open) => {
    if (open) options.value = emptyOptimizeOptions();
  }
);

function close(): void {
  emit("update:visible", false);
}

function onConfirm(): void {
  if (!canConfirm.value) return;
  emit("confirm", { ...options.value });
  close();
}

function selectAll(): void {
  options.value = defaultOptimizeOptions();
}

function selectNone(): void {
  options.value = emptyOptimizeOptions();
}
</script>

<template>
  <t-dialog
    :visible="visible"
    :header="t('app.optimizeHeader')"
    width="520px"
    :confirm-btn="{
      content: t('app.optimizeConfirm'),
      theme: 'danger',
      disabled: !canConfirm,
    }"
    :cancel-btn="t('app.cancel')"
    :close-on-overlay-click="false"
    destroy-on-close
    @update:visible="emit('update:visible', $event)"
    @confirm="onConfirm"
  >
    <div class="optimize-dialog">
      <p class="optimize-intro">{{ t("app.optimizeBody") }}</p>
      <div class="optimize-toolbar">
        <t-button size="small" variant="text" theme="primary" @click="selectAll">
          {{ t("app.optimizeSelectAll") }}
        </t-button>
        <t-button size="small" variant="text" @click="selectNone">
          {{ t("app.optimizeSelectNone") }}
        </t-button>
      </div>
      <t-checkbox-group v-model="selectedKeys" class="optimize-options">
        <t-checkbox
          v-for="item in optionItems"
          :key="item.key"
          :value="item.key"
          class="optimize-option"
        >
          <span class="optimize-option-text">
            <span class="optimize-option-label">{{ item.label }}</span>
            <span class="optimize-option-hint">{{ item.hint }}</span>
          </span>
        </t-checkbox>
      </t-checkbox-group>
    </div>
  </t-dialog>
</template>

<style scoped>
.optimize-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.optimize-intro {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--td-text-color-secondary);
}

.optimize-toolbar {
  display: flex;
  gap: 4px;
}

.optimize-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.optimize-option {
  display: flex !important;
  align-items: flex-start;
  gap: 8px;
  margin-right: 0 !important;
  padding: 8px 10px;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
  background: var(--td-bg-color-container);
}

.optimize-option:hover {
  border-color: var(--td-brand-color);
  background: var(--td-brand-color-light);
}

.optimize-option :deep(.t-checkbox__input) {
  margin-top: 2px;
}

.optimize-option-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.optimize-option-label {
  font-size: 14px;
  line-height: 1.4;
  color: var(--td-text-color-primary);
}

.optimize-option-hint {
  font-size: 12px;
  line-height: 1.4;
  color: var(--td-text-color-secondary);
}
</style>
