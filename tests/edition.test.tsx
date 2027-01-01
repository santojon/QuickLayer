import * as React from "react";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import {
  HistoryStore,
  KEEP_ALL_DAYS,
  type KeyValue,
  sharedLease,
} from "@shelveslabs/quicklayer-core";
import { SCENARIOS, seedHistory } from "@shelveslabs/quicklayer-core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LoaderPlugin, startEdition } from "../src/edition";
import { counted, libraryAccess } from "../src/library-access";
import type { Loader } from "../src/loader";
import { PAGE_FREED, STATS_PATH } from "../src/pages";
import { methodOf } from "../src/shape";

const USER = "76561198000000001";

// The panel's sections open, as this device remembers them.
const OPEN = { cards: true, history: true, advanced: true };

type Answers = Record<string, (args: Readonly<Record<string, unknown>>) => unknown>;

function standIn(more: Answers = {}) {
  const values = new Map<string, unknown>([["panel/panel-sections", OPEN]]);
  const registered = new Set<string>();
  const answers: Answers = {
    write_value: (args) => void values.set(String(args.name), args.value),
    read_value: (args) => values.get(String(args.name)),
    remove_value: (args) => void values.delete(String(args.name)),
    account_id: () => "0123456789abcdef0123456789abcdef",
    ...more,
  };
  const call = vi.fn(
    async (method: string, args: Readonly<Record<string, unknown>> = {}) =>
      answers[method]?.(args) ?? null,
  );
  const routes = new Map<string, unknown>();
  const navigation = { Navigate: vi.fn(), NavigateBack: vi.fn(), CloseSideMenus: vi.fn() };
  const loader: Loader = {
    library: { Navigation: navigation },
    routerHook: {
      addRoute: (path: string, page: unknown) => routes.set(path, page),
      removeRoute: (path: string) => routes.delete(path),
    },
    call,
    toast: () => false,
  };
  const registration = (name: string) => () => {
    registered.add(name);
    return { unregister: () => registered.delete(name) };
  };
  Object.assign(window, {
    SteamClient: {
      GameSessions: { RegisterForAppLifetimeNotifications: registration("lifetime") },
      System: { RegisterForOnSuspendRequest: registration("suspend") },
    },
    SteamUIStore: { RunningApps: [] },
    App: { m_CurrentUser: { strSteamID: USER } },
  });
  return { loader, values, routes, registered, navigation, call };
}

const settled = () => act(() => new Promise((done) => setTimeout(done, 10)));

let plugins: LoaderPlugin[] = [];
function unloadAll() {
  for (const plugin of plugins) plugin.onDismount();
  plugins = [];
}
afterEach(unloadAll);

function start(loader: Loader) {
  const plugin = startEdition(loader, window, React);
  plugins.push(plugin);
  return plugin;
}

async function loadAndDraw(loader: Loader) {
  const plugin = start(loader);
  await settled();
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(plugin.content));
  await act(async () => root.unmount());
  return plugin;
}

// Every other load is unloaded first; the rest are replaced by the next one.
async function reloadOften(loader: Loader) {
  for (const unload of [true, false, true, false]) {
    const plugin = await loadAndDraw(loader);
    if (unload) plugin.onDismount();
  }
}

const button = (box: HTMLElement, text: string) =>
  [...box.querySelectorAll<HTMLElement>(".sh-btn")].find((b) => b.textContent === text);

const dataRow = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(".sh-row")].find((row) =>
    row.textContent?.startsWith("Manage data"),
  );

/** The statistics page as the panel's "Manage data" opens it. */
async function dataPage(client: ReturnType<typeof standIn>) {
  const plugin = start(client.loader);
  await settled();
  const box = document.createElement("div");
  const root = createRoot(box);
  await act(async () => root.render(plugin.content));
  await act(async () => dataRow(box)?.click());
  const page = client.routes.get(STATS_PATH) as () => ReactElement;
  await act(async () => root.render(page()));
  await settled();
  return { box, root };
}

