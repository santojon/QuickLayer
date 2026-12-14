// The user's folders and the history's file in them; the backend lists, reads and writes them,
// only inside the user's home folder. The picker is the core's.
import type { FileRefusal, FolderFiles } from "@shelveslabs/quicklayer-core/presentation";
import type { ShFileEntry, ShFolder } from "@shelveslabs/ui/file-picker";
import type { Call } from "./loader";
import { memberOf, textOf } from "./shape";

export type FileText = (key: "files.unreadable" | "files.failed") => string;

const refused = (reason: string, message: string): FileRefusal => ({ ok: false, reason, message });

const isEntry = (value: unknown): value is ShFileEntry =>
  textOf(memberOf(value, "name")) !== undefined &&
  textOf(memberOf(value, "path")) !== undefined &&
  typeof memberOf(value, "folder") === "boolean";

/** The backend's listing as the picker takes it; none when it is not one. */
export function folderOf(value: unknown): ShFolder | undefined {
  const path = textOf(memberOf(value, "path"));
  const entries = memberOf(value, "entries");
  if (path === undefined || !Array.isArray(entries)) return undefined;
  return {
    path,
    parent: textOf(memberOf(value, "parent")) ?? null,
    entries: entries.filter(isEntry),
    truncated: memberOf(value, "truncated") === true,
  };
}

/** The port over the backend. */
export function historyFiles(call: Call, text: FileText): FolderFiles {
  const failed = (error: unknown) =>
    refused("failed", `${text("files.failed")} (${String(error)})`);
  return {
    folder: (path) => call("start_folder", { path }).then((folder) => textOf(folder) ?? path),
    read: (path) => call("list_folder", { path }).then(folderOf, () => undefined),
    saveText: ({ folder, name, text: content }) =>
      call("save_text", { folder, name, text: content }).then(
        (saved) => ({ ok: true as const, name: textOf(saved) ?? name }),
        failed,
      ),
    openText: ({ path }) =>
      call("open_text", { path }).then(
        (opened) =>
          typeof opened === "string"
            ? { ok: true as const, text: opened }
            : refused("failed", text("files.unreadable")),
        failed,
      ),
  };
}
