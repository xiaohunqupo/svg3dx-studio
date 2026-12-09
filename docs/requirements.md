# svg3dx Studio Requirements

[中文](requirements.zh-CN.md) | English

This document captures **product and embedding requirements from currently shipped behavior**, for vendor hosts and ongoing Studio work. Implementation details live in source and [README.md](../README.md); format semantics follow [svg3dx](https://github.com/xiaohunqupo/svg3dx) draft 0.2.

Version line: `0.2.x` (aligned with svg3dx draft 0.2 and the matching `svg3dx-viewer`).

---

## 1. Product positioning

| ID | Requirement | Priority |
| --- | --- | --- |
| P-1 | Studio ships primarily as an **embeddable Vue page library** (`BrowsePage` / `EditPage` + composable panels), plus an in-repo demo SPA | Must |
| P-2 | 3D preview / param chrome reuse `svg3dx-viewer`; evaluation depends on `svg3dx-ffi-wasm` (via viewer) | Must |
| P-3 | UI is Vue 3 + TDesign Vue Next; colors follow official `--td-*` tokens only — no parallel brand palette | Must |

---

## 2. Functional requirements

### 2.1 Browse

| ID | Requirement | Priority |
| --- | --- | --- |
| B-1 | Document list, open / create / import, empty-state guidance | Must |
| B-2 | Main stage previews the active document via `ViewerHost` (browse mode does not require click-to-select editing) | Must |
| B-3 | Official samples fetch UI (disable via `showOfficialSamples`) | Should |
| B-4 | Drag-and-drop import; resizable sidebar with persistence | Should |
| B-5 | Top bar: settings (locale / color scheme / vendor standards URL), about, optional AI entry; slots for top bar / sidebar | Must |

### 2.2 Edit

| ID | Requirement | Priority |
| --- | --- | --- |
| E-1 | Edit page keyed by document `id` (route must pass `id`) | Must |
| E-2 | Node tree: structure, selection, add / remove / rename, sectioning | Must |
| E-3 | Inspector: attribute editing from nsdef / schema; expression-aware inputs | Must |
| E-4 | Source panel: XML editing / folding; dockable beside the model viewport | Must |
| E-5 | Interact viewport: pick / highlight / transform via `InteractHost`; selection sync with tree / inspector; transform gizmo attaches at the node **local origin** | Must |
| E-6 | Document assets (package / sidecar / official shared); import images and binary sidecars | Must |
| E-7 | Animation timeline editing aligned with viewer / core (including ease) | Should |
| E-8 | Smart node toolbar and view toggles (model / source, …); the section profile editor header follows the same toolbar visibility switch and reuses the current selection’s quick actions | Should |
| E-9 | Slots for top bar / tree / source / viewport / inspector so hosts can re-skin layout | Must |
| E-10 | **Section profile editor (coordinates)**: path / profile numbers stay **SVG user space** (same as evaluated section XY — **no flip or rewrite on store**); the drawing UI presents **X right, Y up** to the author (display / hit-testing only); selection box coincides with geometry; origin and positive axis rays visible; wheel zoom and middle-button pan | Must |
| E-11 | **Section profile editor (entry & sync)**: inspector shows an inline SVG profile preview and an Edit profile action; double-clicking a `<s3dx:section>` in the viewport (including when already drilled into the section) opens the same editor; inside the dialog, the left shape tree, canvas selection, and right attribute panel stay two-way synced (including live geom attrs while dragging / resizing grips) | Must |
| E-12 | **Section profile editor (shapes & paths)**: add / remove 2D shapes; session-local cut / copy / paste (menus and Ctrl/Cmd+X/C/V, taking priority over the edit-page shortcuts while the dialog is open); circle resize locks aspect ratio by default; paths support double-click from select into node edit (double-click edge to add a node, double-click grip to toggle straight/curve, blank click to leave); bake transform matrices into geom attributes on write-back | Must |
| E-13 | **Section profile editor (expressions & params)**: geom attributes on the right panel accept expressions; param scope covers document `:root` / class / current section inline params; evaluate geom values before painting the canvas; on write-back from the canvas, keep authored expressions that still evaluate to the live number (except when grip drag changes size) | Must |

### 2.3 Storage and navigation

| ID | Requirement | Priority |
| --- | --- | --- |
| S-1 | `DocumentRepository` / `AssetRepository` abstractions; default IndexedDB implementations | Must |
| S-2 | Hosts may inject custom repositories (DB / FTP proxies, …) | Must |
| S-3 | `StudioNavigation` (`goBrowse` / `goEdit`) hooks host routing | Must |
| S-4 | `installStudio(app, options)` after Pinia installs runtime (repos + navigation + AI flag) | Must |

### 2.4 AI assistant

| ID | Requirement | Priority |
| --- | --- | --- |
| A-1 | Built-in CopilotKit assistant **on by default**; host kill-switch `showAiAssistant: false` | Must |
| A-2 | When enabled, host mounts `AiChatPanel` at app root and configures Runtime; per-page props can hide chrome | Must |
| A-3 | User LLM keys stay in the browser; Runtime must not persist user keys | Must |

### 2.5 i18n and in-app theme

| ID | Requirement | Priority |
| --- | --- | --- |
| I-1 | zh / en UI strings; precedence: user choice → browser language → default | Must |
| I-2 | Light / dark scheme; precedence: user choice → `prefers-color-scheme`; persist only after explicit choice | Must |
| I-3 | Sync `theme-mode` / `data-theme` / `.dark` on `<html>` and the embed island; call `syncIslandTheme` when an island mounts | Must |

### 2.6 Standards and document model

| ID | Requirement | Priority |
| --- | --- | --- |
| N-1 | Bundled official svg3dx standard (read-only); configurable vendor registry URL | Must |
| N-2 | Editing stays consistent with draft 0.2 document shape (`:root` params, materials / models, …) | Must |
| N-3 | Source diagnostics cover undeclared vendor prefixes and related namespace issues; document query / validation recognizes SVG role attributes | Should |

---

## 3. Embedding and theme compatibility (vendor hosts)

Contract for **same-document co-page embedding** so host and Studio themes do not clash.

### 3.1 Layer responsibilities

| ID | Layer | Owner | Rules | Priority |
| --- | --- | --- | --- | --- |
| H-1 | **Tokens** | Host (e.g. `theme.td.css`) | Change **only `--td-*` CSS variables**; do not restyle TDesign component classes | Must |
| H-2 | **Components** | One shared `tdesign-vue-next` | No second TDesign copy; **do not change** the default `.t-` class prefix | Must |
| H-3 | **Shell CSS** | Host (e.g. `userTheme.css`) | Scope rules to business shell classes (e.g. `.platform-shell`, `.pdm-page`); **no** bare `span` / `label` / `li` selectors | Must |
| H-4 | **Embed island** | Studio | Page root uses `.graphics-studio-page` (`STUDIO_PAGE_ISLAND_CLASS`); published CSS must not pollute the host document by default; island uses TDesign + Studio CSS + host tokens | Must |

### 3.2 Studio obligations

| ID | Requirement | Priority |
| --- | --- | --- |
| H-5 | Published `svg3dx-studio/style.css` must **not** reset `html` / `body` / `#app`; demo SPA document height lives only in `demo-shell.css` (not shipped with the library) | Must |
| H-6 | Browse / Edit roots include `.graphics-studio-page`; compose-only hosts must wrap panels with that class | Must |
| H-7 | `tdesign-vue-next` / `tdesign-icons-vue-next` are primarily **peerDependencies** so embeds do not install a second copy | Must |
| H-8 | Viewer overlay chrome maps through `--svg3dx-chrome-*` → `--td-*`; no second brand palette | Must |
| H-9 | Limited global tweaks to shared teleported TDesign surfaces (`.t-popup` / `.t-dropdown` / `.t-message`, …) are allowed; hosts must still obey H-3 | Should |

### 3.3 Host obligations

| ID | Requirement | Priority |
| --- | --- | --- |
| H-10 | CSS load order: host tokens → `tdesign-vue-next` CSS → `svg3dx-studio/style.css` | Must |
| H-11 | Host `app.use`s **one** TDesign instance compatible with Studio peers | Must |
| H-12 | Skinning changes only `--td-*` in the token sheet; do not override `.t-*` structural classes | Must |
| H-13 | Shell selectors must not target inside `.graphics-studio-page` except for an explicit bridge | Must |
| H-14 | If the host owns document-level `theme-mode`, coordinate with Studio settings to avoid fighting | Should |

### 3.4 Acceptance (embedding)

- Host shell text / form styles are not rewritten by Studio global rules.
- Studio island controls follow host `--td-*` skinning.
- A single TDesign copy shows no double-CSS / wrong-prefix breakage.
- After hosts drop bare-tag shell rules, teleported menus / dialogs are no longer mis-styled (depends on H-3).

---

## 4. Openness and API surface

| ID | Level | Requirement | Priority |
| --- | --- | --- | --- |
| O-1 | Full pages | Mount `BrowsePage` / `EditPage`; tweak via props / slots | Must |
| O-2 | Custom storage | Implement repository interfaces | Must |
| O-3 | Compose UI | Use `ViewerHost` / `InteractHost` / panels alone; compose hosts must satisfy H-4 island class | Must |
| O-4 | Public exports | Stable export of install, pages, panels, theme helpers (`STUDIO_PAGE_ISLAND_CLASS` / `initTheme` / `syncIslandTheme`), and repository factories | Must |

---

## 5. Non-functional

| ID | Requirement | Priority |
| --- | --- | --- |
| NF-1 | Publish as ESM library (`dist-lib` + `style.css`); peers include Vue / Pinia / Router / TDesign / viewer / three | Must |
| NF-2 | Demo SPA mirrors library capability; CI may publish Pages + Copilot Worker from `release/0.2.x` | Should |
| NF-3 | License: MIT OR MulanPSL-2.0 | Must |

---

## 6. Doc index

| Doc | Content |
| --- | --- |
| [README.md](../README.md) | Embedding recipe, develop commands, publish order |
| [README.zh-CN.md](../README.zh-CN.md) | Same in Chinese |
| This doc | Requirements and host compatibility contract |
| `src/styles/global.css` | Island token aliases and layout variables |
| `src/theme/index.ts` | Color scheme and island sync |
