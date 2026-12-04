<script setup lang="ts">
import {
  Chart3DIcon,
  CheckIcon,
  CodeIcon,
  CutIcon,
  DownloadIcon,
  EditIcon,
  FileAddIcon,
  FileCopyIcon,
  FileIcon,
  FilePasteIcon,
  FilterClearIcon,
  ForwardIcon,
  RollbackIcon,
  RootListIcon,
  SaveIcon,
  ViewListIcon,
} from "tdesign-icons-vue-next";
import type { HeadMenuProps, PopupProps } from "tdesign-vue-next";
import { AnimateIcon } from "@/components/icons/lucideIcons";
import { useI18n } from "@/i18n";

const props = withDefaults(
  defineProps<{
    showModel?: boolean;
    showSource?: boolean;
    showAnimTools?: boolean;
    showSmartToolbar?: boolean;
    showNodeParams?: boolean;
    canUndo?: boolean;
    canRedo?: boolean;
    canDuplicate?: boolean;
    canCopy?: boolean;
    canCut?: boolean;
    canPaste?: boolean;
  }>(),
  {
    showModel: true,
    showSource: false,
    showAnimTools: true,
    showSmartToolbar: true,
    showNodeParams: true,
    canUndo: false,
    canRedo: false,
    canDuplicate: false,
    canCopy: false,
    canCut: false,
    canPaste: false,
  }
);

const emit = defineEmits<{
  save: [];
  "save-as": [];
  export: [];
  "export-package": [];
  back: [];
  undo: [];
  redo: [];
  duplicate: [];
  copy: [];
  cut: [];
  paste: [];
  optimize: [];
  "toggle-model": [];
  "toggle-source": [];
  "toggle-anim-tools": [];
  "toggle-smart-toolbar": [];
  "toggle-node-params": [];
}>();

const { t } = useI18n();

const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
const modKey = isMac ? "⌘" : "Ctrl+";
const undoShortcut = `${modKey}Z`;
const redoShortcut = `${modKey}Y`;
const duplicateShortcut = `${modKey}D`;
const copyShortcut = `${modKey}C`;
const cutShortcut = `${modKey}X`;
const pasteShortcut = `${modKey}V`;
const saveShortcut = `${modKey}S`;
const saveAsShortcut = isMac ? "⇧⌘S" : "Ctrl+Shift+S";
const viewNodeParamsShortcut = `${modKey}1`;
const viewModelShortcut = `${modKey}2`;
const viewSourceShortcut = `${modKey}3`;
const viewAnimToolsShortcut = `${modKey}4`;
const viewSmartToolbarShortcut = `${modKey}5`;

/**
 * Submenu already owns hover open/close on the <li>. Popup defaults to
 * trigger=hover as well, so its own mouseleave can race Submenu — disable it.
 */
const submenuPopupProps: PopupProps = {
  trigger: "focus",
};

const onChange: HeadMenuProps["onChange"] = (active) => {
  const key = String(active);
  if (key === "save") emit("save");
  else if (key === "save-as") emit("save-as");
  else if (key === "export") emit("export");
  else if (key === "export-package") emit("export-package");
  else if (key === "back") emit("back");
  else if (key === "undo") {
    if (props.canUndo) emit("undo");
  } else if (key === "redo") {
    if (props.canRedo) emit("redo");
  } else if (key === "duplicate") {
    if (props.canDuplicate) emit("duplicate");
  } else if (key === "copy") {
    if (props.canCopy) emit("copy");
  } else if (key === "cut") {
    if (props.canCut) emit("cut");
  } else if (key === "paste") {
    if (props.canPaste) emit("paste");
  } else if (key === "optimize") emit("optimize");
  else if (key === "view-model") emit("toggle-model");
  else if (key === "view-source") emit("toggle-source");
  else if (key === "view-anim-tools") emit("toggle-anim-tools");
  else if (key === "view-smart-toolbar") emit("toggle-smart-toolbar");
  else if (key === "view-node-params") emit("toggle-node-params");
};
</script>

