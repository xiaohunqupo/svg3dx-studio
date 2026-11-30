/**
 * VS Code–style CodeMirror search panel:
 * match-case / whole-word / regexp toggles sit inside the find input.
 */

import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  setSearchQuery,
} from "@codemirror/search";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import { runScopeHandlers } from "@codemirror/view";

function phrase(view: EditorView, key: string): string {
  return view.state.phrase(key);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | ((e: Event) => void) | undefined> = {},
  children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (typeof v === "function") continue;
    if (v === true) {
      node.setAttribute(k, "");
    } else if (k === "class") {
      node.className = v;
    } else if (k === "value" && "value" in node) {
      (node as HTMLInputElement).value = v;
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    node.appendChild(
      typeof child === "string" ? document.createTextNode(child) : child
    );
  }
  return node;
}

function iconBtn(
  opts: {
    name: string;
    title: string;
    label: string | Node;
    pressed?: boolean;
    className?: string;
    onClick: () => void;
  }
): HTMLButtonElement {
  const btn = el(
    "button",
    {
      type: "button",
      name: opts.name,
      class: opts.className ?? "cm-search-icon-btn",
      title: opts.title,
      "aria-label": opts.title,
      "aria-pressed": opts.pressed ? "true" : "false",
    },
    [opts.label]
  ) as HTMLButtonElement;
  btn.addEventListener("mousedown", (e) => e.preventDefault());
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    opts.onClick();
  });
  if (opts.pressed) btn.classList.add("is-active");
  return btn;
}

function strokeIcon(innerHtml: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = innerHtml;
  return svg;
}

/** Lucide `replace` — find arrow + replace box. */
function replaceIcon(): SVGSVGElement {
  return strokeIcon(
    '<path d="M14 4a1 1 0 0 1 1-1"/><path d="M15 10a1 1 0 0 1-1-1"/><path d="M21 4a1 1 0 0 0-1-1"/><path d="M21 9a1 1 0 0 1-1 1"/><path d="m3 7 3 3 3-3"/><path d="M6 10V5a2 2 0 0 1 2-2h2"/><rect x="3" y="14" width="7" height="7" rx="1"/>'
  );
}

/** Lucide `replace-all` — find arrow + two replace boxes. */
function replaceAllIcon(): SVGSVGElement {
  return strokeIcon(
    '<path d="M14 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1"/><path d="M14 4a1 1 0 0 1 1-1"/><path d="M15 10a1 1 0 0 1-1-1"/><path d="M19 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1"/><path d="M21 4a1 1 0 0 0-1-1"/><path d="M21 9a1 1 0 0 1-1 1"/><path d="m3 7 3 3 3-3"/><path d="M6 10V5a2 2 0 0 1 2-2h2"/><rect x="3" y="14" width="7" height="7" rx="1"/>'
  );
}

class VsCodeSearchPanel implements Panel {
  dom: HTMLElement;
  readonly view: EditorView;
  private query: SearchQuery;
  private searchField: HTMLInputElement;
  private replaceField: HTMLInputElement;
  private caseBtn: HTMLButtonElement;
  private wordBtn: HTMLButtonElement;
  private reBtn: HTMLButtonElement;
  private caseOn: boolean;
  private wordOn: boolean;
  private reOn: boolean;

