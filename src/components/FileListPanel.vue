<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  AddIcon,
  ClearIcon,
  DeleteIcon,
  Edit1Icon,
  FileIcon,
  FileZipIcon,
  FolderOpenIcon,
  FolderIcon,
} from "tdesign-icons-vue-next";
import { MessagePlugin, DialogPlugin } from "tdesign-vue-next";
import { useStudioNavigation } from "@/composables/useStudioNavigation";
import { useI18n } from "@/i18n";
import type { StudioFile } from "@/types/file";
import { useFilesStore } from "@/stores/files";
import {
  browseFoldersToExpand,
  buildBrowseFileTree,
  getBrowseFolder,
  type BrowseTreeNode,
} from "@/utils/browserFileImport";
import { isGltfFileName } from "@/utils/documentAssets";
import FileDropZone from "./FileDropZone.vue";

const props = withDefaults(
  defineProps<{
    files: StudioFile[];
    activeId: string | null;
    loadingSamples?: boolean;
    /** Show “fetch official samples” link (hosts may disable). */
    showOfficialSamples?: boolean;
  }>(),
  { loadingSamples: false, showOfficialSamples: true }
);

const emit = defineEmits<{
  select: [id: string];
  files: [FileList | File[]];
  create: [];
  "fetch-samples": [];
  edit: [id: string];
}>();

const store = useFilesStore();
const nav = useStudioNavigation();
const { t, locale } = useI18n();

const actived = ref<string[]>([]);
const expanded = ref<string[]>([]);
const listScrollEl = ref<HTMLElement | null>(null);

const treeData = computed(() => buildBrowseFileTree(props.files));

/** Keep the active row in view after create/select (tree is alpha-sorted, not insertion order). */
function scrollActiveIntoView(): void {
  const root = listScrollEl.value;
  const id = props.activeId;
  if (!root || !id) return;
  const label = root.querySelector(`[data-doc-id="${CSS.escape(id)}"]`);
  const item = label?.closest<HTMLElement>(".t-tree__item");
  item?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

watch(
  () => [props.activeId, props.files] as const,
  () => {
    actived.value = props.activeId ? [`doc:${props.activeId}`] : [];
    const needed = browseFoldersToExpand(props.files, props.activeId);
    if (!needed.length) return;
    const set = new Set(expanded.value);
    let changed = false;
    for (const value of needed) {
      if (!set.has(value)) {
        set.add(value);
        changed = true;
      }
    }
    if (changed) expanded.value = [...set];
  },
  { immediate: true, deep: true }
);

watch(
  () => props.activeId,
  (id) => {
    if (!id) return;
    void nextTick(() => {
      scrollActiveIntoView();
      // Folder expand / tree rebuild may land one frame later.
      requestAnimationFrame(() => scrollActiveIntoView());
    });
  },
  { immediate: true }
);

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(locale.value === "zh" ? "zh-CN" : "en-US");
}

function isGltfPreviewId(id: string | undefined): boolean {
  if (!id) return false;
  const file = props.files.find((f) => f.id === id);
  return !!file && isGltfFileName(file.name);
}

function onEdit(id: string): void {
  if (isGltfPreviewId(id)) return;
  emit("edit", id);
  nav.goEdit(id);
}

/** Browse file row: double-click opens the edit page for that document. */
function onTreeLabelDblClick(
  node: { data?: BrowseTreeNode },
  ev: MouseEvent
): void {
  const meta = nodeData(node)?.meta;
  if (meta?.kind !== "file" || !meta.fileId) return;
  ev.preventDefault();
  ev.stopPropagation();
  window.getSelection()?.removeAllRanges();
  if (props.activeId !== meta.fileId) emit("select", meta.fileId);
  if (isGltfPreviewId(meta.fileId)) return;
  onEdit(meta.fileId);
}

/** Full browse-tree path; files also hint that double-click opens edit. */
function browseNodeTitle(node: { data?: BrowseTreeNode; label?: string }): string {
  const path = browseNodePath(node);
  if (nodeData(node)?.meta.kind === "file") {
    if (isGltfPreviewId(nodeData(node)?.meta.fileId)) return path;
    return `${path} — ${t("browse.dblClickToEdit")}`;
  }
  return path;
}

/** Destructive confirm: red confirm, cancel as safer default (TDesign danger pattern). */
function openDangerConfirm(options: {
  header: string;
  body: string;
  confirmText: string;
  onConfirm: () => void | Promise<void>;
}): void {
  const dialog = DialogPlugin.confirm({
    header: options.header,
    body: options.body,
    theme: "danger",
    // Official default maps dialog danger → confirm primary; override to red.
    confirmBtn: { content: options.confirmText, theme: "danger" },
    cancelBtn: { content: t("app.cancel"), theme: "default" },
    confirmOnEnter: false,
    onOpened: () => {
      // Prefer focusing Cancel so Enter/space is less likely to destroy data.
      const root = document.querySelector(".t-dialog__ctx--active .t-dialog__footer");
      const cancel = root?.querySelector<HTMLButtonElement>(
        ".t-button:not(.t-button--theme-danger)"
      );
      cancel?.focus();
    },
    onConfirm: async () => {
      // Hide first: clear-all unmounts this panel and can strand an open confirm.
      dialog.hide();
      try {
        await options.onConfirm();
      } finally {
        dialog.destroy();
      }
    },
  });
}

