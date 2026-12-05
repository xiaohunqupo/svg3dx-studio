import {
  getStudioEditBridge,
  isEditBridgeError,
  requireEditBridge,
  type StudioEditBridge,
  type StudioEditToolResult,
} from "@/chat/editBridge";
import { consumeChatUpload } from "@/chat/chatUploads";
import { getNodeSchema } from "@/chat/documentQuery";
import type { DocumentOp } from "@/chat/documentEdits";
import { normalizePreviewView } from "@/chat/capturePreview";
import { useStudioNavigation } from "@/composables/useStudioNavigation";
import {
  FileNameConflictError,
  useFilesStore,
} from "@/stores/files";
import type { StudioDocument } from "@/repos/types";
import type { AddChildKind } from "@/types/file";

export type StudioChatToolName =
  | "list_files"
  | "create_file"
  | "duplicate_file"
  | "import_file"
  | "go_browse"
  | "go_edit"
  | "rename_file"
  | "remove_file"
  | "get_edit_state"
  | "get_source"
  | "set_source"
  | "replace_in_source"
  | "save_document"
  | "undo"
  | "redo"
  | "format_document"
  | "optimize_document"
  | "export_document"
  | "export_package"
  | "get_selection"
  | "select_node"
  | "read_node_attrs"
  | "update_node_attrs"
  | "add_group"
  | "add_model"
  | "add_material"
  | "add_texture"
  | "add_root_animate"
  | "add_style_category"
  | "add_child"
  | "add_use"
  | "insert_at_path"
  | "delete_at_path"
  | "set_panel"
  | "list_nodes"
  | "find_node_by_id"
  | "get_node_schema"
  | "get_material"
  | "assign_material"
  | "update_nodes"
  | "rename_node_id"
  | "duplicate_node"
  | "copy_node"
  | "cut_node"
  | "paste_node"
  | "list_document_assets"
  | "attach_document_asset"
  | "validate_document"
  | "ensure_node_ids"
  | "edit_document"
  | "capture_preview";

export type StudioChatToolCall = {
  name: string;
  args?: Record<string, unknown>;
};

export type StudioChatToolResult = {
  ok: boolean;
  message: string;
  data?: unknown;
};

function str(args: Record<string, unknown>, key: string): string {
  return String(args[key] ?? "").trim();
}

function bool(
  args: Record<string, unknown>,
  key: string,
  fallback = false
): boolean {
  const v = args[key];
  if (typeof v === "boolean") return v;
  if (v === "true" || v === 1 || v === "1") return true;
  if (v === "false" || v === 0 || v === "0") return false;
  return fallback;
}

function num(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function asEdits(
  raw: unknown
): { handle: string; updates: Record<string, string> }[] | null {
  if (!Array.isArray(raw)) return null;
  const out: { handle: string; updates: Record<string, string> }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const rec = item as Record<string, unknown>;
    const handle = String(rec.handle ?? rec.path ?? rec.id ?? rec.nodeId ?? "").trim();
    const updates = asStringRecord(rec.updates);
    if (!handle || !updates || !Object.keys(updates).length) return null;
    out.push({ handle, updates });
  }
  return out;
}

function asOps(raw: unknown): DocumentOp[] | null {
  if (!Array.isArray(raw)) return null;
  const ops: DocumentOp[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") return null;
    const rec = item as Record<string, unknown>;
    const op = String(rec.op ?? "").trim();
    if (op === "ensure_ids") {
      ops.push({ op: "ensure_ids" });
      continue;
    }
    if (op === "insert") {
      const parent = String(rec.parent ?? rec.parentPath ?? rec.handle ?? "").trim();
      const kind = String(rec.kind ?? "").trim();
      if (!parent || !kind) return null;
      const attrs = rec.attrs === undefined ? undefined : asStringRecord(rec.attrs);
      if (rec.attrs !== undefined && !attrs) return null;
      const href = String(rec.href ?? "").trim();
      ops.push({
        op: "insert",
        parent,
        kind,
        ...(attrs ? { attrs } : {}),
        ...(href ? { href } : {}),
      });
      continue;
    }
    if (op === "update") {
      const handle = String(rec.handle ?? rec.path ?? rec.id ?? "").trim();
      const updates = asStringRecord(rec.updates);
      if (!handle || !updates || !Object.keys(updates).length) return null;
      ops.push({ op: "update", handle, updates });
      continue;
    }
    if (op === "delete") {
      const handle = String(rec.handle ?? rec.path ?? rec.id ?? "").trim();
      if (!handle) return null;
      ops.push({ op: "delete", handle });
      continue;
    }
    if (op === "move") {
      const handle = String(rec.handle ?? rec.path ?? rec.id ?? "").trim();
      const parent = String(rec.parent ?? rec.parentPath ?? "").trim();
      if (!handle || !parent) return null;
      ops.push({ op: "move", handle, parent });
      continue;
    }
    if (op === "assign_material") {
      const handle = String(rec.handle ?? rec.path ?? rec.id ?? "").trim();
      if (!handle) return null;
      if (rec.materialId === undefined && rec.material === undefined) return null;
      ops.push({
        op: "assign_material",
        handle,
        materialId: String(rec.materialId ?? rec.material ?? ""),
      });
      continue;
    }
    return null;
  }
  return ops;
}

