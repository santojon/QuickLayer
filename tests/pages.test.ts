import { describe, expect, it, vi } from "vitest";
import { STATS_PATH, statsRoute } from "../src/pages";

describe("the statistics route", () => {
  it("is none without the router hook or the navigation", () => {
    expect(statsRoute(undefined, { Navigate: vi.fn() }, vi.fn())).toBeUndefined();
    expect(statsRoute({ addRoute: vi.fn(), removeRoute: vi.fn() }, {}, vi.fn())).toBeUndefined();
  });

  it("registers and removes its page, and opens it with the menus closed", () => {
    const hook = { addRoute: vi.fn(), removeRoute: vi.fn() };
    const navigation = { Navigate: vi.fn(), CloseSideMenus: vi.fn(), NavigateBack: vi.fn() };
    const route = statsRoute(hook, navigation, vi.fn());
    const page = () => null;
    route?.register(page)();
    expect(hook.addRoute).toHaveBeenCalledWith(STATS_PATH, page);
    expect(hook.removeRoute).toHaveBeenCalledWith(STATS_PATH);
    route?.open();
    route?.back();
    expect(navigation.CloseSideMenus).toHaveBeenCalledBefore(navigation.Navigate);
    expect(navigation.Navigate).toHaveBeenCalledWith(STATS_PATH);
    expect(navigation.NavigateBack).toHaveBeenCalledOnce();
  });

  it("warns and goes on when the router throws", () => {
    const warn = vi.fn();
    const hook = {
      addRoute: () => {
        throw new Error("router");
      },
      removeRoute: vi.fn(),
    };
    expect(() => statsRoute(hook, { Navigate: vi.fn() }, warn)?.register(() => null)).not.toThrow();
    expect(warn).toHaveBeenCalledWith("the page was not registered", expect.any(Error));
  });
});
