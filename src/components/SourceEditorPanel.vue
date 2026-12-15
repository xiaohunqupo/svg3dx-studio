<script setup lang="ts">
import {
  computed,
  createVNode,
  onBeforeUnmount,
  onMounted,
  ref,
  render,
  watch,
} from "vue";
import {
  EditorSelection,
  EditorState,
  Prec,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Transaction,
  type Text,
} from "@codemirror/state";
import {
  crosshairCursor,
  Decoration,
  type Command,
  type DecorationSet,
  drawSelection,
  dropCursor,
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  type KeyBinding,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import {
  defaultKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  highlightSelectionMatches,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  searchKeymap,
  searchPanelOpen,
} from "@codemirror/search";
import { lintKeymap } from "@codemirror/lint";
import { xml } from "@codemirror/lang-xml";
import { oneDarkHighlightStyle } from "@codemirror/theme-one-dark";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  LayoutIcon,
  MoreIcon,
  SearchIcon,
  TextformatWrapIcon,
  ViewListIcon,
} from "tdesign-icons-vue-next";
import type { DropdownOption } from "tdesign-vue-next";
import SourceSkeleton from "@/components/skeletons/SourceSkeleton.vue";
import TipIconButton from "@/components/TipIconButton.vue";
import { useTheme } from "@/theme";
import { useI18n } from "@/i18n";
import { createVsCodeSearchPanel } from "@/utils/cmSearchPanel";
import {
  formatXml,
  type FormatXmlMode,
} from "@/utils/formatXml";
import {
  pickDropdownSubmenuDirection,
  type DropdownSubmenuDirection,
} from "@/utils/dropdownSubmenuDirection";
import { menuPrefixIcon } from "@/utils/menuIcon";
import { searchSourceShortcut } from "@/utils/menuShortcuts";
import {
  findRangeForTreePath,
  findTreePathAtOffset,
  minimalStringChange,
  normalizeXmlNewlines,
  type TextRange,
} from "@/utils/nodeXmlEdit";
import {
  collectLineDiagnostics,
  fixActionsForLine,
  formatSourceDiagMessage,
  formatSourceFixLabel,
  type LineDiagnostics,
  type SourceFixAction,
} from "@/utils/sourceDiagnostics";
import type { IssueRepair } from "@/chat/documentQuery";
import { MessagePlugin } from "tdesign-vue-next";

export type SourceDock = "left" | "right" | "top" | "bottom";

const props = withDefaults(
  defineProps<{
    modelValue: string;
    /** Panel header label (already translated). */
    heading?: string;
    /** Dock relative to the model pane. */
    dock?: SourceDock;
    /** Show code-line skeleton while the document is evaluating. */
    loading?: boolean;
  }>(),
  {
    dock: "left",
  }
);

const emit = defineEmits<{
  "update:modelValue": [value: string];
  "update:dock": [dock: SourceDock];
  /** Deepest tree path under the caret (null when outside known nodes). */
  cursorPath: [path: string | null];
  /** Apply a validateDocument repair op (one undo in EditView). */
  applyRepair: [repair: IssueRepair];
  hide: [];
}>();

const { t, locale } = useI18n();

/** Toolbar tooltip: “搜索 (Ctrl+F)” / “Search (⌘F)”. */
const searchSourceTitle = computed(
  () => `${t("app.searchSource")}\n${searchSourceShortcut}`
);

/** CodeMirror `EditorState.phrases` keys must match English source strings. */
function searchPhrases(): Record<string, string> {
  return {
    Find: t("app.cmSearch.find"),
    Replace: t("app.cmSearch.replace"),
    next: t("app.cmSearch.next"),
    previous: t("app.cmSearch.previous"),
    all: t("app.cmSearch.all"),
    "match case": t("app.cmSearch.matchCase"),
    regexp: t("app.cmSearch.regexp"),
    "by word": t("app.cmSearch.byWord"),
    replace: t("app.cmSearch.replaceOne"),
    "replace all": t("app.cmSearch.replaceAll"),
    close: t("app.cmSearch.close"),
    "Go to line": t("app.cmSearch.goToLine"),
    go: t("app.cmSearch.go"),
    "replaced match on line $": t("app.cmSearch.replacedMatchOnLine"),
    "replaced $ matches": t("app.cmSearch.replacedMatches"),
    "current match": t("app.cmSearch.currentMatch"),
    "on line": t("app.cmSearch.onLine"),
  };
}

const moreOptions = computed<DropdownOption[]>(() => [
  {
    content: t("app.dock"),
    value: "dock",
    prefixIcon: menuPrefixIcon(LayoutIcon),
    children: [
      {
        content: t("app.dockLeft"),
        value: "dock-left",
        active: props.dock === "left",
        prefixIcon: menuPrefixIcon(ArrowLeftIcon),
      },
      {
        content: t("app.dockRight"),
        value: "dock-right",
        active: props.dock === "right",
        prefixIcon: menuPrefixIcon(ArrowRightIcon),
      },
      {
        content: t("app.dockTop"),
        value: "dock-top",
        active: props.dock === "top",
        prefixIcon: menuPrefixIcon(ArrowUpIcon),
      },
      {
        content: t("app.dockBottom"),
        value: "dock-bottom",
        active: props.dock === "bottom",
        prefixIcon: menuPrefixIcon(ArrowDownIcon),
      },
    ],
    divider: true,
  },
  {
    content: t("app.hide"),
    value: "hide",
    prefixIcon: menuPrefixIcon(CloseIcon),
  },
]);