async function onRemove(file: StudioFile): Promise<void> {
  openDangerConfirm({
    header: t("browse.removeFileHeader"),
    body: t("browse.removeFileBody", { name: file.name }),
    confirmText: t("browse.removeFileConfirm"),
    onConfirm: async () => {
      await store.remove(file.id);
      MessagePlugin.success(t("browse.removed"));
    },
  });
}

function countFilesInFolder(folderPath: string): number {
  const prefix = folderPath.replace(/\/+$/, "");
  return props.files.filter((f) => {
    const folder = getBrowseFolder(f);
    return folder === prefix || folder.startsWith(`${prefix}/`);
  }).length;
}

function onRemoveFolder(folderPath: string, label: string): void {
  const n = countFilesInFolder(folderPath);
  if (!n) return;
  openDangerConfirm({
    header: t("browse.removeFolderHeader"),
    body: t("browse.removeFolderBody", { name: label, n }),
    confirmText: t("browse.removeFolderConfirm"),
    onConfirm: async () => {
      const removed = await store.removeBrowseFolder(folderPath);
      MessagePlugin.success(t("browse.removedFolder", { n: removed }));
    },
  });
}

function onClearAll(): void {
  if (!props.files.length) return;
  const count = props.files.length;
  openDangerConfirm({
    header: t("browse.clearCacheHeader"),
    body: t("browse.clearCacheBody", { n: count }),
    confirmText: t("browse.clearCacheConfirm"),
    onConfirm: async () => {
      await store.clearAll();
      MessagePlugin.success(t("browse.clearedCache"));
    },
  });
}

function onTreeActive(
  values: Array<string | number | bigint>,
  _ctx?: unknown
): void {
  const value = values.map(String).find((v) => v.startsWith("doc:"));
  if (!value) {
    // Keep current file selection when a folder row is clicked.
    actived.value = props.activeId ? [`doc:${props.activeId}`] : [];
    return;
  }
  const id = value.slice("doc:".length);
  actived.value = [value];
  emit("select", id);
}

function onTreeExpand(values: Array<string | number | bigint>): void {
  expanded.value = values.map(String);
}

function nodeData(node: { data?: BrowseTreeNode }): BrowseTreeNode | undefined {
  return node.data;
}

/** Full browse-tree path for hover tooltip (folder or file). */
function browseNodePath(node: { data?: BrowseTreeNode; label?: string }): string {
  const data = nodeData(node);
  if (!data) return String(node.label ?? "");
  const folder = data.meta.folderPath?.trim() ?? "";
  if (data.meta.kind === "folder") return folder || data.label;
  return folder ? `${folder}/${data.label}` : data.label;
}

function removeFileById(fileId: string | undefined): void {
  if (!fileId) return;
  const file = props.files.find((f) => f.id === fileId);
  if (file) void onRemove(file);
}
</script>

