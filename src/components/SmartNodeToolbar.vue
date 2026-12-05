<script setup lang="ts">
import { computed, defineComponent, h, type PropType, type VNode } from "vue";
import {
  AddIcon,
  ChevronDownIcon,
  CloseIcon,
  MoreIcon,
} from "tdesign-icons-vue-next";
import type { DropdownOption } from "tdesign-vue-next";
import type { SmartToolbarSpec } from "@/components/NodeTreePanel.vue";
import { useI18n } from "@/i18n";

const props = defineProps<{
  path: string | null;
  /** Bump when document/tree changes so menus refresh. */
  revision?: string | number;
  resolve: (path: string | null) => SmartToolbarSpec;
}>();

const emit = defineEmits<{
  hide: [];
}>();

const { t } = useI18n();

const spec = computed(() => {
  void props.revision;
  return props.resolve(props.path);
});

/** Render a prebuilt VNode inside the button (from dropdown `prefixIcon`). */
const VNodeHost = defineComponent({
  name: "SmartToolbarVNodeHost",
  props: {
    node: { type: Object as PropType<VNode>, required: true },
  },
  setup(p) {
    return () => p.node;
  },
});

type ToolbarOptionMeta = DropdownOption & {
  label?: string;
  shortcut?: string;
};

type ToolbarEntry = {
  key: string;
  label: string;
  /** Hover / aria text; includes shortcut when present. */
  title: string;
  icon: VNode | null;
  /** Match TDesign dropdown: line after this item (same as tree More). */
  dividerAfter: boolean;
} & (
  | {
      kind: "leaf";
      disabled?: boolean;
      danger?: boolean;
      option: DropdownOption;
    }
  | {
      kind: "menu";
      options: DropdownOption[];
    }
);

function optionLabel(opt: DropdownOption): string {
  const labeled = opt as ToolbarOptionMeta;
  if (typeof labeled.label === "string" && labeled.label) return labeled.label;
  if (typeof opt.content === "string") return opt.content;
  return String(opt.value ?? "");
}

/** Tooltip / aria: `复制 (Ctrl+C)` when the option carries a shortcut. */
function optionTitle(opt: DropdownOption): string {
  const label = optionLabel(opt);
  const shortcut = (opt as ToolbarOptionMeta).shortcut?.trim();
  return shortcut ? `${label} (${shortcut})` : label;
}

function optionKey(opt: DropdownOption, index: number): string {
  const v = opt.value;
  const base =
    typeof v === "string" || typeof v === "number" ? String(v) : `opt-${index}`;
  // Qualify with path so selection changes remount entries instead of reusing
  // same option values (e.g. __add-anim) across unrelated nodes.
  return `${props.path ?? ""}::${base}`;
}

function optionIcon(opt: DropdownOption): VNode | null {
  const factory = opt.prefixIcon;
  if (typeof factory !== "function") return null;
  try {
    const node = (factory as (hFn?: typeof h) => VNode)(h);
    return node ?? null;
  } catch {
    return null;
  }
}

const entries = computed<ToolbarEntry[]>(() => {
  const s = spec.value;
  if (s.mode !== "menu") return [];
  const visible = s.options
    .map((opt, index) => ({ opt, index }))
    .filter(({ opt }) => optionLabel(opt).trim().length > 0);
  return visible.map(({ opt, index }, visibleIndex) => {
    const kids = opt.children;
    const icon = optionIcon(opt);
    // Skip trailing divider (nothing after in the toolbar row).
    const dividerAfter =
      !!opt.divider && visibleIndex < visible.length - 1;
    if (kids && kids.length) {
      const label = optionLabel(opt);
      return {
        key: optionKey(opt, index),
        kind: "menu" as const,
        label,
        title: optionTitle(opt),
        icon,
        options: kids,
        dividerAfter,
      };
    }
    return {
      key: optionKey(opt, index),
      kind: "leaf" as const,
      label: optionLabel(opt),
      title: optionTitle(opt),
      disabled: !!opt.disabled,
      danger: opt.theme === "error",
      icon,
      option: opt,
      dividerAfter,
    };
  });
});

const hasActions = computed(
  () =>
    spec.value.mode === "add" ||
    (spec.value.mode === "menu" && entries.value.length > 0)
);

function onLeafClick(opt: DropdownOption): void {
  const s = spec.value;
  if (s.mode !== "menu") return;
  s.onClick(opt);
}

