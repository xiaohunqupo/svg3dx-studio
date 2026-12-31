# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

`0.2.x` tracks svg3dx draft 0.2. The last number is the patch.

## [Unreleased]

## [0.2.27] - 2026-12-31

### Added

- Public API exports Studio Copilot frontend tools, edit bridge, and chat uploads so host assistants can reuse the same editing tools without mounting `AiChatPanel`
- `useStudioFrontendTools({ guard })` can refuse a tool before it runs
- Copilot can insert and edit `<s3dx:label>` and `<s3dx:dimension>`, including caption `text`, form-specific dimension snippets, and schema notes for leader points and `text-plane`

### Fixed

- AI dimension insert infers `radius` / `angle` from measure points when `form` is omitted, and keeps authored points instead of rewriting them from the selected solid
- AI attribute writes keep values that match an insert snippet but differ from the evaluator default, such as label `tag="N1"` and dimension `offset="0 20 0"`

### Changed

- GitHub Pages and Copilot Worker publish from `release/0.2.27`

## [0.2.26] - 2026-12-30

Requires `svg3dx-viewer@^0.2.27` and `svg3dx-ffi-wasm@^0.2.17`.

### Added

- Insert and inspect `<s3dx:label>` (plain or leader) and `<s3dx:dimension>` forms, including `text-plane`; captions and measure points stay editable, and official 0.2 nsdef fields drive the inspector after sync
- Dimension captions follow the viewer: default text lies on the readable front of the dimension-line plane and sits on the outer side of the line or arc
- Preview snapshots use the viewer frame so in-model label and dimension glyphs are included
- Viewport pick, drag, and double-click on a dimension caption to drive the document parameter named by `tag`

### Changed

- Depends on `svg3dx-viewer@^0.2.27` (labels, dimensions, `text-plane`) and `svg3dx-ffi-wasm@^0.2.17`
- GitHub Pages and Copilot Worker publish from `release/0.2.26`

### Fixed

- Viewport pick maps `<s3dx:label>` and `<s3dx:dimension>` through the document chain, so annotation nodes can be selected at the current drill level

## [0.2.25] - 2026-12-24

Requires `svg3dx-viewer@^0.2.26` and `svg3dx-ffi-wasm@^0.2.16`.

### Added

- Section profile editor keeps SVG `<text>` bodies, can edit the string, and can insert section text; inspector edits `<s3dx:text>` attributes and string body
- Text `font-family` is a dropdown of the host default face and document `<s3dx:font>` families
- `<s3dx:text>` inspector omits `opacity`; glyph transparency comes from `fill` alpha
- Draft 0.2 sample for 3D text, section glyphs, and default-font fallback
- Text `text-anchor` and `dominant-baseline` are dropdowns in the inspector and the section profile editor
- Section profile attribute names use the localized labels, and `dominant-baseline="auto"` shows as the alphabetic baseline

### Changed

- Depends on `svg3dx-viewer@^0.2.26` (section / paper SVG text outlines, `<s3dx:text>`, `<s3dx:font>`) and `svg3dx-ffi-wasm@^0.2.16`
- GitHub Pages and Copilot Worker publish from `release/0.2.25`

### Fixed

- Viewport pick maps `<s3dx:text>` through the document chain, so positioned 3D text can be selected at the current drill level
- Section mount checks treat `svg:text` and `svg:path` as profile shapes, so they are not rejected as the core `text` / `path` elements
- Section profile tree labels SVG `<text>` as 文字
- Section profile editor and inspector outline preview keep SVG text upright under the Y-up view
- Text body row in the `<s3dx:text>` inspector uses the localized element name
- Text body row tooltip describes the single-line content
- Vitest resolves `opentype.js` and the vendored Helvetiker face from the installed viewer package, so CI no longer depends on a sibling checkout

## [0.2.24] - 2026-12-22

Requires `svg3dx-viewer@^0.2.25` and `svg3dx-ffi-wasm@^0.2.15`.

