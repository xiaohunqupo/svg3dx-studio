import { describe, expect, it } from "vitest";
import {
  libraryGltfPreviewsForAsset,
  planBrowserImport,
} from "@/utils/browserFileImport";
import { isGltfFileName } from "@/utils/documentAssets";
import {
  gltfExternalUris,
  standaloneGltfPreviewUrl,
} from "@/utils/gltfSidecarRefs";
import type { StudioDocument } from "@/repos/types";

function item(
  name: string,
  relativePath: string,
  content = "gltf"
): { file: File; relativePath: string } {
  return {
    file: new File([content], name),
    relativePath,
  };
}

function gltfJson(uris: { buffers?: string[]; images?: string[] }): string {
  return JSON.stringify({
    asset: { version: "2.0" },
    buffers: (uris.buffers ?? []).map((uri) => ({ uri, byteLength: 4 })),
    images: (uris.images ?? []).map((uri) => ({ uri })),
  });
}

describe("planBrowserImport standalone glTF", () => {
  it("opens unmatched .glb / .gltf as preview items", () => {
    const planned = planBrowserImport([
      item("bunny.glb", "bunny.glb"),
      item("scene.gltf", "pack/scene.gltf"),
    ]);
    expect(planned.docs).toEqual([]);
    expect(planned.gltfPreviews.map((p) => p.displayName).sort()).toEqual([
      "bunny.glb",
      "scene.gltf",
    ]);
    expect(planned.assets.filter((a) => isGltfFileName(a.file.name))).toEqual(
      []
    );
  });

  it("still attaches glTF sidecars when a recipe is in the same drop", () => {
    const planned = planBrowserImport([
      item(
        "box.svg3dx",
        "pack/box.svg3dx",
        `<svg xmlns:s3dx="urn:s3dx:draft:0.2"><s3dx:box/></svg>`
      ),
      item("bunny.glb", "pack/bunny.glb"),
    ]);
    expect(planned.docs).toHaveLength(1);
    expect(planned.gltfPreviews).toEqual([]);
    expect(planned.assets).toHaveLength(1);
    expect(planned.assets[0]?.targetDocRelativePaths).toEqual([
      "pack/box.svg3dx",
    ]);
  });

  it("stores .gltf companion buffers on the preview item", () => {
    const planned = planBrowserImport([
      item("scene.gltf", "models/scene.gltf"),
      item("scene.bin", "models/scene.bin"),
    ]);
    expect(planned.gltfPreviews).toHaveLength(1);
    expect(planned.assets).toHaveLength(1);
    expect(planned.assets[0]?.file.name).toBe("scene.bin");
    expect(planned.assets[0]?.targetDocRelativePaths).toEqual([
      "models/scene.gltf",
    ]);
    expect(planned.assets[0]?.assetHref).toBe("scene.bin");
  });

  it("leaves companions unmatched when several previews share a folder", () => {
    const planned = planBrowserImport([
      item("scene.gltf", "models/scene.gltf"),
      item("other.gltf", "models/other.gltf"),
      item("scene.bin", "models/scene.bin"),
    ]);
    expect(planned.gltfPreviews).toHaveLength(2);
    expect(planned.assets[0]?.targetDocRelativePaths).toEqual([]);
  });
});

describe("library glTF preview sidecar target", () => {
  const files: StudioDocument[] = [
    {
      id: "doc",
      name: "box.svg3dx",
      content: "",
      updatedAt: 0,
      meta: { browseFolder: "models" },
    },
    {
      id: "scene",
      name: "scene.gltf",
      content: "",
      updatedAt: 0,
      meta: { browseFolder: "models" },
    },
    {
      id: "other",
      name: "other.gltf",
      content: "",
      updatedAt: 0,
      meta: { browseFolder: "models" },
    },
  ];
  const uris = new Map<string, string[]>([
    ["scene", ["scene.bin", "textures/albedo.png"]],
    ["other", ["other.bin"]],
  ]);

  it("sends a referenced companion to the preview that loads it", () => {
    expect(
      libraryGltfPreviewsForAsset(files, "models/scene.bin", uris)
    ).toEqual({
      ids: ["scene"],
      href: "scene.bin",
    });
  });

  it("does not give a document texture to a same-folder preview", () => {
    expect(
      libraryGltfPreviewsForAsset(files, "models/metal.png", uris)
    ).toBeNull();
  });

  it("matches a nested texture URI on the preview that references it", () => {
    expect(
      libraryGltfPreviewsForAsset(files, "models/textures/albedo.png", uris)
    ).toEqual({
      ids: ["scene"],
      href: "textures/albedo.png",
    });
  });

  it("does not claim a sidecar from another folder", () => {
    expect(libraryGltfPreviewsForAsset(files, "scene.bin", uris)).toBeNull();
  });

  it("keeps a nested preview href relative to that preview folder", () => {
    const rootPreview: StudioDocument[] = [
      {
        id: "root",
        name: "scene.gltf",
        content: "",
        updatedAt: 0,
      },
    ];
    expect(
      libraryGltfPreviewsForAsset(
        rootPreview,
        "models/metal.png",
        new Map([["root", ["metal.png"]]])
      )
    ).toBeNull();
  });
});

describe("glTF sidecar URI scan", () => {
  it("reads external buffer and image URIs from a .gltf file", () => {
    const encoded = new TextEncoder().encode(
      gltfJson({
        buffers: ["./scene.bin"],
        images: ["textures/albedo.png"],
      })
    );
    const bytes = encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength
    );
    expect(gltfExternalUris("scene.gltf", bytes)).toEqual([
      "scene.bin",
      "textures/albedo.png",
    ]);
  });

  it("opens the model blob and ignores a companion blob", () => {
    expect(
      standaloneGltfPreviewUrl("scene.gltf", {
        "scene.bin": "blob:bin",
        "scene.gltf": "blob:gltf",
      })
    ).toBe("blob:gltf");
    expect(
      standaloneGltfPreviewUrl("scene.gltf", { "scene.bin": "blob:bin" })
    ).toBe("");
  });
});

describe("glTF preview items are not editable documents", () => {
  it("treats .glb / .gltf names as preview-only", () => {
    expect(isGltfFileName("bunny.glb")).toBe(true);
    expect(isGltfFileName("scene.gltf")).toBe(true);
    expect(isGltfFileName("box.svg3dx")).toBe(false);
  });
});