/** Nested「停靠」opens right unless the trigger is too close to the viewport edge. */
const moreMenuDirection = ref<DropdownSubmenuDirection>("right");
const moreTriggerBtn = ref<{ $el?: HTMLElement } | null>(null);

function updateMoreMenuDirection(): void {
  const el = moreTriggerBtn.value?.$el ?? null;
  moreMenuDirection.value = pickDropdownSubmenuDirection(el, 160);
}

const hostEl = ref<HTMLElement | null>(null);
const { colorScheme } = useTheme();

let view: EditorView | null = null;
let applyingExternal = false;
/** Skip caret→path while programmatically revealing from the tree. */
let suppressPathEmit = false;
let emitTimer: ReturnType<typeof setTimeout> | null = null;
let pathTimer: ReturnType<typeof setTimeout> | null = null;
let diagnoseTimer: ReturnType<typeof setTimeout> | null = null;
let lastEmittedPath: string | null | undefined = undefined;

type ErrorMenuState = {
  line: number;
  x: number;
  y: number;
  actions: SourceFixAction[];
  truncated: boolean;
};

const errorMenu = ref<ErrorMenuState | null>(null);

const setRevealEffect = StateEffect.define<TextRange[] | null>();

type RevealFieldValue = {
  ranges: TextRange[];
  deco: DecorationSet;
};

/**
 * CM draws `.cm-selectionBackground` under content; mark backgrounds sit on
 * top and (with the same brand tint) hide partial selections. Carve the
 * non-empty selection out of reveal marks so the selection layer shows.
 */
function subtractSelection(
  range: TextRange,
  selection: EditorSelection
): TextRange[] {
  let pieces: TextRange[] = [range];
  for (const sel of selection.ranges) {
    if (sel.empty) continue;
    const from = Math.min(sel.from, sel.to);
    const to = Math.max(sel.from, sel.to);
    const next: TextRange[] = [];
    for (const p of pieces) {
      if (to <= p.start || from >= p.end) {
        next.push(p);
        continue;
      }
      if (from > p.start) next.push({ start: p.start, end: from });
      if (to < p.end) next.push({ start: to, end: p.end });
    }
    pieces = next;
  }
  return pieces.filter((p) => p.end > p.start);
}

function buildRevealDecorations(
  docLen: number,
  ranges: TextRange[],
  selection: EditorSelection
): DecorationSet {
  const marks = [];
  for (const r of ranges) {
    const start = Math.max(0, Math.min(r.start, docLen));
    const end = Math.max(0, Math.min(r.end, docLen));
    if (end <= start) continue;
    for (const piece of subtractSelection({ start, end }, selection)) {
      marks.push(
        Decoration.mark({ class: "cm-svg3dx-reveal" }).range(
          piece.start,
          piece.end
        )
      );
    }
  }
  return marks.length ? Decoration.set(marks, true) : Decoration.none;
}

function mapRevealRanges(
  ranges: TextRange[],
  tr: Transaction
): TextRange[] {
  return ranges
    .map((r) => ({
      start: tr.changes.mapPos(r.start, 1),
      end: tr.changes.mapPos(r.end, -1),
    }))
    .filter((r) => r.end > r.start);
}

const revealField = StateField.define<RevealFieldValue>({
  create() {
    return { ranges: [], deco: Decoration.none };
  },
  update(value, tr) {
    let ranges = value.ranges;
    let rangesChanged = false;
    for (const e of tr.effects) {
      if (e.is(setRevealEffect)) {
        ranges = e.value ?? [];
        rangesChanged = true;
      }
    }
    if (!rangesChanged && tr.docChanged) {
      ranges = mapRevealRanges(ranges, tr);
      rangesChanged = true;
    }
    if (rangesChanged || tr.selection) {
      return {
        ranges,
        deco: buildRevealDecorations(
          tr.state.doc.length,
          ranges,
          tr.state.selection
        ),
      };
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

type DiagnosticsFieldValue = {
  lines: LineDiagnostics[];
  markers: RangeSet<GutterMarker>;
};

const emptyDiagnostics: DiagnosticsFieldValue = {
  lines: [],
  markers: RangeSet.empty,
};

const setDiagnosticsEffect = StateEffect.define<DiagnosticsFieldValue>();

class ErrorGutterMarker extends GutterMarker {
  constructor(
    readonly line: number,
    readonly count: number,
    readonly title: string
  ) {
    super();
  }

  eq(other: ErrorGutterMarker): boolean {
    return (
      this.line === other.line &&
      this.count === other.count &&
      this.title === other.title
    );
  }

  toDOM(): HTMLElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "cm-svg3dx-error-marker";
    el.title = this.title;
    el.setAttribute("aria-label", this.title);
    el.dataset.line = String(this.line);
    const host = document.createElement("span");
    host.className = "cm-svg3dx-error-marker__icon";
    el.appendChild(host);
    render(createVNode(CloseIcon, { size: "12px" }), host);
    return el;
  }

  destroy(dom: HTMLElement): void {
    const host = dom.querySelector(".cm-svg3dx-error-marker__icon");
    if (host) render(null, host);
  }
}

function markerTitleFor(ld: LineDiagnostics): string {
  const head = ld.issues.map((i) => formatSourceDiagMessage(i)).join("\n");
  return ld.truncated ? `${head}\n…` : head;
}

function buildDiagnosticsValue(
  lines: LineDiagnostics[],
  doc: Text
): DiagnosticsFieldValue {
  const builder = new RangeSetBuilder<GutterMarker>();
  for (const ld of lines) {
    if (ld.line < 1 || ld.line > doc.lines) continue;
    const line = doc.line(ld.line);
    builder.add(
      line.from,
      line.from,
      new ErrorGutterMarker(ld.line, ld.issues.length, markerTitleFor(ld))
    );
  }
  return { lines, markers: builder.finish() };
}

const diagnosticsField = StateField.define<DiagnosticsFieldValue>({
  create: () => emptyDiagnostics,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setDiagnosticsEffect)) return e.value;
    }
    if (tr.docChanged) {
      // Stale until the debounced recheck; drop markers so they do not drift.
      return emptyDiagnostics;
    }
    return value;
  },
});