### Added

- Browse can import unmatched `.glb` / `.gltf` as preview-only items (no edit, no recipe wrap)
- Standalone glTF preview and the glTF node inspector offer a clip dropdown; empty means bind pose

### Changed

- glTF href inspector uses a folder icon button instead of a text button
- Depends on `svg3dx-viewer@^0.2.25` (standalone glTF display, clip playback, Draco / meshopt) and `svg3dx-ffi-wasm@^0.2.15`
- GitHub Pages and Copilot Worker publish from `release/0.2.24`

### Fixed

- Animation tools stay visible while a glTF clip is playing, with the clip on the timeline
- Animation timeline lists each visible glTF clip once, without the hidden defs copy
- glTF track labels show the node id and clip name, and omit the id when the node has none
- Inspector clip list is scoped to the selected glTF node
- glTF href field uses the same small control height as the other inspector inputs
- glTF file picker accepts only `.glb` / `.gltf`
- A later sidecar drop attaches to the standalone glTF preview that references it, and leaves textures for a same-folder svg3dx document on that document
- Standalone glTF preview opens the model file when a companion blob is also stored
- Chat schema treats `s3dx:gltf` `clip` as optional

## [0.2.23] - 2026-12-21

Requires `svg3dx-viewer@^0.2.24` and `svg3dx-ffi-wasm@^0.2.14`.

### Added

- Browse file list: double-click a document row to open the edit page

### Fixed

- Browse folder delete icons no longer inherit the open-folder brand color

### Changed

- Faster first open on GitHub Pages: defer CopilotKit until the AI dock is opened, split a `tdesign` vendor chunk, and modulepreload only TDesign
- Depends on `svg3dx-viewer@^0.2.24` (embedded preview visibility / anim stutter, loft end caps) and `svg3dx-ffi-wasm@^0.2.14`
- GitHub Pages and Copilot Worker publish from `release/0.2.23`

## [0.2.22] - 2026-12-19

Requires `svg3dx-viewer@^0.2.22` and `svg3dx-ffi-wasm@^0.2.14`.

### Added

- Standalone `<s3dx:section>` as a planar face primitive (distinct from construct-section profile editors under extrude / revolve / loft / sweep)
- `fill-rule` on `path` / `svg-path` for holed section contours
- Live preview of construct-section transform drags (proxy transform refreshes parent solid geometry without writing the document)

### Fixed

- Trajectory path overlays skip standalone `<s3dx:path>` under ordinary groups (only folded sweep / pipe / loft trajectories get the red highlight)
- SectionProfileEditorDialog frame-highlight toggle layout: tip wrapper no longer centers the toggle on the stage

### Changed

- Depends on `svg3dx-viewer@^0.2.22` (section contours / live construct) and `svg3dx-ffi-wasm@^0.2.14`
- GitHub Pages and Copilot Worker publish from `release/0.2.22`

## [0.2.21] - 2026-12-17

Requires `svg3dx-viewer@^0.2.21` and `svg3dx-ffi-wasm@^0.2.13`.

### Changed

- Depends on `svg3dx-viewer@^0.2.21` (`viewHelperMarginTop` / tighter ViewHelper default inset)
- GitHub Pages and Copilot Worker publish from `release/0.2.21`

## [0.2.20] - 2026-12-17

Requires `svg3dx-viewer@^0.2.20` and `svg3dx-ffi-wasm@^0.2.13`.

### Added

- Extrude `dir` in node schema / document-query attribute tips

### Changed

- Depends on `svg3dx-viewer@^0.2.20` (soft `applySvg` incremental scene patch) and `svg3dx-ffi-wasm@^0.2.13`
- GitHub Pages and Copilot Worker publish from `release/0.2.20`

## [0.2.19] - 2026-12-17

Requires `svg3dx-viewer@^0.2.19` and `svg3dx-ffi-wasm@^0.2.12`.

### Changed