<template>
  <aside class="file-list-panel">
    <div class="panel-head">
      <span class="panel-title">
        {{ t("browse.files") }}
        <t-tag size="small" variant="light">{{ files.length }}</t-tag>
      </span>
      <div class="panel-head-actions">
        <t-tooltip :content="t('browse.createFileTooltip')">
          <t-button
            size="small"
            variant="text"
            theme="primary"
            @click="emit('create')"
          >
            <template #icon><AddIcon /></template>
            {{ t("browse.createFile") }}
          </t-button>
        </t-tooltip>
        <t-tooltip :content="t('browse.clearCacheTooltip')">
          <t-button
            size="small"
            variant="text"
            theme="danger"
            :disabled="!files.length"
            @click="onClearAll"
          >
            <template #icon><ClearIcon /></template>
            {{ t("browse.clearCache") }}
          </t-button>
        </t-tooltip>
      </div>
    </div>

    <div class="add-row">
      <FileDropZone compact class="drop-inline" @files="emit('files', $event)" />
      <div v-if="showOfficialSamples" class="sample-extra">
        <t-link
          theme="primary"
          hover="color"
          :disabled="loadingSamples"
          @click="emit('fetch-samples')"
        >
          <template #prefix-icon><FolderOpenIcon /></template>
          {{
            loadingSamples
              ? t("browse.fetchingSamples")
              : t("browse.fetchSamples")
          }}
        </t-link>
      </div>
    </div>

    <div ref="listScrollEl" class="list-scroll">
      <t-tree
        class="file-tree"
        :data="treeData"
        hover
        activable
        line
        expand-on-click-node
        :transition="false"
        :label="true"
        :actived="actived"
        :expanded="expanded"
        :keys="{ value: 'value', label: 'label', children: 'children' }"
        @active="onTreeActive"
        @expand="onTreeExpand"
      >
        <template #label="{ node }">
          <span
            class="tree-label"
            :class="{
              'is-folder': nodeData(node)?.meta.kind === 'folder',
              'is-file': nodeData(node)?.meta.kind === 'file',
            }"
            :data-doc-id="nodeData(node)?.meta.fileId"
            :title="browseNodeTitle(node)"
            @dblclick="onTreeLabelDblClick(node, $event)"
          >
            <FolderIcon
              v-if="nodeData(node)?.meta.kind === 'folder'"
              class="tree-type-icon"
            />
            <FileZipIcon
              v-else-if="nodeData(node)?.meta.isPackage"
              class="tree-type-icon is-package"
            />
            <FileIcon v-else class="tree-type-icon" />
            <span class="tree-label-body">
              <span class="tree-label-main">
                <span class="name-text">{{ node.label }}</span>
                <span
                  v-if="nodeData(node)?.meta.dirty"
                  class="dirty-dot"
                  :title="t('app.unsaved')"
                  :aria-label="t('app.unsaved')"
                />
              </span>
              <span
                v-if="nodeData(node)?.meta.updatedAt"
                class="tree-time"
              >{{ formatTime(nodeData(node)!.meta.updatedAt!) }}</span>
            </span>
          </span>
        </template>
        <template #operations="{ node }">
          <div
            v-if="nodeData(node)?.meta.kind === 'file' && nodeData(node)?.meta.fileId"
            class="actions"
            @click.stop
            @mousedown.stop
          >
            <t-tooltip
              v-if="!isGltfPreviewId(nodeData(node)?.meta.fileId)"
              :content="t('browse.edit')"
            >
              <t-button
                class="tree-action"
                shape="square"
                variant="text"
                size="small"
                @click="onEdit(nodeData(node)!.meta.fileId!)"
              >
                <template #icon><Edit1Icon /></template>
              </t-button>
            </t-tooltip>
            <t-tooltip :content="t('browse.removeFile')">
              <t-button
                class="tree-action"
                shape="square"
                variant="text"
                size="small"
                theme="danger"
                @click="removeFileById(nodeData(node)?.meta.fileId)"
              >
                <template #icon><DeleteIcon /></template>
              </t-button>
            </t-tooltip>
          </div>
          <div
            v-else-if="nodeData(node)?.meta.kind === 'folder' && nodeData(node)?.meta.folderPath"
            class="actions"
            @click.stop
            @mousedown.stop
          >
            <t-tooltip :content="t('browse.removeFolder')">
              <t-button
                class="tree-action"
                shape="square"
                variant="text"
                size="small"
                theme="danger"
                @click="
                  onRemoveFolder(
                    nodeData(node)!.meta.folderPath!,
                    node.label
                  )
                "
              >
                <template #icon><DeleteIcon /></template>
              </t-button>
            </t-tooltip>
          </div>
        </template>
      </t-tree>
    </div>

  </aside>
</template>

<style scoped>
.file-list-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--td-bg-color-container);
  border-right: 1px solid var(--td-component-border);
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 12px 6px;
}

.panel-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--td-text-color-primary);
}

.panel-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.add-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0 12px 8px;
}

.drop-inline {
  width: 100% !important;
}

.sample-extra {
  display: flex;
  justify-content: center;
}

.list-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 6px 12px;
}

.file-tree {
  background: transparent;
}

.tree-label {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  min-width: 0;
  width: 100%;
}

.tree-label.is-file {
  user-select: none;
  cursor: pointer;
}

.tree-label.is-folder {
  align-items: center;
}

.tree-type-icon {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--td-text-color-secondary);
}

.tree-label.is-folder .tree-type-icon {
  margin-top: 0;
  color: var(--td-brand-color);
}

.tree-type-icon.is-package {
  color: var(--td-warning-color);
}

.tree-label-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.tree-label-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.name-text {
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--td-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tree-label.is-folder .name-text {
  font-weight: 600;
}

.dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--td-warning-color);
}

.tree-time {
  font-size: 11px;
  line-height: 1.2;
  color: var(--td-text-color-secondary);
}

:deep(.file-tree .t-tree__item:has(.tree-label.is-file)) {
  padding-top: 6px;
  padding-bottom: 6px;
  min-height: 44px;
  align-items: flex-start;
}

:deep(.file-tree .t-tree__item:has(.tree-label.is-file) .t-tree__operations) {
  margin-top: 2px;
}

.actions {
  display: flex;
  opacity: 0.45;
}

:deep(.t-tree__item:hover) .actions,
:deep(.t-tree__item--active) .actions {
  opacity: 1;
}

:deep(.t-tree__label) {
  display: flex;
  align-items: center;
  min-width: 0;
  width: 100%;
}

:deep(.t-tree__operations) {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
}

/* TDesign paints every open-row .t-icon brand blue, including action buttons. */
:deep(.t-tree__operations .tree-action.t-button .t-icon) {
  color: inherit;
}

:deep(.t-tree__operations:empty) {
  display: none;
}

:deep(.t-tree__item) {
  border-radius: var(--td-radius-default);
}
</style>