function errorDiagnosticsGutter() {
  return [
    diagnosticsField,
    gutter({
      class: "cm-svg3dx-error-gutter",
      markers: (v) => v.state.field(diagnosticsField).markers,
      initialSpacer: () => new ErrorGutterMarker(0, 0, ""),
      domEventHandlers: {
        mousedown(view, line, event) {
          const mouse = event as MouseEvent;
          const target = mouse.target as HTMLElement | null;
          if (!target?.closest(".cm-svg3dx-error-marker")) return false;
          mouse.preventDefault();
          mouse.stopPropagation();
          const ld = view.state
            .field(diagnosticsField)
            .lines.find((d) => {
              if (d.line < 1 || d.line > view.state.doc.lines) return false;
              return view.state.doc.line(d.line).from === line.from;
            });
          if (!ld) return true;
          const { actions, truncated } = fixActionsForLine(
            ld.issues,
            view.state.doc.toString()
          );
          // No actionable fix → keep marker for hover only; do not open a menu.
          if (!actions.length) return true;
          errorMenu.value = {
            line: ld.line,
            x: mouse.clientX,
            y: mouse.clientY,
            actions,
            truncated: truncated || ld.truncated,
          };
          return true;
        },
      },
    }),
  ];
}

/** Chrome colors follow TDesign tokens so light/dark match the rest of Studio. */
function chromeTheme(dark: boolean) {
  return EditorView.theme(
    {
      "&": {
        height: "100%",
        fontSize: "13px",
        backgroundColor: "var(--td-bg-color-container)",
        color: "var(--td-text-color-primary)",
      },
      ".cm-scroller": {
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
        lineHeight: "1.45",
        backgroundColor: "var(--td-bg-color-container)",
      },
      ".cm-content": {
        padding: "8px 0",
        caretColor: "var(--td-text-color-primary)",
      },
      ".cm-gutters": {
        border: "none",
        backgroundColor: "var(--td-bg-color-secondarycontainer)",
        color: "var(--td-text-color-placeholder)",
      },
      /*
       * Line-height 1.45 puts glyph centers above the line-box mid. Keep
       * numbers + fold chevrons on that same optical midline (not box center).
       */
      ".cm-lineNumbers .cm-gutterElement, .cm-foldGutter .cm-gutterElement": {
        display: "flex",
        alignItems: "center",
        boxSizing: "border-box",
        paddingBottom: "0.22em",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        justifyContent: "flex-end",
      },
      ".cm-foldGutter .cm-gutterElement": {
        justifyContent: "center",
        paddingLeft: "0",
        paddingRight: "1px",
      },
      ".cm-fold-marker": {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "12px",
        height: "12px",
        lineHeight: 0,
        cursor: "pointer",
        color: "var(--td-text-color-placeholder)",
      },
      ".cm-fold-marker .t-icon": {
        display: "block",
      },
      ".cm-svg3dx-error-gutter": {
        width: "1.1em",
        minWidth: "1.1em",
      },
      ".cm-svg3dx-error-gutter .cm-gutterElement": {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0",
      },
      ".cm-svg3dx-error-marker": {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "14px",
        height: "14px",
        margin: 0,
        padding: 0,
        border: "none",
        borderRadius: "2px",
        background: "var(--td-error-color)",
        color: "var(--td-text-color-anti)",
        lineHeight: 0,
        cursor: "pointer",
      },
      ".cm-svg3dx-error-marker__icon": {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        lineHeight: 0,
      },
      ".cm-svg3dx-error-marker__icon .t-icon": {
        display: "block",
      },
      ".cm-svg3dx-error-marker:hover": {
        filter: "brightness(1.08)",
      },
      // Active line / gutter only while focused — otherwise they linger on the
      // old caret line after tree selection and look like a second tag mark.
      "&.cm-focused .cm-activeLineGutter": {
        backgroundColor: "var(--td-bg-color-container-hover)",
      },
      "&.cm-focused .cm-activeLine": {
        backgroundColor: "var(--td-bg-color-container-hover)",
      },
      "&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter":
        {
          backgroundColor: "transparent",
        },
      "&.cm-focused .cm-selectionBackground, &.cm-focused ::selection": {
        backgroundColor: dark
          ? "color-mix(in srgb, var(--td-brand-color) 38%, transparent)"
          : "var(--td-brand-color-light)",
      },
      "&:not(.cm-focused) .cm-selectionBackground": {
        backgroundColor: "transparent",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: "var(--td-text-color-primary)",
      },
      "&.cm-focused .cm-matchingBracket": {
        backgroundColor:
          "color-mix(in srgb, var(--td-brand-color) 22%, transparent)",
        outline: "1px solid var(--td-brand-color)",
      },
      "&:not(.cm-focused) .cm-matchingBracket": {
        backgroundColor: "transparent",
        outline: "none",
      },
      ".cm-svg3dx-reveal": {
        backgroundColor:
          "color-mix(in srgb, var(--td-brand-color) 28%, transparent)",
        outline: "1px solid var(--td-brand-color)",
        borderRadius: "2px",
      },
      ".cm-panels": {
        backgroundColor: "var(--td-bg-color-secondarycontainer)",
        color: "var(--td-text-color-primary)",
        borderTop: "1px solid var(--td-component-border)",
        borderBottom: "1px solid var(--td-component-border)",
        fontSize: "12px",
        fontFamily: "inherit",
      },
      ".cm-panels .cm-button": {
        backgroundImage: "none",
        backgroundColor: "var(--td-bg-color-component)",
        color: "var(--td-text-color-primary)",
        border: "1px solid var(--td-component-border)",
        borderRadius: "var(--td-radius-default, 3px)",
        height: "24px",
        padding: "0 8px",
        margin: "0 6px 0 0",
        fontSize: "12px",
        lineHeight: "22px",
        verticalAlign: "middle",
        cursor: "pointer",
      },
      ".cm-panels .cm-button:hover": {
        backgroundColor: "var(--td-bg-color-component-hover)",
        borderColor: "var(--td-component-border)",
      },
      ".cm-panels .cm-textfield": {
        backgroundColor: "var(--td-bg-color-container)",
        color: "var(--td-text-color-primary)",
        border: "1px solid var(--td-component-border)",
        borderRadius: "var(--td-radius-default, 3px)",
        height: "24px",
        padding: "0 8px",
        margin: "0 6px 0 0",
        fontSize: "12px",
        lineHeight: "22px",
        minWidth: "148px",
        verticalAlign: "middle",
        outline: "none",
        boxSizing: "border-box",
      },
      ".cm-panels .cm-textfield:focus": {
        borderColor: "var(--td-brand-color)",
        boxShadow: "0 0 0 1px var(--td-brand-color)",
      },
      ".cm-panel.cm-search.cm-search--vscode": {
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        padding: "8px 10px",
        fontSize: "12px",
        lineHeight: "1.4",
      },
      ".cm-panel.cm-search .cm-search-row": {
        display: "flex",
        flexWrap: "nowrap",
        alignItems: "center",
        gap: "4px",
        minWidth: 0,
      },
      ".cm-panel.cm-search .cm-search-row--find": {
        width: "100%",
      },
      ".cm-panel.cm-search .cm-search-nav": {
        display: "flex",
        flexShrink: 0,
        alignItems: "center",
        gap: "2px",
      },
      ".cm-panel.cm-search .cm-search-input-wrap": {
        position: "relative",
        display: "flex",
        alignItems: "center",
        flex: "1 1 auto",
        minWidth: 0,
        height: "28px",
        border: "1px solid var(--td-component-border)",
        borderRadius: "var(--td-radius-default, 3px)",
        background: "var(--td-bg-color-container)",
        boxSizing: "border-box",
      },
      ".cm-panel.cm-search .cm-search-input-wrap:focus-within": {
        borderColor: "var(--td-brand-color)",
        boxShadow: "0 0 0 1px var(--td-brand-color)",
      },
      ".cm-panel.cm-search .cm-search-input-wrap .cm-textfield": {
        flex: "1 1 auto",
        minWidth: 0,
        height: "100%",
        margin: 0,
        padding: "0 8px",
        border: "none",
        borderRadius: 0,
        background: "transparent",
        boxShadow: "none",
        outline: "none",
        fontSize: "12px",
        fontFamily: "inherit",
        color: "var(--td-text-color-primary)",
        boxSizing: "border-box",
      },
      ".cm-panel.cm-search .cm-search-input-wrap .cm-textfield:focus": {
        border: "none",
        boxShadow: "none",
      },
      ".cm-panel.cm-search .cm-search-toggles": {
        display: "flex",
        flexShrink: 0,
        alignItems: "center",
        gap: "1px",
        paddingRight: "4px",
      },
      ".cm-panel.cm-search .cm-search-toggle": {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "22px",
        height: "22px",
        margin: 0,
        padding: 0,
        border: "none",
        borderRadius: "3px",
        background: "transparent",
        color: "var(--td-text-color-secondary)",
        fontSize: "11px",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        lineHeight: 1,
        cursor: "pointer",
      },
      ".cm-panel.cm-search .cm-search-toggle--word": {
        textDecoration: "underline",
        textUnderlineOffset: "2px",
      },
      ".cm-panel.cm-search .cm-search-toggle:hover": {
        background: "var(--td-bg-color-container-hover)",
        color: "var(--td-text-color-primary)",
      },
      ".cm-panel.cm-search .cm-search-toggle.is-active": {
        background: "var(--td-brand-color-light)",
        color: "var(--td-brand-color)",
      },
      ".cm-panel.cm-search .cm-search-icon-btn": {
        display: "inline-flex",
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        width: "24px",
        height: "24px",
        margin: 0,
        padding: 0,
        border: "none",
        borderRadius: "3px",
        background: "transparent",
        color: "var(--td-text-color-secondary)",
        fontSize: "13px",
        lineHeight: 1,
        cursor: "pointer",
      },
      /* Override CM baseTheme absolute close — keep it in the ↑↓× nav row. */
      ".cm-panel.cm-search.cm-search--vscode [name=close]": {
        position: "static",
        top: "auto",
        right: "auto",
        width: "24px",
        height: "24px",
        fontSize: "16px",
        lineHeight: 1,
      },
      ".cm-panel.cm-search .cm-search-icon-btn:hover": {
        background: "var(--td-bg-color-container-hover)",
        color: "var(--td-text-color-primary)",
      },
      ".cm-panel.cm-search .cm-search-icon-btn svg": {
        display: "block",
        flexShrink: 0,
      },
      ".cm-searchMatch": {
        backgroundColor:
          "color-mix(in srgb, var(--td-warning-color) 35%, transparent)",
      },
      ".cm-searchMatch.cm-searchMatch-selected": {
        backgroundColor:
          "color-mix(in srgb, var(--td-warning-color) 55%, transparent)",
      },
      ".cm-foldPlaceholder": {
        backgroundColor: "var(--td-bg-color-component)",
        border: "none",
        color: "var(--td-text-color-placeholder)",
      },
    },
    { dark }
  );
}

