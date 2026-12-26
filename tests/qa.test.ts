import {
  createEngine,
  fixedLocale,
  memoryKeyValue,
  nativeAreaOn,
} from "@shelveslabs/quicklayer-core";
import { SCENARIOS } from "@shelveslabs/quicklayer-core/testing";
import { describe, expect, it, vi } from "vitest";
import { OWN_TAB_SWITCH } from "../src/own-tab";
import { onAccounts, qaLocale, qaNative, qaOwnTab, sampleHistory } from "../src/qa";
import { settingsOver } from "../src/settings";

const ME = "0123456789abcdef0123456789abcdef";

describe("the sessions of a QA build", () => {
  it("keep the history in memory with the scenario's earlier runs", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const history = sampleHistory("week-of-play");
    expect(history.storage).toBe("memory");
    const runs: number[] = [];
    const store = {
      startRun: async () => void runs.push(0),
      append: async () => void runs.push(1),
    };
    await history.beforeCapture?.(store as never, Date.UTC(2026, 11, 12));
    expect(runs.filter((step) => step === 0).length).toBeGreaterThan(0);
    expect(runs.filter((step) => step === 1).length).toBeGreaterThan(0);
  });

  it("leave the runs as they are while no account is known", () => {
    const scenario = SCENARIOS["week-of-play"];
    expect(onAccounts(scenario, null)).toBe(scenario);
  });

  it("put play on the signed-in account and on another one of the device", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const now = Date.UTC(2026, 11, 12, 12);
    const account = {
      source: { current: () => ME, onChange: () => () => {} },
      ready: Promise.resolve(),
    };
    const engine = createEngine({
      ...sampleHistory("week-of-play", account),
      account: account.source,
      source: { id: "none", start: () => null },
      clock: { now: () => now, mono: () => now, tzOffsetMin: () => 0 },
      scheduler: { setTimeout: () => 0, clearTimeout: () => {} },
      data: { restorePoints: memoryKeyValue() },
    });
    await engine.start();
    const mine = engine.summary("month", "signed-in").activeMs;
    const all = engine.summary("month", "device").activeMs;
    expect(mine).toBeGreaterThan(0);
    expect(all).toBeGreaterThan(mine);
    await engine.dispose();
  });
});

describe("the screenshots' QA build", () => {
  it("turns the edition's areas of the client's tabs on and accepted", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const values: Record<string, unknown> = {};
    qaNative({
      set(id, value) {
        values[id] = value;
        return { status: "ok" };
      },
    });
    for (const area of ["performance", "quick-settings"] as const)
      expect(nativeAreaOn(values, area), area).toBe(true);
    expect(values).not.toHaveProperty("nativeNotifications");
  });

  it("turns the own tab on in the settings kept in memory", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const settings = settingsOver(memoryKeyValue(), () => {});
    qaOwnTab(settings.port);
    expect(settings.port.get()[OWN_TAB_SWITCH]).toBe(true);
  });

  it("follows the client's language unless the build forces one", () => {
    const client = fixedLocale("pt-BR");
    expect(qaLocale(client)).toBe(client);
  });
});
