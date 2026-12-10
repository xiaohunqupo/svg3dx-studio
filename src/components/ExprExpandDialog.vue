<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { CheckIcon } from "tdesign-icons-vue-next";
import { useI18n } from "@/i18n";
import {
  colorizeExprDisplay,
  expandExprInput,
  identSpanAtCaret,
  insertExprCatalogChoice,
  joinExprComponentDisplays,
  paramTokenAtCaret,
  seedExprComponentDisplays,
  simplifyExprDisplay,
} from "@/utils/exprAttr";
import { previewExprResult } from "@/utils/exprEval";
import {
  EXPR_CONSTANT_ITEMS,
  EXPR_FUNCTION_ITEMS,
} from "@/utils/exprKeywords";
import { splitVecTokens } from "@/utils/nodeSchema";
import {
  AUTO_LOOP_PARAM_GROUP_ID,
  type ParamListItem,
  type ParamSourceGroup,
} from "@/utils/paramScope";

type PickerItem = ParamListItem & {
  insert: "param" | "constant" | "function";
};

type PickerGroup = {
  id: string;
  label: string;
  items: PickerItem[];
};

const props = withDefaults(
  defineProps<{
    visible: boolean;
    /** Display or stored expression to edit. */
    value?: string;
    placeholder?: string;
    /** Expected component count (vec3/matrix). 0 = derive from value/placeholder. */
    maxComponents?: number;
    paramGroups?: ParamSourceGroup[];
    effectiveNames?: ReadonlySet<string> | Set<string>;
    paramValues?: ReadonlyMap<string, string> | Map<string, string>;
  }>(),
  {
    value: "",
    placeholder: "",
    maxComponents: 0,
    paramGroups: () => [],
  }
);

const emit = defineEmits<{
  "update:visible": [value: boolean];
  confirm: [stored: string];
}>();

const { t } = useI18n();

const parts = ref<string[]>([]);
const activeIndex = ref(0);
const inputEls = ref<Array<HTMLInputElement | null>>([]);
const mirrorEls = ref<Array<HTMLElement | null>>([]);
const caret = ref(0);
const selEnd = ref(0);
const activeBare = ref<string | null>(null);

const emptyParams = new Map<string, string>();

const effective = computed(
  () => props.effectiveNames ?? new Set<string>()
);

const multi = computed(() => parts.value.length > 1);

const pickerGroups = computed((): PickerGroup[] => {
  const groups: PickerGroup[] = props.paramGroups.map((g) => ({
    id: g.id,
    label:
      g.id === AUTO_LOOP_PARAM_GROUP_ID ? t("app.exprAutoParams") : g.label,
    items: g.items.map((item) => ({ ...item, insert: "param" as const })),
  }));
  groups.push({
    id: "builtin:constants",
    label: t("app.exprConstants"),
    items: EXPR_CONSTANT_ITEMS.map((item) => ({
      bare: item.bare,
      dashed: item.bare,
      value: item.hint,
      overridden: false,
      insert: "constant" as const,
    })),
  });
  groups.push({
    id: "builtin:functions",
    label: t("app.exprFunctions"),
    items: EXPR_FUNCTION_ITEMS.map((item) => ({
      bare: item.bare,
      dashed: item.bare,
      value: item.hint,
      overridden: false,
      insert: "function" as const,
    })),
  });
  return groups;
});

const rowPreviews = computed((): Array<string | null> => {
  const params = props.paramValues ?? emptyParams;
  return parts.value.map((text) => {
    const raw = expandExprInput(text, effective.value);
    if (!raw.trim()) return null;
    return previewExprResult(raw, params);
  });
});

watch(
  () => props.visible,
  (open) => {
    if (!open) return;
    parts.value = seedExprComponentDisplays(
      props.value ?? "",
      props.placeholder ?? "",
      props.maxComponents,
      effective.value
    );
    activeIndex.value = 0;
    activeBare.value = null;
    caret.value = 0;
    selEnd.value = 0;
    nextTick(() => {
      const el = inputEls.value[0];
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
      caret.value = len;
      selEnd.value = len;
      syncActiveBare();
    });
  }
);