function clearEmitTimer(): void {
  if (emitTimer != null) {
    clearTimeout(emitTimer);
    emitTimer = null;
  }
}

function clearPathTimer(): void {
  if (pathTimer != null) {
    clearTimeout(pathTimer);
    pathTimer = null;
  }
}

function clearDiagnoseTimer(): void {
  if (diagnoseTimer != null) {
    clearTimeout(diagnoseTimer);
    diagnoseTimer = null;
  }
}

function closeErrorMenu(): void {
  errorMenu.value = null;
}

function applyDiagnostics(docText: string): void {
  if (!view) return;
  const lines = collectLineDiagnostics(docText);
  view.dispatch({
    effects: setDiagnosticsEffect.of(
      buildDiagnosticsValue(lines, view.state.doc)
    ),
  });
}

function scheduleDiagnose(docText?: string): void {
  clearDiagnoseTimer();
  diagnoseTimer = setTimeout(() => {
    diagnoseTimer = null;
    if (!view) return;
    const text = docText ?? view.state.doc.toString();
    applyDiagnostics(text);
  }, 400);
}

function onErrorMenuAction(action: SourceFixAction): void {
  closeErrorMenu();
  if (action.kind === "repair") {
    emit("applyRepair", action.repair);
    return;
  }
  if (!view) return;
  const len = view.state.doc.length;
  const from = Math.max(0, Math.min(action.patch.from, len));
  const to = Math.max(from, Math.min(action.patch.to, len));
  if (to < from) {
    MessagePlugin.error(t("app.sourceErrorFixFailed"));
    return;
  }
  view.dispatch({
    changes: { from, to, insert: action.patch.insert },
    selection: {
      anchor: from + action.patch.insert.length,
      head: from + action.patch.insert.length,
    },
    effects: EditorView.scrollIntoView(from, { y: "nearest" }),
  });
  view.focus();
  MessagePlugin.success(t("app.sourceErrorFixed"));
}

