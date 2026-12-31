import { z } from "zod";
import { useFrontendTool } from "@copilotkit/vue/v2";
import { runStudioChatTool } from "@/chat/studioTools";

/**
 * Host-supplied gate for Studio tools. Return `{ ok: false, message }` to
 * refuse the call (Ask mode, confirmation, etc.); return `null` to allow it.
 */
export type StudioToolGuard = (
  name: string,
  args?: Record<string, unknown>
) => { ok: false; message: string } | null;

/** Register all Studio Copilot frontend tools (call once from setup). */
export function useStudioFrontendTools(options?: {
  guard?: StudioToolGuard;
}): void {
  async function run(
    name: string,
    args?: Record<string, unknown>
  ): Promise<string> {
    const blocked = options?.guard?.(name, args);
    if (blocked) return JSON.stringify(blocked);
    return JSON.stringify(await runStudioChatTool({ name, args }));
  }

  useFrontendTool({
    name: "list_files",
    description:
      "List all Studio documents. Use ONLY when the user asks which files exist or to find a file — not for editing the current document.",
    handler: async () => run("list_files"),
  });

  useFrontendTool({
    name: "create_file",
    description:
      "Create a new .svg3dx document in the file library (blank box template by default). Does not overwrite an existing name — on conflict returns conflictingId. Returns { id, name, route }. Call go_edit({ id }) or pass open:true to enter the editor. Prefer this over set_source when the user wants a new file.",
    parameters: z.object({
      name: z
        .string()
        .optional()
        .describe("File name, e.g. demo.svg3dx. Defaults to untitled.svg3dx"),
      open: z
        .boolean()
        .optional()
        .describe("If true, navigate to the new document edit page"),
      content: z
        .string()
        .optional()
        .describe("Optional initial SVG3DX XML; defaults to the blank template"),
    }),
    handler: async (args) => run("create_file", args),
  });

  useFrontendTool({
    name: "duplicate_file",
    description:
      "Copy an existing library document and its sidecar assets under a new id. Does not modify the source. Same-name conflicts fail (no silent overwrite). Returns { id, name, route }.",
    parameters: z.object({
      id: z.string().describe("Source document id from list_files"),
      name: z
        .string()
        .optional()
        .describe("Name for the copy; defaults to 'copy of …'"),
      open: z
        .boolean()
        .optional()
        .describe("If true, navigate to the duplicated document"),
    }),
    handler: async (args) => run("duplicate_file", args),
  });

  useFrontendTool({
    name: "import_file",
    description:
      "Import a user-uploaded .svg3dx / .svg3dxz into the file library (packages keep assets). Pass uploadId from context.pendingUploads after the user attaches a document in chat. For glb/png/etc sidecars use attach_document_asset instead. Optional content imports loose XML without an upload. Same-name conflicts fail. Returns { id, name, route }.",
    parameters: z.object({
      uploadId: z
        .string()
        .optional()
        .describe("Id from context.pendingUploads after a chat attachment"),
      name: z
        .string()
        .optional()
        .describe("Library file name; defaults to the upload / import.svg3dx"),
      open: z
        .boolean()
        .optional()
        .describe("If true, navigate to the imported document"),
      content: z
        .string()
        .optional()
        .describe("Loose SVG3DX XML when no uploadId (not for .svg3dxz packages)"),
    }),
    handler: async (args) => run("import_file", args),
  });

  useFrontendTool({
    name: "go_browse",
    description:
      "Navigate to the browse page. Use only when the user asks to leave the editor / see the file list.",
    handler: async () => run("go_browse"),
  });

  useFrontendTool({
    name: "go_edit",
    description:
      "Open another document by id. Use only when the user asks to switch files — not needed if already editing. Switching keeps other files' unsaved in-memory drafts.",
    parameters: z.object({
      id: z.string().describe("Document id from list_files / create_file"),
    }),
    handler: async ({ id }) => run("go_edit", { id }),
  });

  useFrontendTool({
    name: "rename_file",
    description: "Rename a document in the file list (not a content edit)",
    parameters: z.object({
      id: z.string().describe("Document id"),
      name: z.string().describe("New file name (e.g. demo.svg3dx)"),
    }),
    handler: async ({ id, name }) => run("rename_file", { id, name }),
  });

  useFrontendTool({
    name: "remove_file",
    description: "Delete a document from the Studio file list",
    parameters: z.object({
      id: z.string().describe("Document id"),
    }),
    handler: async ({ id }) => run("remove_file", { id }),
  });

  useFrontendTool({
    name: "get_edit_state",
    description:
      "Current editor snapshot (selection, panels, undo). Prefer context.edit when present; do not use this to scan other files.",
    handler: async () => run("get_edit_state"),
  });

  useFrontendTool({
    name: "get_source",
    description:
      "Read the ACTIVE document XML only. Use maxChars/offset for large files. Do not list other files first.",
    parameters: z.object({
      maxChars: z.number().optional().describe("Max characters to return"),
      offset: z.number().optional().describe("Start offset in source"),
    }),
    handler: async (args) => run("get_source", args),
  });

  useFrontendTool({
    name: "set_source",
    description:
      "Replace the entire document source XML. Prefer replace_in_source for small edits.",
    parameters: z.object({
      content: z.string().describe("Full svg3dx XML document"),
    }),
    handler: async ({ content }) => run("set_source", { content }),
  });

  useFrontendTool({
    name: "replace_in_source",
    description:
      "Find/replace raw XML. Do not use this to bind materials or to invent node markup; use assign_material, update_nodes, and add_child.",
    parameters: z.object({
      find: z.string().describe("Exact substring to find"),
      replace: z.string().describe("Replacement text"),
      all: z
        .boolean()
        .optional()
        .describe("Replace all occurrences (default false)"),
    }),
    handler: async (args) => run("replace_in_source", args),
  });

  useFrontendTool({
    name: "save_document",
    description: "Save the current document (File → Save)",
    handler: async () => run("save_document"),
  });

  useFrontendTool({
    name: "undo",
    description: "Undo the last document edit",
    handler: async () => run("undo"),
  });

  useFrontendTool({
    name: "redo",
    description: "Redo the last undone document edit",
    handler: async () => run("redo"),
  });

  useFrontendTool({
    name: "format_document",
    description: "Format the document XML (File → Format)",
    handler: async () => run("format_document"),
  });

  useFrontendTool({
    name: "optimize_document",
    description: "Optimize the document (remove unused nodes/attrs)",
    handler: async () => run("optimize_document"),
  });

  useFrontendTool({
    name: "export_document",
    description: "Download the current document as .svg3dx",
    handler: async () => run("export_document"),
  });

  useFrontendTool({
    name: "export_package",
    description: "Download the document as a .svg3dxz package with assets",
    handler: async () => run("export_package"),
  });

  useFrontendTool({
    name: "get_selection",
    description: "Get the currently selected tree node",
    handler: async () => run("get_selection"),
  });

  useFrontendTool({
    name: "select_node",
    description:
      "Select a node by handle from list_nodes / find_node_by_id, or clear selection with path null",
    parameters: z.object({
      path: z
        .string()
        .nullable()
        .describe("Handle such as defs:head.0 or model:solid-view.0, or null to clear"),
    }),
    handler: async ({ path }) => run("select_node", { path }),
  });

  useFrontendTool({
    name: "read_node_attrs",
    description:
      "Read XML attributes of a node. Pass a handle from list_nodes or find_node_by_id. text, label, and dimension also return the caption body as text.",
    parameters: z.object({
      path: z.string().describe("Node handle, e.g. defs:head.0"),
    }),
    handler: async ({ path }) => run("read_node_attrs", { path }),
  });

  useFrontendTool({
    name: "update_node_attrs",
    description:
      "Update XML attributes on one handle. Empty string removes an optional attribute; required attrs write their insertDefault (same as the Inspector). For text, label, and dimension, updates.text writes the single-line caption body. Changing id on material/texture/top-level defs group rewrites document refs — prefer rename_node_id for clarity. For materials use assign_material. For several nodes use update_nodes (one undo; batch cannot rename material/texture/model ids).",
    parameters: z.object({
      path: z.string().describe("Node handle from list_nodes"),
      updates: z
        .record(z.string())
        .describe("Attribute map, e.g. { id: 'box1', length: '120' }. Use text for a label, dimension, or s3dx:text caption."),
    }),
    handler: async ({ path, updates }) =>
      run("update_node_attrs", { path, updates }),
  });

  useFrontendTool({
    name: "add_group",
    description: "Add an empty group under defs (tree Add → Group)",
    handler: async () => run("add_group"),
  });

  useFrontendTool({
    name: "add_model",
    description: "Add a new model (tree Add → Model)",
    handler: async () => run("add_model"),
  });

  useFrontendTool({
    name: "add_material",
    description: "Add a new material (tree Add → Material)",
    handler: async () => run("add_material"),
  });

  useFrontendTool({
    name: "add_texture",
    description:
      "Add a new document texture under s3dx:textures (tree Add → Texture). Returns { id, handle }. Configure with update_node_attrs (fn, href for image, …). Call get_node_schema('texture') for parameters.",
    handler: async () => run("add_texture"),
  });

  useFrontendTool({
    name: "add_root_animate",
    description: "Add a root-level animate element",
    handler: async () => run("add_root_animate"),
  });

  useFrontendTool({
    name: "add_style_category",
    description: "Add an empty CSS style category",
    handler: async () => run("add_style_category"),
  });

  useFrontendTool({
    name: "add_child",
    description:
      "Add a child into a definition group and return its handle. Pass attrs so the node is created with those parameters (one undo). kind: group|locator|box|cylinder|sphere|cone|torus|wedge|pyramid|prism|sector-cylinder|line|arc|path|text|label|dimension|section|extrude|revolve|loft|sweep|pipe|gltf|svg3dx|bool-*|if|if-not|loop-*|animate|animateTransform. label and dimension accept attrs.text for the caption. Dimension form selects linear|diameter|radius|angle|arc; a selected solid can supply measure points. Call get_node_schema(kind) for parameters. gltf requires href.",
    parameters: z.object({
      parentGroupId: z
        .string()
        .optional()
        .describe("Parent group id. Optional when parentPath is the group handle"),
      parentPath: z
        .string()
        .optional()
        .describe("Parent handle from list_nodes, e.g. defs:head"),
      kind: z.string().describe("Child kind"),
      href: z.string().optional().describe("Required for gltf asset href"),
      attrs: z
        .record(z.string())
        .optional()
        .describe("Attributes applied at insert, e.g. { radius: '12', id: 'nose' }. Use text for a caption body."),
    }),
    handler: async (args) => run("add_child", args),
  });

  useFrontendTool({
    name: "add_use",
    description: "Add a <use> into a model (defaults to active model)",
    parameters: z.object({
      href: z.string().optional().describe("use href, e.g. #group-id"),
      modelId: z.string().optional().describe("Target model id"),
    }),
    handler: async (args) => run("add_use", args),
  });

  useFrontendTool({
    name: "insert_at_path",
    description:
      "Insert a child under a handle (section, bool, sweep, group, or any parent) and return the new handle. Pass attrs to set parameters in the same undo. kind includes label and dimension; attrs.text sets the caption. Dimension form chooses the insert snippet.",
    parameters: z.object({
      parentPath: z.string().describe("Parent handle"),
      kind: z.string().describe("Insert kind (same as add_child, plus svg-path/circle/rect/ellipse/polygon/text)"),
      href: z.string().optional().describe("Required for gltf"),
      attrs: z
        .record(z.string())
        .optional()
        .describe("Attributes applied to the new element"),
    }),
    handler: async (args) => run("insert_at_path", args),
  });

  useFrontendTool({
    name: "delete_at_path",
    description: "Delete the node at a tree path (group/model/material/style/element)",
    parameters: z.object({
      path: z.string().describe("Tree path to delete"),
    }),
    handler: async ({ path }) => run("delete_at_path", { path }),
  });

  useFrontendTool({
    name: "list_nodes",
    description:
      "List nodes in the active document. Each node has a handle to pass to read/write/select tools. role=definition is the editable element under defs; role=instance is an s3dx:use in a model. text, label, and dimension include the caption body as text. scope=materials includes materials and textures; scope=textures is textures only. Prefer the xml id once the node has one. Index handles such as defs:main.7 expire after an insert, delete, or move of an earlier sibling.",
    parameters: z.object({
      scope: z
        .enum(["all", "definitions", "instances", "materials", "textures"])
        .optional()
        .describe("Filter. Default all. materials includes textures"),
      kind: z.string().optional().describe("Element kind, e.g. sphere or use"),
      limit: z.number().optional().describe("Max nodes to return (default 300)"),
    }),
    handler: async (args) => run("list_nodes", args),
  });

  useFrontendTool({
    name: "find_node_by_id",
    description:
      "Find elements whose xml id matches. Returns the definition handle and the model instances that display it. Ids stay valid across structural edits; re-query with this after an insert or delete instead of reusing an index handle.",
    parameters: z.object({
      id: z.string().describe("XML id, e.g. nose"),
    }),
    handler: async ({ id }) => run("find_node_by_id", { id }),
  });

  useFrontendTool({
    name: "get_node_schema",
    description:
      "Machine-readable parameters for a node kind: type, required, insertDefault (value written on insert), whenOmitted (evaluator value when absent), min/max/minCount, enum values, and onInvalid. kind=list returns every kind. kind=shared returns id, class, style, fill, material, opacity, and s3dx:transform. kind=transform or s3dx:transform returns the placement attribute: matrix or T·R·S with R = Rz·Ry·Rx, local versus world. World is Z-up; XY is the ground plane.",
    parameters: z.object({
      kind: z.string().describe("Kind such as prism, use, shared, s3dx:transform, or list"),
    }),
    handler: async ({ kind }) => run("get_node_schema", { kind }),
  });

  useFrontendTool({
    name: "get_material",
    description:
      "Effective material for a handle or xml id: the reference that actually wins (attribute, class, inline, or ancestor), the resolved built-in or document material, and whether an invalid reference fell back to default.",
    parameters: z.object({
      handle: z.string().describe("Node handle or xml id"),
    }),
    handler: async ({ handle }) => run("get_material", { handle }),
  });

  useFrontendTool({
    name: "assign_material",
    description:
      "Bind a material without guessing the reference syntax. Built-in keywords (steel, plastic, …) are written as material=\"steel\". Document material ids are written as material=\"url(#id)\". Returns the effective material and whether it fell back to default. Empty materialId clears the attribute.",
    parameters: z.object({
      handle: z.string().describe("Node handle or xml id"),
      materialId: z
        .string()
        .describe("Built-in keyword, document id, or url(#id). Empty string clears"),
    }),
    handler: async ({ handle, materialId }) =>
      run("assign_material", { handle, materialId }),
  });

  useFrontendTool({
    name: "update_nodes",
    description:
      "Update attributes on several handles in one undo. Invalid handles, unknown attributes, and bad material references fail the whole batch with no write. Material values are canonicalized the same way as assign_material. Cannot rename material/texture/model ids — use rename_node_id. For insert, delete, and move together, use edit_document. Do not reuse an index handle after a structural edit.",
    parameters: z.object({
      edits: z
        .array(
          z.object({
            handle: z.string().describe("Node handle or xml id"),
            updates: z.record(z.string()).describe("Attribute map. Empty string removes. Use text for a caption body"),
          })
        )
        .describe("Edits applied together"),
    }),
    handler: async ({ edits }) => run("update_nodes", { edits }),
  });

  useFrontendTool({
    name: "rename_node_id",
    description:
      "Rename a node's xml id and rewrite document references when needed (material maps / texture refs / top-level defs group hrefs). Prefer this over update_node_attrs for identity changes. Do not use update_nodes or edit_document.update for material/texture/model id renames.",
    parameters: z.object({
      handle: z.string().describe("Node handle or xml id from list_nodes"),
      newId: z.string().describe("New unique xml id"),
    }),
    handler: async ({ handle, newId }) =>
      run("rename_node_id", { handle, newId }),
  });

  useFrontendTool({
    name: "duplicate_node",
    description:
      "Clone a tree node as the next sibling with remapped ids (same as Duplicate in the tree). Works for defs children, models, materials, textures, and animations when the path is duplicable.",
    parameters: z.object({
      path: z.string().describe("Source node handle to duplicate"),
    }),
    handler: async ({ path }) => run("duplicate_node", { path }),
  });

  useFrontendTool({
    name: "copy_node",
    description:
      "Copy a node into the Studio node clipboard (does not change the document). Follow with paste_node.",
    parameters: z.object({
      path: z.string().describe("Node handle to copy"),
    }),
    handler: async ({ path }) => run("copy_node", { path }),
  });

  useFrontendTool({
    name: "cut_node",
    description:
      "Cut a node into the Studio clipboard and remove it from the document (one undo). Follow with paste_node.",
    parameters: z.object({
      path: z.string().describe("Node handle to cut"),
    }),
    handler: async ({ path }) => run("cut_node", { path }),
  });

  useFrontendTool({
    name: "paste_node",
    description:
      "Paste the Studio node clipboard as a child of path (or the current selection when path is omitted). Ids are remapped on paste.",
    parameters: z.object({
      path: z
        .string()
        .nullable()
        .optional()
        .describe("Paste target handle, or omit/null to use the current selection"),
    }),
    handler: async (args) => run("paste_node", args),
  });

  useFrontendTool({
    name: "list_document_assets",
    description:
      "List sidecar assets for the active document (path + origin: package|external). Use before wiring texture href or gltf href.",
    handler: async () => run("list_document_assets"),
  });

  useFrontendTool({
    name: "attach_document_asset",
    description:
      "Attach a chat-uploaded sidecar (glb/gltf/bin/png/jpg/jpeg/webp/ktx2) next to the active document. Pass uploadId from context.pendingUploads where kind=asset. Returns the relative path to use as texture href or gltf href. For .svg3dx/.svg3dxz use import_file.",
    parameters: z.object({
      uploadId: z.string().describe("Id from context.pendingUploads (kind=asset)"),
      path: z
        .string()
        .optional()
        .describe("Relative path under the document, e.g. assets/albedo.png. Defaults to assets/<filename>"),
      name: z
        .string()
        .optional()
        .describe("Override file name used for the default path"),
    }),
    handler: async (args) => run("attach_document_asset", args),
  });

  useFrontendTool({
    name: "validate_document",
    description:
      "Read-only check of the active document. The tool's ok means the call ran. documentValid is true only when errorCount is 0. Each issue has handle, attribute, code, severity, message, and fix. repairs is an edit_document ops array for every error that has a concrete attribute write (such as material.bare-document-id → url(#id)); it is not applied. id.missing is an info and stays off that list, with its own issue.repair. capture_preview uses the same documentValid and repairs fields.",
    handler: async () => run("validate_document"),
  });

  useFrontendTool({
    name: "ensure_node_ids",
    description:
      "Write a document-unique id on every node that lacks one, as one undo. Indexes do not move. Use this when a node has no id so later edits can address it by id.",
    handler: async () => run("ensure_node_ids"),
  });

  useFrontendTool({
    name: "edit_document",
    description:
      "Apply insert, update, delete, move, assign_material, and ensure_ids as one transaction. Any error writes nothing. Success is one undo. New nodes get an id; set attrs.id when a later op in the same transaction must refer to the new node. Index handles must be bound before a structural op. A shifted index returns handle.stale instead of editing another node.",
    parameters: z.object({
      ops: z
        .array(
          z.object({
            op: z.enum([
              "ensure_ids",
              "insert",
              "update",
              "delete",
              "move",
              "assign_material",
            ]),
            parent: z.string().optional().describe("insert/move destination handle or id"),
            handle: z.string().optional().describe("Target handle or xml id"),
            kind: z.string().optional().describe("insert kind"),
            href: z.string().optional().describe("gltf or use href"),
            materialId: z.string().optional().describe("assign_material value"),
            attrs: z.record(z.string()).optional().describe("Attributes for insert. Use text for a caption body"),
            updates: z.record(z.string()).optional().describe("Attributes for update. Use text for a caption body"),
          })
        )
        .describe("Ops committed together, or not at all"),
    }),
    handler: async ({ ops }) => run("edit_document", { ops }),
  });

  useFrontendTool({
    name: "capture_preview",
    description:
      "JPEG of the active viewport. view=current keeps the camera; front, side, top, and iso frame the model and then restore it. The tool's ok means the picture was captured. documentValid, documentErrors, and repairs match validate_document and are not applied. runtimeWarnings are evaluator messages only and do not include material-reference fallback.",
    parameters: z.object({
      view: z
        .enum(["current", "front", "side", "top", "iso"])
        .optional()
        .describe("Camera. Default current"),
    }),
    handler: async (args) => run("capture_preview", args),
  });

  useFrontendTool({
    name: "set_panel",
    description:
      "Show/hide editor panels (View menu): model, source, animTools, smartToolbar, nodeParams",
    parameters: z.object({
      panel: z.enum([
        "model",
        "source",
        "animTools",
        "smartToolbar",
        "nodeParams",
      ]),
      visible: z.boolean(),
    }),
    handler: async (args) => run("set_panel", args),
  });
}
