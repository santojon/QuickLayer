import type { WindowMove } from "@open-gaming-tools/steam";
import { describe, expect, it, vi } from "vitest";
import { menuCloser, pageOpener, STATS_PATH, statsRoute } from "../src/pages";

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

describe("the statistics route", () => {
  it("is none without the router hook", () => {
    expect(statsRoute(undefined, moves(), vi.fn())).toBeUndefined();
  });

  it("registers and removes its page", () => {
    const hook = hooked();
    const page = () => null;
    statsRoute(hook, moves(), vi.fn())?.register(page)();
    expect(hook.addRoute).toHaveBeenCalledWith(STATS_PATH, page);
    expect(hook.removeRoute).toHaveBeenCalledWith(STATS_PATH);
  });

  it("opens and leaves the page through the client's window, with the menus closed first", () => {
    const window = moves();
    const route = statsRoute(hooked(), window, vi.fn());
    route?.open();
    route?.back();
    expect(window.closeSideMenus).toHaveBeenCalledBefore(window.open);
    expect(window.open).toHaveBeenCalledWith(STATS_PATH);
    expect(window.back).toHaveBeenCalledOnce();
  });

  it("keeps the game it opened on for the page to read once", () => {
    const route = statsRoute(hooked(), moves(), vi.fn());
    route?.open(42);
    expect(route?.takeGame()).toBe(42);
    expect(route?.takeGame()).toBeUndefined();
    route?.open();
    expect(route?.takeGame()).toBeUndefined();
  });

  it("warns of each move the window does not make", () => {
    for (const reason of ["not-offered", "no-window", "refused"] as const) {
      const warn = vi.fn();
      const route = statsRoute(hooked(), moves(without(reason)), warn);
      route?.open();
      route?.back();
      expect(warn.mock.calls).toEqual([
        ["the menus were not closed", reason],
        ["the page was not opened", reason],
        ["the page was not left", reason],
      ]);
    }
  });

  it("warns and goes on when the router throws", () => {
    const warn = vi.fn();
    const hook = {
      addRoute: () => {
        throw new Error("router");
      },
      removeRoute: vi.fn(),
    };
    const route = statsRoute(hook, moves(), warn);
    expect(() => route?.register(() => null)).not.toThrow();
    expect(warn).toHaveBeenCalledWith("the page was not registered", expect.any(Error));
  });
});

describe("a game's page", () => {
  it("opens through the window, and the menus close through it", () => {
    const window = moves();
    pageOpener(window, vi.fn())("/library/app/7");
    menuCloser(window, vi.fn())();
    expect(window.open).toHaveBeenCalledWith("/library/app/7");
    expect(window.closeSideMenus).toHaveBeenCalledOnce();
  });

  it("is told as not opened where the window makes no move", () => {
    const warn = vi.fn();
    pageOpener(moves(without("not-offered")), warn)("/library/app/7");
    expect(warn).toHaveBeenCalledWith("the page was not opened", "not-offered");
  });
});