function onWindowPointerDownCloseErrorMenu(e: PointerEvent): void {
  if (!errorMenu.value) return;
  const t = e.target as Element | null;
  if (!t) return;
  if (t.closest(".source-error-menu")) return;
  if (t.closest(".cm-svg3dx-error-marker")) return;
  closeErrorMenu();
}

function onWindowKeydownCloseErrorMenu(e: KeyboardEvent): void {
  if (e.key === "Escape") closeErrorMenu();
}

function scheduleEmit(doc: string): void {
  clearEmitTimer();
  emitTimer = setTimeout(() => {
    emitTimer = null;
    emit("update:modelValue", doc);
  }, 300);
}

/** Push any debounced source edit into the document before undo/redo. */
function flushPending(): void {
  if (!view || emitTimer == null) return;
  clearEmitTimer();
  emit("update:modelValue", view.state.doc.toString());
}

/**
 * Caret → tree only. Reveal marks are owned exclusively by `revealPath`
 * (driven from EditView `selected`), so caret and tree never paint two marks.
 */
function schedulePathEmit(doc: string, offset: number): void {
  clearPathTimer();
  if (suppressPathEmit) return;
  pathTimer = setTimeout(() => {
    pathTimer = null;
    if (suppressPathEmit) return;
    const path = findTreePathAtOffset(doc, offset);
    if (path === lastEmittedPath) return;
    lastEmittedPath = path;
    emit("cursorPath", path);
  }, 80);
}

/** Run `cmd` only when the find/replace panel is visible; otherwise consume the key. */
function whenSearchPanelOpen(cmd: Command): Command {
  return (view) => {
    if (!searchPanelOpen(view.state)) return true;
    return cmd(view);
  };
}

