import { describe, expect, it, vi } from "vitest";
import { folderOf, historyFiles } from "../src/files";
import type { Call } from "../src/loader";

const text = (key: string) => key;

function backend(answers: Record<string, unknown> = {}) {
  return vi.fn(async (method: string) => {
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as Call & ReturnType<typeof vi.fn>;
}

describe("the history's file", () => {
  it("names the folders through the backend, the path itself when it answers none", async () => {
    const call = backend({ start_folder: "/home/deck/Downloads" });
    expect(await historyFiles(call, text).folder("~/Downloads")).toBe("/home/deck/Downloads");
    expect(call).toHaveBeenCalledWith("start_folder", { path: "~/Downloads" });
    expect(await historyFiles(backend(), text).folder("~")).toBe("~");
  });

  it("lists a folder as the picker takes it, and nothing it cannot read", async () => {
    const listing = {
      path: "/home/deck",
      parent: null,
      entries: [{ name: "a.json", path: "/home/deck/a.json", folder: false }, { name: 3 }],
      truncated: true,
    };
    const files = historyFiles(backend({ list_folder: listing }), text);
    expect(await files.read("/home/deck")).toEqual({ ...listing, entries: [listing.entries[0]] });
    const denied = historyFiles(backend({ list_folder: new Error("outside") }), text);
    expect(await denied.read("/etc")).toBeUndefined();
    expect(folderOf({ path: "/home/deck" })).toBeUndefined();
  });

  it("saves in the folder picked under the name given", async () => {
    const call = backend({ save_text: "quicklayer-history.json" });
    const saved = await historyFiles(call, text).saveText({
      folder: "/home/deck/Documents",
      name: "quicklayer-history.json",
      text: "{}",
    });
    expect(saved).toEqual({ ok: true, name: "quicklayer-history.json" });
    expect(call).toHaveBeenCalledWith("save_text", {
      folder: "/home/deck/Documents",
      name: "quicklayer-history.json",
      text: "{}",
    });
  });

  it("answers a readable refusal when the backend fails, and never throws", async () => {
    const files = historyFiles(backend({ open_text: new Error("outside") }), text);
    const opened = await files.openText({ path: "/tmp/x.json" });
    expect(opened).toMatchObject({ ok: false, reason: "failed" });
    expect(opened.ok ? "" : opened.message).toContain("files.failed");
    const odd = historyFiles(backend({ open_text: 12 }), text);
    expect(await odd.openText({ path: "/home/deck/h.json" })).toMatchObject({
      message: "files.unreadable",
    });
    expect(await odd.openText({ path: "/home/deck/h.json" })).not.toHaveProperty("ok", true);
    expect(await historyFiles(backend({ open_text: "{}" }), text).openText({ path: "h" })).toEqual({
      ok: true,
      text: "{}",
    });
  });
});
