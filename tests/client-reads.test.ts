import {
  createAccountStore,
  createAppDetailsStore,
  createAppStore,
} from "@open-gaming-tools/steam";
import {
  batteryPerHour,
  type CaptureSink,
  createEngine,
  memoryKeyValue,
} from "@shelveslabs/quicklayer-core";
import { manualTime } from "@shelveslabs/quicklayer-core/testing";
import { describe, expect, it, vi } from "vitest";
import { accountSource } from "../src/account";
import { artOf, artSource, clientPlaytime, gameNames } from "../src/art";
import { batterySource, readingOf } from "../src/battery";
import { localeSource } from "../src/locale";

const USER = "76561198000000001";
const OPAQUE = "0123456789abcdef0123456789abcdef";
const MINUTE = 60_000;

/** The account reader over a client whose own state is `session`. */
const accountOf = (session: object) => createAccountStore({ global: { App: session } });

/** The app store reader over a client that knows these overviews. */
const appsOf = (overviews: Readonly<Record<number, object>>) =>
  createAppStore({
    global: { appStore: { GetAppOverviewByAppID: (id: number) => overviews[id] } },
  });

/** The app details reader over a client that has loaded these details. */
const detailsOf = (loaded: Readonly<Record<number, object>> = {}) =>
  createAppDetailsStore({
    global: {
      appDetailsStore: {
        m_mapAppData: new Map(
          Object.entries(loaded).map(([id, details]) => [Number(id), { details }]),
        ),
      },
    },
  });

const OWN = "https://steamloopback.host/customimages";
const revision = () => 5;

/** The client's global object with this scripting object's battery registration. */
const clientWith = (register: (callback: (value: unknown) => void) => void) => ({
  SteamClient: { System: { RegisterForBatteryStateChanges: register } },
});

