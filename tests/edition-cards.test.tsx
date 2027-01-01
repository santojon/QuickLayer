// What the edition gives its cards, over a client with the Quick Access open: their options, and
// what each choice does to the menus and the page.
import * as React from "react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardActions } from "../src/actions";
import { cardsBeside } from "../src/beside";
import { type LoaderPlugin, startEdition } from "../src/edition";
import { editionUi } from "../src/ui";

vi.mock("../src/actions", async (load) => {
  const own = await load<typeof import("../src/actions")>();
  return { ...own, cardActions: vi.fn(own.cardActions) };
});
vi.mock("../src/beside", async (load) => {
  const own = await load<typeof import("../src/beside")>();
  return { ...own, cardsBeside: vi.fn(own.cardsBeside) };
});
vi.mock("../src/ui", async (load) => {
  const own = await load<typeof import("../src/ui")>();
  return { ...own, editionUi: vi.fn(own.editionUi) };
});

const PLAYED = 910001;
const QUICK_ACCESS = 2;

const advance = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

let plugin: LoaderPlugin;
let menus: { m_eOpenSideMenu: number; CloseSideMenus(): void; OpenQuickAccessMenu(): void };
let list: HTMLElement;
const navigate = vi.fn();
const openAgain = vi.fn();
const showContextMenu = vi.fn(() => void document.body.append(list));

beforeEach(async () => {
  list = document.createElement("div");
  list.setAttribute("role", "menu");
  menus = {
    m_eOpenSideMenu: QUICK_ACCESS,
    CloseSideMenus() {
      menus.m_eOpenSideMenu = 0;
    },
    OpenQuickAccessMenu() {
      menus.m_eOpenSideMenu = QUICK_ACCESS;
      openAgain();
    },
  };
  const main = {
    BrowserWindow: window,
    m_MenuStore: menus,
    m_history: { location: { pathname: "/quicklayer/stats" } },
    Navigate: navigate,
  };
  const registration = () => ({ unregister: () => {} });
  Object.assign(window, {
    SteamClient: {
      GameSessions: { RegisterForAppLifetimeNotifications: registration },
      System: { RegisterForOnSuspendRequest: registration },
    },
    SteamUIStore: {
      RunningApps: [{ appid: PLAYED, display_name: "Sunpatch Farm" }],
      WindowStore: { GamepadUIMainWindowInstance: main },
    },
  });
  const loader = {
    library: { showContextMenu },
    routerHook: undefined,
    call: async () => null,
    toast: () => false,
  };
  plugin = startEdition(loader, window, React);
  await advance(10);
});
afterEach(() => {
  plugin.onDismount();
  list.remove();
  vi.clearAllMocks();
});

const actions = () =>
  vi.mocked(cardActions).mock.results[0]?.value as ReturnType<typeof cardActions>;
const openOptions = () => {
  const ui = vi.mocked(editionUi).mock.results[0]?.value as ReturnType<typeof editionUi>;
  ui.cards.choice?.openMenu?.("the list");
  return advance(0);
};
const goes = () => {
  list.remove();
  return advance(150);
};

describe("the edition's cards", () => {
  it("open their options with the Quick Access closed, and given back when canceled", async () => {
    await openOptions();
    expect(showContextMenu).toHaveBeenCalledWith("the list", undefined);
    expect(menus.m_eOpenSideMenu).toBe(0);
    await goes();
    expect(openAgain).toHaveBeenCalledOnce();
  });

  it("go back to the game played from another page, the Quick Access left closed", async () => {
    await openOptions();
    actions().play?.(PLAYED, true);
    expect(navigate).toHaveBeenCalledWith("/apprunning");
    await goes();
    expect(openAgain).not.toHaveBeenCalled();
  });

  it("give their turn up once they fail for good", () => {
    const giveUp = vi.fn();
    const { cards } = vi.mocked(cardsBeside).mock.calls[0]?.[0] ?? {};
    const quickAccess = { fold: async () => ({ ok: true }), unfold: () => {} };
    expect(cards?.(giveUp, quickAccess).props).toMatchObject({ onGiveUp: giveUp, quickAccess });
  });

  it("give nothing back once the plugin is unloaded", async () => {
    await openOptions();
    plugin.onDismount();
    await goes();
    expect(openAgain).not.toHaveBeenCalled();
  });
});
