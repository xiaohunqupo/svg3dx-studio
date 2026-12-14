<script setup lang="ts">
/**
 * Hover tip on inspector property names: description, input rules, validation error.
 * Default TDesign trigger is hover — leaves close the bubble.
 */
import { computed } from "vue";
import { useI18n, locale } from "@/i18n";
import {
  attrTipHasContent,
  buildAttrTipContent,
  type AttrTipField,
} from "@/utils/attrFieldTip";
import type { HandleAttrError } from "@/utils/sourceDiagnostics";

const props = defineProps<{
  field?: AttrTipField;
  /** Fallback when only a bare name is available. */
  name?: string;
  /** Element kind for nsdef description lookup (box, material, …). */
  kind?: string;
  /** Metadata / override help text (already locale-resolved). */
  help?: string;
  error?: HandleAttrError | null;
}>();

const { t } = useI18n();

const tipField = computed((): AttrTipField | undefined => {
  if (props.field) return props.field;
  if (props.name?.trim()) return { name: props.name.trim() };
  return undefined;
});

const content = computed(() =>
  buildAttrTipContent({
    field: tipField.value,
    help: props.help,
    error: props.error,
    kind: props.kind,
    locale: locale.value,
    t,
  })
);

const enabled = computed(() => attrTipHasContent(content.value));
</script>

<template>
  <t-tooltip
    :disabled="!enabled"
    theme="light"
    placement="left"
    show-arrow
    destroy-on-close
    :overlay-inner-class-name="'attr-name-tip-overlay'"
  >
    <template #content>
      <div class="attr-name-tip">
        <div v-if="content.description" class="attr-name-tip__section">
          <div class="attr-name-tip__label">{{ t("app.attrTipDesc") }}</div>
          <div class="attr-name-tip__body">{{ content.description }}</div>
        </div>
        <div v-if="content.specLines.length" class="attr-name-tip__section">
          <div class="attr-name-tip__label">{{ t("app.attrTipSpec") }}</div>
          <ul class="attr-name-tip__list">
            <li v-for="(line, i) in content.specLines" :key="i">{{ line }}</li>
          </ul>
        </div>
        <div v-if="content.error" class="attr-name-tip__section is-error">
          <div class="attr-name-tip__label">{{ t("app.attrTipError") }}</div>
          <div class="attr-name-tip__body">{{ content.error }}</div>
        </div>
      </div>
    </template>
    <span class="attr-name-tip-trigger">
      <slot />
    </span>
  </t-tooltip>
</template>

<style scoped>
.attr-name-tip-trigger {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}
</style>

<!-- Teleported overlay — unscoped class name -->
<style>
.attr-name-tip-overlay.t-popup__content,
.attr-name-tip-overlay {
  max-width: min(320px, 70vw);
}

.attr-name-tip {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px 0;
  text-align: left;
  font-size: 12px;
  line-height: 1.45;
  font-weight: 400;
}

.attr-name-tip__label {
  margin-bottom: 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--td-brand-color);
  opacity: 1;
}

.attr-name-tip__body {
  white-space: pre-wrap;
  word-break: break-word;
}

.attr-name-tip__list {
  margin: 0;
  padding-left: 1.1em;
}

.attr-name-tip__list li {
  margin: 0;
}

/* Only the error heading + message are red; tip chrome stays light. */
.attr-name-tip__section.is-error .attr-name-tip__label,
.attr-name-tip__section.is-error .attr-name-tip__body {
  color: var(--td-error-color);
  opacity: 1;
}
</style>
