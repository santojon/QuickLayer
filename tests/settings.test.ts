import { memoryKeyValue } from "@shelveslabs/quicklayer-core";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, keptSettings, refusal, settingsOver } from "../src/settings";

describe("the declared settings", () => {
  it("refuses a value its field cannot take", () => {
    expect(refusal("retentionDays", 90)).toBeUndefined();
    expect(refusal("missing", 1)).toBe("unknown-key");
    expect(refusal("showCards", "yes")).toBe("wrong-type");
    expect(refusal("retentionDays", 45)).toBe("not-an-option");
    expect(refusal("nativeNotices", true)).toBeUndefined();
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

  it("keeps the defaults when the read fails, and says so", async () => {
    const onError = vi.fn();
    const kv = { ...memoryKeyValue(), get: () => Promise.reject(new Error("gone")) };
    const settings = settingsOver(kv, onError);
    await settings.load();
    expect(settings.port.get()).toEqual(DEFAULT_SETTINGS);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("writes a value it takes and tells the listeners, and refuses the others", async () => {
    const kv = memoryKeyValue();
    const settings = settingsOver(kv, vi.fn());
    const heard = vi.fn();
    const off = settings.port.subscribe(heard);
    expect(settings.port.set("minSessionMinutes", 10)).toEqual({ status: "ok" });
    expect(settings.port.set("minSessionMinutes", 0)).toEqual({
      status: "refused",
      reason: "out-of-range",
    });
    off();
    settings.port.set("minSessionMinutes", 12);
    await Promise.resolve();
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
});
