import type { WindowMove } from "@open-gaming-tools/steam";
import { createStore, type LeaseState } from "@shelveslabs/quicklayer-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type EditionContext, statsOpener } from "../src/context";
import {
  addressOpener,
  type LoaderNavigation,
  menuCloser,
  pageOpener,
  STATS_PATH,
  statsRoute,
  type WindowMoves,
} from "../src/pages";

type Warn = Parameters<typeof menuCloser>[2];

const took: WindowMove = { ok: true };
const without = (reason: "not-offered" | "no-window" | "refused"): WindowMove => ({
  ok: false,
  reason,
});

const moves = (answer: WindowMove = took) => ({
  open: vi.fn((_: string) => answer),
  back: vi.fn(() => answer),
  closeSideMenus: vi.fn(() => answer),
  sideMenu: vi.fn((): number | undefined => 0),
  view: () => window,
});

const hooked = () => ({ addRoute: vi.fn(), removeRoute: vi.fn() });
const navigation = () => ({ Navigate: vi.fn(), CloseSideMenus: vi.fn(), NavigateBack: vi.fn() });
// The loader's navigation as the edition reads it: once per read, at the moment it is asked for.
const reading = (loader: object = navigation()) => vi.fn(() => loader);

/** The route with menus of its own to close. */
const routeOver = (hook: unknown, over: WindowMoves, loader: LoaderNavigation, warn: Warn) =>
  statsRoute(hook, over, loader, menuCloser(over, loader, warn), warn);

const leaseAt = (state: LeaseState | null) =>
  createStore<{ readonly state: LeaseState | null }>({ state });

const OURS: LeaseState = { held: true };
const HUBS: LeaseState = { held: false, holder: "quicklayer-hub" };

function registerOver(state: LeaseState | null) {
  const at = { taken: false, freed: 0 };
  const hook = {
    addRoute: () => void Object.assign(at, { taken: true }),
    removeRoute: () => void Object.assign(at, { taken: false }),
  };
  const window = moves();
  const closer = menuCloser(window, reading(), vi.fn());
  const freed = () => void Object.assign(at, { freed: at.freed + 1 });
  const route = statsRoute(hook, window, reading(), closer, vi.fn(), freed);
  const lease = leaseAt(state);
  const stop = route?.register(() => null, lease);
  return { at, route, stop, turn: (next: LeaseState) => lease.set({ state: next }) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the statistics route", () => {
  it("is none without the router hook", () => {
    expect(routeOver(undefined, moves(), reading(), vi.fn())).toBeUndefined();
  });

  it("registers and removes its page", () => {
    const hook = hooked();
    const page = () => null;
    routeOver(hook, moves(), reading({}), vi.fn())?.register(page, leaseAt(null))();
    expect(hook.addRoute).toHaveBeenCalledWith(STATS_PATH, page);
    expect(hook.removeRoute).toHaveBeenCalledWith(STATS_PATH);
  });

  it("opens and leaves the page through the client's window, with the menus closed first", () => {
    const window = moves();
    const loader = navigation();
    const route = routeOver(hooked(), window, reading(loader), vi.fn());
    route?.open();
    route?.back();
    expect(window.closeSideMenus).toHaveBeenCalledBefore(window.open);
    expect(window.open).toHaveBeenCalledWith(STATS_PATH);
    expect(window.back).toHaveBeenCalledOnce();
    expect(Object.values(loader).every((call) => call.mock.calls.length === 0)).toBe(true);
  });

  it("gives the panel and the client's tabs one opener, and none without the route", () => {
    const window = moves();
    const route = routeOver(hooked(), window, reading(), vi.fn());
    statsOpener({ route } as unknown as EditionContext)?.();
    expect(window.open).toHaveBeenCalledWith(STATS_PATH);
    expect(statsOpener({} as EditionContext)).toBeUndefined();
  });

  it("keeps the game it opened on for the page to read once", () => {
    const route = routeOver(hooked(), moves(), reading(), vi.fn());
    route?.open({ game: 42 });
    expect(route?.take()).toEqual({ game: 42 });
    expect(route?.take()?.game).toBeUndefined();
    route?.open();
    expect(route?.take()?.game).toBeUndefined();
  });

  it("asks the loader's navigation when the window offers no move", () => {
    for (const reason of ["not-offered", "no-window"] as const) {
      const loader = navigation();
      const route = routeOver(hooked(), moves(without(reason)), reading(loader), vi.fn());
      route?.open();
      route?.back();
      expect(loader.CloseSideMenus).toHaveBeenCalledBefore(loader.Navigate);
      expect(loader.Navigate).toHaveBeenCalledWith(STATS_PATH);
      expect(loader.NavigateBack).toHaveBeenCalledOnce();
    }
  });

  it("reads the loader's navigation only for a move the window leaves unanswered", () => {
    const answered = reading();
    const route = routeOver(hooked(), moves(), answered, vi.fn());
    route?.open();
    route?.back();
    expect(answered).not.toHaveBeenCalled();
    const unanswered = reading();
    routeOver(hooked(), moves(without("no-window")), unanswered, vi.fn())?.back();
    expect(unanswered).toHaveBeenCalledOnce();
  });

  it("warns when the window offers no move and the loader has none either", () => {
    const warn = vi.fn();
    routeOver(hooked(), moves(without("not-offered")), reading({}), warn)?.back();
    expect(warn).toHaveBeenCalledWith("the page was not left", "not-offered");
  });

  it("warns when the client refuses a move, without asking the loader", () => {
    const warn = vi.fn();
    const loader = navigation();
    routeOver(hooked(), moves(without("refused")), reading(loader), warn)?.open();
    expect(warn).toHaveBeenCalledWith("the page was not opened", "refused");
    expect(loader.Navigate).not.toHaveBeenCalled();
  });

  it("warns and goes on when the router throws", () => {
    const warn = vi.fn();
    const hook = {
      addRoute: () => {
        throw new Error("router");
      },
      removeRoute: vi.fn(),
    };
    const route = routeOver(hook, moves(), reading({}), warn);
    expect(() => route?.register(() => null, leaseAt(null))).not.toThrow();
    expect(warn).toHaveBeenCalledWith("the page was not registered", expect.any(Error));
  });
});

