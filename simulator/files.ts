// The history's file in a browser: a home folder in memory whose downloads keep what was saved
// there, also handed to the browser as a download.
import type { FolderFiles } from "@shelveslabs/quicklayer-core/presentation";

const HOME = "/home/user";
const DOWNLOADS = `${HOME}/Downloads`;

const kept = new Map<string, string>();

function download(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const filesIn = (folder: string) =>
  [...kept.keys()]
    .filter((file) => file.slice(0, file.lastIndexOf("/")) === folder)
    .map((file) => ({ name: file.slice(folder.length + 1), path: file, folder: false }));

const named = (path: string) =>
  path === "~" || path.startsWith("~/") ? HOME + path.slice(1) : path;

export const browserFiles: FolderFiles = {
  folder: async (path) => (named(path) === DOWNLOADS ? DOWNLOADS : HOME),
  async read(path) {
    if (path !== HOME && path !== DOWNLOADS) return undefined;
    const top = path === HOME;
    const folders = top ? [{ name: "Downloads", path: DOWNLOADS, folder: true }] : [];
    return { path, parent: top ? null : HOME, entries: [...folders, ...filesIn(path)] };
  },
  async saveText({ folder, name, text }) {
    kept.set(`${folder}/${name}`, text);
    download(name, text);
    return { ok: true, name };
  },
  async openText({ path }) {
    const text = kept.get(path);
    return text === undefined
      ? { ok: false, reason: "missing", message: "Not saved in this window" }
      : { ok: true, text };
  },
};