<template>
  <t-head-menu
    class="app-menus"
    theme="light"
    expand-type="popup"
    @change="onChange"
  >
    <t-menu-item value="back">
      <template #icon><RollbackIcon /></template>
      {{ t("app.backBrowse") }}
    </t-menu-item>

    <t-submenu value="file" :title="t('app.file')" :popup-props="submenuPopupProps">
      <template #icon><FileIcon /></template>
      <t-menu-item value="save">
        <template #icon><SaveIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.save") }}</span>
          <span class="menu-shortcut">{{ saveShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="save-as">
        <template #icon><FileCopyIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.saveAs") }}</span>
          <span class="menu-shortcut">{{ saveAsShortcut }}</span>
        </span>
      </t-menu-item>
      <li class="app-menu-divider" role="separator" />
      <t-menu-item value="export">
        <template #icon><DownloadIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.export") }}</span>
          <span class="menu-shortcut">{{ t("app.menuTargetLocal") }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="export-package">
        <template #icon><DownloadIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.exportPackage") }}</span>
          <span class="menu-shortcut">{{ t("app.menuTargetLocal") }}</span>
        </span>
      </t-menu-item>
    </t-submenu>

    <t-submenu
      value="edit-menu"
      :title="t('app.edit')"
      :popup-props="submenuPopupProps"
    >
      <template #icon><EditIcon /></template>
      <t-menu-item value="undo" :disabled="!canUndo">
        <template #icon><RollbackIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.undo") }}</span>
          <span class="menu-shortcut">{{ undoShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="redo" :disabled="!canRedo">
        <template #icon><ForwardIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.redo") }}</span>
          <span class="menu-shortcut">{{ redoShortcut }}</span>
        </span>
      </t-menu-item>
      <li class="app-menu-divider" role="separator" />
      <t-menu-item value="duplicate" :disabled="!canDuplicate">
        <template #icon><FileAddIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.duplicate") }}</span>
          <span class="menu-shortcut">{{ duplicateShortcut }}</span>
        </span>
      </t-menu-item>
      <li class="app-menu-divider" role="separator" />
      <t-menu-item value="copy" :disabled="!canCopy">
        <template #icon><FileCopyIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.copy") }}</span>
          <span class="menu-shortcut">{{ copyShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="cut" :disabled="!canCut">
        <template #icon><CutIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.cut") }}</span>
          <span class="menu-shortcut">{{ cutShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="paste" :disabled="!canPaste">
        <template #icon><FilePasteIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.paste") }}</span>
          <span class="menu-shortcut">{{ pasteShortcut }}</span>
        </span>
      </t-menu-item>
      <li class="app-menu-divider" role="separator" />
      <t-menu-item value="optimize">
        <template #icon><FilterClearIcon /></template>
        <span class="menu-item-row">
          <span>{{ t("app.optimize") }}</span>
        </span>
      </t-menu-item>
    </t-submenu>

    <t-submenu value="view" :title="t('app.view')" :popup-props="submenuPopupProps">
      <template #icon><ViewListIcon /></template>
      <t-menu-item value="view-node-params">
        <template #icon><RootListIcon /></template>
        <span class="menu-item-row">
          <span class="menu-check-row">
            <CheckIcon v-if="showNodeParams" class="menu-check" size="16px" />
            <span v-else class="menu-check-slot" />
            {{ t("app.viewNodeParams") }}
          </span>
          <span class="menu-shortcut">{{ viewNodeParamsShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="view-model">
        <template #icon><Chart3DIcon /></template>
        <span class="menu-item-row">
          <span class="menu-check-row">
            <CheckIcon v-if="showModel" class="menu-check" size="16px" />
            <span v-else class="menu-check-slot" />
            {{ t("app.viewModel") }}
          </span>
          <span class="menu-shortcut">{{ viewModelShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="view-source">
        <template #icon><CodeIcon /></template>
        <span class="menu-item-row">
          <span class="menu-check-row">
            <CheckIcon v-if="showSource" class="menu-check" size="16px" />
            <span v-else class="menu-check-slot" />
            {{ t("app.viewSource") }}
          </span>
          <span class="menu-shortcut">{{ viewSourceShortcut }}</span>
        </span>
      </t-menu-item>
      <t-menu-item value="view-anim-tools">
        <template #icon><AnimateIcon :size="16" /></template>
        <span class="menu-item-row">
          <span class="menu-check-row">
            <CheckIcon v-if="showAnimTools" class="menu-check" size="16px" />
            <span v-else class="menu-check-slot" />
            {{ t("app.viewAnimTools") }}
          </span>
          <span class="menu-shortcut">{{ viewAnimToolsShortcut }}</span>
        </span>
      </t-menu-item>
      <li class="app-menu-divider" role="separator" />
      <t-menu-item value="view-smart-toolbar">
        <template #icon><EditIcon /></template>
        <span class="menu-item-row">
          <span class="menu-check-row">
            <CheckIcon v-if="showSmartToolbar" class="menu-check" size="16px" />
            <span v-else class="menu-check-slot" />
            {{ t("app.viewSmartToolbar") }}
          </span>
          <span class="menu-shortcut">{{ viewSmartToolbarShortcut }}</span>
        </span>
      </t-menu-item>
    </t-submenu>
  </t-head-menu>
</template>

<style scoped>
.app-menus {
  flex: 0 0 auto;
  width: auto !important;
  max-width: max-content;
  background: transparent;
  box-shadow: none;
  border: none;
  height: 28px;
  line-height: 28px;
  padding: 0;
  margin: 0;
  /* Default .t-head-menu uses overflow:hidden for the "more" slot; we hide that
     slot and need visible overflow so opened-state reflow does not clip hit tests. */
  overflow: visible !important;
}

.app-menus :deep(.t-head-menu__inner) {
  width: auto;
  height: 28px;
  line-height: 28px;
  display: inline-flex;
  align-items: center;
  overflow: visible;
}

.app-menus :deep(.t-head-menu__inner > .t-menu) {
  width: auto;
  display: inline-flex;
  align-items: center;
  gap: 0;
  flex: 0 0 auto;
  /* HeadMenu reserves space for an empty logo slot — drop it. */
  margin-left: 0 !important;
}

.app-menus :deep(.t-menu__operations),
.app-menus :deep(.t-menu__logo),
.app-menus :deep(.t-head-menu__submenu--more) {
  display: none !important;
}

.app-menus :deep(.t-submenu) {
  width: auto !important;
  margin: 0;
  padding: 0;
}

.app-menus :deep(.t-head-menu__inner > .t-menu > .t-menu__item),
.app-menus :deep(.t-submenu > .t-menu__item) {
  height: 28px;
  line-height: 28px;
  margin: 0;
  padding: 0 8px;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--td-text-color-primary);
  background: transparent !important;
  border-radius: var(--td-radius-default);
}

.app-menus :deep(.t-head-menu__inner > .t-menu > .t-menu__item .t-icon),
.app-menus :deep(.t-submenu > .t-menu__item .t-icon),
.app-menus :deep(.t-submenu > .t-menu__item .t-menu__item-link svg) {
  flex-shrink: 0;
}

.app-menus :deep(.t-submenu > .t-menu__item .t-fake-arrow) {
  display: none;
}

.app-menus :deep(.t-head-menu__inner > .t-menu > .t-menu__item:hover),
.app-menus :deep(.t-submenu > .t-menu__item:hover),
.app-menus :deep(.t-submenu.t-is-opened > .t-menu__item) {
  background: var(--td-bg-color-container-hover) !important;
  color: var(--td-text-color-primary);
}

.app-menus :deep(.t-menu__item.t-is-active),
.app-menus :deep(.t-menu__item.t-is-active::before) {
  background: transparent !important;
  color: var(--td-text-color-primary);
}

.menu-check-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.menu-check,
.menu-check-slot {
  width: 16px;
  flex-shrink: 0;
}

.menu-check {
  color: var(--td-brand-color);
}
</style>

<style>
/* Popup menu is teleported — unscoped rules for Edit divider + Edge hover fix. */
.t-popup.t-is-head-menu .app-menu-divider {
  list-style: none;
  height: 0;
  margin: 4px 8px;
  border-top: 1px solid var(--td-component-border);
  pointer-events: none;
}

/*
 * Head-menu items default to text-align/justify center. After we stretch
 * `.t-menu__content` for trailing hints, plain labels (e.g. 优化) sat in the
 * middle of the row — force start/left alignment for popup items.
 */
.t-popup.t-is-head-menu .t-menu__popup .t-menu__item {
  display: flex !important;
  align-items: center;
  justify-content: flex-start !important;
  text-align: left !important;
  width: 100%;
  box-sizing: border-box;
}

.t-popup.t-is-head-menu .t-menu__popup .t-menu__item .t-menu__content {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  text-align: left !important;
}

/* Keep leading icons (TDesign + Lucide) on one 16px track so labels align. */
.t-popup.t-is-head-menu .t-menu__popup .t-menu__item > svg {
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  font-size: 16px;
}

.t-popup.t-is-head-menu .menu-item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 28px;
  width: 100%;
  min-width: 168px;
  box-sizing: border-box;
}

.t-popup.t-is-head-menu .menu-shortcut {
  margin-left: auto;
  flex-shrink: 0;
  text-align: right;
  font-size: 12px;
  font-weight: 400;
  line-height: 1;
  color: var(--td-text-color-placeholder);
  font-variant-numeric: tabular-nums;
}

/*
 * Edge root cause (CDP-confirmed, not remount): TDesign sizes head-menu popup
 * margin-top for a 64px bar, then uses .t-menu__spacer::before (absolute,
 * overflowing the box) as a hover continuum. In Edge, moving from that
 * overflowing ::before into the spacer's child <ul> synthesizes mouseleave on
 * the spacer → Submenu's 100ms hide timer closes the menu while the pointer is
 * still over items. Width/activeElement stay stable (no refresh).
 *
 * Our topbar is 28px, so drop the mismatched margin and disable the overflowing
 * ::before so leave/enter stay on real layout boxes.
 */
.t-popup.t-is-head-menu .t-menu__popup {
  margin-top: 0 !important;
}

.t-popup.t-is-head-menu .t-menu__spacer--bottom::before {
  content: none !important;
}
</style>