function onMenuClick(item: DropdownOption): void {
  const s = spec.value;
  if (s.mode !== "menu") return;
  s.onClick(item);
}
</script>

<template>
  <div
    v-if="hasActions"
    class="smart-node-toolbar"
    role="toolbar"
    :aria-label="t('app.smartToolbar')"
  >
    <!--
      Plain flex row (not t-space): Space flattens Fragments and drops
      Fragment keys, so multi-root v-for entries accumulate across selection.
    -->
    <div class="smart-tools">
      <template v-if="spec.mode === 'add'">
        <t-button
          class="smart-tool"
          theme="default"
          variant="text"
          shape="square"
          size="small"
          :title="spec.title"
          :aria-label="spec.title"
          @click="spec.run()"
        >
          <AddIcon size="16px" />
        </t-button>
      </template>
      <template v-else-if="spec.mode === 'menu'">
        <div
          v-for="entry in entries"
          :key="entry.key"
          class="smart-tool-slot"
        >
          <t-dropdown
            v-if="entry.kind === 'menu'"
            :options="entry.options"
            :max-column-width="220"
            :min-column-width="120"
            :max-height="560"
            trigger="click"
            placement="bottom"
            @click="onMenuClick"
          >
            <t-button
              class="smart-tool smart-tool--menu"
              theme="default"
              variant="text"
              shape="rectangle"
              size="small"
              :title="entry.title"
              :aria-label="entry.title"
            >
              <span class="smart-tool-face">
                <span class="smart-tool-glyph">
                  <VNodeHost v-if="entry.icon" :node="entry.icon" />
                  <MoreIcon v-else size="16px" />
                </span>
                <ChevronDownIcon class="smart-tool-caret" size="12px" />
              </span>
            </t-button>
          </t-dropdown>
          <t-button
            v-else
            class="smart-tool"
            :theme="entry.danger ? 'danger' : 'default'"
            variant="text"
            shape="square"
            size="small"
            :disabled="entry.disabled"
            :title="entry.title"
            :aria-label="entry.title"
            @click="onLeafClick(entry.option)"
          >
            <VNodeHost v-if="entry.icon" :node="entry.icon" />
            <MoreIcon v-else size="16px" />
          </t-button>
          <span
            v-if="entry.dividerAfter"
            class="smart-tool-divider"
            role="separator"
            aria-orientation="vertical"
          />
        </div>
      </template>
    </div>

    <t-button
      class="smart-hide"
      theme="default"
      variant="text"
      shape="square"
      size="small"
      :title="t('app.hide')"
      :aria-label="t('app.hide')"
      @click="emit('hide')"
    >
      <CloseIcon size="14px" />
    </t-button>
  </div>
</template>

<style scoped>
.smart-node-toolbar {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
  padding: 2px;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
  background: var(--td-bg-color-secondarycontainer);
}

.smart-tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
  padding: 0 2px;
  overflow-x: auto;
  scrollbar-width: thin;
}

.smart-tool-slot {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.smart-tool-divider {
  display: block;
  width: 1px;
  height: 16px;
  background: var(--svg3dx-chrome-divider);
}

.smart-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  min-width: 28px;
  padding: 0;
  line-height: 1;
}

.smart-tool--menu {
  width: auto;
  min-width: 28px;
  padding: 0 2px 0 4px;
}

.smart-tool-face {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
  height: 16px;
  line-height: 1;
}

.smart-tool-glyph {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
}

.smart-tool-glyph :deep(svg),
.smart-tool :deep(.t-button__text > svg) {
  display: block;
  width: 16px;
  height: 16px;
}

.smart-tool-caret {
  display: block;
  flex-shrink: 0;
  width: 12px;
  height: 12px;
  opacity: 0.65;
}

.smart-tool-caret :deep(svg) {
  display: block;
  width: 12px;
  height: 12px;
}

.smart-hide {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  min-width: 22px;
  margin-left: 2px;
  padding: 0;
  color: var(--td-text-color-placeholder);
  border-left: 1px solid var(--td-component-border);
  border-radius: 0 var(--td-radius-default) var(--td-radius-default) 0;
}

.smart-hide:hover {
  color: var(--td-text-color-secondary);
}

.smart-hide :deep(svg) {
  display: block;
  width: 14px;
  height: 14px;
}
</style>
