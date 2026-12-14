import type { AppLaunch, WindowMove } from "@open-gaming-tools/steam";
import type { ShSettingValue } from "@shelveslabs/ui";
import { describe, expect, it, vi } from "vitest";
import { cardActions } from "../src/actions";

const TOOK = { ok: true } as const;
const NONE = { ok: false, reason: "not-offered" } as const;

function standIn(running: number | null, move: WindowMove = TOOK, launch: AppLaunch = TOOK) {
  const values: Record<string, ShSettingValue> = {};
  const from = {
    engine: { current: () => (running === null ? null : ({ appId: running } as never)) },
    settings: {
      get: () => values,
      set: vi.fn((id: string, value: ShSettingValue) => {
        values[id] = value;
        return { status: "ok" as const };
      }),
    },
    openApp: vi.fn(() => move),
    launch: vi.fn(() => launch),
    openPage: vi.fn(),
    closeSideMenus: vi.fn(),
    openStats: vi.fn(),
    onLeave: vi.fn(),
    warn: vi.fn(),
  };
  return { from, actions: cardActions(from), values };
}

describe("what a card does", () => {
  it("opens the statistics on the game, or the game's page through the client", () => {
    const s = standIn(null);
    s.actions.openDetail(10);
    expect(s.from.openStats).toHaveBeenCalledWith(10);
    s.actions.openGame?.(10);
    expect(s.from.openApp).toHaveBeenCalledWith(10);
    expect(s.from.openPage).not.toHaveBeenCalled();
  });

  it("goes back to the running game, and starts another one through the client", () => {
    const s = standIn(20);
    s.actions.play?.(20);
    expect(s.from.closeSideMenus).toHaveBeenCalled();
    expect(s.from.launch).not.toHaveBeenCalled();
    s.actions.play?.(30);
    expect(s.from.launch).toHaveBeenCalledWith(30);
    expect(s.from.openPage).not.toHaveBeenCalled();
  });

  it("opens the game's page by its path where the client offers neither call", () => {
    const s = standIn(null, NONE, NONE);
    s.actions.openGame?.(10);
    s.actions.play?.(30);
    expect(s.from.openPage.mock.calls).toEqual([["/library/app/10"], ["/library/app/30"]]);
    expect(s.from.warn).not.toHaveBeenCalled();
  });

  it("warns when the client refuses, without opening the page", () => {
    const s = standIn(null, { ok: false, reason: "refused" }, { ok: false, reason: "unknown-app" });
    s.actions.openGame?.(10);
    s.actions.play?.(30);
    expect(s.from.openPage).not.toHaveBeenCalled();
    expect(s.from.warn).toHaveBeenCalledTimes(2);
  });

  it("leaves a game out of the cards through the settings, and gives the focus back", () => {
    const s = standIn(null);
    s.actions.hide(40);
    expect(s.from.settings.set).toHaveBeenCalled();
    s.actions.onLeave();
    expect(s.from.onLeave).toHaveBeenCalled();
  });
});