  constructor(view: EditorView) {
    this.view = view;
    this.query = getSearchQuery(view.state);
    this.caseOn = this.query.caseSensitive;
    this.wordOn = this.query.wholeWord;
    this.reOn = this.query.regexp;

    this.searchField = el("input", {
      value: this.query.search,
      placeholder: phrase(view, "Find"),
      "aria-label": phrase(view, "Find"),
      class: "cm-textfield",
      name: "search",
      form: "",
      "main-field": "true",
      autocomplete: "off",
      spellcheck: "false",
    }) as HTMLInputElement;
    this.searchField.addEventListener("input", () => this.commit());
    this.searchField.addEventListener("change", () => this.commit());

    this.replaceField = el("input", {
      value: this.query.replace,
      placeholder: phrase(view, "Replace"),
      "aria-label": phrase(view, "Replace"),
      class: "cm-textfield",
      name: "replace",
      form: "",
      autocomplete: "off",
      spellcheck: "false",
    }) as HTMLInputElement;
    this.replaceField.addEventListener("input", () => this.commit());
    this.replaceField.addEventListener("change", () => this.commit());

    this.caseBtn = iconBtn({
      name: "case",
      title: phrase(view, "match case"),
      label: "Aa",
      className: "cm-search-toggle",
      pressed: this.caseOn,
      onClick: () => {
        this.caseOn = !this.caseOn;
        this.syncToggle(this.caseBtn, this.caseOn);
        this.commit();
      },
    });
    this.wordBtn = iconBtn({
      name: "word",
      title: phrase(view, "by word"),
      label: "ab",
      className: "cm-search-toggle cm-search-toggle--word",
      pressed: this.wordOn,
      onClick: () => {
        this.wordOn = !this.wordOn;
        this.syncToggle(this.wordBtn, this.wordOn);
        this.commit();
      },
    });
    this.reBtn = iconBtn({
      name: "re",
      title: phrase(view, "regexp"),
      label: ".*",
      className: "cm-search-toggle",
      pressed: this.reOn,
      onClick: () => {
        this.reOn = !this.reOn;
        this.syncToggle(this.reBtn, this.reOn);
        this.commit();
      },
    });

    const findWrap = el("div", { class: "cm-search-input-wrap" }, [
      this.searchField,
      el("div", { class: "cm-search-toggles" }, [
        this.caseBtn,
        this.wordBtn,
        this.reBtn,
      ]),
    ]);

    const nav = el("div", { class: "cm-search-nav" }, [
      iconBtn({
        name: "prev",
        title: `${phrase(view, "previous")} (Shift+F3)`,
        label: "↑",
        onClick: () => findPrevious(view),
      }),
      iconBtn({
        name: "next",
        title: `${phrase(view, "next")} (F3)`,
        label: "↓",
        onClick: () => findNext(view),
      }),
      iconBtn({
        name: "close",
        title: phrase(view, "close"),
        label: "×",
        className: "cm-search-icon-btn cm-search-close",
        onClick: () => closeSearchPanel(view),
      }),
    ]);

    const findRow = el("div", { class: "cm-search-row cm-search-row--find" }, [
      findWrap,
      nav,
    ]);

    const children: Node[] = [findRow];
    if (!view.state.readOnly) {
      const replaceWrap = el("div", { class: "cm-search-input-wrap" }, [
        this.replaceField,
      ]);
      children.push(
        el("div", { class: "cm-search-row cm-search-row--replace" }, [
          replaceWrap,
          el("div", { class: "cm-search-nav" }, [
            iconBtn({
              name: "replace",
              title: `${phrase(view, "replace")} (Alt+R)`,
              label: replaceIcon(),
              onClick: () => replaceNext(view),
            }),
            iconBtn({
              name: "replaceAll",
              title: `${phrase(view, "replace all")} (Alt+A)`,
              label: replaceAllIcon(),
              onClick: () => replaceAll(view),
            }),
          ]),
        ])
      );
    }

    this.dom = el(
      "div",
      { class: "cm-search cm-search--vscode" },
      children
    );
    this.dom.addEventListener("keydown", (e) => this.keydown(e as KeyboardEvent));
  }

  private syncToggle(btn: HTMLButtonElement, on: boolean): void {
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.classList.toggle("is-active", on);
  }

  private commit(): void {
    const query = new SearchQuery({
      search: this.searchField.value,
      replace: this.replaceField.value,
      caseSensitive: this.caseOn,
      wholeWord: this.wordOn,
      regexp: this.reOn,
    });
    if (!query.eq(this.query)) {
      this.query = query;
      this.view.dispatch({ effects: setSearchQuery.of(query) });
    }
  }

  private keydown(e: KeyboardEvent): void {
    if (runScopeHandlers(this.view, e, "search-panel")) {
      e.preventDefault();
      return;
    }
    // Option toggles (Alt+R / Alt+A are reserved for replace / replace-all).
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === "c") {
        e.preventDefault();
        this.caseBtn.click();
        return;
      }
      if (k === "w") {
        e.preventDefault();
        this.wordBtn.click();
        return;
      }
    }
    if (e.key === "Enter" && e.target === this.searchField) {
      e.preventDefault();
      (e.shiftKey ? findPrevious : findNext)(this.view);
    } else if (e.key === "Enter" && e.target === this.replaceField) {
      e.preventDefault();
      replaceNext(this.view);
    }
  }

  update(update: ViewUpdate): void {
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          this.setQuery(effect.value);
        }
      }
    }
  }

  setQuery(query: SearchQuery): void {
    this.query = query;
    this.searchField.value = query.search;
    this.replaceField.value = query.replace;
    this.caseOn = query.caseSensitive;
    this.wordOn = query.wholeWord;
    this.reOn = query.regexp;
    this.syncToggle(this.caseBtn, this.caseOn);
    this.syncToggle(this.wordBtn, this.wordOn);
    this.syncToggle(this.reBtn, this.reOn);
  }

  mount(): void {
    this.searchField.select();
  }

  get top(): boolean {
    return true;
  }
}

/** Factory for `search({ createPanel })`. */
export function createVsCodeSearchPanel(view: EditorView): Panel {
  return new VsCodeSearchPanel(view);
}
