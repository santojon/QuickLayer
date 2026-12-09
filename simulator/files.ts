// The history's file in a browser: saved as a download and opened through a file input.
import type { FileRefusal, HistoryFiles } from "@shelveslabs/quicklayer-core/presentation";

const cancelled: FileRefusal = { ok: false, reason: "cancelled", message: "" };

function pickText(accept: readonly string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept.join(",");
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      resolve(file ? file.text() : null);
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export const browserFiles: HistoryFiles = {
  async saveText({ suggestedName, text }) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    link.download = suggestedName;
    link.click();
    URL.revokeObjectURL(link.href);
    return { ok: true, name: suggestedName };
  },
  async openText({ accept }) {
    const text = await pickText(accept);
    return text === null ? cancelled : { ok: true, text };
  },
};