/** Lets the engine's queued writes run. */
async function settled(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

describe("the account", () => {
  it("asks for the signed-in user's id, and nothing while the client names nobody", async () => {
    const call = vi.fn(async () => OPAQUE);
    await accountSource(accountOf({ GetCurrentUser: () => ({ strSteamID: USER }) }), call, vi.fn())
      .ready;
    expect(call).toHaveBeenLastCalledWith("account_id", { steam_id: USER });
    const nobody = accountOf({ m_CurrentUser: { strSteamID: "76561197960265728" } });
    const starting = accountOf({
      GetCurrentUser: () => {
        throw new Error("starting");
      },
    });
    await accountSource(nobody, call, vi.fn()).ready;
    await accountSource(starting, call, vi.fn()).ready;
    expect(call).toHaveBeenCalledOnce();
  });

  it("is null until the backend derives the id, then tells it once", async () => {
    const call = vi.fn(async () => OPAQUE);
    const account = accountSource(
      accountOf({ m_CurrentUser: { strSteamID: USER } }),
      call,
      vi.fn(),
    );
    const heard = vi.fn();
    account.source.onChange(heard);
    expect(account.source.current()).toBeNull();
    await account.ready;
    expect(call).toHaveBeenCalledWith("account_id", { steam_id: USER });
    expect(account.source.current()).toBe(OPAQUE);
    expect(heard).toHaveBeenCalledWith(OPAQUE);
  });

  it("keeps null for an answer that is not an opaque id, and asks nothing without a user", async () => {
    const signedIn = accountOf({ m_CurrentUser: { strSteamID: USER } });
    const odd = accountSource(signedIn, async () => USER, vi.fn());
    await odd.ready;
    expect(odd.source.current()).toBeNull();
    const call = vi.fn();
    await accountSource(accountOf({}), call, vi.fn()).ready;
    await accountSource(createAccountStore({ global: {} }), call, vi.fn()).ready;
    expect(call).not.toHaveBeenCalled();
  });
});

describe("the battery", () => {
  it("reads the client's report as a state and a level", () => {
    expect(readingOf(undefined)).toBeNull();
    expect(readingOf({ hasBattery: false })).toEqual({ state: "none" });
    expect(readingOf({ hasBattery: true, state: 2, level: 0.42 })).toEqual({
      state: "charging",
      level: 42,
    });
    expect(readingOf({ hasBattery: true, state: 9 })).toEqual({ state: "unknown" });
  });

  it("reads external power when the client says so or the battery is full", () => {
    const report = (power: number, state: number) =>
      readingOf({ hasBattery: true, power, state, level: 0.99 });
    expect(report(2, 3)).toEqual({ state: "external", level: 99 });
    expect(report(2, 1)).toEqual({ state: "external", level: 99 });
    expect(report(0, 3)).toEqual({ state: "external", level: 99 });
    expect(report(2, 2)).toEqual({ state: "charging", level: 99 });
    expect(report(1, 1)).toEqual({ state: "discharging", level: 99 });
  });

  it("leaves a session played on external power out of the battery per hour", async () => {
    let report: ((value: unknown) => void) | undefined;
    const battery = batterySource(
      clientWith((callback) => {
        report = callback;
      }),
    );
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
    const scope = clientWith(register);
    const first = batterySource(scope);
    const second = batterySource(scope);
    expect(register).toHaveBeenCalledOnce();
    expect(first?.current()).toBeNull();
    report?.({ bHasBattery: true, eBatteryState: 1, flLevel: 0.5 });
    expect(second?.current()).toEqual({ state: "discharging", level: 50 });
  });

  it("replaces a relay that does not read as a battery reader, and reads the battery anew", () => {
    let report: ((value: unknown) => void) | undefined;
    const scope = clientWith((callback) => {
      report = callback;
    });
    Object.defineProperty(scope, Symbol.for("quicklayer.battery"), {
      value: { last: { bHasBattery: true, eBatteryState: 2, flLevel: 0.3 } },
      configurable: true,
    });
    const battery = batterySource(scope);
    expect(battery?.current()).toBeNull();
    report?.({ bHasBattery: true, eBatteryState: 1, flLevel: 0.5 });
    expect(battery?.current()).toEqual({ state: "discharging", level: 50 });
  });

  it("is none on a client without the registration or whose registration throws", () => {
    expect(batterySource({})).toBeUndefined();
    expect(batterySource({ SteamClient: {} })).toBeUndefined();
    const refusing = clientWith(() => {
      throw new Error("refused");
    });
    expect(batterySource(refusing)).toBeUndefined();
  });
});

describe("the art and the client's playtime", () => {
  it("tries the user's own image, then the client's copies, then the store's", () => {
    const art = artOf(620, { appId: 620, cacheVersion: "7", iconHash: "abc" }, 5);
    expect(art.capsule.slice(0, 3)).toEqual([
      `${OWN}/620p.png?c=5`,
      `${OWN}/620p.jpg?c=5`,
      "https://steamloopback.host/assets/620/library_600x900.jpg?c=7",
    ]);
    expect(art.capsule.at(-1)).toContain("/620/header.jpg");
    expect(art.icon).toEqual([
      `${OWN}/620_icon.png?c=5`,
      `${OWN}/620_icon.jpg?c=5`,
      "https://steamloopback.host/assets/620/abc.jpg?c=7",
      "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/620/abc.jpg",
    ]);
    expect(art.header).toEqual([
      `${OWN}/620.png?c=5`,
      `${OWN}/620.jpg?c=5`,
      "https://steamloopback.host/assets/620/header.jpg?c=7",
      "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/620/header.jpg",
    ]);
  });

  it("loads the user's own image anew once its revision changes", async () => {
    let current = 1;
    const source = artSource(appsOf({ 620: { appid: 620 } }), detailsOf(), () => current);
    expect((await source.read(620)).capsule[0]).toBe(`${OWN}/620p.png?c=1`);
    current = 2;
    expect((await source.read(620)).capsule[0]).toBe(`${OWN}/620p.png?c=2`);
  });

  it("looks for a newer app's art under the names the client gives, in their folder", async () => {
    const apps = appsOf({
      620: {
        appid: 620,
        local_cache_version: 3,
        icon_hash: "ff",
        library_capsule_filename: "ab/library_capsule.jpg",
      },
    });
    const details = detailsOf({
      620: { libraryAssets: { strHeaderImage: "ab/library_header.jpg" } },
    });
    const art = await artSource(apps, details, revision).read(620);
    expect(art.capsule.slice(2, 4)).toEqual([
      "https://steamloopback.host/assets/620/ab/library_capsule.jpg?c=3",
      "https://steamloopback.host/assets/620/library_600x900.jpg?c=3",
    ]);
    expect(art.header?.slice(2, 4)).toEqual([
      "https://steamloopback.host/assets/620/ab/library_header.jpg?c=3",
      "https://steamloopback.host/assets/620/header.jpg?c=3",
    ]);
    expect(art.icon[2]).toBe("https://steamloopback.host/assets/620/ff.jpg?c=3");
  });

  it("keeps the user's own image ahead of the client's names, its hero's address and the icon by its hash", async () => {
    const apps = appsOf({
      620: {
        appid: 620,
        local_cache_version: 3,
        icon_hash: "ff",
        library_capsule_filename: "ab/c.jpg",
      },
    });
    const behind = "https://steamloopback.host/clientassets/libraryhero/620/ab/library_hero.jpg";
    const details = detailsOf({
      620: { libraryAssets: { strHeaderImage: "ab/h.jpg", strHeroURL: behind } },
    });
    const art = await artSource(apps, details, revision).read(620);
    expect(art.header?.slice(4)).toEqual([
      behind,
      "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/620/header.jpg",
    ]);
    expect(art.capsule[0]).toBe(`${OWN}/620p.png?c=5`);
    expect(art.header?.[0]).toBe(`${OWN}/620.png?c=5`);
    expect(art.icon[0]).toBe(`${OWN}/620_icon.png?c=5`);
    expect(art.icon.indexOf(`${OWN}/620_icon.jpg?c=5`)).toBeLessThan(
      art.icon.indexOf("https://steamloopback.host/assets/620/ff.jpg?c=3"),
    );
  });

  it("gives no client copy for an app the client fetched no art for, only the user's and the store's", async () => {
    const apps = appsOf({ 620: { appid: 620 } });
    const art = await artSource(apps, detailsOf(), revision).read(620);
    const notOwn = (addresses: readonly string[]) => addresses.filter((a) => !a.startsWith(OWN));
    expect(notOwn(art.capsule).every((address) => address.startsWith("https://shared."))).toBe(
      true,
    );
    expect(notOwn(art.icon)).toEqual([]);
    expect(await artSource(apps, detailsOf(), revision).read(0)).toEqual({ capsule: [], icon: [] });
  });

  it("takes the version of the client's copies whether the client keeps it as text or number", async () => {
    const apps = appsOf({
      1: { appid: 1, local_cache_version: 7 },
      2: { appid: 2, local_cache_version: "8" },
    });
    expect((await artSource(apps, detailsOf(), revision).read(1)).header?.[2]).toBe(
      "https://steamloopback.host/assets/1/header.jpg?c=7",
    );
    expect((await artSource(apps, detailsOf(), revision).read(2)).header?.[2]).toBe(
      "https://steamloopback.host/assets/2/header.jpg?c=8",
    );
  });

  it("gives only the user's own image and the store's art on a client without an app store", async () => {
    const none = { global: {} };
    const source = artSource(createAppStore(none), createAppDetailsStore(none), revision);
    const art = await source.read(620);
    const notOwn = (addresses: readonly string[]) => addresses.filter((a) => !a.startsWith(OWN));
    expect(notOwn(art.capsule).every((address) => address.startsWith("https://shared."))).toBe(
      true,
    );
    expect(notOwn(art.icon)).toEqual([]);
  });

  it("names a game as the client's library does, and nothing for an app it does not know", () => {
    const names = gameNames(
      appsOf({ 1: { appid: 1, display_name: "Birch Hollow" }, 2: { appid: 2 } }),
    );
    expect([names(1), names(2), names(3)]).toEqual(["Birch Hollow", undefined, undefined]);
    expect(gameNames(createAppStore({ global: {} }))(1)).toBeUndefined();
  });

  it("reads the client's own total, and nothing for none", async () => {
    const apps = appsOf({
      1: { appid: 1, minutes_playtime_forever: 90 },
      2: { appid: 2 },
      3: { appid: 3, minutes_playtime_forever: 0 },
    });
    const playtime = clientPlaytime(apps);
    expect(await playtime(1)).toBe(90);
    expect(await playtime(2)).toBeUndefined();
    expect(await playtime(3)).toBeUndefined();
    expect(await clientPlaytime(createAppStore({ global: {} }))(1)).toBeUndefined();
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
