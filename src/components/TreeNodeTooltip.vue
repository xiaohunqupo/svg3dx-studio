<script setup lang="ts">
/**
 * Hover tip on model-tree rows: element meaning + brief params.
 * Default TDesign trigger is hover — leaves close the bubble.
 */
import { computed } from "vue";
import { useI18n, locale } from "@/i18n";
import {
  buildTreeNodeTipContent,
  treeTipHasContent,
  type TreeTipInput,
} from "@/utils/treeNodeTip";

const props = defineProps<{
  item?: TreeTipInput | null;
  /** Document XML for live attr values. */
  content?: string;
  /** Disable while renaming so the input is not blocked. */
  disabled?: boolean;
}>();

const { t } = useI18n();

const tip = computed(() => {
  if (!props.item) {
    return { description: "", paramLines: [] as string[] };
  }
  return buildTreeNodeTipContent({
    item: props.item,
    content: props.content,
    locale: locale.value,
    t,
  });
});

const enabled = computed(
  () => !props.disabled && treeTipHasContent(tip.value)
);
</script>

<template>
  <t-tooltip
    :disabled="!enabled"
    theme="light"
    placement="right"
    show-arrow
    destroy-on-close
    :overlay-inner-class-name="'attr-name-tip-overlay'"
  >
    <template #content>
      <div class="attr-name-tip">
        <div v-if="tip.description" class="attr-name-tip__section">
          <div class="attr-name-tip__label">{{ t("app.attrTipDesc") }}</div>
          <div class="attr-name-tip__body">{{ tip.description }}</div>
        </div>
        <div v-if="tip.paramLines.length" class="attr-name-tip__section">
          <div class="attr-name-tip__label">{{ t("app.treeTipParams") }}</div>
          <ul class="attr-name-tip__list">
            <li v-for="(line, i) in tip.paramLines" :key="i">{{ line }}</li>
          </ul>
        </div>
      </div>
    </template>
    <span class="tree-node-tip-trigger">
      <slot />
    </span>
  </t-tooltip>
</template>

<style scoped>
.tree-node-tip-trigger {
  display: block;
  min-width: 0;
  max-width: 100%;
  width: 100%;
}
</style>
