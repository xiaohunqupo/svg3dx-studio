<script setup lang="ts">
/**
 * Square icon button with a light TDesign tooltip (studio chrome standard).
 * Use instead of native `title` on toolbar / panel icon buttons.
 */
import { ref } from "vue";

defineOptions({ inheritAttrs: false });

withDefaults(
  defineProps<{
    tip: string;
    placement?: "top" | "bottom" | "left" | "right";
  }>(),
  { placement: "bottom" }
);

const btnRef = ref<{ $el?: HTMLElement } | HTMLElement | null>(null);

defineExpose({
  get $el() {
    const v = btnRef.value;
    if (!v) return null;
    return (v as { $el?: HTMLElement }).$el ?? (v as HTMLElement);
  },
});
</script>

<template>
  <t-tooltip
    theme="light"
    :placement="placement"
    show-arrow
    destroy-on-close
  >
    <template #content>
      <div class="tip-icon-btn__content">{{ tip }}</div>
    </template>
    <t-button
      ref="btnRef"
      v-bind="$attrs"
      :aria-label="tip.replace(/\s*\n\s*/g, ' ')"
    >
      <slot />
      <template v-if="$slots.icon" #icon>
        <slot name="icon" />
      </template>
    </t-button>
  </t-tooltip>
</template>

<style>
/* Teleported overlay — allow multi-line tips (label + shortcut). */
.tip-icon-btn__content {
  white-space: pre-line;
  text-align: center;
  line-height: 1.35;
}
</style>
