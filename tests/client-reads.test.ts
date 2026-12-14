import {
  batteryPerHour,
  type CaptureSink,
  createEngine,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import { manualTime } from "@shelveslabs/quicklayer-core/testing";
import { describe, expect, it, vi } from "vitest";
import { accountSource, steamIdOf } from "../src/account";
import { artOf, artSource, clientPlaytime, gameNames } from "../src/art";
import { batterySource, readingOf } from "../src/battery";
import { localeSource } from "../src/locale";

const USER = "76561198000000001";
const OPAQUE = "0123456789abcdef0123456789abcdef";
const MINUTE = 60_000;

/** Lets the engine's queued writes run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

describe("the account", () => {
  it("reads the signed-in user, and nobody while the client names none", () => {
    expect(steamIdOf({ GetCurrentUser: () => ({ strSteamID: USER }) })).toBe(USER);
    expect(steamIdOf({ m_CurrentUser: { strSteamID: USER } })).toBe(USER);
    expect(steamIdOf({ m_CurrentUser: { strSteamID: "76561197960265728" } })).toBeUndefined();
    const throwing = {
      GetCurrentUser: () => {
        throw new Error("starting");
      },
    };
    expect(steamIdOf(throwing)).toBeUndefined();
  });

  it("is null until the backend derives the id, then tells it once", async () => {
    const call = vi.fn(async () => OPAQUE);
    const account = accountSource({ m_CurrentUser: { strSteamID: USER } }, call, vi.fn());
    const heard = vi.fn();
    account.source.onChange(heard);
    expect(account.source.current()).toBeNull();
    await account.ready;
    expect(call).toHaveBeenCalledWith("account_id", { steam_id: USER });
    expect(account.source.current()).toBe(OPAQUE);
    expect(heard).toHaveBeenCalledWith(OPAQUE);
  });

  it("keeps null for an answer that is not an opaque id, and asks nothing without a user", async () => {
    const odd = accountSource({ m_CurrentUser: { strSteamID: USER } }, async () => USER, vi.fn());
    await odd.ready;
    expect(odd.source.current()).toBeNull();
    const call = vi.fn();
    await accountSource({}, call, vi.fn()).ready;
    expect(call).not.toHaveBeenCalled();
  });
});

describe("the battery", () => {
  it("reads the client's report as a state and a level", () => {
    expect(readingOf(undefined)).toBeNull();
    expect(readingOf({ bHasBattery: false })).toEqual({ state: "none" });
    expect(readingOf({ bHasBattery: true, eBatteryState: 2, flLevel: 0.42 })).toEqual({
      state: "charging",
      level: 42,
    });
    expect(readingOf({ bHasBattery: true, eBatteryState: 9 })).toEqual({ state: "unknown" });
  });

  it("reads external power when the client says so or the battery is full", () => {
    const report = (eACState: number, eBatteryState: number) =>
      readingOf({ bHasBattery: true, eACState, eBatteryState, flLevel: 0.99 });
    expect(report(2, 3)).toEqual({ state: "external", level: 99 });
    expect(report(2, 1)).toEqual({ state: "external", level: 99 });
    expect(report(0, 3)).toEqual({ state: "external", level: 99 });
    expect(report(2, 2)).toEqual({ state: "charging", level: 99 });
    expect(report(1, 1)).toEqual({ state: "discharging", level: 99 });
  });

  it("leaves a session played on external power out of the battery per hour", async () => {
    let report: ((value: unknown) => void) | undefined;
    const steam = {
      System: {
        RegisterForBatteryStateChanges: (callback: (value: unknown) => void) => {
          report = callback;
        },
      },
    };
    const battery = batterySource({}, steam);
    report?.({ bHasBattery: true, eACState: 2, eBatteryState: 3, flLevel: 0.99 });
    const time = manualTime();
    let sink: CaptureSink | undefined;
    const engine = createEngine({
      kv: memoryKeyValue(),
      storage: "memory",
      clock: time.clock,
      scheduler: time.scheduler,
      source: {
        id: "test",
        start: (next) => {
          sink = next;
          return { stop: () => {} };
        },
      },
      battery,
    });
    await engine.start();
    sink?.({ kind: "app.start", appId: 620 });
    sink?.({ kind: "idle", state: "active" });
    await settled();
    for (let i = 0; i < 8; i++) {
      time.advance(5 * MINUTE);
      sink?.({ kind: "idle", state: "active" });
      await settled();
    }
    sink?.({ kind: "app.stop", appId: 620 });
    await settled();
    const sessions = engine.historyView()?.view.sessions ?? [];
    expect(sessions[0]?.battery).toEqual({ state: "charge", from: 99, to: 99 });
    expect(batteryPerHour(sessions, 0).size).toBe(0);
    await engine.dispose();
  });

  it("registers once for every copy and reads the last report", () => {
    let report: ((value: unknown) => void) | undefined;
    const register = vi.fn((callback: (value: unknown) => void) => {
      report = callback;
    });
    const steam = { System: { RegisterForBatteryStateChanges: register } };
    const scope = {};
    const first = batterySource(scope, steam);
    const second = batterySource(scope, steam);
    expect(register).toHaveBeenCalledOnce();
    expect(first?.current()).toBeNull();
    report?.({ bHasBattery: true, eBatteryState: 1, flLevel: 0.5 });
    expect(second?.current()).toEqual({ state: "discharging", level: 50 });
  });

  it("is none on a client without the registration or whose registration throws", () => {
    expect(batterySource({}, {})).toBeUndefined();
    const refusing = {
      System: {
        RegisterForBatteryStateChanges: () => {
          throw new Error("refused");
        },
      },
    };
    expect(batterySource({}, refusing)).toBeUndefined();
  });
});

describe("the art and the client's playtime", () => {
  it("tries the client's copies first, then the store's", () => {
    const art = artOf(620, { local_cache_version: 7, icon_hash: "abc" });
    expect(art.capsule[0]).toBe("https://steamloopback.host/assets/620/library_600x900.jpg?c=7");
    expect(art.capsule.at(-1)).toContain("/620/header.jpg");
    expect(art.icon).toEqual([
      "https://steamloopback.host/assets/620/icon.jpg?c=7",
      "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/620/abc.jpg",
    ]);
    expect(art.header).toEqual([
      "https://steamloopback.host/assets/620/header.jpg?c=7",
      "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/620/header.jpg",
    ]);
  });

  it("gives no client copy for an app the client fetched no art for", async () => {
    const apps = { GetAppOverviewByAppID: () => ({}) };
    const art = await artSource(() => apps).read(620);
    expect(art.capsule.every((address) => address.startsWith("https://shared."))).toBe(true);
    expect(art.icon).toEqual([]);
    expect(await artSource(() => apps).read(0)).toEqual({ capsule: [], icon: [] });
  });

  it("names a game as the client's library does, and nothing for an app it does not know", () => {
    const overviews: Record<number, object> = { 1: { display_name: "Birch Hollow" }, 2: {} };
    const names = gameNames(() => ({ GetAppOverviewByAppID: (id: number) => overviews[id] }));
    expect([names(1), names(2), names(3)]).toEqual(["Birch Hollow", undefined, undefined]);
    expect(gameNames(() => undefined)(1)).toBeUndefined();
  });

  it("reads the client's own total, and nothing for none", async () => {
    const overviews: Record<number, object> = { 1: { minutes_playtime_forever: 90 }, 2: {} };
    const apps = { GetAppOverviewByAppID: (id: number) => overviews[id] };
    const playtime = clientPlaytime(() => apps);
    expect(await playtime(1)).toBe(90);
    expect(await playtime(2)).toBeUndefined();
    expect(await clientPlaytime(() => undefined)(1)).toBeUndefined();
  });
});

describe("the language", () => {
  it("follows the page's language and stops when asked", () => {
    const page = new EventTarget() as EventTarget & { navigator: { language: string } };
    page.navigator = { language: "pt-BR" };
    const locale = localeSource(page as unknown as Window);
    const heard = vi.fn();
    const off = locale.onChange(heard);
    expect(locale.current()).toBe("pt-BR");
    page.navigator.language = "en-US";
    page.dispatchEvent(new Event("languagechange"));
    off();
    page.dispatchEvent(new Event("languagechange"));
    expect(heard.mock.calls).toEqual([["en-US"]]);
  });
});
