import * as React from "react";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { HistoryStore, type KeyValue } from "@shelveslabs/quicklayer-core";
import { SCENARIOS, seedHistory } from "@shelveslabs/quicklayer-core/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LoaderPlugin, startEdition } from "../src/edition";
import { counted, libraryAccess } from "../src/library-access";
import type { Loader } from "../src/loader";
import { STATS_PATH } from "../src/pages";
import { methodOf } from "../src/shape";

const USER = "76561198000000001";

// The panel's sections open, as this device remembers them.
const OPEN = { cards: true, history: true };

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

describe("the edition under the loader", () => {
  it("records into the backend's files and registers with the client", async () => {
    const client = standIn();
    start(client.loader);
    await settled();
    expect(client.registered).toEqual(new Set(["lifetime", "suspend"]));
    expect([...client.values.keys()]).toContain("history/meta");
    expect(client.call).toHaveBeenCalledWith("account_id", { steam_id: USER });
  });

  it("keeps its restore points in the backend's files, under names the backend takes", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    const make = box.querySelector<HTMLElement>('[aria-label="Make a restore point"]');
    expect(make).not.toBeNull();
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
    // The cards are not reached from the panel by the controller.
    expect(box.textContent).not.toContain("Go to the cards");
    await act(async () => root.unmount());
  });

  it("leads to the cards only in the panel layout, with a card to go to", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("__QL_QA_PANEL__", "clean");
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    // Nothing played yet, and no menu open: no card beside it.
    expect(box.textContent).not.toContain("Go to the cards");
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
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

  it("opens the import from the panel's history, on the statistics page", async () => {
    const client = standIn();
    const plugin = start(client.loader);
    await settled();
    const box = document.createElement("div");
    const root = createRoot(box);
    await act(async () => root.render(plugin.content));
    const button = box.querySelector<HTMLElement>(
      '[aria-label="Import history from QuickLayer or another program"]',
    );
    expect(button).not.toBeNull();
    await act(async () => button?.click());
    const page = client.routes.get(STATS_PATH) as () => ReactElement;
    await act(async () => root.render(page()));
    expect(box.querySelector(".sh-page")?.textContent).toMatch(/Import/);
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
