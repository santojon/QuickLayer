import { describe, expect, it, vi } from "vitest";
import { historyFiles } from "../src/files";
import type { Call } from "../src/loader";

const text = (key: string) => key;

function backend(answers: Record<string, unknown> = {}) {
  return vi.fn(async (method: string) => {
    if (method === "user_folder") return "/home/deck";
    const answer = answers[method];
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as Call & ReturnType<typeof vi.fn>;
}

describe("the history's file", () => {
  it("has no file actions without the loader's picker", () => {
    expect(historyFiles(undefined, backend(), text)).toBeUndefined();
  });

  it("saves in the folder the user picks, starting at home", async () => {
    const pick = vi.fn(async () => ({ path: "/home/deck/Documents" }));
    const call = backend({ save_text: "quicklayer-history.json" });
    const files = historyFiles(pick, call, text);
    const saved = await files?.saveText({ suggestedName: "quicklayer-history.json", text: "{}" });
    expect(saved).toEqual({ ok: true, name: "quicklayer-history.json" });
    expect(pick.mock.calls[0]?.slice(0, 2)).toEqual([1, "/home/deck"]);
    expect(call).toHaveBeenCalledWith("save_text", {
      folder: "/home/deck/Documents",
      name: "quicklayer-history.json",
      text: "{}",
    });
  });

  it("tries the picker's short form when the long one answers no path", async () => {
    const pick = vi
      .fn()
      .mockRejectedValueOnce(new Error("form"))
      .mockResolvedValueOnce("/home/deck/h.json");
    const files = historyFiles(pick, backend({ open_text: '{"a":1}' }), text);
    expect(await files?.openText({ accept: [".json"] })).toEqual({ ok: true, text: '{"a":1}' });
    expect(pick.mock.calls[0]?.[5]).toEqual(["json"]);
    expect(pick.mock.calls[1]).toEqual([0, "/home/deck"]);
  });

  it("answers cancelled when the user closes the picker", async () => {
    const files = historyFiles(
      vi.fn(async () => undefined),
      backend(),
      text,
    );
    expect(await files?.saveText({ suggestedName: "h.json", text: "{}" })).toMatchObject({
      ok: false,
      reason: "cancelled",
    });
    expect(await files?.openText({ accept: [".json"] })).toMatchObject({ reason: "cancelled" });
  });

  it("answers a readable refusal when the backend fails, and never throws", async () => {
    const pick = vi.fn(async () => ({ realpath: "/tmp/x.json" }));
    const files = historyFiles(pick, backend({ open_text: new Error("outside") }), text);
    const opened = await files?.openText({ accept: [".json"] });
    expect(opened).toMatchObject({ ok: false, reason: "failed" });
    expect(opened && !opened.ok && opened.message).toContain("files.failed");
    const odd = historyFiles(pick, backend({ open_text: 12 }), text);
    expect(await odd?.openText({ accept: [] })).toMatchObject({ message: "files.unreadable" });
  });
});