- Depends on `svg3dx-viewer@^0.2.19` (idle SMIL RAF / GPU leak fix)
- GitHub Pages and Copilot Worker publish from `release/0.2.19`

## [0.2.18] - 2026-12-17

Requires `svg3dx-viewer@^0.2.18` and `svg3dx-ffi-wasm@^0.2.12`.

### Changed

- ViewerHost: drop `active` / `refreshWhenShown`; Browse may keep `visibility:hidden` warm-up — `svg3dx-viewer` now owns an internal `.svg3dx-viewer-root` and redraws on CSS reveal
- Depends on `svg3dx-viewer@^0.2.18` (viewer-root mount, CSS hide/show resize)
- GitHub Pages and Copilot Worker publish from `release/0.2.18`

### Fixed

- EditView: normalize CRLF for dirty checks and persist LF back to the store

## [0.2.17] - 2026-12-16

Requires `svg3dx-viewer@^0.2.17` and `svg3dx-ffi-wasm@^0.2.12`.

### Added

- Nested `<s3dx:svg3dx>` recipes: schema / types / tree / attr tips / i18n; BrowseView / EditView resolve sibling library docs via temporary blob URLs; browser import keeps real sidecars only (nested recipes resolve as library docs at preview); local samples `parts` directory listing

### Fixed

- ViewerHost Vite HMR for `svg3dx-viewer`: dispose and rebuild embed on hot update so paint / ViewHelper fixes and local viewer swaps apply in dev
- InteractHost / viewer host rebuild behavior under Vite HMR

### Changed

- Depends on `svg3dx-viewer@^0.2.17` and `svg3dx-ffi-wasm@^0.2.12` (nested recipes, overlay composer pass)
- GitHub Pages and Copilot Worker publish from `release/0.2.17`

## [0.2.16] - 2026-12-15

Requires `svg3dx-viewer@^0.2.16` and `svg3dx-ffi-wasm@^0.2.11`.

### Added

- TipIconButton / TreeNodeTooltip; replace native `title` tips across panels; i18n tree tab / node tips and localized nsdef element titles
- AttrNameTooltip in the node inspector (attribute description + input rules); nsdef field metadata with locale-aware descriptions
- ViewerHost / useHostDocumentLoad `documentKey`: hard `loadSvg` + camera fit on file switch, soft `applySvg` for same-document edits
- BrowseView keeps ViewerHost mounted (`v-show` + `@result` / `@error`) to avoid remount flash of a stale scene

### Fixed

- Node tree: consume eval wrapper slots for `if` / `loop` / `use` when overlaying markup, so a following `revolve` / solid is no longer mislabeled as a group
- `validate_document` / schema: flag non-positive length, diameter, radius, and height (spec §3.2.2), including `extrude.length`; flag explicit `angle="0"` on sector-cylinder / torus / revolve. Cone `topDiameter` may be 0. Prism height no longer documented as clamped. Skip `var()` / `calc()` — only plain numeric literals are checked. Source-gutter copy uses `app.sourceDiag.dim|angle|cone.*` (zh/en)
- Document attribute errors: mark the matching tree node (icon + label) and the inspector param name in error color with an X mark (tooltip uses the same localized diag text)
- Clear stale nodes and viewer result when source is empty; bootstrap SVG shell for vendor standards
- Highlight / drill rebind runs from `onResult` instead of after `loadSvg` / `applySvg` / `setParams`

### Changed

- Depends on `svg3dx-viewer@^0.2.16` (anim-loop pause, GPU probe, in-place NodeChange, quality persistence)
- GitHub Pages and Copilot Worker publish from `release/0.2.16`

## [0.2.15] - 2026-12-12

Requires `svg3dx-viewer@^0.2.15` and `svg3dx-ffi-wasm@^0.2.11`.

### Changed

- Depends on `svg3dx-viewer@^0.2.15` (guided loft path-frame interpolation and shared ring normals)
- GitHub Pages and Copilot Worker publish from `release/0.2.15`

## [0.2.14] - 2026-12-12