function setInputRef(el: unknown, index: number): void {
  if (!Array.isArray(inputEls.value)) inputEls.value = [];
  inputEls.value[index] =
    el && typeof el === "object" && "focus" in el
      ? (el as HTMLInputElement)
      : null;
}

function setMirrorRef(el: unknown, index: number): void {
  if (!Array.isArray(mirrorEls.value)) mirrorEls.value = [];
  mirrorEls.value[index] =
    el && typeof el === "object" ? (el as HTMLElement) : null;
}

function colorTokens(text: string) {
  return colorizeExprDisplay(text, effective.value);
}

function tokenClass(kind: string): string {
  if (kind === "param-ok") return "text-ok";
  if (kind === "param-bad") return "text-bad";
  if (kind === "fn") return "text-fn";
  if (kind === "constant") return "text-constant";
  return "text-literal";
}

function syncMirrorScroll(index: number, e: Event): void {
  const mirror = mirrorEls.value[index];
  if (mirror) mirror.scrollLeft = (e.target as HTMLInputElement).scrollLeft;
}

function onPartFocus(index: number): void {
  activeIndex.value = index;
  nextTick(syncCaretFromActive);
}

function partPlaceholder(index: number): string {
  const toks = splitVecTokens(props.placeholder ?? "");
  if (toks.length > 1) {
    return simplifyExprDisplay(toks[index] ?? "", effective.value) || "0";
  }
  if (multi.value) return "0";
  return props.placeholder ?? "";
}

function syncCaretFromActive(): void {
  const el = inputEls.value[activeIndex.value];
  if (!el) return;
  caret.value = el.selectionStart ?? 0;
  selEnd.value = el.selectionEnd ?? caret.value;
  syncActiveBare();
}

function syncActiveBare(): void {
  const text = parts.value[activeIndex.value] ?? "";
  const start = caret.value;
  const end = selEnd.value;
  if (start !== end) {
    const ident = identSpanAtCaret(text, start);
    activeBare.value =
      ident && end <= ident.end ? ident.raw.toLowerCase() : null;
    return;
  }
  const param = paramTokenAtCaret(text, start, effective.value);
  if (param) {
    activeBare.value = param.bare;
    return;
  }
  const ident = identSpanAtCaret(text, start);
  activeBare.value = ident ? ident.raw.toLowerCase() : null;
}

function applyActiveEdit(next: string, nextCaret: number): void {
  const i = activeIndex.value;
  const copy = parts.value.slice();
  copy[i] = next;
  parts.value = copy;
  nextTick(() => {
    const el = inputEls.value[i];
    if (el) {
      if (el.value !== next) el.value = next;
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    }
    caret.value = nextCaret;
    selEnd.value = nextCaret;
    syncActiveBare();
  });
}

function pickItem(item: PickerItem): void {
  if (item.overridden) return;
  const text = parts.value[activeIndex.value] ?? "";
  const start = caret.value;
  const end = selEnd.value;
  const r = insertExprCatalogChoice(
    text,
    start,
    end,
    item.bare,
    item.insert,
    effective.value
  );
  applyActiveEdit(r.text, r.caret);
}

function axisClass(index: number): string {
  const axis = index % 3;
  if (axis === 0) return "axis-r";
  if (axis === 1) return "axis-g";
  return "axis-b";
}

function onConfirm(): void {
  const display = joinExprComponentDisplays(parts.value);
  const stored = expandExprInput(display, effective.value);
  emit("confirm", stored);
  emit("update:visible", false);
}

function onPartInput(index: number, e: Event): void {
  activeIndex.value = index;
  const value = (e.target as HTMLInputElement).value;
  const copy = parts.value.slice();
  copy[index] = value;
  parts.value = copy;
  syncCaretFromActive();
}
</script>

