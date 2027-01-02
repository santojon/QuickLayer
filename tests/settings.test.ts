import { KEEP_ALL_DAYS, memoryKeyValue } from "@shelveslabs/quicklayer-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readSettings } from "../src/edition";
import { DEFAULT_SETTINGS, keptSettings, refusal, settingsOver } from "../src/settings";

describe("the declared settings", () => {
  it("refuses a value its field cannot take", () => {
    expect(refusal("retentionDays", 90)).toBeUndefined();
    expect(refusal("missing", 1)).toBe("unknown-key");
    expect(refusal("showCards", "yes")).toBe("wrong-type");
    expect(refusal("retentionDays", 45)).toBe("not-an-option");
    expect(refusal("nativeNotices", true)).toBeUndefined();
    expect(refusal("readSaves", true)).toBeUndefined();
    expect(refusal("reentryAfter", 2)).toBe("not-an-option");
    expect(refusal("minSessionMinutes", 31)).toBe("out-of-range");
    expect(refusal("minSessionMinutes", 2.5)).toBe("out-of-range");
  });

  it("starts from the defaults and loads what the file holds that its fields take", async () => {
    const kv = memoryKeyValue({ values: { retentionDays: 90, minSessionMinutes: 99, stray: 1 } });
    const settings = settingsOver(kv, vi.fn());
    expect(settings.port.get()).toEqual(DEFAULT_SETTINGS);
    const heard = vi.fn();
    settings.port.subscribe(heard);
    await settings.load();
    expect(settings.port.get()).toEqual({ ...DEFAULT_SETTINGS, retentionDays: 90 });
    expect(heard).toHaveBeenCalledOnce();
  });

  it("writes a value it takes and tells the listeners, and refuses the others", async () => {
    const kv = memoryKeyValue();
    const settings = settingsOver(kv, vi.fn());
    await settings.load();
    const heard = vi.fn();
    const off = settings.port.subscribe(heard);
    expect(settings.port.set("minSessionMinutes", 10)).toEqual({ status: "ok" });
    expect(settings.port.set("minSessionMinutes", 0)).toEqual({
      status: "refused",
      reason: "out-of-range",
    });
    off();
    settings.port.set("minSessionMinutes", 12);
    await new Promise((done) => setTimeout(done));
    expect(heard).toHaveBeenCalledOnce();
    expect(kv.dump().values).toMatchObject({ minSessionMinutes: 12 });
  });

  it("tells a change as saved only once the store has written it", async () => {
    const kv = memoryKeyValue();
    let write = (): void => undefined;
    const held = {
      ...kv,
      set: (key: string, value: unknown) =>
        new Promise<void>((done) => {
          write = () => void kv.set(key, value).then(done);
        }),
    };
    const settings = keptSettings(held, vi.fn());
    await settings.load();
    const saved = vi.fn();
    settings.saved.subscribe(saved);
    settings.port.set("betaChannel", true);
    expect(settings.saved.get().betaChannel).toBe(true);
    expect(saved).not.toHaveBeenCalled();
    write();
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(saved.mock.calls[0]?.[0]).toEqual({ ...DEFAULT_SETTINGS, betaChannel: true });
    expect(kv.dump().values).toEqual({ ...DEFAULT_SETTINGS, betaChannel: true });
  });

  it("tells nothing as saved when the write fails", async () => {
    const onError = vi.fn();
    const kv = { ...memoryKeyValue(), set: () => Promise.reject(new Error("full")) };
    const settings = keptSettings(kv, onError);
    const saved = vi.fn();
    settings.saved.subscribe(saved);
    settings.port.set("betaChannel", true);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(saved).not.toHaveBeenCalled();
  });

  it("keeps the last of several changes made at once, however long each write takes", async () => {
    const kv = memoryKeyValue();
    let wait = 20;
    const set = async (key: string, value: unknown) => {
      wait -= 5;
      await new Promise((done) => setTimeout(done, wait + 5));
      await kv.set(key, value);
    };
    const settings = settingsOver({ ...kv, set }, vi.fn());
    await settings.load();
    for (const minutes of [2, 3, 4, 5]) settings.port.set("minSessionMinutes", minutes);
    await new Promise((done) => setTimeout(done, 60));
    expect(await kv.get("values")).toMatchObject({ minSessionMinutes: 5 });
  });
});