function searchPanelOnlyKeymap(): KeyBinding[] {
  return [
    {
      key: "Mod-f",
      run: openSearchPanel,
      scope: "editor search-panel",
      preventDefault: true,
      stopPropagation: true,
    },
    {
      key: "F3",
      run: whenSearchPanelOpen(findNext),
      shift: whenSearchPanelOpen(findPrevious),
      scope: "editor search-panel",
      preventDefault: true,
    },
    // Reserve Mod-g for Studio jump-to-href; only find-next when panel already open.
    {
      key: "Mod-g",
      run: whenSearchPanelOpen(findNext),
      shift: whenSearchPanelOpen(findPrevious),
      scope: "editor search-panel",
      preventDefault: true,
    },
    {
      key: "Alt-r",
      run: whenSearchPanelOpen(replaceNext),
      scope: "editor search-panel",
      preventDefault: true,
    },
    {
      key: "Alt-a",
      run: whenSearchPanelOpen(replaceAll),
      scope: "editor search-panel",
      preventDefault: true,
    },
  ];
}

/** Fold chevrons from TDesign icons (same render path as error gutter). */
function foldMarkerDOM(open: boolean): HTMLElement {
  const span = document.createElement("span");
  span.className = open
    ? "cm-fold-marker cm-fold-marker--open"
    : "cm-fold-marker cm-fold-marker--closed";
  span.setAttribute("aria-hidden", "true");
  render(
    createVNode(open ? ChevronDownIcon : ChevronRightIcon, { size: "12px" }),
    span
  );
  return span;
}

/**
 * Like CodeMirror `basicSetup`, but without `history` / `historyKeymap`.
 * Document undo lives in EditView — a private CM stack caused split-brain
 * (menu Ctrl+Z vs source Ctrl+Z) and polluted the document redo stack.
 */
function editorSetupWithoutHistory() {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    foldGutter({ markerDOM: foldMarkerDOM }),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
    ]),
  ];
}

/** True when keyboard focus is inside the CodeMirror editor (content or search panel). */
function isSourceEditorFocused(): boolean {
  if (!view) return false;
  if (view.hasFocus) return true;
  const ae = document.activeElement;
  return !!ae && view.dom.contains(ae);
}

/**
 * Window capture: steal Ctrl/Cmd+F from the browser, but only while the
 * source editor itself has focus (tree / inspector / etc. keep browser find).
 */
function onWindowFindKeydown(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  if (e.key.toLowerCase() !== "f") return;
  if (!view || !isSourceEditorFocused()) return;
  e.preventDefault();
  e.stopPropagation();
  openSearchPanel(view);
}

/**
 * CodeMirror's contenteditable keeps focus when clicking non-focusable UI
 * (canvas, empty panels). Blur it so the caret does not stick.
 *
 * Do NOT blur during topbar / TDesign popup interaction: blurring in the
 * pointerdown capture phase closes Edge popup menus before the pointer can
 * reach the teleported items (Cursor's embedded browser is less sensitive).
 */
function onWindowPointerDownBlurSource(e: PointerEvent): void {
  if (!view || !isSourceEditorFocused()) return;
  const t = e.target as Node | null;
  if (!t || !(t instanceof Element)) return;
  // Clicks inside the source panel (editor + toolbar) keep focus.
  const panel = hostEl.value?.closest(".source-editor-panel");
  if (panel?.contains(t)) return;
  if (view.dom.contains(t)) return;
  if (
    t.closest(
      ".topbar, .app-menus, .t-head-menu, .t-popup, .t-dialog, .t-drawer, .t-message, .t-notification"
    )
  ) {
    return;
  }
  view.contentDOM.blur();
}

function buildExtensions(scheme: "light" | "dark") {
  return [
    // No CM history — EditView owns undo/redo for the whole document.
    ...editorSetupWithoutHistory(),
    ...errorDiagnosticsGutter(),
    search({ top: true, createPanel: createVsCodeSearchPanel }),
    EditorState.phrases.of(searchPhrases()),
    // Find/replace: Mod-f opens; F3 / Mod-g / Alt+R / Alt+A only while panel is open
    // (Mod-g is reserved for Studio jump-to-href when the panel is closed).
    Prec.highest(keymap.of(searchPanelOnlyKeymap())),
    // Tab indent is opt-in (basicSetup intentionally omits it).
    keymap.of([indentWithTab]),
    indentUnit.of("  "),
    xml(),
    revealField,
    chromeTheme(scheme === "dark"),
    // Keep One Dark token colors for syntax only — chrome uses TDesign tokens.
    ...(scheme === "dark"
      ? [syntaxHighlighting(oneDarkHighlightStyle)]
      : []),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        closeErrorMenu();
        scheduleDiagnose(update.state.doc.toString());
        if (!applyingExternal) {
          scheduleEmit(update.state.doc.toString());
        }
      }
      if (
        !suppressPathEmit &&
        (update.selectionSet || (update.docChanged && !applyingExternal))
      ) {
        const head = update.state.selection.main.head;
        schedulePathEmit(update.state.doc.toString(), head);
      }
    }),
    EditorView.editable.of(true),
  ];
}