Requires `svg3dx-viewer@^0.2.14` and `svg3dx-ffi-wasm@^0.2.11`.

### Added

- Trajectory guide for loft/sweep/pipe paths; class-scoped param cascade shared with section overlays
- Vitest coverage for class-scoped trajectory arcs; three Helvetiker font alias for viewer imports in tests

### Fixed

- Trajectory / section guides resolve ancestor class custom properties when session `:root` eval alone is insufficient
- `package-lock` npm registry + wrangler nested vitest peers so `npm ci` works in CI
- CI syncs the official standard before unit tests (Pages deploy path)

### Changed

- Depends on `svg3dx-viewer@^0.2.14` and `svg3dx-ffi-wasm@^0.2.11`
- Studio deps: CopilotKit, TDesign, Lucide, CodeMirror, wrangler; `@ai-sdk/openai-compatible@^2.0.96`
- Override `three-mesh-bvh@^0.10.1` with `three-bvh-csg@^0.0.19` (CSG 0.10 `bvhcast` fix)
- GitHub Pages and Copilot Worker publish from `release/0.2.14`

## [0.2.13] - 2026-12-11

Requires `svg3dx-viewer@^0.2.13` and `svg3dx-ffi-wasm@^0.2.10`.

### Added

- Multi-component `ExprExpandDialog` and improved expression simplify / cursor sync in attr inputs
- Loft section path management in tree / inspector; section/trajectory proxy geometry markers
- Expression-aware path/`d` edit and section SVG preview that keeps author expressions
- Vitest unit tests (`happy-dom`) and CI `npm test` before build

### Changed

- Depends on `svg3dx-viewer@^0.2.13` and `svg3dx-ffi-wasm@^0.2.10`
- Drop non-normative sweep `orient` from document query / UI / i18n
- Legacy SVGPathSeg DOM support; section axis / origin marker scaling; bigint-safe tree revision handling
- `createInteract` tolerates attribute-resolve failures

## [0.2.12] - 2026-12-10

Requires `svg3dx-viewer@^0.2.12` and `svg3dx-ffi-wasm@^0.2.9`.

### Changed

- Depends on `svg3dx-viewer@^0.2.12` and `svg3dx-ffi-wasm@^0.2.9`
- Prism params use `sides` / `radius` (document query, validation, i18n)

## [0.2.11] - 2026-12-10

Requires `svg3dx-viewer@^0.2.11` and `svg3dx-ffi-wasm@^0.2.8`.

### Added

- Section profile editor: SVG canvas edit (shapes/paths, cut/copy/paste, expressions), inline preview, trajectory proxies
- Source find (`Mod+F`) and jump from use/ref tree items to `href` targets (`Mod+G`)
- First-person walk hold timing and `browseFitClipPlanes` in interact viewport
- Vendor-namespace / role-attribute document diagnostics

### Changed

- Depends on `svg3dx-viewer@^0.2.11` and `svg3dx-ffi-wasm@^0.2.8`
- Boolean edit visibility / operand role colors; ghost material and drill-crumb layout tweaks
- Transform gizmo attaches to node local origin (no visual-center pivot)

## [0.2.10] - 2026-12-08

Requires `svg3dx-viewer@^0.2.10` and `svg3dx-ffi-wasm@^0.2.7`.

### Changed

- Depends on `svg3dx-viewer@^0.2.10` (revolve/loft normal and soft-edge densify fixes)

## [0.2.9] - 2026-12-07

Requires `svg3dx-viewer@^0.2.9` and `svg3dx-ffi-wasm@^0.2.7`.

### Added

- Product / embedding requirements docs (`docs/requirements.md`, `docs/requirements.zh-CN.md`), including host theme-compatibility contract (tokens / shared TDesign / shell CSS / embed island)

### Changed

- Inspector expression preview re-expands nested `var(--*)` and bare param names, and reports cycles
- Depends on `svg3dx-viewer@^0.2.9` and `svg3dx-ffi-wasm@^0.2.7`