describe("the settings when the saved ones cannot be read", () => {
  const SAVED = { retentionDays: 90, minSessionMinutes: 12 };

  function failing(times: number) {
    const kv = memoryKeyValue({ values: SAVED });
    let left = times;
    const get = vi.fn((key: string) =>
      left-- > 0 ? Promise.reject(new Error("gone")) : kv.get(key),
    );
    return { ...kv, get, set: vi.fn(kv.set) };
  }

  afterEach(() => void vi.useRealTimers());

  it("writes nothing over them while every read fails", async () => {
    const kv = failing(Number.POSITIVE_INFINITY);
    const onError = vi.fn();
    const settings = settingsOver(kv, onError);
    await settings.load();
    expect(settings.port.set("showCards", false)).toEqual({ status: "ok" });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
    settings.stop();
    expect(settings.hasRead()).toBe(false);
    expect(settings.port.get()).toEqual({ ...DEFAULT_SETTINGS, showCards: false });
    expect(kv.set).not.toHaveBeenCalled();
    expect(kv.dump().values).toEqual(SAVED);
  });

  it("keeps them under a change made before the second read works", async () => {
    const kv = failing(1);
    const settings = settingsOver(kv, vi.fn());
    await settings.load();
    settings.port.set("showCards", false);
    const all = { ...DEFAULT_SETTINGS, ...SAVED, showCards: false };
    await vi.waitFor(() => expect(kv.dump().values).toEqual(all));
    settings.stop();
    expect(settings.port.get()).toEqual(all);
  });

  it("reads them again without a change, and writes nothing", async () => {
    vi.useFakeTimers();
    const kv = failing(1);
    const settings = settingsOver(kv, vi.fn());
    const onRead = vi.fn();
    await settings.load(onRead);
    expect(onRead).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onRead).toHaveBeenCalledOnce();
    expect(settings.port.get()).toEqual({ ...DEFAULT_SETTINGS, ...SAVED });
    expect(kv.get).toHaveBeenCalledTimes(2);
    expect(kv.set).not.toHaveBeenCalled();
  });

  it("stops reading again with the plugin", async () => {
    vi.useFakeTimers();
    const kv = failing(Number.POSITIVE_INFINITY);
    const settings = settingsOver(kv, vi.fn());
    await settings.load();
    settings.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(kv.get).toHaveBeenCalledOnce();
  });

  it("adds to and takes out of the saved lists, as the change did to the shown one", async () => {
    const lists = { hiddenGames: "10,20,30", idleLeftOut: "40", nativeConsent: "performance" };
    const kv = memoryKeyValue({ values: { ...SAVED, ...lists } });
    let isGone = true;
    const get = (key: string) => (isGone ? Promise.reject(new Error("gone")) : kv.get(key));
    const settings = settingsOver({ ...kv, get }, vi.fn());
    await settings.load();
    settings.port.set("hiddenGames", "99");
    settings.port.set("hiddenGames", "99,20");
    settings.port.set("hiddenGames", "99");
    settings.port.set("idleLeftOut", "50");
    settings.port.set("nativeConsent", "notices");
    isGone = false;
    await vi.waitFor(async () => {
      await settings.readAgain();
      expect(settings.hasRead()).toBe(true);
    });
    settings.stop();
    expect(kv.dump().values).toMatchObject({
      ...SAVED,
      hiddenGames: "10,30,99",
      idleLeftOut: "40,50",
      nativeConsent: "performance,notices",
    });
  });

  it.each(["fails", "works"])(
    "does nothing after a stop when the read under way %s",
    async (how) => {
      vi.useFakeTimers();
      const kv = failing(0);
      let end = (): void => undefined;
      kv.get.mockImplementation(
        () =>
          new Promise((done, fail) => {
            end = how === "works" ? () => done(SAVED) : () => fail(new Error("gone"));
          }),
      );
      const settings = settingsOver(kv, vi.fn());
      const [onRead, heard] = [vi.fn(), vi.fn()];
      void settings.load(onRead);
      settings.port.set("showCards", false);
      settings.port.subscribe(heard);
      settings.stop();
      end();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(settings.port.set("showCards", true).status).toBe("refused");
      await settings.readAgain();
      expect(kv.get).toHaveBeenCalledOnce();
      expect([kv.set, onRead, heard].map((mock) => mock.mock.calls.length)).toEqual([0, 0, 0]);
    },
  );

  it("leaves nothing of a backup's settings to save later", async () => {
    const kv = failing(1);
    const settings = settingsOver(kv, vi.fn());
    await settings.load();
    const place = readSettings(settings);
    expect(place.get()).toBeUndefined();
    expect(() => place.set({ showIcons: false, retentionDays: 7 })).toThrow("not read yet");
    await settings.readAgain();
    settings.stop();
    expect(settings.port.get()).toEqual({ ...DEFAULT_SETTINGS, ...SAVED });
    expect(kv.set).not.toHaveBeenCalled();
  });
});