function createEditor(): void {
  const parent = hostEl.value;
  if (!parent) return;
  const reopenSearch = view != null && searchPanelOpen(view.state);
  view?.destroy();
  lastEmittedPath = undefined;
  view = new EditorView({
    parent,
    state: EditorState.create({
      doc: normalizeXmlNewlines(props.modelValue),
      extensions: buildExtensions(colorScheme.value),
    }),
  });
  if (reopenSearch) openSearchPanel(view);
  scheduleDiagnose();
}

function setDoc(text: string): void {
  if (!view) return;
  const normalized = normalizeXmlNewlines(text);
  const cur = view.state.doc.toString();
  const change = minimalStringChange(cur, normalized);
  if (!change) return;
  // Document-level history owns undo; never feed CodeMirror's private stack.
  applyingExternal = true;
  suppressPathEmit = true;
  const insertLen = change.insert.length;
  const head = change.from + insertLen;
  // Local replace (shared prefix/suffix). Park the caret on the changed span
  // so undo/redo does not leave a mapped ghost position.
  view.dispatch({
    changes: change,
    selection: { anchor: change.from, head: Math.max(change.from, head) },
    annotations: Transaction.addToHistory.of(false),
    effects: EditorView.scrollIntoView(change.from, { y: "nearest" }),
  });
  applyingExternal = false;
  suppressPathEmit = false;
}

function focusEditor(): void {
  view?.focus();
}

/** Approx. printable columns from the live editor width (pretty format). */
function measureEditorPrintWidth(): number {
  if (!view) return 100;
  const charW = view.defaultCharacterWidth || 8;
  const gutter = view.dom.querySelector(".cm-gutters") as HTMLElement | null;
  const gutterW = gutter?.getBoundingClientRect().width ?? 0;
  const contentW = Math.max(0, view.scrollDOM.clientWidth - gutterW - 16);
  return Math.max(40, Math.floor(contentW / charW));
}

/** Format on demand only — never auto-run on edits. */
async function applyFormat(
  text: string,
  mode: FormatXmlMode = "pretty"
): Promise<string> {
  const result = await formatXml(text, {
    mode,
    printWidth: mode === "pretty" ? measureEditorPrintWidth() : undefined,
  });
  return result.ok ? result.content : text;
}

async function onFormatClick(mode: FormatXmlMode): Promise<void> {
  if (!view) return;
  const current = view.state.doc.toString();
  const next = await applyFormat(current, mode);
  if (next === current) return;
  clearEmitTimer();
  setDoc(next);
  lastEmittedPath = undefined;
  emit("update:modelValue", next);
}

function onToggleSearch(): void {
  if (!view) return;
  if (searchPanelOpen(view.state)) {
    closeSearchPanel(view);
    view.focus();
    return;
  }
  openSearchPanel(view);
}

function onMoreClick(item: DropdownOption): void {
  if (item.value === "dock-left") emit("update:dock", "left");
  else if (item.value === "dock-right") emit("update:dock", "right");
  else if (item.value === "dock-top") emit("update:dock", "top");
  else if (item.value === "dock-bottom") emit("update:dock", "bottom");
  else if (item.value === "hide") emit("hide");
}

function applyRevealRanges(
  ranges: TextRange[],
  options: { scroll?: boolean } = {}
): void {
  if (!view) return;
  const { scroll = true } = options;
  clearPathTimer();
  suppressPathEmit = true;
  if (!ranges.length) {
    view.dispatch({ effects: setRevealEffect.of(null) });
    requestAnimationFrame(() => {
      suppressPathEmit = false;
    });
    return;
  }
  const len = view.state.doc.length;
  const clamped = ranges
    .map((r) => ({
      start: Math.max(0, Math.min(r.start, len)),
      end: Math.max(0, Math.min(r.end, len)),
    }))
    .filter((r) => r.end > r.start);
  if (!clamped.length) {
    view.dispatch({ effects: setRevealEffect.of(null) });
    requestAnimationFrame(() => {
      suppressPathEmit = false;
    });
    return;
  }
  const first = clamped[0]!;
  view.dispatch({
    effects: [
      setRevealEffect.of(clamped),
      ...(scroll
        ? [EditorView.scrollIntoView(first.start, { y: "center" })]
        : []),
    ],
  });
  requestAnimationFrame(() => {
    suppressPathEmit = false;
  });
}

/**
 * Sole owner of `.cm-svg3dx-reveal` marks — call from EditView whenever
 * `selected` changes (tree, viewport, or caret→path).
 */
function revealPath(
  path: string | null | undefined,
  options: { scroll?: boolean } = {}
): void {
  if (!view) return;
  clearPathTimer();
  const scroll = options.scroll !== false;
  if (!path) {
    applyRevealRanges([], { scroll: false });
    lastEmittedPath = null;
    return;
  }
  const doc = view.state.doc.toString();
  const block = findRangeForTreePath(doc, path);
  applyRevealRanges(block ? [block] : [], { scroll });
  lastEmittedPath = path;
}

watch(
  () => props.modelValue,
  (next) => {
    if (!view) return;
    if (view.state.doc.toString() === normalizeXmlNewlines(next)) return;
    clearEmitTimer();
    setDoc(next);
  }
);

watch(colorScheme, () => {
  createEditor();
});

watch(locale, () => {
  createEditor();
});

