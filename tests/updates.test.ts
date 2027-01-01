import { memoryKeyValue } from "@shelveslabs/quicklayer-core";
import { describe, expect, it, vi } from "vitest";
import { EDITION_EN_US } from "../src/i18n/en-us";
import { EDITION_PT_BR } from "../src/i18n/pt-br";
import { keptSettings, settingsOver } from "../src/settings";
import { foundIn, updatesOver } from "../src/updates";

const settle = () => new Promise((done) => setTimeout(done, 0));

const RELEASES = "https://github.com/santojon/QuickLayer/releases";
const PAGE = `${RELEASES}/tag/v1.2.0`;

function standIn(answer: unknown) {
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  const device = memoryKeyValue();
  const call = vi.fn(async (): Promise<unknown> => answer);
  const clock = { at: 0 };
  const browse = vi.fn();
  const updates = updatesOver(call, settings.port, device, vi.fn(), browse, () => clock.at);
  return { settings, device, call, clock, browse, updates };
}

const MINUTE = 60_000;

describe("the update check", () => {
  it("reads a version and its release's page, and nothing else", () => {
    expect(foundIn({ version: "1.2.0", page: PAGE, notes: "Fixes" })).toEqual({
      version: "1.2.0",
      page: PAGE,
    });
    expect(foundIn(null)).toBeNull();
    expect(foundIn({ version: 3 })).toBeNull();
  });

  it("takes only a page under the releases', else the releases' own", () => {
    for (const page of [undefined, "https://example.com/v1.2.0", `${RELEASES}-elsewhere/v1.2.0`])
      expect(foundIn({ version: "1.2.0", page })?.page).toBe(RELEASES);
  });

  it("opens the release's page in the browser, and offers no opening without one", async () => {
    const s = standIn({ version: "1.2.0", page: PAGE });
    s.updates.follow();
    await settle();
    s.updates.open?.();
    expect(s.browse).toHaveBeenCalledWith(PAGE);
    const blind = updatesOver(s.call, s.settings.port, s.device, vi.fn());
    expect(blind.open).toBeUndefined();
  });

  it("asks no more after a stop, even when the check under way fails", async () => {
    const s = standIn(null);
    let fail = (): void => undefined;
    s.call.mockImplementation(
      () =>
        new Promise((_, no) => {
          fail = () => no(new Error("offline"));
        }),
    );
    vi.useFakeTimers();
    const stop = s.updates.follow();
    stop();
    fail();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    vi.useRealTimers();
    expect(s.call).toHaveBeenCalledOnce();
  });

  it("asks only once it follows the switches, and again when the channel changes", async () => {
    const s = standIn({ version: "1.2.0" });
    expect(s.call).not.toHaveBeenCalled();
    const stop = s.updates.follow();
    await settle();
    expect(s.call.mock.calls).toEqual([["latest_release"]]);
    expect(s.updates.state.get().found?.version).toBe("1.2.0");
    s.settings.port.set("betaChannel", true);
    await settle();
    expect(s.call.mock.calls).toEqual([["latest_release"], ["latest_release"]]);
    stop();
  });

  it("asks about a changed channel once the backend has saved it", async () => {
    const file = memoryKeyValue();
    const slow = {
      ...file,
      set: (key: string, value: unknown) => settle().then(() => file.set(key, value)),
    };
    const settings = keptSettings(slow, vi.fn());
    // The backend answers on the channel its file holds.
    const call = vi.fn(async () => {
      const saved = (await file.get("values")) as { betaChannel?: boolean } | undefined;
      return { version: saved?.betaChannel ? "1.3.0-beta.1" : "1.2.0" };
    });
    const updates = updatesOver(call, settings.saved, memoryKeyValue(), vi.fn());
    updates.follow();
    await settle();
    settings.port.set("betaChannel", true);
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2));
    await settle();
    expect(updates.state.get().found?.version).toBe("1.3.0-beta.1");
  });

  it("asks nothing with the check off, and forgets what it found", async () => {
    const s = standIn({ version: "1.2.0" });
    s.settings.port.set("checkUpdates", false);
    s.updates.follow();
    await settle();
    expect(s.call).not.toHaveBeenCalled();
    expect(s.updates.state.get().found).toBeNull();
  });

  it("leaves a dismissed version out on this device", async () => {
    const s = standIn({ version: "1.2.0" });
    s.updates.follow();
    await settle();
    s.updates.dismiss("1.2.0");
    expect(s.updates.state.get().found).toBeNull();
    expect(await s.device.get("dismissed-update")).toBe("1.2.0");
    const again = updatesOver(s.call, s.settings.port, s.device, vi.fn());
    again.follow();
    await settle();
    expect(again.state.get().found).toBeNull();
  });

  it("asks again as the panel opens a minute after the last answer", async () => {
    const s = standIn(null);
    s.updates.follow();
    await settle();
    s.call.mockResolvedValue({ version: "0.2.0" });
    s.clock.at = MINUTE - 1;
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(1);
    s.clock.at = MINUTE;
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(2);
    expect(s.call).toHaveBeenLastCalledWith("latest_release");
    expect(s.updates.state.get().found?.version).toBe("0.2.0");
  });

  it("asks again right after a check that failed", async () => {
    const s = standIn({ version: "0.2.0" });
    s.call.mockRejectedValueOnce(new Error("offline"));
    s.updates.follow();
    await settle();
    expect(s.updates.state.get().found).toBeNull();
    s.updates.refresh();
    await settle();
    expect(s.call).toHaveBeenCalledTimes(2);
    expect(s.updates.state.get().found?.version).toBe("0.2.0");
  });

  it("asks nothing as the panel opens with the check off or not yet followed", async () => {
    const s = standIn({ version: "0.2.0" });
    s.updates.refresh();
    s.settings.port.set("checkUpdates", false);
    s.updates.follow();
    s.clock.at = 60 * MINUTE;
    s.updates.refresh();
    await settle();
    expect(s.call).not.toHaveBeenCalled();
  });

  it("retries a failed check at 3, 10, 20 and 40 s, then each minute, 12 times", async () => {
    vi.useFakeTimers();
    const s = standIn(null);
    s.call.mockRejectedValue(new Error("offline"));
    s.updates.follow();
    const calls: number[] = [];
    for (const ms of [0, 3000, 10_000, 20_000, 40_000, 60_000]) {
      await vi.advanceTimersByTimeAsync(ms);
      calls.push(s.call.mock.calls.length);
    }
    expect(calls).toEqual([1, 2, 3, 4, 5, 6]);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(s.call).toHaveBeenCalledTimes(13);
    vi.useRealTimers();
  });

  it("tries no more once a check answers, the check is off or it stops following", async () => {
    vi.useFakeTimers();
    const answers = standIn({ version: "0.2.0" });
    answers.call.mockRejectedValueOnce(new Error("offline"));
    answers.updates.follow();
    await vi.advanceTimersByTimeAsync(3000);
    expect(answers.updates.state.get().found?.version).toBe("0.2.0");
    const off = standIn(null);
    off.call.mockRejectedValue(new Error("offline"));
    off.updates.follow();
    await vi.advanceTimersByTimeAsync(0);
    off.settings.port.set("checkUpdates", false);
    const stopped = standIn(null);
    stopped.call.mockRejectedValue(new Error("offline"));
    const stop = stopped.updates.follow();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect([answers, off, stopped].map((s) => s.call.mock.calls.length)).toEqual([2, 1, 1]);
    vi.useRealTimers();
  });
});

