/** Fetch official samples from the svg3dx GitHub repo. */

import { mimeForAssetPath } from "@/utils/documentAssets";
import {
  bytesToBlob,
  isSvg3dxzFileName,
  openSvg3dxzBytes,
  packageDisplayName,
} from "@/utils/svg3dxz";

/**
 * Draft track this Studio build follows (new docs / official sample fetch).
 * Keep in sync with emptyDocument / svgEdit namespace URI.
 */
export const OFFICIAL_SAMPLES_DRAFT = "0.2";

const SAMPLES_DIR = `samples/draft-${OFFICIAL_SAMPLES_DRAFT}`;

const SAMPLES_API =
  `https://api.github.com/repos/xiaohunqupo/svg3dx/contents/${SAMPLES_DIR}?ref=main`;

const ASSETS_API =
  `https://api.github.com/repos/xiaohunqupo/svg3dx/contents/${SAMPLES_DIR}/assets?ref=main`;

/** Document base for relative `s3dx:gltf` / image hrefs in official samples. */
export const OFFICIAL_SAMPLES_BASE_URL =
  `https://raw.githubusercontent.com/xiaohunqupo/svg3dx/main/${SAMPLES_DIR}/`;

const PREFERRED_SAMPLE = "draft-0.2-example.svg3dx";

const SHARED_ASSET_RE = /\.(glb|gltf|png|jpe?g|webp)$/i;

type GithubContentEntry = {
  name: string;
  type: string;
  download_url: string | null;
  path?: string;
};

export type OfficialSampleAsset = {
  path: string;
  blob: Blob;
};

export type OfficialSample = {
  name: string;
  content: string;
  documentBaseUrl?: string;
  /**
   * Sidecars for the document. Packages: unzipped entries.
   * Loose samples: shared `assets/*` referenced by the XML (so preview works
   * without depending on a live documentBaseUrl fetch).
   */
  packageAssets?: OfficialSampleAsset[];
};

function isSampleFile(entry: GithubContentEntry): boolean {
  return (
    entry.type === "file" &&
    !!entry.download_url &&
    /\.(svg3dx|svg|svg3dxz)$/i.test(entry.name)
  );
}

function isSharedAssetFile(entry: GithubContentEntry): boolean {
  return (
    entry.type === "file" &&
    !!entry.download_url &&
    SHARED_ASSET_RE.test(entry.name)
  );
}

function sortSamples(a: OfficialSample, b: OfficialSample): number {
  if (a.name === PREFERRED_SAMPLE) return -1;
  if (b.name === PREFERRED_SAMPLE) return 1;
  return a.name.localeCompare(b.name);
}

function assetsReferencedByContent(
  content: string,
  shared: OfficialSampleAsset[]
): OfficialSampleAsset[] {
  return shared.filter((asset) => {
    if (content.includes(asset.path)) return true;
    const base = asset.path.split("/").pop();
    return !!base && content.includes(base);
  });
}

async function downloadSharedAssets(
  entries: GithubContentEntry[]
): Promise<OfficialSampleAsset[]> {
  const files = entries.filter(isSharedAssetFile);
  if (!files.length) return [];
  return Promise.all(
    files.map(async (file) => {
      const res = await fetch(file.download_url!);
      if (!res.ok) {
        throw new Error(`Download asset ${file.name} failed (${res.status})`);
      }
      const path = `assets/${file.name}`;
      const bytes = new Uint8Array(await res.arrayBuffer());
      return {
        path,
        blob: bytesToBlob(bytes, mimeForAssetPath(path)),
      } satisfies OfficialSampleAsset;
    })
  );
}

async function downloadSamples(
  files: GithubContentEntry[],
  documentBaseUrl: string,
  sharedAssets: OfficialSampleAsset[]
): Promise<OfficialSample[]> {
  const samples = await Promise.all(
    files.map(async (file) => {
      const res = await fetch(file.download_url!);
      if (!res.ok) {
        throw new Error(`Download ${file.name} failed (${res.status})`);
      }
      if (isSvg3dxzFileName(file.name)) {
        const opened = await openSvg3dxzBytes(await res.arrayBuffer());
        return {
          name: packageDisplayName(file.name),
          content: opened.mainXml,
          // Empty base — assets are embedded in the package (may be empty).
          documentBaseUrl: "",
          packageAssets: opened.assets.map((a) => ({
            path: a.path,
            blob: bytesToBlob(a.bytes, mimeForAssetPath(a.path)),
          })),
        } satisfies OfficialSample;
      }
      const content = await res.text();
      return {
        name: file.name,
        content,
        documentBaseUrl,
        packageAssets: assetsReferencedByContent(content, sharedAssets),
      } satisfies OfficialSample;
    })
  );
  return samples.sort(sortSamples);
}

/** Prefer local `samples/draft-*` during vite dev (sibling svg3dx repo). */
async function fetchLocalSamples(): Promise<OfficialSample[] | null> {
  if (!import.meta.env.DEV) return null;
  try {
    const draft = OFFICIAL_SAMPLES_DRAFT;
    const listRes = await fetch(`/svg3dx-samples/?list=1&draft=${draft}`);
    if (!listRes.ok) return null;
    const entries = (await listRes.json()) as GithubContentEntry[];
    if (!Array.isArray(entries) || !entries.length) return null;
    const files = entries.filter(isSampleFile);
    if (!files.length) return null;

    let sharedAssets: OfficialSampleAsset[] = [];
    try {
      const assetsRes = await fetch(
        `/svg3dx-samples/?list=assets&draft=${draft}`
      );
      if (assetsRes.ok) {
        const assetEntries = (await assetsRes.json()) as GithubContentEntry[];
        if (Array.isArray(assetEntries)) {
          sharedAssets = await downloadSharedAssets(assetEntries);
        }
      }
    } catch {
      /* Loose samples can still try documentBaseUrl. */
    }

    return downloadSamples(
      files,
      `/svg3dx-samples/draft-${draft}/`,
      sharedAssets
    );
  } catch {
    return null;
  }
}

/** List and download sample documents for this Studio’s draft track. */
export async function fetchOfficialSamples(): Promise<OfficialSample[]> {
  const local = await fetchLocalSamples();
  if (local?.length) return local;

  const listRes = await fetch(SAMPLES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!listRes.ok) {
    throw new Error(
      `Official samples list failed (${listRes.status}) for ${SAMPLES_DIR}`
    );
  }

  const entries = (await listRes.json()) as GithubContentEntry[];
  if (!Array.isArray(entries)) {
    throw new Error("Official samples directory response invalid");
  }

  const files = entries.filter(isSampleFile);
  if (!files.length) {
    throw new Error(`Official samples directory empty (${SAMPLES_DIR})`);
  }

  let sharedAssets: OfficialSampleAsset[] = [];
  try {
    const assetsRes = await fetch(ASSETS_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (assetsRes.ok) {
      const assetEntries = (await assetsRes.json()) as GithubContentEntry[];
      if (Array.isArray(assetEntries)) {
        sharedAssets = await downloadSharedAssets(assetEntries);
      }
    }
  } catch {
    /* optional */
  }

  return downloadSamples(files, OFFICIAL_SAMPLES_BASE_URL, sharedAssets);
}

export function preferredSampleName(samples: OfficialSample[]): string {
  return (
    samples.find((s) => s.name === PREFERRED_SAMPLE)?.name ?? samples[0]?.name ?? ""
  );
}
