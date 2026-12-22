/**
 * glTF viewer methods landed after the published `svg3dx-viewer@0.2.24` types.
 * Studio keeps calling them optionally until that package is released and the
 * dependency is bumped.
 */
import type { EmbedViewer } from "svg3dx-viewer";

export type GltfViewerApi = EmbedViewer & {
  loadGltf?(
    source: string | Blob,
    options?: {
      clip?: string;
      fitCamera?: boolean;
      documentBaseUrl?: string;
      documentAssetUrls?: Record<string, string>;
    }
  ): Promise<void>;
  listGltfClips?(treePath?: string): string[];
  isStandaloneGltf?(): boolean;
  setStandaloneGltfClip?(clip: string): void;
};

export function asGltfViewer(
  viewer: EmbedViewer | null | undefined
): GltfViewerApi | null {
  return viewer ?? null;
}