describe("a game's page", () => {
  it("opens through the window, else through the loader's navigation", () => {
    const window = moves();
    pageOpener(window, reading(), vi.fn())("/library/app/7");
    expect(window.open).toHaveBeenCalledWith("/library/app/7");
    const loader = navigation();
    pageOpener(moves(without("not-offered")), reading(loader), vi.fn())("/library/app/7");
    menuCloser(moves(without("no-window")), reading(loader), vi.fn()).close();
    expect(loader.Navigate).toHaveBeenCalledWith("/library/app/7");
    expect(loader.CloseSideMenus).toHaveBeenCalledOnce();
  });
});

describe("the Quick Access over a page just opened", () => {
  const QUICK_ACCESS = 2;
  const MAIN_MENU = 1;

  /** The edition's ways to a page, over a window whose side menu is the one given. */
  function menued(open: number) {
    const client = { open };
    const over = moves();
    over.sideMenu.mockImplementation(() => client.open);
    over.closeSideMenus.mockImplementation(() => {
      client.open = 0;
      return took;
    });
    const menus = menuCloser(over, reading(), vi.fn());
    const route = statsRoute(hooked(), over, reading(), menus, vi.fn());
    return {
      client,
      menus,
      openGame() {
        menus.close();
        pageOpener(over, reading(), vi.fn())("/library/app/7");
      },
      openStats: () => route?.open({ game: 7 }),
      /** Whether the Quick Access, open now, is closed again. */
      isClosedAgain() {
        client.open = QUICK_ACCESS;
        vi.advanceTimersByTime(3000);
        return client.open === 0;
      },
    };
  }

  const press = (is_repeat = false) =>
    window.dispatchEvent(new CustomEvent("vgp_onbuttondown", { detail: { is_repeat } }));

  afterEach(() => expect(vi.getTimerCount()).toBe(0));

  it.each(["openGame", "openStats"] as const)(
    "is closed once as the client brings it back after %s",
    (open) => {
      const shown = menued(0);
      shown[open]();
      vi.advanceTimersByTime(100);
      expect(shown.isClosedAgain()).toBe(true);
      expect(shown.isClosedAgain()).toBe(false);
    },
  );

  it("is left open when the page was opened with it still open", () => {
    const shown = menued(QUICK_ACCESS);
    shown.openStats();
    expect(shown.client.open).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(shown.isClosedAgain()).toBe(false);
  });

  it.each([
    ["a button", () => press()],
    ["a key", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }))],
    ["a touch", () => window.dispatchEvent(new Event("pointerdown"))],
  ])("is left open after %s, as the user's", (_what, use) => {
    const shown = menued(0);
    shown.openGame();
    vi.advanceTimersByTime(100);
    use();
    expect(shown.isClosedAgain()).toBe(false);
  });

  it.each([
    ["button", () => press(true)],
    [
      "key",
      () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true })),
    ],
  ])("is closed while the %s that chose the page is still held", (_what, hold) => {
    const shown = menued(0);
    shown.openGame();
    hold();
    expect(shown.isClosedAgain()).toBe(true);
  });

  it("is left open when it comes later, and the main menu always", () => {
    const shown = menued(0);
    shown.openGame();
    shown.client.open = MAIN_MENU;
    vi.advanceTimersByTime(2000);
    expect(shown.client.open).toBe(MAIN_MENU);
    expect(shown.isClosedAgain()).toBe(false);
  });

  it("is followed once for the two pages, by the last one asked for", () => {
    const shown = menued(0);
    shown.openStats();
    shown.openGame();
    expect(vi.getTimerCount()).toBe(1);
    expect(shown.isClosedAgain()).toBe(true);
    expect(shown.isClosedAgain()).toBe(false);
  });

  it("is left open once the edition stops", () => {
    const shown = menued(0);
    shown.openGame();
    shown.menus.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(shown.isClosedAgain()).toBe(false);
  });

  it("is left to the client where its menu cannot be read", () => {
    const over = moves();
    over.sideMenu.mockReturnValue(undefined);
    menuCloser(over, reading(), vi.fn()).close();
    expect(over.closeSideMenus).toHaveBeenCalledOnce();
  });
});