## [0.2.8] - 2026-12-07

Requires `svg3dx-viewer@^0.2.8`.

### Changed

- Embed styling scoped to `.graphics-studio-page` island; removed published global `html` / `body` / `#app` / bare `button` / `a` resets (demo SPA uses `demo-shell.css` only)
- Theme (`theme-mode` / `data-theme` / `.dark`) syncs to island roots as well as `<html>`; export `STUDIO_PAGE_ISLAND_CLASS`, `initTheme`, `syncIslandTheme`
- `tdesign-vue-next` / `tdesign-icons-vue-next` are peer (+ dev) only so hosts share one TDesign copy
- Depends on `svg3dx-viewer@^0.2.8`

## [0.2.7] - 2026-12-07

Requires `svg3dx-viewer@^0.2.7`.

### Added

- Node delete in menus / tree with keyboard shortcuts; shared menu shortcut layout helpers
- Multi-select toast / path handling in InteractHost and inspector / tree
- `onTransformModeChange` on Interact (`CreateInteractOptions`) for host transform-mode sync
- Document query / structural recognition for SVG `text` / `tspan` / `svg`
- Source editor custom fold markers; tree icons for external assets / textures / materials

### Changed

- Line / arc form visibility and required attrs in inspector schema (aligned with viewer 0.2.7)
- Tree section roots / ancestor paths / viewport highlight so model breadcrumbs stay stable
- Depends on `svg3dx-viewer@^0.2.7`

## [0.2.6] - 2026-12-05

Requires `svg3dx-viewer@^0.2.6`.

### Added

- Smart node toolbar (cut / copy / paste / duplicate / texture actions) with view toggle
- Node tree section tabs and inline `id` rename (rewrites `ref(#…)` / id references)
- Document asset source tracking (package vs sidecar vs official shared); import images / binary sidecars; chat upload into document resources
- Animation `ease` (`in` / `out` / `inOut`) editing for blend / calcMode, aligned with viewer / core 0.2.5+
- Required-attribute commit path (`normalizeAttrCommit`) so nsdef-required attrs write scaffold defaults
- About menu (replaces repos menu)

### Changed

- Appearance preview anisotropy control; inspector / preview layout polish
- Depends on `svg3dx-ffi-wasm@^0.2.5`

## [0.2.5] - 2026-12-03

Requires `svg3dx-viewer@^0.2.5`.

### Added

- Document texture editing: tree / inspector for `<s3dx:texture>`, appearance preview, and texture validation helpers
- Source editor diagnostics with error markers and quick fixes; stronger document-element recognition for chat / query
- bool / if / loop container overflow menu (`container-more`) in the node tree

### Fixed

- ViewerHost releases a viewer created while the host unmounts mid-create; BrowseView preview scheduling / reset avoids leaked preview resources

### Changed

- Nav logo asset path (`/logo-nav.png`); file list keeps the active row scrolled into view

## [0.2.4] - 2026-12-02

Requires `svg3dx-viewer@^0.2.4`.

### Added

- Metadata inspector shows expression-capable vendor attrs (`number` / `point` / …) with live `resolveAttr` results; refreshes on param / eval changes

### Changed

- Menu options use shared `menuPrefixIcon`; InteractHost toolbar sizing; AI column page-level layout
- Node tree drops vendor insertables; clearer unsaved-change confirm and save-failure prompts

## [0.2.3] - 2026-12-01

Requires `svg3dx-viewer@^0.2.3`.

### Added

- Optimize dialog with selectable cleanup passes (unset uses, empty nodes, unreferenced defs, unused materials/params, empty styles, invalid class, form exclusivity, orphan standard nodes, unused standards), plus options to strip undeclared vendor-prefixed markup and drop unused vendor `xmlns` / metadata profiles
- Save As and related menu / keyboard shortcuts
- Folder import and folder-oriented file list management; vendor standard add/remove in the tree and settings
- `sync:official-standard` in dev/build; viewport `spaceReady` / progressive load progress colors