<template>
  <t-dialog
    :visible="visible"
    :header="t('app.exprExpandTitle')"
    width="860px"
    attach="body"
    dialog-class-name="expr-expand-dialog"
    :confirm-btn="t('app.exprExpandOk')"
    :cancel-btn="t('app.cancel')"
    :close-on-overlay-click="false"
    destroy-on-close
    placement="center"
    @update:visible="emit('update:visible', $event)"
    @confirm="onConfirm"
  >
    <div class="expr-expand">
      <div class="expr-expand-left">
        <div class="expr-expand-toolbar">
          <span class="expr-expand-toolbar-label">{{
            multi
              ? t("app.exprExpandExpressions")
              : t("app.exprExpandExpression")
          }}</span>
        </div>

        <div class="expr-rows">
          <label
            v-for="(part, index) in parts"
            :key="index"
            class="expr-row"
            :class="{ active: activeIndex === index }"
          >
            <span
              v-if="multi"
              class="expr-row-index"
              :class="axisClass(index)"
              >{{ index + 1 }}</span
            >
            <div class="expr-row-body">
              <div
                class="expr-row-field"
                :class="{ focused: activeIndex === index }"
              >
                <div
                  :ref="(el) => setMirrorRef(el, index)"
                  class="expr-row-mirror"
                  aria-hidden="true"
                >
                  <template v-if="part">
                    <span
                      v-for="(tok, ti) in colorTokens(part)"
                      :key="ti"
                      :class="tokenClass(tok.kind)"
                      >{{ tok.text }}</span
                    >
                  </template>
                  <span v-else class="ph">{{ partPlaceholder(index) }}</span>
                </div>
                <input
                  :ref="(el) => setInputRef(el, index)"
                  class="expr-row-input"
                  type="text"
                  :value="part"
                  spellcheck="false"
                  autocomplete="off"
                  :placeholder="''"
                  @focus="onPartFocus(index)"
                  @input="onPartInput(index, $event)"
                  @scroll="syncMirrorScroll(index, $event)"
                  @keyup="syncCaretFromActive"
                  @click="syncCaretFromActive"
                  @select="syncCaretFromActive"
                />
              </div>
              <span
                v-if="rowPreviews[index]"
                class="expr-row-preview"
                >{{ rowPreviews[index] }}</span
              >
            </div>
          </label>
        </div>
      </div>

      <div class="expr-expand-right">
        <div class="expr-expand-toolbar">
          <span class="expr-expand-toolbar-label">{{
            t("app.exprExpandCatalog")
          }}</span>
        </div>
        <div class="expr-catalog">
          <div
            v-for="group in pickerGroups"
            :key="group.id"
            class="picker-group"
          >
            <div class="picker-group-title">{{ group.label }}</div>
            <button
              v-for="item in group.items"
              :key="`${group.id}:${item.bare}`"
              type="button"
              class="picker-item"
              :class="{
                overridden: item.overridden,
                current: !item.overridden && activeBare === item.bare,
                'is-constant': item.insert === 'constant',
                'is-function': item.insert === 'function',
              }"
              :disabled="item.overridden"
              @mousedown.prevent="pickItem(item)"
            >
              <span class="picker-name">{{ item.bare }}</span>
              <CheckIcon
                v-if="!item.overridden && activeBare === item.bare"
                class="picker-check"
                aria-hidden="true"
              />
              <span class="picker-value">{{ item.value }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </t-dialog>
</template>

<style scoped>
.expr-expand {
  --expr-purple: #7c4dff;
  --expr-fn: #00897b;
  --expr-constant: #fb8c00;
  --vec-r: #e53935;
  --vec-g: #43a047;
  --vec-b: #1e88e5;
  --pane-h: min(58vh, 480px);
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 12px;
  height: var(--pane-h);
  box-sizing: border-box;
  align-items: stretch;
}

.expr-expand-left,
.expr-expand-right {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: var(--pane-h);
  box-sizing: border-box;
  border-radius: var(--td-radius-default, 6px);
  background: var(--td-bg-color-container);
  /* outline survives overflow+radius clipping that eats border. */
  outline: 1px solid var(--td-component-border);
  outline-offset: -1px;
  overflow: hidden;
}

.expr-expand-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 12px;
  border-bottom: 1px solid var(--td-component-border);
  background: var(--td-bg-color-secondarycontainer);
}

.expr-expand-toolbar-label {
  flex: 0 0 auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--td-text-color-secondary);
}