describe("a damaged settings file", () => {
  const KEEPS_HISTORY = { retentionDays: KEEP_ALL_DAYS, minSessionMinutes: 1 };

  function damaged() {
    const kv = { ...memoryKeyValue(), get: () => Promise.reject(new Error("not JSON")) };
    const set = vi.spyOn(kv, "set");
    const file = { isDamaged: vi.fn(async () => true), replace: vi.fn(async () => undefined) };
    return { set, file, settings: settingsOver(kv, vi.fn(), file) };
  }

  it("is told, and replaced only as asked", async () => {
    const { set, file, settings } = damaged();
    const onRead = vi.fn();
    await settings.load(onRead);
    expect(settings.status.get().status).toBe("damaged");
    settings.port.set("showCards", false);
    expect([set, file.replace, onRead].map((m) => m.mock.calls.length)).toEqual([0, 0, 0]);
    await settings.startOver();
    const all = { ...DEFAULT_SETTINGS, ...KEEPS_HISTORY, showCards: false };
    for (const [id, value] of Object.entries(KEEPS_HISTORY))
      expect(refusal(id, value)).toBeUndefined();
    expect(file.replace).toHaveBeenCalledExactlyOnceWith(all);
    expect(settings.port.get()).toEqual(all);
    expect(settings.status.get().status).toBe("read");
    expect(onRead).toHaveBeenCalledOnce();
  });

  it("gives way to a restore point's settings, but for those that shorten the history", async () => {
    const { settings } = damaged();
    await settings.load();
    const values = { retentionDays: 30, minSessionMinutes: 5, hiddenGames: "10", stray: 1 };
    await settings.startOver(values);
    expect(settings.port.get()).toEqual({
      ...DEFAULT_SETTINGS,
      ...KEEPS_HISTORY,
      hiddenGames: "10",
    });
  });

  it("keeps the retention chosen before the new start", async () => {
    const { settings } = damaged();
    await settings.load();
    settings.port.set("retentionDays", 90);
    await settings.startOver({ retentionDays: 30 });
    expect(settings.port.get()).toMatchObject({ ...KEEPS_HISTORY, retentionDays: 90 });
  });

  it("keeps and saves what is changed while it is replaced", async () => {
    const { set, file, settings } = damaged();
    await settings.load();
    settings.port.set("showIcons", false);
    file.replace.mockImplementation(async () => {
      settings.port.set("showCards", false);
      settings.port.set("hiddenGames", "10");
    });
    await settings.startOver({ hiddenGames: "20" });
    const all = { showIcons: false, showCards: false, hiddenGames: "20,10" };
    expect(settings.port.get()).toMatchObject(all);
    expect(set).toHaveBeenLastCalledWith("values", {
      ...DEFAULT_SETTINGS,
      ...KEEPS_HISTORY,
      ...all,
    });
  });

  it("is not replaced once the last look says it only did not open", async () => {
    const { file, settings } = damaged();
    await settings.load();
    file.isDamaged.mockResolvedValue(false);
    await settings.startOver();
    settings.stop();
    expect(file.replace).not.toHaveBeenCalled();
    expect([settings.hasRead(), settings.status.get().status]).toEqual([false, "unread"]);
  });

  it("stays as it was when it cannot be replaced", async () => {
    const { file, settings } = damaged();
    file.replace.mockRejectedValue(new Error("full"));
    await settings.load();
    await expect(settings.startOver()).rejects.toThrow("full");
    settings.stop();
    expect(settings.hasRead()).toBe(false);
  });

  it("is also one that holds no settings", async () => {
    const settings = settingsOver(memoryKeyValue({ values: [1] }), vi.fn());
    await settings.load();
    settings.stop();
    expect(settings.status.get().status).toBe("damaged");
  });
});

describe("the settings through failures, changes and reloads in any order", () => {
  const random = (seed: number) => {
    let state = seed;
    return (below: number) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % below;
    };
  };
  const listOf = (text: unknown) => String(text).split(",").filter(Boolean).sort();
  const toggled = (items: readonly string[], item: string) =>
    items.includes(item) ? items.filter((i) => i !== item) : [...items, item];

  it.each(Array.from({ length: 60 }, (_, at) => at + 1))("loses nothing, seed %i", async (seed) => {
    const next = random(seed);
    const kv = memoryKeyValue({ values: { hiddenGames: "1,2,3", minSessionMinutes: 1 } });
    let isGone = true;
    const get = (key: string) => (isGone ? Promise.reject(new Error("gone")) : kv.get(key));
    const open = async () => {
      const settings = settingsOver({ ...kv, get }, vi.fn());
      await settings.load();
      return settings;
    };
    let settings = await open();
    let expected = { games: ["1", "2", "3"], minutes: 1 };
    let pending: ((of: typeof expected) => typeof expected)[] = [];
    const settle = () => {
      if (!settings.hasRead()) return;
      expected = pending.reduce((of, change) => change(of), expected);
      pending = [];
    };
    const hide = () => {
      const game = String(1 + next(6));
      const shown = listOf(settings.port.get().hiddenGames);
      const isIn = !shown.includes(game);
      settings.port.set("hiddenGames", toggled(shown, game).join(","));
      pending.push((of) => {
        const others = of.games.filter((id) => id !== game);
        return { ...of, games: isIn ? [...others, game] : others };
      });
    };
    const choose = () => {
      const minutes = 1 + next(30);
      settings.port.set("minSessionMinutes", minutes);
      pending.push((of) => ({ ...of, minutes }));
    };
    const reload = async () => {
      settings.stop();
      pending = [];
      settings = await open();
    };
    const turn = () => {
      isGone = next(3) > 0;
    };
    const steps = [hide, hide, choose, reload, turn];
    for (let step = 0; step < 40; step++) {
      await steps[next(steps.length)]?.();
      await settings.readAgain();
      settle();
      const saved = kv.dump().values as Readonly<Record<string, unknown>>;
      expect(listOf(saved.hiddenGames)).toEqual([...expected.games].sort());
      expect(saved.minSessionMinutes).toBe(expected.minutes);
    }
    settings.stop();
  });
});