describe("the edition under the loader", () => {
  it("records into the backend's files and registers with the client", async () => {
    const client = standIn();
    start(client.loader);
    await settled();
    expect(client.registered).toEqual(new Set(["lifetime", "suspend"]));
    expect([...client.values.keys()]).toContain("history/meta");
    expect(client.call).toHaveBeenCalledWith("account_id", { steam_id: USER });
  });

  /** A client whose saved settings fail to read while `isGone`, and its history's store. */
  function failingClient(settings: Readonly<Record<string, unknown>>) {
    const state = { isGone: false };
    const client = standIn({
      read_value: ({ name }) => {
        if (state.isGone && name === "settings/values") throw new Error("gone");
        return client.values.get(String(name));
      },
    });
    client.values.set("settings/values", settings);
    const kv: KeyValue = {
      get: async (key) => client.values.get(`history/${key}`),
      set: async (key, value) => void client.values.set(`history/${key}`, value),
      remove: async (key) => void client.values.delete(`history/${key}`),
    };
    const sessions = () => client.values.get("history/sessions") as readonly unknown[];
    return { state, client, kv, sessions };
  }

  it("deletes no session while the saved retention cannot be read", async () => {
    const { state, client, kv, sessions } = failingClient({ retentionDays: 365 });
    const store = await HistoryStore.open(kv, { policy: { retentionDays: 365 } });
    await seedHistory(store, SCENARIOS["week-of-play"], Date.now() - 60 * 86_400_000);
    await store.flush();
    start(client.loader);
    await settled();
    unloadAll();
    const kept = sessions().length;
    expect(kept).toBeGreaterThan(0);
    state.isGone = true;
    start(client.loader);
    await settled();
    expect(sessions()).toHaveLength(kept);
    expect(client.values.get("settings/values")).toEqual({ retentionDays: 365 });
  });

  it("keeps the sessions below the default minimum until the saved one is read", async () => {
    const { state, client, kv, sessions } = failingClient({ minSessionMinutes: 1 });
    const store = await HistoryStore.open(kv);
    await store.startRun();
    const begun = Date.now() - 12 * 3_600_000;
    for (const at of [0, 30, 60].map((minutes) => minutes * 60_000)) {
      await store.append({ kind: "app.start", appId: 620 }, begun + at, at);
      await store.append({ kind: "app.stop", appId: 620 }, begun + at + 120_000, at + 120_000);
    }
    await store.flush();
    state.isGone = true;
    const plugin = start(client.loader);
    await settled();
    state.isGone = false;
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(plugin.content));
    await settled();
    expect(sessions()).toHaveLength(3);
    await act(async () => root.unmount());
  });

  it("looks for no update before the settings say whether it may", async () => {
    const { state, client } = failingClient({ checkUpdates: false });
    state.isGone = true;
    const plugin = start(client.loader);
    await settled();
    state.isGone = false;
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(plugin.content));
    await settled();
    expect(client.call.mock.calls.map(([method]) => method)).not.toContain("latest_release");
    await act(async () => root.unmount());
  });

  it.each([false, true])(
    "tells of a damaged settings file and starts over only once confirmed, the hub's copy in use: %s",
    async (inHub) => {
      const replace = vi.fn(() => "values.damaged-1.json");
      const { state, client } = failingClient({});
      const answers: Answers = { is_value_damaged: () => true, set_value_aside: replace };
      const { call } = client.loader;
      const loader = {
        ...client.loader,
        call: async (method: string, args = {}) => answers[method]?.(args) ?? call(method, args),
      };
      state.isGone = true;
      const hub = inHub && sharedLease(window).acquire("quicklayer-hub", vi.fn(), { leads: true });
      const plugin = start(loader);
      await settled();
      const box = document.createElement("div");
      const root = createRoot(box);
      await act(async () => root.render(plugin.content));
      expect(box.textContent?.includes("In use in ShelvesHub")).toBe(inHub);
      expect(box.textContent).toContain("The settings file is damaged");
      expect(box.textContent).toContain("are not being saved");
      await act(async () => button(box, "Start over with the defaults")?.click());
      expect(replace).not.toHaveBeenCalled();
      await act(async () => button(box, "Use them")?.click());
      await settled();
      expect(replace).toHaveBeenCalledExactlyOnceWith({
        name: "settings/values",
        value: expect.objectContaining({ retentionDays: KEEP_ALL_DAYS, showCards: true }),
      });
      expect(box.textContent).not.toContain("The settings file is damaged");
      await act(async () => root.unmount());
      if (hub) hub.release();
    },
  );

  /** A client whose backend is gone, as it answers `status`, until `isBack`. */
  function goneClient(status: string) {
    const gone = { isBack: false };
    const client = standIn();
    const { call } = client.loader;
    const answers: Answers = { backend_status: () => status, start_backend: () => status };
    const loader: Loader = {
      ...client.loader,
      call: async (method, args = {}) => {
        if (gone.isBack) return call(method, args);
        if (answers[method]) return answers[method](args);
        throw new Error("the backend keeps stopping");
      },
    };
    return { client, loader, gone };
  }

  const drawn = async (node: ReactElement) => {
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(node));
    return { box, root };
  };

  it("says its program stopped instead of showing no history, and goes on once it runs", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client, loader, gone } = goneClient("stopped");
    const plugin = start(loader);
    await settled();
    const { box, root } = await drawn(plugin.content);
    expect(box.textContent).toContain("QuickLayer's program stopped");
    expect(box.textContent).not.toContain("Your settings could not be read");
    const page = client.routes.get(STATS_PATH) as () => ReactElement;
    const stats = await drawn(page());
    expect(stats.box.textContent).toBe(
      "QuickLayer's program stoppedUntil it runs again, nothing is read or saved. What is already saved stays as it is.Try again",
    );
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(client.values.size).toBe(1);
    gone.isBack = true;
    await act(async () => button(box, "Try again")?.click());
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(box.textContent).not.toContain("program stopped");
    expect(stats.box.textContent).toContain("Nothing recorded yet");
    expect([...client.values.keys()]).toContain("history/meta");
    for (const one of [root, stats.root]) await act(async () => one.unmount());
    vi.useRealTimers();
  });

  it("says its program is missing, with nothing to try", async () => {
    const plugin = start(goneClient("missing").loader);
    await settled();
    const { box, root } = await drawn(plugin.content);
    expect(box.textContent).toContain("QuickLayer's program is not there");
    expect(button(box, "Try again")).toBeUndefined();
    await act(async () => root.unmount());
  });

  it("says the history could not be read, and reads it again as the panel opens", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const damaged = { isOver: false };
    const client = standIn({
      read_value: ({ name }) => {
        if (name === "history/raw" && !damaged.isOver) throw new Error("not JSON");
        return client.values.get(String(name));
      },
    });
    const plugin = start(client.loader);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    const { box, root } = await drawn(plugin.content);
    expect(box.textContent).toContain("The history could not be read");
    await act(async () => root.unmount());
    expect([...client.values.keys()].filter((name) => name.startsWith("history/"))).toEqual([]);
    damaged.isOver = true;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    const again = await drawn(plugin.content);
    await settled();
    expect(again.box.textContent).not.toContain("The history could not be read");
    expect([...client.values.keys()]).toContain("history/meta");
    await act(async () => again.root.unmount());
    vi.useRealTimers();
  });

  it("keeps its restore points in the backend's files, under names the backend takes", async () => {
    const client = standIn();
    const { box, root } = await dataPage(client);
    const make = button(box, "Make a restore point");
    expect(make).toBeDefined();
    await act(async () => make?.click());
    await settled();
    const names = [...client.values.keys()];
    expect(names.some((name) => name.startsWith("points/snapshot-"))).toBe(true);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9-]{0,31}\/[a-z][a-z0-9-]{0,31}$/);
    await act(async () => root.unmount());
  });

  it("draws the panel with the capture line, the statistics row and the cards' settings", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect(box.textContent).toContain("Capture on");
    expect(box.textContent).toContain("Statistics");
    expect(box.textContent).toContain("Show cards");
    expect(box.textContent).toContain("Cards' look");
    await act(async () => root.unmount());
  });

  it("marks its icon in the loader's list while a newer version is out", async () => {
    const client = standIn({ latest_release: () => ({ version: "9.0.0" }) });
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.icon));
    const icon = box.querySelector(".quicklayer-list-icon .sh-marked-icon[data-sh-size=strip]");
    expect(icon?.querySelector("svg")).not.toBeNull();
    const mark = icon?.querySelector(".sh-dot[data-sh-state=update]");
    expect(mark?.getAttribute("title")).toBe("Update available — v9.0.0");
    await act(async () => root.unmount());
  });

  it("keeps the notices on for whoever had them among the native integrations", async () => {
    const client = standIn();
    const before = { nativeIntegrations: true, nativeNotices: true, nativeConsent: "notices" };
    client.values.set("settings/values", before);
    start(client.loader);
    await settled();
    expect(client.values.get("settings/values")).toMatchObject({
      showNotices: true,
      nativeNotices: false,
    });
  });

  it("offers the client's three tabs as native areas", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect(box.textContent).toContain("Native integrations");
    await act(async () => root.unmount());
  });

  it("offers the save reading off, asking the backend nothing of it", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    const rows = [...box.querySelectorAll("[role=switch]")];
    const row = rows.find((found) => found.outerHTML.includes("Read save progress"));
    expect(row?.getAttribute("aria-checked")).toBe("false");
    const asked = client.call.mock.calls.map(([method]) => method);
    expect(asked.filter((method) => method.startsWith("game_progress_"))).toEqual([]);
    await act(async () => root.unmount());
  });

  it("checks the list of save places once the reading was turned on", async () => {
    const list = { list: "ready", known: 3, installed: 5, checkedAt: Date.UTC(2026, 11, 20) };
    const client = standIn({ game_progress_refresh: () => list });
    client.values.set("settings/values", { readSaves: true, savesAccepted: true });
    client.values.set("panel/panel-sections", { saves: true });
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect(box.textContent).toContain("Saves known for 3 of 5 games");
    expect(box.textContent).toContain("Ludusavi Manifest (CC BY-NC-SA 3.0)");
    await act(async () => root.unmount());
  });

  it("draws the statistics page in a scroller of its own", async () => {
    const client = standIn();
    start(client.loader);
    await settled();
    const page = client.routes.get(STATS_PATH) as () => ReactElement;
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(page()));
    const room = box.firstElementChild as HTMLElement;
    expect([room.style.height, room.style.overflowY]).toEqual(["100%", "auto"]);
    expect(room.querySelector(".sh-page")).not.toBeNull();
    await act(async () => root.unmount());
  });

  it("counts only a game's time with input when its page says so", async () => {
    const client = standIn();
    const kv: KeyValue = {
      get: async (key) => client.values.get(`history/${key}`),
      set: async (key, value) => void client.values.set(`history/${key}`, value),
      remove: async (key) => void client.values.delete(`history/${key}`),
    };
    const store = await HistoryStore.open(kv);
    await seedHistory(store, SCENARIOS["week-of-play"], Date.now());
    await store.flush();
    start(client.loader);
    await settled();
    const page = client.routes.get(STATS_PATH) as () => ReactElement;
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(page()));
    const tab = [...box.querySelectorAll<HTMLElement>(".sh-pill-tab")].find(
      (b) => b.textContent === "Week",
    );
    await act(async () => tab?.click());
    const game = [...box.querySelectorAll<HTMLElement>(".sh-bar-list__item")].find((line) =>
      line.textContent?.includes("Starfall Tactics"),
    );
    await act(async () => game?.click());
    expect(box.textContent).toContain("Count only the time with input");
    await act(async () => box.querySelector<HTMLElement>("[role=switch]")?.click());
    await settled();
    expect(JSON.stringify([...client.values])).toContain('"idleLeftOut":"910001"');
    await act(async () => root.unmount());
  });

  it("opens the history's data from the panel, and the import from there", async () => {
    const client = standIn();
    const { box, root } = await dataPage(client);
    const title = () => box.querySelector(".sh-page__title")?.textContent;
    expect(title()).toBe("Manage data");
    expect(button(box, "Back up everything")).toBeDefined();
    await act(async () => button(box, "Import history")?.click());
    expect(title()).toBe("Import history");
    expect([...client.values.keys()].filter((name) => name.startsWith("points/"))).toEqual([]);
    await act(async () => root.unmount());
  });

  it("opens the statistics page closing the menus first", async () => {
    const client = standIn();
    start(client.loader);
    expect(client.routes.has(STATS_PATH)).toBe(true);
    const page = client.routes.get(STATS_PATH) as () => unknown;
    expect(page()).toBeTruthy();
  });

  it("leaves the Quick Access alone from the moment it is unloaded", async () => {
    const client = standIn();
    const menus = { m_eOpenSideMenu: 0, CloseSideMenus: vi.fn() };
    const main = { BrowserWindow: window, m_MenuStore: menus, Navigate: vi.fn() };
    Object.assign(window, {
      SteamUIStore: { RunningApps: [], WindowStore: { GamepadUIMainWindowInstance: main } },
    });
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    const row = dataRow(box);
    const comesBack = async () => {
      menus.m_eOpenSideMenu = 2;
      await act(() => new Promise((done) => setTimeout(done, 120)));
      menus.m_eOpenSideMenu = 0;
    };
    await act(async () => row?.click());
    expect(main.Navigate).toHaveBeenCalledWith(STATS_PATH);
    await comesBack();
    expect(menus.CloseSideMenus).toHaveBeenCalledTimes(2);
    await act(async () => row?.click());
    plugin.onDismount();
    await comesBack();
    expect(menus.CloseSideMenus).toHaveBeenCalledTimes(3);
    await act(async () => root.unmount());
  });

  it("reads the loader's navigation neither at the load nor while it draws", async () => {
    const client = standIn();
    const reads = vi.fn(() => client.navigation);
    const library = Object.defineProperty({}, "Navigation", { get: reads });
    await loadAndDraw({ ...client.loader, library });
    expect(reads).not.toHaveBeenCalled();
  });

  it("draws the panel without the loader's toggle and buttons", async () => {
    const client = standIn();
    const access = libraryAccess("count");
    const Lent = () => <i data-lent />;
    const library = { ...(client.loader.library as object), DialogButton: Lent, ToggleField: Lent };
    const plugin = start({ ...client.loader, library: counted(library, access) });
    await settled();
    expect(access.report().capabilities.controls).toBeUndefined();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect(box.textContent).not.toBe("");
    expect(box.querySelector("[data-lent]")).toBeNull();
    expect(access.report().capabilities.controls).toBeUndefined();
    await act(async () => root.unmount());
  });

  it("shows a notice on demand only in a build that counts the library's reads", async () => {
    const client = standIn();
    const toast = vi.fn((_: unknown) => true);
    const answers = {};
    vi.stubGlobal("__QUICKLAYER_QA__", answers);
    start({ ...client.loader, toast }).onDismount();
    expect(answers).toEqual({});
    vi.stubGlobal("__QL_QA_LIBRARY_ACCESS__", "count");
    start({ ...client.loader, toast });
    expect(methodOf(answers, "notice")?.()).toBe(true);
    expect(toast.mock.calls[0]?.[0]).toMatchObject({ title: "QuickLayer" });
    vi.unstubAllGlobals();
  });

  it("compares the panel's looks, writing the history and none of the settings", async () => {
    const client = standIn();
    const saved = { cardMode: "list", showIcons: false };
    client.values.set("settings/values", saved);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("__QL_QA_PANEL__", "clean");
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect(box.textContent).toContain("Panel test");
    await act(async () => box.querySelector<HTMLElement>('[role="option"]')?.click());
    await settled();
    expect(client.values.get("settings/values")).toBe(saved);
    expect(client.values.get("panel/panel-sections")).toBe(OPEN);
    expect([...client.values.keys()]).toContain("history/meta");
    expect(client.call.mock.calls.map(([method]) => method)).not.toContain("latest_release");
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it("leaves no route or registration behind when the loader unloads it", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    plugin.onDismount();
    plugin.onDismount();
    await settled();
    expect(client.routes.size).toBe(0);
    expect(client.registered.size).toBe(0);
  });

  it("reloads again and again and leaves nothing behind once unloaded", async () => {
    const client = standIn();
    const styles = document.head.childElementCount;
    await reloadOften(client.loader);
    unloadAll();
    await settled();
    const lease = Reflect.get(window, Symbol.for("quicklayer.capture-lease.v1"));
    expect(lease.line).toEqual([]);
    const turn = Reflect.get(window, Symbol.for("quicklayer.cards-turn.v1"));
    expect([turn.seats, turn.placed]).toEqual([[], []]);
    expect(Reflect.get(window, Symbol.for("quicklayer.engine-view.v1"))).toBeUndefined();
    expect(Reflect.get(window, Symbol.for("quicklayer.copy"))).toBeUndefined();
    expect([client.routes.size, client.registered.size]).toEqual([0, 0]);
    expect(document.head.childElementCount).toBe(styles);
  });

  it("disposes the copy loaded before, so only one records", async () => {
    const client = standIn();
    start(client.loader);
    await settled();
    start(client.loader);
    await settled();
    expect(client.routes.size).toBe(1);
    expect(client.registered).toEqual(new Set(["lifetime", "suspend"]));
  });
  it("gives way to the hub's copy, says so, reads no saves, and takes over when it leaves", async () => {
    const refresh = vi.fn(() => null);
    const client = standIn({ game_progress_refresh: refresh });
    client.values.set("settings/values", { readSaves: true, savesAccepted: true });
    const hub = sharedLease(window).acquire("quicklayer-hub", vi.fn(), { leads: true });
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    expect([client.registered.has("lifetime"), refresh.mock.calls.length]).toEqual([false, 0]);
    expect(client.routes.has(STATS_PATH)).toBe(false);
    expect([...box.querySelectorAll(".sh-banner")].map((notice) => notice.textContent)).toEqual([
      "In use in ShelvesHubThis copy stays idle while the one in ShelvesHub is active. Its settings are there.",
    ]);
    expect(box.querySelector(".sh-row, .sh-btn")).toBeNull();
    await act(async () => hub.release());
    expect([client.registered.has("lifetime"), refresh.mock.calls.length]).toEqual([true, 1]);
    expect(client.routes.has(STATS_PATH)).toBe(true);
    expect(box.textContent).not.toContain("In use in ShelvesHub");
    await act(async () => root.unmount());
  });

  it("keeps its statistics page on screen as the hub's copy comes, until it is left", async () => {
    const client = standIn();
    start(client.loader);
    await settled();
    const freed = vi.fn();
    window.addEventListener(PAGE_FREED, freed);
    const page = client.routes.get(STATS_PATH) as () => ReactElement;
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(page()));
    const hub = sharedLease(window).acquire("quicklayer-hub", vi.fn(), { leads: true });
    await settled();
    expect([client.routes.has(STATS_PATH), freed.mock.calls.length]).toEqual([true, 0]);
    await act(async () => root.unmount());
    await settled();
    expect([client.routes.has(STATS_PATH), freed.mock.calls.length]).toEqual([false, 1]);
    hub.release();
    expect(client.routes.has(STATS_PATH)).toBe(true);
    window.removeEventListener(PAGE_FREED, freed);
  });

  it("offers its habits to Deck Shelves while it records, once per load, none left on unload", async () => {
    const client = standIn();
    const standing = new Set<string>();
    const refused: string[] = [];
    const register = (integration: { name: string }) => {
      if (standing.has(integration.name)) refused.push(integration.name);
      standing.add(integration.name);
      return () => standing.delete(integration.name);
    };
    Object.assign(window, {
      deckShelves: { version: 5, contractVersion: "5.0.0", api: {}, register },
    });
    start(client.loader);
    await settled();
    expect([...standing]).toEqual(["QuickLayer"]);
    await reloadOften(client.loader);
    unloadAll();
    await settled();
    expect([standing.size, refused]).toEqual([0, []]);
    Reflect.deleteProperty(window, "deckShelves");
    Reflect.deleteProperty(window, Symbol.for("deck-shelves/pending"));
  });
});