.expr-rows {
  flex: 1 1 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.expr-row {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 6px;
  border-radius: var(--td-radius-default, 6px);
  cursor: text;
}

.expr-row.active {
  background: color-mix(in srgb, var(--expr-purple) 10%, transparent);
}

.expr-row-index {
  flex: 0 0 18px;
  width: 18px;
  padding-top: 6px;
  text-align: center;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: var(--td-text-color-secondary);
}

.expr-row-index.axis-r {
  color: var(--vec-r);
}

.expr-row-index.axis-g {
  color: var(--vec-g);
}

.expr-row-index.axis-b {
  color: var(--vec-b);
}

.expr-row-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.expr-row-field {
  --expr-blue: #448aff;
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  height: 30px;
  box-sizing: border-box;
  border: 0;
  border-radius: var(--td-radius-default, 6px);
  background: var(--td-input-bg-color, var(--td-bg-color-container));
  transition: box-shadow 0.15s ease;
  isolation: isolate;
  overflow: hidden;
}

.expr-row-field::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  padding: 1px;
  background: linear-gradient(120deg, var(--expr-purple), var(--expr-blue));
  pointer-events: none;
  -webkit-mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  mask-composite: exclude;
}

.expr-row-field.focused {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--expr-purple) 28%, transparent);
}

.expr-row-mirror,
.expr-row-input {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  line-height: 30px;
  white-space: pre;
}

.expr-row-mirror {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
  padding: 0 8px;
  pointer-events: none;
}

.expr-row-mirror .ph {
  color: var(--td-text-color-placeholder);
  opacity: 0.7;
}

.expr-row-mirror .text-ok {
  color: var(--expr-purple);
  font-weight: 600;
}

.expr-row-mirror .text-bad {
  color: #e53935;
  font-weight: 600;
}

.expr-row-mirror .text-literal {
  color: var(--td-text-color-primary);
}

.expr-row-mirror .text-fn {
  color: var(--expr-fn);
  font-weight: 600;
}

.expr-row-mirror .text-constant {
  color: var(--expr-constant);
  font-weight: 600;
}

.expr-row-input {
  position: relative;
  z-index: 1;
  flex: 1 1 0;
  width: 0;
  min-width: 0;
  height: 100%;
  margin: 0;
  padding: 0 8px;
  border: 0;
  outline: none;
  background: transparent;
  color: transparent;
  caret-color: var(--td-text-color-primary);
  overflow-x: auto;
}

.expr-row-preview {
  padding: 0 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: var(--td-text-color-placeholder);
}

.expr-catalog {
  flex: 1 1 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.expr-catalog .picker-group + .picker-group {
  border-top: 1px solid var(--td-component-border);
}

.expr-catalog .picker-group-title {
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--td-text-color-secondary);
  background: var(--td-bg-color-secondarycontainer);
}

.expr-catalog .picker-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  margin: 0;
  padding: 5px 10px;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.expr-catalog .picker-item:hover:not(:disabled) {
  background: color-mix(in srgb, var(--expr-purple) 12%, transparent);
}

.expr-catalog .picker-item.overridden,
.expr-catalog .picker-item:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  color: var(--td-text-color-disabled, var(--td-text-color-placeholder));
}

.expr-catalog .picker-name {
  color: var(--expr-purple);
  font-weight: 600;
}

.expr-catalog .picker-item.is-constant .picker-name {
  color: var(--expr-constant);
}

.expr-catalog .picker-item.is-function .picker-name {
  color: var(--expr-fn);
}

.expr-catalog .picker-item.is-constant.current .picker-check {
  color: var(--expr-constant);
}

.expr-catalog .picker-item.is-function.current .picker-check {
  color: var(--expr-fn);
}

.expr-catalog .picker-item.overridden .picker-name {
  color: inherit;
  font-weight: 500;
}

.expr-catalog .picker-value {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--td-text-color-secondary);
}

.expr-catalog .picker-check {
  flex-shrink: 0;
  font-size: 14px;
  color: var(--expr-purple);
}

@media (max-width: 720px) {
  .expr-expand {
    --pane-h: min(66vh, 520px);
    grid-template-columns: 1fr;
  }
}
</style>

<!-- Dialog mounts on body — hug content; don't stretch an empty body shell. -->
<style>
.expr-expand-dialog.t-dialog {
  max-height: calc(100vh - 48px);
  overflow: hidden;
}

.expr-expand-dialog .t-dialog__body {
  box-sizing: border-box;
  max-height: none;
  overflow: visible;
  padding: 16px;
}
</style>