onMounted(() => {
  createEditor();
  window.addEventListener("keydown", onWindowFindKeydown, true);
  window.addEventListener("keydown", onWindowKeydownCloseErrorMenu, true);
  window.addEventListener("pointerdown", onWindowPointerDownBlurSource, true);
  window.addEventListener("pointerdown", onWindowPointerDownCloseErrorMenu, true);
});

onBeforeUnmount(() => {
  clearEmitTimer();
  clearPathTimer();
  clearDiagnoseTimer();
  closeErrorMenu();
  window.removeEventListener("keydown", onWindowFindKeydown, true);
  window.removeEventListener("keydown", onWindowKeydownCloseErrorMenu, true);
  window.removeEventListener("pointerdown", onWindowPointerDownBlurSource, true);
  window.removeEventListener(
    "pointerdown",
    onWindowPointerDownCloseErrorMenu,
    true
  );
  view?.destroy();
  view = null;
});

defineExpose({
  revealPath,
  applyFormat,
  measureEditorPrintWidth,
  flushPending,
  focus: focusEditor,
});
</script>

<template>
  <aside
    class="source-editor-panel"
    :class="`source-editor-panel--${dock}`"
  >
    <div class="panel-head">
      <span class="panel-head-title">{{ heading || t("app.sourceCode") }}</span>
      <div class="panel-head-actions">
        <TipIconButton
          class="panel-tool"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="t('app.formatCodePretty')"
          @click="onFormatClick('pretty')"
        >
            <template #icon><TextformatWrapIcon /></template>
          </TipIconButton>
        <TipIconButton
          class="panel-tool"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="t('app.formatCodeCompact')"
          @click="onFormatClick('compact')"
        >
            <template #icon><ViewListIcon /></template>
          </TipIconButton>
        <TipIconButton
          class="panel-tool"
          theme="default"
          shape="square"
          variant="text"
          size="small"
          :tip="searchSourceTitle"
          @click="onToggleSearch"
        >
            <template #icon><SearchIcon /></template>
          </TipIconButton>
        <t-dropdown
          :options="moreOptions"
          :max-column-width="200"
          :min-column-width="160"
          trigger="click"
          placement="bottom-right"
          :direction="moreMenuDirection"
          @click="onMoreClick"
        >
          <TipIconButton
            ref="moreTriggerBtn"
            class="panel-tool"
            theme="default"
            shape="square"
            variant="text"
            size="small"
            :tip="t('app.moreActions')"
            @mousedown="updateMoreMenuDirection"
          >
            <template #icon><MoreIcon /></template>
          </TipIconButton>
        </t-dropdown>
      </div>
    </div>
    <div class="editor-body">
      <SourceSkeleton v-if="loading" />
      <div ref="hostEl" class="editor-host" />
      <div
        v-if="errorMenu"
        class="source-error-menu"
        role="menu"
        :style="{ left: `${errorMenu.x}px`, top: `${errorMenu.y}px` }"
      >
        <button
          v-for="action in errorMenu.actions"
          :key="action.id"
          type="button"
          class="source-error-menu__item"
          role="menuitem"
          @click="onErrorMenuAction(action)"
        >
          <span class="source-error-menu__msg">{{
            formatSourceFixLabel(action)
          }}</span>
        </button>
        <div
          v-if="errorMenu.truncated"
          class="source-error-menu__more"
          aria-hidden="true"
        >
          {{ t("app.sourceErrorMore") }}
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.source-editor-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--td-bg-color-container);
  border-right: 1px solid var(--td-component-border);
}

.source-editor-panel--right {
  border-right: none;
  border-left: 1px solid var(--td-component-border);
}

.source-editor-panel--top {
  border-right: none;
  border-bottom: 1px solid var(--td-component-border);
}

.source-editor-panel--bottom {
  border-right: none;
  border-top: 1px solid var(--td-component-border);
}

.editor-body {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.panel-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--td-component-border);
}

.panel-head-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--td-text-color-secondary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.panel-head-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
}

.panel-tool {
  flex-shrink: 0;
  color: var(--td-text-color-secondary);
}

.editor-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.editor-host :deep(.cm-editor) {
  height: 100%;
  overflow: hidden;
}

.editor-host :deep(.cm-scroller) {
  overflow: auto;
}

.editor-host :deep(.cm-editor.cm-focused) {
  outline: none;
}

.source-error-menu {
  position: fixed;
  z-index: 60;
  min-width: 220px;
  max-width: min(420px, calc(100vw - 24px));
  max-height: min(320px, calc(100vh - 24px));
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--td-component-border);
  border-radius: var(--td-radius-default);
  background: var(--td-bg-color-container);
  box-shadow: var(--td-shadow-2);
}

.source-error-menu__item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 6px 8px;
  border: none;
  border-radius: var(--td-radius-small);
  background: transparent;
  color: var(--td-text-color-primary);
  text-align: left;
  cursor: pointer;
}

.source-error-menu__item:hover {
  background: var(--td-bg-color-container-hover);
}

.source-error-menu__msg {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  line-height: 1.4;
  white-space: normal;
  word-break: break-word;
}

.source-error-menu__fix {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--td-error-color);
}

.source-error-menu__more {
  padding: 4px 8px 6px;
  font-size: 12px;
  color: var(--td-text-color-placeholder);
}
</style>