function asStringRecord(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k !== "string" || !k.trim()) continue;
    out[k] = v == null ? "" : String(v);
  }
  return out;
}

async function withEditBridge(
  run: (bridge: StudioEditBridge) => StudioEditToolResult | Promise<StudioEditToolResult>
): Promise<StudioChatToolResult> {
  const bridge = requireEditBridge();
  if (isEditBridgeError(bridge)) return bridge;
  return run(bridge);
}

function fileRef(doc: StudioDocument): { id: string; name: string; route: string } {
  return { id: doc.id, name: doc.name, route: `/edit/${doc.id}` };
}

function nameConflictResult(err: FileNameConflictError): StudioChatToolResult {
  return {
    ok: false,
    message: err.message,
    data: {
      conflictingId: err.conflictingId,
      conflictingName: err.conflictingName,
    },
  };
}

async function maybeOpenFile(
  files: ReturnType<typeof useFilesStore>,
  nav: ReturnType<typeof useStudioNavigation>,
  doc: StudioDocument,
  open: boolean
): Promise<void> {
  if (!open) return;
  await files.select(doc.id);
  nav.goEdit(doc.id);
}

/** Run a frontend tool requested by the CopilotKit agent. */
export async function runStudioChatTool(
  call: StudioChatToolCall
): Promise<StudioChatToolResult> {
  const nav = useStudioNavigation();
  const files = useFilesStore();
  const name = call.name as StudioChatToolName;
  const args = call.args ?? {};

  switch (name) {
    case "go_browse": {
      nav.goBrowse();
      return { ok: true, message: "navigated:browse" };
    }
    case "go_edit": {
      const id = str(args, "id") || files.activeId || "";
      if (!id) return { ok: false, message: "missing file id" };
      if (!files.files.some((f) => f.id === id)) {
        return { ok: false, message: `file not found: ${id}` };
      }
      await files.select(id);
      nav.goEdit(id);
      return { ok: true, message: `navigated:edit:${id}` };
    }
    case "list_files": {
      const list = files.files.map((f) => ({
        id: f.id,
        name: f.name,
        dirty: !!f.dirty,
      }));
      return { ok: true, message: `files:${list.length}`, data: list };
    }
    case "create_file": {
      try {
        const doc = await files.createDocument({
          name: str(args, "name") || undefined,
          content:
            typeof args.content === "string" && args.content.trim()
              ? String(args.content)
              : undefined,
          select: false,
        });
        await maybeOpenFile(files, nav, doc, bool(args, "open", false));
        return {
          ok: true,
          message: `created:${doc.id}`,
          data: fileRef(doc),
        };
      } catch (e) {
        if (e instanceof FileNameConflictError) return nameConflictResult(e);
        return {
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }
    case "duplicate_file": {
      const id = str(args, "id");
      if (!id) return { ok: false, message: "missing file id" };
      try {
        const doc = await files.duplicateDocument(id, {
          name: str(args, "name") || undefined,
          select: false,
        });
        await maybeOpenFile(files, nav, doc, bool(args, "open", false));
        return {
          ok: true,
          message: `duplicated:${doc.id}`,
          data: fileRef(doc),
        };
      } catch (e) {
        if (e instanceof FileNameConflictError) return nameConflictResult(e);
        return {
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }
    case "import_file": {
      const uploadId = str(args, "uploadId");
      const contentArg =
        typeof args.content === "string" ? String(args.content) : "";
      if (!uploadId && !contentArg.trim()) {
        return {
          ok: false,
          message:
            "missing uploadId or content — attach a .svg3dx/.svg3dxz in chat (see pendingUploads) or pass XML content",
        };
      }
      try {
        let doc: StudioDocument;
        if (uploadId) {
          const upload = consumeChatUpload(uploadId);
          if (!upload) {
            return { ok: false, message: `upload not found: ${uploadId}` };
          }
          if (upload.kind === "other") {
            return {
              ok: false,
              message: `unsupported upload type: ${upload.name}`,
            };
          }
          doc = await files.importDocument({
            name: str(args, "name") || upload.name,
            bytes: upload.bytes,
            select: false,
          });
        } else {
          doc = await files.importDocument({
            name: str(args, "name") || "import.svg3dx",
            content: contentArg,
            select: false,
          });
        }
        await maybeOpenFile(files, nav, doc, bool(args, "open", false));
        return {
          ok: true,
          message: `imported:${doc.id}`,
          data: fileRef(doc),
        };
      } catch (e) {
        if (e instanceof FileNameConflictError) return nameConflictResult(e);
        return {
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }
    case "rename_file": {
      const id = str(args, "id") || files.activeId || "";
      const newName = str(args, "name");
      if (!id) return { ok: false, message: "missing file id" };
      if (!newName) return { ok: false, message: "missing name" };
      if (!files.files.some((f) => f.id === id)) {
        return { ok: false, message: `file not found: ${id}` };
      }
      try {
        await files.rename(id, newName);
        const renamed = files.getById(id);
        return {
          ok: true,
          message: `renamed:${id}`,
          data: {
            id,
            name: renamed?.name ?? newName,
            route: `/edit/${id}`,
          },
        };
      } catch (e) {
        if (e instanceof FileNameConflictError) return nameConflictResult(e);
        return {
          ok: false,
          message: e instanceof Error ? e.message : String(e),
        };
      }
    }
    case "remove_file": {
      const id = str(args, "id");
      if (!id) return { ok: false, message: "missing file id" };
      if (!files.files.some((f) => f.id === id)) {
        return { ok: false, message: `file not found: ${id}` };
      }
      await files.remove(id);
      return { ok: true, message: `removed:${id}` };
    }
    case "get_edit_state": {
      const bridge = getStudioEditBridge();
      const active = files.activeFile;
      if (!bridge) {
        return {
          ok: true,
          message: "browse",
          data: {
            page: "browse",
            activeFile: active
              ? { id: active.id, name: active.name, dirty: !!active.dirty }
              : null,
            fileCount: files.files.length,
            hint: "Call list_files only if the user needs the full library",
          },
        };
      }
      return {
        ok: true,
        message: "edit",
        data: {
          page: "edit",
          activeFile: active
            ? { id: active.id, name: active.name, dirty: !!active.dirty }
            : null,
          ...bridge.getSnapshot(),
        },
      };
    }
    case "get_source":
      return withEditBridge((bridge) => {
        const data = bridge.getSource({
          maxChars: num(args, "maxChars"),
          offset: num(args, "offset"),
        });
        return { ok: true, message: `source:${data.length}`, data };
      });
    case "set_source": {
      const content = String(args.content ?? "");
      if (!content.trim()) return { ok: false, message: "missing content" };
      return withEditBridge((bridge) => bridge.setSource(content));
    }
    case "replace_in_source": {
      const find = String(args.find ?? "");
      if (!find) return { ok: false, message: "missing find" };
      return withEditBridge((bridge) =>
        bridge.replaceInSource({
          find,
          replace: String(args.replace ?? ""),
          all: bool(args, "all", false),
        })
      );
    }
    case "save_document":
      return withEditBridge((bridge) => bridge.save());
    case "undo":
      return withEditBridge((bridge) => bridge.undo());
    case "redo":
      return withEditBridge((bridge) => bridge.redo());
    case "format_document":
      return withEditBridge((bridge) => bridge.format());
    case "optimize_document":
      return withEditBridge((bridge) => bridge.optimize());
    case "export_document":
      return withEditBridge((bridge) => bridge.exportDocument());
    case "export_package":
      return withEditBridge((bridge) => bridge.exportPackage());
    case "get_selection":
      return withEditBridge((bridge) => bridge.getSelection());
    case "select_node": {
      const pathRaw = args.path;
      const path =
        pathRaw === null || pathRaw === undefined
          ? null
          : String(pathRaw).trim() || null;
      return withEditBridge((bridge) => bridge.selectPath(path));
    }
    case "read_node_attrs": {
      const path = str(args, "path");
      if (!path) return { ok: false, message: "missing path" };
      return withEditBridge((bridge) => bridge.readNodeAttrs(path));
    }
    case "update_node_attrs": {
      const path = str(args, "path");
      if (!path) return { ok: false, message: "missing path" };
      const updates = asStringRecord(args.updates);
      if (!updates || !Object.keys(updates).length) {
        return { ok: false, message: "missing updates object" };
      }
      return withEditBridge((bridge) => bridge.updateNodeAttrs(path, updates));
    }
    case "add_group":
      return withEditBridge((bridge) => bridge.addGroup());
    case "add_model":
      return withEditBridge((bridge) => bridge.addModel());
    case "add_material":
      return withEditBridge((bridge) => bridge.addMaterial());
    case "add_texture":
      return withEditBridge((bridge) => bridge.addTexture());
    case "add_root_animate":
      return withEditBridge((bridge) => bridge.addRootAnimate());
    case "add_style_category":
      return withEditBridge((bridge) => bridge.addStyleCategory());
    case "add_child": {
      const parentGroupId = str(args, "parentGroupId");
      const parentPath = str(args, "parentPath") || str(args, "handle");
      const kind = str(args, "kind") as AddChildKind;
      if (!parentGroupId && !parentPath) {
        return { ok: false, message: "missing parent handle" };
      }
      if (!kind) return { ok: false, message: "missing kind" };
      if (args.attrs !== undefined && !asStringRecord(args.attrs)) {
        return { ok: false, message: "attrs must be a string map" };
      }
      return withEditBridge((bridge) =>
        bridge.addChild({
          parentGroupId: parentGroupId || undefined,
          parentPath,
          kind,
          href: str(args, "href") || undefined,
          attrs: asStringRecord(args.attrs) ?? undefined,
        })
      );
    }
    case "add_use":
      return withEditBridge((bridge) =>
        bridge.addUse({
          href: str(args, "href") || undefined,
          modelId: str(args, "modelId") || undefined,
        })
      );
    case "insert_at_path": {
      const parentPath = str(args, "parentPath") || str(args, "handle");
      const kind = str(args, "kind");
      if (!parentPath) return { ok: false, message: "missing parentPath" };
      if (!kind) return { ok: false, message: "missing kind" };
      if (args.attrs !== undefined && !asStringRecord(args.attrs)) {
        return { ok: false, message: "attrs must be a string map" };
      }
      return withEditBridge((bridge) =>
        bridge.insertAtPath({
          parentPath,
          kind,
          href: str(args, "href") || undefined,
          attrs: asStringRecord(args.attrs) ?? undefined,
        })
      );
    }
    case "delete_at_path": {
      const path = str(args, "path");
      if (!path) return { ok: false, message: "missing path" };
      return withEditBridge((bridge) => bridge.deleteAtPath(path));
    }
    case "list_nodes": {
      const scope = str(args, "scope") || "all";
      if (
        scope !== "all" &&
        scope !== "definitions" &&
        scope !== "instances" &&
        scope !== "materials" &&
        scope !== "textures"
      ) {
        return {
          ok: false,
          message: "scope must be all|definitions|instances|materials|textures",
        };
      }
      return withEditBridge((bridge) =>
        bridge.listNodes({
          scope,
          kind: str(args, "kind") || undefined,
          limit: num(args, "limit"),
        })
      );
    }
    case "find_node_by_id": {
      const id = str(args, "id");
      if (!id) return { ok: false, message: "missing id" };
      return withEditBridge((bridge) => bridge.findNodeById(id));
    }
    case "get_node_schema": {
      const result = getNodeSchema(str(args, "kind") || "list");
      if (!result.ok) {
        return { ok: false, message: result.message, data: { kinds: result.kinds } };
      }
      return { ok: true, message: `schema:${result.schema.kind}`, data: result.schema };
    }
    case "get_material": {
      const handle = str(args, "handle") || str(args, "path") || str(args, "id") || str(args, "nodeId");
      if (!handle) return { ok: false, message: "missing handle" };
      return withEditBridge((bridge) => bridge.getMaterial(handle));
    }
    case "assign_material": {
      const handle = str(args, "handle") || str(args, "path") || str(args, "id") || str(args, "nodeId");
      if (!handle) return { ok: false, message: "missing handle" };
      if (args.materialId === undefined && args.material === undefined) {
        return { ok: false, message: "missing materialId" };
      }
      const materialId = String(args.materialId ?? args.material ?? "");
      return withEditBridge((bridge) => bridge.assignMaterial(handle, materialId));
    }
    case "update_nodes": {
      const edits = asEdits(args.edits ?? args.updates);
      if (!edits) {
        return {
          ok: false,
          message: "edits must be [{ handle, updates }]",
        };
      }
      return withEditBridge((bridge) => bridge.updateNodes(edits));
    }
    case "rename_node_id": {
      const handle = str(args, "handle") || str(args, "path");
      const newId = str(args, "newId");
      if (!handle) return { ok: false, message: "missing handle" };
      if (!newId) return { ok: false, message: "missing newId" };
      return withEditBridge((bridge) => bridge.renameNodeId(handle, newId));
    }
    case "duplicate_node": {
      const path = str(args, "path") || str(args, "handle");
      if (!path) return { ok: false, message: "missing path" };
      return withEditBridge((bridge) => bridge.duplicateNode(path));
    }
    case "copy_node": {
      const path = str(args, "path") || str(args, "handle");
      if (!path) return { ok: false, message: "missing path" };
      return withEditBridge((bridge) => bridge.copyNode(path));
    }
    case "cut_node": {
      const path = str(args, "path") || str(args, "handle");
      if (!path) return { ok: false, message: "missing path" };
      return withEditBridge((bridge) => bridge.cutNode(path));
    }
    case "paste_node": {
      const pathRaw = args.path ?? args.handle;
      const path =
        pathRaw === null || pathRaw === undefined
          ? null
          : String(pathRaw).trim() || null;
      return withEditBridge((bridge) => bridge.pasteNode(path));
    }
    case "list_document_assets":
      return withEditBridge((bridge) => bridge.listDocumentAssets());
    case "attach_document_asset": {
      const uploadId = str(args, "uploadId");
      if (!uploadId) {
        return {
          ok: false,
          message:
            "missing uploadId — attach a sidecar file in chat (glb/gltf/bin/png/jpg/webp/ktx2; see pendingUploads)",
        };
      }
      const upload = consumeChatUpload(uploadId);
      if (!upload) return { ok: false, message: `upload not found: ${uploadId}` };
      if (upload.kind !== "asset") {
        return {
          ok: false,
          message:
            upload.kind === "svg3dx" || upload.kind === "svg3dxz"
              ? `use import_file for ${upload.name}`
              : `unsupported asset type: ${upload.name}`,
        };
      }
      return withEditBridge((bridge) =>
        bridge.attachDocumentAsset({
          name: str(args, "name") || upload.name,
          bytes: upload.bytes,
          mime: upload.mime,
          path: str(args, "path") || undefined,
        })
      );
    }
    case "validate_document":
      return withEditBridge((bridge) => bridge.validateDocument());
    case "ensure_node_ids":
      return withEditBridge((bridge) => bridge.ensureNodeIds());
    case "edit_document": {
      const ops = asOps(args.ops);
      if (!ops) {
        return {
          ok: false,
          message:
            "ops must be [{ op: ensure_ids | insert | update | delete | move | assign_material, ... }]",
        };
      }
      return withEditBridge((bridge) => bridge.editDocument(ops));
    }
    case "capture_preview": {
      const view = normalizePreviewView(str(args, "view") || "current");
      if (!view) {
        return {
          ok: false,
          message: "view must be current|front|side|top|iso",
        };
      }
      return withEditBridge((bridge) => bridge.capturePreview(view));
    }
    case "set_panel": {
      const panel = str(args, "panel") as
        | "model"
        | "source"
        | "animTools"
        | "smartToolbar"
        | "nodeParams";
      if (
        panel !== "model" &&
        panel !== "source" &&
        panel !== "animTools" &&
        panel !== "smartToolbar" &&
        panel !== "nodeParams"
      ) {
        return {
          ok: false,
          message:
            "panel must be model|source|animTools|smartToolbar|nodeParams",
        };
      }
      if (args.visible === undefined) {
        return { ok: false, message: "missing visible" };
      }
      return withEditBridge((bridge) =>
        bridge.setPanel(panel, bool(args, "visible"))
      );
    }
    default:
      return { ok: false, message: `unknown tool: ${call.name}` };
  }
}
