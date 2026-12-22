import { watch, type Ref } from "vue";
import { isEvalNoopChange } from "@/utils/documentLoadKeys";

export type HostLoadOptions = {
  fitCamera?: boolean;
  documentBaseUrl?: string;
  documentAssetUrls?: Record<string, string>;
};

export type HostDocumentApi = {
  loadSvg(text: string, options?: HostLoadOptions): Promise<unknown>;
  applySvg(text: string, options?: HostLoadOptions): Promise<unknown>;
  /** InteractHost: keep XML for path lookups even on noop loads. */
  setDocument?(text: string): void;
  /** True when the 3D root has children (used for fit-once). */
  hasSceneContent(): boolean;
};

/**
 * Shared content / asset / base-URL load policy for ViewerHost and InteractHost.
 */
export function useHostDocumentLoad(options: {
  content: Ref<string> | (() => string);
  documentBaseUrl: Ref<string | undefined> | (() => string | undefined);
  documentAssetUrls:
    | Ref<Record<string, string> | undefined>
    | (() => Record<string, string> | undefined);
  /**
   * Stable document identity (e.g. file id). When it changes, load with
   * `loadSvg` (hard) instead of soft `applySvg`, so Browse file switches
   * reuse one EmbedViewer without remounting (keeps display quality etc.).
   */
  documentKey?: Ref<string | null | undefined> | (() => string | null | undefined);
  getApi: () => HostDocumentApi | null;
  onError?: (message: string) => void;
  afterLoad?: () => void;
  /** When true, skip SVG loads (e.g. ViewerHost standalone glTF preview). */
  skip?: () => boolean;
}) {
  let loadSeq = 0;
  let lastContent = "";
  let hasFitted = false;

  function readContent(): string {
    const c = options.content;
    return typeof c === "function" ? c() : c.value;
  }

  function readBaseUrl(): string | undefined {
    const b = options.documentBaseUrl;
    return typeof b === "function" ? b() : b.value;
  }

  function readAssetUrls(): Record<string, string> | undefined {
    const a = options.documentAssetUrls;
    return typeof a === "function" ? a() : a.value;
  }

  function readDocumentKey(): string | null | undefined {
    const k = options.documentKey;
    if (k === undefined) return undefined;
    return typeof k === "function" ? k() : k.value;
  }

  async function loadContent(
    text: string,
    opts: { soft?: boolean; skip?: boolean } = {}
  ): Promise<void> {
    const seq = ++loadSeq;
    try {
      if (options.skip?.()) return;
      const api = options.getApi();
      if (!api || seq !== loadSeq) return;
      // Empty / whitespace still must load: viewer maps non-svg3dx to an empty
      // EvaluationResult so the scene and node tree clear (do not keep lastResult).
      api.setDocument?.(text);
      if (opts.skip) {
        lastContent = text;
        return;
      }
      const fit = !hasFitted;
      const loadOpts: HostLoadOptions = {
        fitCamera: fit,
        documentBaseUrl: readBaseUrl(),
        documentAssetUrls: readAssetUrls(),
      };
      if (opts.soft) {
        await api.applySvg(text, loadOpts);
      } else {
        await api.loadSvg(text, loadOpts);
      }
      if (seq !== loadSeq) return;
      if (fit && api.hasSceneContent()) {
        hasFitted = true;
      }
      lastContent = text;
      options.afterLoad?.();
    } catch (e) {
      // HMR remount / newer load invalidated this attempt — do not toast.
      if (seq !== loadSeq) return;
      options.onError?.(e instanceof Error ? e.message : String(e));
    }
  }

  function documentKeyChanged(
    cur: string | null | undefined,
    prev: string | null | undefined | unknown
  ): boolean {
    // Only hosts that pass `documentKey` opt into hard loads on identity change.
    if (options.documentKey === undefined) return false;
    if (prev === undefined) return false;
    return cur !== prev;
  }

  function watchContent(): void {
    watch(
      () => ({ key: readDocumentKey(), text: readContent() }),
      (cur, prev) => {
        if (options.skip?.()) return;
        const text = cur.text;
        const from =
          prev && typeof prev.text === "string" ? prev.text : lastContent;
        const keyChanged = documentKeyChanged(cur.key, prev?.key);
        if (text === from && !keyChanged) return;
        if (!keyChanged && isEvalNoopChange(from, text)) {
          void loadContent(text, { skip: true });
          return;
        }
        if (keyChanged) {
          // Browse (or host) switched documents — hard load + re-fit camera.
          hasFitted = false;
          void loadContent(text, { soft: false });
          return;
        }
        // Same document: soft-rebind for in-session edits (transform / attrs).
        // Hard loadSvg was clearing studio extraDefs and made 定义集 solids
        // vanish until the tree selection was clicked again.
        void loadContent(text, { soft: true });
      }
    );
  }

  function watchAssetsAndBase(): void {
    watch(
      () => ({ key: readDocumentKey(), assets: readAssetUrls() }),
      (cur, prev) => {
        if (options.skip?.()) return;
        if (!options.getApi() || !readContent()) return;
        // Document switch hard-load already picks up the new sidecar map.
        if (documentKeyChanged(cur.key, prev?.key)) return;
        // Sidecar map often arrives after first mount — re-fit so the camera
        // is not stuck on an empty / wrong first bind.
        hasFitted = false;
        void loadContent(readContent(), { soft: true });
      },
      { deep: true }
    );
    watch(
      () => ({ key: readDocumentKey(), base: readBaseUrl() }),
      (cur, prev) => {
        if (options.skip?.()) return;
        if (!options.getApi() || !readContent()) return;
        if (documentKeyChanged(cur.key, prev?.key)) return;
        hasFitted = false;
        void loadContent(readContent(), { soft: true });
      }
    );
  }

  async function reloadHard(): Promise<void> {
    if (options.skip?.()) return;
    const api = options.getApi();
    const text = readContent();
    if (!api || !text) return;
    hasFitted = false;
    await api.loadSvg(text, {
      fitCamera: true,
      documentBaseUrl: readBaseUrl(),
      documentAssetUrls: readAssetUrls(),
    });
    if (api.hasSceneContent()) hasFitted = true;
    lastContent = text;
    options.afterLoad?.();
  }

  function resetFit(): void {
    // Invalidate in-flight loads so a late fitCamera:false cannot stick
    // after HMR remount asked for a fresh fit.
    loadSeq++;
    hasFitted = false;
  }

  return {
    loadContent,
    watchContent,
    watchAssetsAndBase,
    reloadHard,
    resetFit,
    getLastContent: () => lastContent,
  };
}
