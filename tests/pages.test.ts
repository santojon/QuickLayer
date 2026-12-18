import type { WindowMove } from "@open-gaming-tools/steam";
import { describe, expect, it, vi } from "vitest";
import { type EditionContext, statsOpener } from "../src/context";
import { addressOpener, menuCloser, pageOpener, STATS_PATH, statsRoute } from "../src/pages";

const took: WindowMove = { ok: true };
const without = (reason: "not-offered" | "no-window" | "refused"): WindowMove => ({
  ok: false,
  reason,
});

const moves = (answer: WindowMove = took) => ({
  open: vi.fn((_: string) => answer),
  back: vi.fn(() => answer),
  closeSideMenus: vi.fn(() => answer),
});

const hooked = () => ({ addRoute: vi.fn(), removeRoute: vi.fn() });
const navigation = () => ({ Navigate: vi.fn(), CloseSideMenus: vi.fn(), NavigateBack: vi.fn() });

describe("the statistics route", () => {
  it("is none without the router hook", () => {
    expect(statsRoute(undefined, moves(), navigation(), vi.fn())).toBeUndefined();
  });

  it("registers and removes its page", () => {
    const hook = hooked();
    const page = () => null;
    statsRoute(hook, moves(), {}, vi.fn())?.register(page)();
    expect(hook.addRoute).toHaveBeenCalledWith(STATS_PATH, page);
    expect(hook.removeRoute).toHaveBeenCalledWith(STATS_PATH);
  });

  it("opens and leaves the page through the client's window, with the menus closed first", () => {
    const window = moves();
    const loader = navigation();
    const route = statsRoute(hooked(), window, loader, vi.fn());
    route?.open();
    route?.back();
    expect(window.closeSideMenus).toHaveBeenCalledBefore(window.open);
    expect(window.open).toHaveBeenCalledWith(STATS_PATH);
    expect(window.back).toHaveBeenCalledOnce();
    expect(Object.values(loader).every((call) => call.mock.calls.length === 0)).toBe(true);
  });

  it("gives the panel and the client's tabs one opener, and none without the route", () => {
    const window = moves();
    const route = statsRoute(hooked(), window, navigation(), vi.fn());
    statsOpener({ route } as unknown as EditionContext)?.();
    expect(window.open).toHaveBeenCalledWith(STATS_PATH);
    expect(statsOpener({} as EditionContext)).toBeUndefined();
  });

  it("keeps the game it opened on for the page to read once", () => {
    const route = statsRoute(hooked(), moves(), navigation(), vi.fn());
    route?.open(42);
    expect(route?.takeGame()).toBe(42);
    expect(route?.takeGame()).toBeUndefined();
    route?.open();
    expect(route?.takeGame()).toBeUndefined();
  });

  it("asks the loader's navigation when the window offers no move", () => {
    for (const reason of ["not-offered", "no-window"] as const) {
      const loader = navigation();
      const route = statsRoute(hooked(), moves(without(reason)), loader, vi.fn());
      route?.open();
      route?.back();
      expect(loader.CloseSideMenus).toHaveBeenCalledBefore(loader.Navigate);
      expect(loader.Navigate).toHaveBeenCalledWith(STATS_PATH);
      expect(loader.NavigateBack).toHaveBeenCalledOnce();
    }
  });

  it("warns when the client refuses a move, without asking the loader", () => {
    const warn = vi.fn();
    const loader = navigation();
    statsRoute(hooked(), moves(without("refused")), loader, warn)?.open();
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
    const route = statsRoute(hook, moves(), {}, warn);
    expect(() => route?.register(() => null)).not.toThrow();
    expect(warn).toHaveBeenCalledWith("the page was not registered", expect.any(Error));
  });
});

describe("a game's page", () => {
  it("opens through the window, else through the loader's navigation", () => {
    const window = moves();
    pageOpener(window, navigation(), vi.fn())("/library/app/7");
    expect(window.open).toHaveBeenCalledWith("/library/app/7");
    const loader = navigation();
    pageOpener(moves(without("not-offered")), loader, vi.fn())("/library/app/7");
    menuCloser(moves(without("no-window")), loader, vi.fn())();
    expect(loader.Navigate).toHaveBeenCalledWith("/library/app/7");
    expect(loader.CloseSideMenus).toHaveBeenCalledOnce();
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