const FILE = `${RELEASES}/download/v1.2.0/quicklayer-v1.2.0.zip`;
const DIGEST = `sha256:${"a".repeat(64)}`;
const PACKAGE = { url: FILE, name: "quicklayer-v1.2.0.zip", digest: DIGEST };

function downloading(
  saved: (method: string, args: unknown) => unknown,
  found: unknown = { version: "1.2.0", page: PAGE, package: PACKAGE },
) {
  const settings = settingsOver(memoryKeyValue(), vi.fn());
  const call = vi.fn(
    async (method: string, args?: unknown): Promise<unknown> =>
      method === "latest_release" ? found : saved(method, args),
  );
  const browse = vi.fn();
  const said: [string, unknown][] = [];
  const updates = updatesOver(
    call,
    settings.port,
    memoryKeyValue(),
    vi.fn(),
    browse,
    Date.now,
    (key, values) => said.push([key, values]),
  );
  updates.follow();
  return { call, browse, said, updates };
}

describe("the update's download", () => {
  it("reads the release's package, a .zip among the release's own files", () => {
    expect(foundIn({ version: "1.2.0", page: PAGE, package: PACKAGE })?.package).toEqual(PACKAGE);
    expect(
      foundIn({ version: "1.2.0", page: PAGE, package: { ...PACKAGE, digest: 7 } })?.package
        ?.digest,
    ).toBe("");
    for (const other of [
      { ...PACKAGE, url: "https://example.com/quicklayer.zip" },
      { ...PACKAGE, name: "notes.txt" },
      "x",
    ])
      expect(foundIn({ version: "1.2.0", page: PAGE, package: other })?.package).toBeUndefined();
  });

  it("asks the backend for the version's package, and says where it was saved", async () => {
    const d = downloading(() => ({ ok: true, path: "/home/deck/Downloads/quicklayer-v1.2.0.zip" }));
    await settle();
    d.updates.open?.();
    await settle();
    expect(d.call).toHaveBeenLastCalledWith("download_release", { version: "1.2.0" });
    expect(d.said).toEqual([
      ["update.downloading", { version: "1.2.0" }],
      ["update.downloaded", { path: "/home/deck/Downloads/quicklayer-v1.2.0.zip" }],
    ]);
    expect(d.browse).not.toHaveBeenCalled();
  });

  it("says why a download failed in a sentence of its own, and opens nothing", async () => {
    const cases: [() => unknown, string][] = [
      [() => ({ ok: false, error: "digest_mismatch" }), "update.unverified"],
      [() => ({ ok: false, error: "digest_unsupported" }), "update.unverified"],
      [() => ({ ok: false, error: "untrusted_redirect" }), "update.failed.address"],
      [() => ({ ok: false, error: "not_offered" }), "update.failed.channel"],
      [() => ({ ok: false, error: "busy" }), "update.failed.busy"],
      [() => ({ ok: false, error: "no_package" }), "update.failed"],
      [() => ({ ok: false, error: "version_not_newer" }), "update.failed.version"],
      [() => ({ ok: false, error: "version_unknown" }), "update.failed.installed"],
      [() => ({ ok: false, error: "no_download_folder" }), "update.failed.folder"],
      [() => ({ ok: false, error: "too_large" }), "update.failed.size"],
      [() => ({ ok: false, error: "timed_out" }), "update.failed.time"],
      [() => ({ ok: false, error: "network" }), "update.failed.network"],
      [() => ({ ok: false, error: "not_saved" }), "update.failed.disk"],
      [() => ({ ok: false, error: "[Errno 13] Permission denied" }), "update.failed"],
      [() => ({ ok: false, error: "constructor" }), "update.failed"],
      [() => Promise.reject(new Error("took longer")), "update.failed.unanswered"],
      [() => undefined, "update.failed.unanswered"],
    ];
    for (const [saved, key] of cases) {
      const d = downloading(saved);
      await settle();
      d.updates.open?.();
      await settle();
      expect(d.said.at(-1)).toEqual([key, undefined]);
      expect(d.browse).not.toHaveBeenCalled();
    }
  });

  it("words every failure in both languages without the backend's code", () => {
    const failures = Object.entries(EDITION_EN_US.messages).filter(([key]) =>
      key.startsWith("update.failed"),
    );
    expect(failures).toHaveLength(12);
    for (const [key, english] of failures) {
      const portuguese = EDITION_PT_BR.messages[key as keyof typeof EDITION_PT_BR.messages];
      for (const text of [english, portuguese]) expect(text).not.toMatch(/[{_]/);
    }
  });

  it("fetches nothing without the release's digest, and opens the page only for a release with no package", async () => {
    const unsigned = downloading(vi.fn(), {
      version: "1.2.0",
      page: PAGE,
      package: { ...PACKAGE, digest: "" },
    });
    await settle();
    unsigned.updates.open?.();
    await settle();
    expect(unsigned.call).not.toHaveBeenCalledWith("download_release", expect.anything());
    expect(unsigned.said.at(-1)).toEqual(["update.unverified", undefined]);
    const bare = downloading(vi.fn(), { version: "1.2.0", page: PAGE });
    await settle();
    bare.updates.open?.();
    expect(bare.browse).toHaveBeenCalledWith(PAGE);
  });

  it("does nothing on a second press while a download runs", async () => {
    let finish: (value: unknown) => void = () => {};
    const d = downloading(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    await settle();
    d.updates.open?.();
    d.updates.open?.();
    finish({ ok: true, path: "/a.zip" });
    await settle();
    expect(d.call.mock.calls.filter(([method]) => method === "download_release")).toHaveLength(1);
  });
});