### Fixed

- Source editor find/replace shortcuts and panel UX; Edge overflow and focus races in menus / expression inputs

### Changed

- Draft 0.2 sample / asset path handling for local sibling builds

## [0.2.2] - 2026-11-30

Requires `svg3dx-viewer@^0.2.2`.

### Added

- Inspector expression preview covers CSS Values Level 4 math functions (`min` / `sin` / `clamp`, etc.; unitless angles as degrees)
- Expression mirror highlighting for math functions (teal) and constants such as `pi` / `e` (amber); reserved names are no longer mistaken for params

### Fixed

- Boolean preview no longer swiss-cheeses: pin transitive `three-mesh-bvh` to `0.9.18` (0.10+ breaks `three-bvh-csg@0.0.16` indirect BVH); keep `svg3dx-viewer` / CSG peers out of Vite `optimizeDeps` so the pin is not frozen into a stale prebundle
- Inspector condition preview uses absolute tolerance `1e-9` for `=` / `<>` (and treats `NaN` comparisons as false), matching draft §2.6 / core
- Bare angle-unit literals such as `90deg` are stored as `calc(90deg)` so geometry attributes stay valid numeric expressions
- Vector / TRS previews no longer split spaced operators inside a component (`R * cos(...)` → `80 ? ?`); components with spaces are wrapped so token splits stay intact
- Expression preview defaults missing `loop-value` / `loop-index` to `0` (first iteration) so loop-body attrs can show a numeric result
- Committing simplified loop expressions no longer drops `var(--…)` around `loop-value` / `loop-index` (bare names made every ring post collapse to the origin)

### Changed

- Document optimize now calls svg3dx-core WASM (`optimizeXml`) instead of the local string-surgery implementation. Explicit-`form` exclusivity only (no reverse form inference).

## [0.2.1] - 2026-11-27

Patch on the draft 0.2 line. Requires `svg3dx-viewer@^0.2.1`.

## [0.2.0] - 2026-11-27

Requires `svg3dx-viewer@0.2.0`. Official vocabulary follows svg3dx draft 0.2.

### Added

- Positioning points and `ref(#id)` editing (point gizmo and billboards)
- Animation timeline: insert, zoom, and dock
- Optional AI assistant (`showAiAssistant`), CopilotKit runtime with an OpenAI-compatible provider, and file tools
- Create-document action. New files use `urn:s3dx:draft:0.2`
- Local sibling builds use `:local` scripts (`build:all:local`, `dev:local`); plain `dev` / `build` / `build:all` use npm packages

### Changed

- Element labels and insertable kinds match draft 0.2
- Node inspector covers control-flow nodes

### Removed

- `exp` from the vocabulary. Draft 0.2 does not use `<s3dx:exp>`

[0.2.27]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.26...v0.2.27
[0.2.26]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.25...v0.2.26
[0.2.25]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.24...v0.2.25
[0.2.24]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.23...v0.2.24
[0.2.23]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.22...v0.2.23
[0.2.22]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.21...v0.2.22
[0.2.21]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.20...v0.2.21
[0.2.20]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.19...v0.2.20
[0.2.19]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.18...v0.2.19
[0.2.18]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.17...v0.2.18
[0.2.17]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.16...v0.2.17
[0.2.16]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.15...v0.2.16
[0.2.15]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.14...v0.2.15
[0.2.14]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.13...v0.2.14
[0.2.13]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.12...v0.2.13
[0.2.12]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.11...v0.2.12
[0.2.11]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.10...v0.2.11
[0.2.10]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.9...v0.2.10
[0.2.9]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.8...v0.2.9
[0.2.8]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.7...v0.2.8
[0.2.7]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.6...v0.2.7
[0.2.6]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.5...v0.2.6
[0.2.5]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.4...v0.2.5
[0.2.4]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/xiaohunqupo/svg3dx-studio/compare/v0.1.2...v0.2.0