describe("an address", () => {
  it("opens in the system's browser through the client, and a refusal only warns", () => {
    const browse = vi.fn();
    const warn = vi.fn();
    addressOpener(
      { SteamClient: { System: { OpenInSystemBrowser: browse } } },
      warn,
    )?.("https://a");
    expect(browse).toHaveBeenCalledWith("https://a");
    const refusing = () => {
      throw new Error("refused");
    };
    const client = { SteamClient: { System: { OpenInSystemBrowser: refusing } } };
    expect(() => addressOpener(client, warn)?.("https://a")).not.toThrow();
    expect(warn).toHaveBeenCalledWith("the address was not opened", expect.any(Error));
    expect(addressOpener({}, warn)).toBeUndefined();
  });
});

describe("the statistics page beside the hub's copy", () => {
  it("gives the address up once the hub's copy is in use, and takes it back after", () => {
    const { at, turn } = registerOver(null);
    expect(at.taken).toBe(true);
    turn(HUBS);
    expect(at).toEqual({ taken: false, freed: 1 });
    turn(OURS);
    expect(at).toEqual({ taken: true, freed: 1 });
  });

  it("gives it up while it still records the game that was open", () => {
    const { at, turn } = registerOver(OURS);
    turn({ held: true, inUse: false });
    expect(at.taken).toBe(false);
  });

  it("keeps it on a client it cannot record on, with no other copy", () => {
    const { at, turn } = registerOver(OURS);
    turn({ held: false, holder: null });
    expect(at.taken).toBe(true);
  });

  it("keeps a page on screen until the user leaves it", () => {
    const { at, route, turn } = registerOver(OURS);
    const left = route?.keepWhileShown();
    turn(HUBS);
    vi.advanceTimersByTime(60_000);
    expect(at.taken).toBe(true);
    left?.();
    expect(at.taken).toBe(true);
    vi.advanceTimersByTime(0);
    expect(at).toEqual({ taken: false, freed: 1 });
  });

  it("registers it for a visit opened from this copy's panel", () => {
    const { at, route } = registerOver(HUBS);
    expect(at.taken).toBe(false);
    route?.open();
    expect(at.taken).toBe(true);
    const left = route?.keepWhileShown();
    vi.advanceTimersByTime(60_000);
    expect(at.taken).toBe(true);
    left?.();
    vi.advanceTimersByTime(0);
    expect(at.taken).toBe(false);
    route?.open();
    vi.advanceTimersByTime(3_000);
    expect(at.taken).toBe(false);
  });

  it("leaves no page or timer behind, a visit under way or not", () => {
    const { at, route, stop, turn } = registerOver(HUBS);
    route?.keepWhileShown()();
    expect([at.taken, vi.getTimerCount()]).toEqual([true, 1]);
    stop?.();
    expect([at.taken, vi.getTimerCount()]).toEqual([false, 0]);
    turn(OURS);
    expect(at.taken).toBe(false);
  });
});
