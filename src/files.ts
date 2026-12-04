// The history's file, saved to and opened from where the user picks through the loader's picker;
// the backend reads and writes it, only inside the user's home folder.
import type { FileRefusal, HistoryFiles } from "@shelveslabs/quicklayer-core/presentation";
import type { Call, Loader } from "./loader";
import { memberOf, textOf } from "./shape";

// The picker takes the kind first (0 a file, 1 a folder) and where to start; its longer form also
// says what it lists and filters by extension. Each form is tried in turn.
const FILE = 0;
const FOLDER = 1;
// The fields the picker's answer has named the path under.
const PATH_FIELDS = ["realpath", "path"];

export type FileText = (key: "files.unreadable" | "files.failed") => string;

function pathIn(answer: unknown): string | undefined {
  if (typeof answer === "string") return textOf(answer);
  const field = PATH_FIELDS.find((name) => textOf(memberOf(answer, name)) !== undefined);
  return field === undefined ? undefined : textOf(memberOf(answer, field));
}

// The first form that answers a path; one that throws or answers none counts as none.
async function firstPath(pick: NonNullable<Loader["pick"]>, forms: unknown[][]) {
  for (const form of forms) {
    const path = pathIn(
      await Promise.resolve()
        .then(() => pick(...form))
        .catch(() => undefined),
    );
    if (path) return path;
  }
  return undefined;
}

const refused = (reason: string, message: string): FileRefusal => ({ ok: false, reason, message });

/** The port over the picker and the backend; none without a picker. */
export function historyFiles(
  pick: Loader["pick"],
  call: Call,
  text: FileText,
): HistoryFiles | undefined {
  if (!pick) return undefined;
  const failed = (error: unknown) =>
    refused("failed", `${text("files.failed")} (${String(error)})`);
  const home = () => call("user_folder").then((folder) => textOf(folder) ?? "");
  const folder = async () => {
    const start = await home();
    return firstPath(pick, [
      [FOLDER, start, false, true, undefined, undefined, false, false],
      [FOLDER, start],
    ]);
  };
  const file = async (extensions: string[]) => {
    const start = await home();
    return firstPath(pick, [
      [FILE, start, true, true, undefined, extensions, false, false],
      [FILE, start],
    ]);
  };
  return {
    async saveText({ suggestedName, text: content }) {
      const where = await folder().catch(() => undefined);
      if (!where) return refused("cancelled", "");
      return call("save_text", { folder: where, name: suggestedName, text: content }).then(
        (name) => ({ ok: true as const, name: textOf(name) ?? suggestedName }),
        failed,
      );
    },
    async openText({ accept }) {
      const path = await file(accept.map((type) => type.replace(/^\./, ""))).catch(() => undefined);
      if (!path) return refused("cancelled", "");
      return call("open_text", { path }).then(
        (opened) =>
          typeof opened === "string"
            ? { ok: true as const, text: opened }
            : refused("failed", text("files.unreadable")),
        failed,
      );
    },
  };
}
