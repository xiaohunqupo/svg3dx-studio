<p align="center">
  <img src="assets/title.png" alt="svg 3dx studio" width="360"/>
</p>

# svg3dx-studio

[中文](README.zh-CN.md) | English

**svg3dx Studio**: embeddable Vue page library (browse / edit) plus a demo SPA. Vite + Vue 3 + TDesign + three.js.

Rendering and the params panel reuse [svg3dx-viewer](https://github.com/xiaohunqupo/svg3dx-viewer).

Requirements and the host theme-compatibility contract: [docs/requirements.md](docs/requirements.md) ([中文](docs/requirements.zh-CN.md)).

| Layer | Role |
|-------|------|
| `ViewerHost` + `svg3dx-viewer` | Browse preview (no click-to-select) |
| `InteractHost` + `createInteract` | Edit viewport: pick / highlight / transform |
| `BrowsePage` / `EditPage` | Full page templates (slot-customizable) |
| `DocumentRepository` / `AssetRepository` | Pluggable document + sidecar storage |

## Related libraries

| Repository | Role |
|------------|------|
| [svg3dx](https://github.com/xiaohunqupo/svg3dx) | Format specification and samples |
| [svg3dx-core](https://github.com/xiaohunqupo/svg3dx-core) | Parse / evaluate engine |
| [svg3dx-viewer](https://github.com/xiaohunqupo/svg3dx-viewer) | Viewer component |
| **svg3dx-studio** (this repo) | Editor page library + demo app |

## Embedding (vendor hosts)

```bash
npm run build:lib   # → dist-lib/
# or depend on file:../svg3dx-studio (Vite-alias to src/lib/index.ts while developing)
```

```ts
import { createApp } from "vue";
import { createPinia } from "pinia";
import TDesign from "tdesign-vue-next";
import "tdesign-vue-next/es/style/index.css";
import {
  installStudio,
  BrowsePage,
  EditPage,
  createIndexedDbDocumentRepository,
  createIndexedDbAssetRepository,
} from "svg3dx-studio";
import "svg3dx-studio/style.css";

const app = createApp(HostRoot);
const pinia = createPinia();
app.use(pinia);
app.use(router);
installStudio(app, {
  // omit for default IndexedDB; implement the interfaces for DB / FTP proxies
  documents: createIndexedDbDocumentRepository(),
  assets: createIndexedDbAssetRepository(),
  navigation: {
    goBrowse: () => router.push("/studio"),
    goEdit: (id) => router.push(`/studio/edit/${id}`),
  },
  // AI tools/chrome default to on. Only disable when the host has its own assistant:
  // showAiAssistant: false,
});
app.use(TDesign);
```

Mount `BrowsePage` / `EditPage` on your routes (`EditPage` needs `props: true` for `id`).

### AI assistant

Studio ships a CopilotKit-based assistant as part of the page library. **Enabled by default** (`showAiAssistant: true`).

- **Demo / typical host**: mount `<AiChatPanel />` at the app root, import `@copilotkit/vue/styles.css`, and run/proxy the Copilot runtime (`npm run copilot` / `/api/copilotkit`).
- **Host has its own AI**: `installStudio(app, { showAiAssistant: false })` and do not mount `AiChatPanel` (global kill-switch).
- **Hide chrome on one page**: `:show-ai-assistant="false"` (does not unmount a root `AiChatPanel`).

**Where the API key lives:** only in the user’s browser (`localStorage`). Each chat request sends `x-studio-llm-*` headers to your Runtime; the server does **not** persist user keys. Optional server fallback: `OPENAI_API_KEY` / `.studio-llm.json` (for a host-paid demo).

#### Deploy Runtime for GitHub Pages (or any static host)

Pages stays static. Point the SPA at a Worker with the build-time variable `VITE_COPILOT_RUNTIME_URL` (for example `https://<host>/api/copilotkit`). Leave it unset and the app calls same-origin `/api/copilotkit`.

That value is not in the repo. For GitHub Actions, set the repository variable of the same name. For a local checkout, put it in `.env.local` (gitignored).

The Worker's chat routes accept only Origins listed in the runtime variable `COPILOT_CORS_ORIGIN`. That list lives in the Cloudflare Worker settings, not in the repo; with the variable unset, those requests get 403 and never reach the model. A browser on another site cannot change `Origin`. The custom hostname is attached under Domains in that same dashboard, not in `wrangler.jsonc`. Local development uses the Node runtime below.

Pushing `release/0.2.1` publishes both. That branch name is `RELEASE_BRANCH` in `.github/workflows/ci.yml`; the next release line changes it once for Pages and the Worker. The repo secret `CLOUDFLARE_API_TOKEN` is what the Worker deploy uses.

Manual publish from a local checkout (`wrangler deploy --keep-vars`, so dashboard variables stay in place):

```bash
npx wrangler login     # once
npm run copilot:deploy
```

Optional host-paid fallback (otherwise each visitor uses Settings):

```bash
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put OPENAI_BASE_URL
npx wrangler secret put COPILOT_MODEL
```

Local Node runtime (Vite proxies `/api/copilotkit` to it):

```bash
npm run copilot   # listens on :8200
```

Health check: `GET /api/health` on the Worker host.

### Three openness levels

1. **Full pages**: mount as-is; tweak with props (`showOfficialSamples`, `showAiAssistant`, …) and slots.
2. **Custom storage**: implement `DocumentRepository` / `AssetRepository`.
3. **Compose UI**: use only `ViewerHost` / `InteractHost` / panels as building blocks.

**Browse slots**: `topbar-start` · `topbar-end` · `sidebar` · `empty` · `viewport-chrome`  
**Edit slots**: `topbar-start` · `topbar-end` · `toolbar-extra` · `tree` · `source` · `viewport-chrome` · `inspector`

### Styling (embed island)

Full requirements: [docs/requirements.md §3](docs/requirements.md#3-embedding-and-theme-compatibility-vendor-hosts). Summary:

Studio styles are scoped to the **`.graphics-studio-page`** island (`STUDIO_PAGE_ISLAND_CLASS`). Browse/Edit roots add it automatically. When composing panels alone, wrap them in an element with that class.

Host / Studio split:

| Layer | Owner | Rules |
| --- | --- | --- |
| Tokens | Host (`theme.td.css` or equivalent) | Change only `--td-*`; do not restyle `.t-*` |
| Components | One shared `tdesign-vue-next` | No second copy; keep default `.t-` prefix |
| Shell CSS | Host | Scope to business classes (e.g. `.platform-shell`); no bare `span` / `label` / `li` |
| Island | Studio | `import "svg3dx-studio/style.css"`; island uses TDesign + studio CSS + host tokens |

- Load order: host token CSS → `tdesign-vue-next/es/style/index.css` → `svg3dx-studio/style.css`
- Override layout tokens on `:root` or `.graphics-studio-page`: `--svg3dx-studio-topbar-height`, `--svg3dx-studio-sidebar-width`, … (see `src/styles/global.css`)
- Colors follow TDesign `--td-*` / `theme-mode` (synced on `<html>` and the island). Optional: `initTheme()` from the package if the host does not already drive `theme-mode`
- TDesign popups/dialogs teleport to `body` — host shell CSS must not style bare tags or those portals will still clash

## Develop

Defaults match a normal app: **npm packages**. Use **`:local`** when hacking sibling repos.

| Command | Role |
| --- | --- |
| `npm run dev` | Dev SPA (npm viewer / wasm) |
| `npm run build` | SPA build (npm) |
| `npm run build:lib` | Publishable page library (npm) |
| `npm run build:all` | `build` + `build:lib` (npm, CI-style) |
| `npm run dev:local` | Dev SPA (sibling viewer src + `core/pkg`) |
| `npm run build:all:local` | Full local stack: wasm → viewer → studio SPA/lib |
| `npm run build:all:local:dev` | Local wasm + viewer only, then `dev:local` |
| `npm run build:all:local:full` | `build:all:local` + core C DLL |

```powershell
cd ..\svg3dx-studio
npm ci
npm run dev                  # normal (npm)
npm run build:all            # full npm build
npm run build:all:local:dev  # prepare sibling stack
npm run dev:local            # work against local core/viewer
```

Publish order (required for green CI / Cloudflare):

1. `svg3dx-core`: `wasm-pack` → `pkg/` → publish **`svg3dx-ffi-wasm@0.2.0`**
2. `svg3dx-viewer`: ensure lock uses registry `svg3dx-ffi-wasm@0.2.0` → publish **`svg3dx-viewer@0.2.1`**
3. In this repo, replace the local `file:../svg3dx-viewer` lock link:

```powershell
npm install svg3dx-viewer@0.2.1
```

## CI / GitHub Pages

1. `npm ci` (registry packages only)
2. `npm test` (Vitest unit tests)
3. `npm run build` (SPA, `VITE_BASE=/svg3dx-studio/`) → Pages
4. `npm run build:lib` → upload `svg3dx-studio-lib` artifact

Live demo: https://xiaohunqupo.github.io/svg3dx-studio/

## Demo SPA routes

- `/` browse (default IndexedDB)
- `/edit/:id` edit

## License

MIT OR MulanPSL-2.0.
