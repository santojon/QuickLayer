import type { QuickAccessTab, QuickAccessTabState } from "@open-gaming-tools/steam";
import { describe, expect, it, vi } from "vitest";
import { OWN_TAB_SWITCH, ownTabOver } from "../src/own-tab";

function standIn(answer: QuickAccessTabState = "shown") {
  let values: Record<string, boolean> = {};
  const settingsListeners = new Set<(values: Record<string, boolean>) => void>();
  const placesListeners = new Set<() => void>();
  const tabListeners = new Set<(state: QuickAccessTabState) => void>();
  let where: QuickAccessTabState = "off";
  const tab: QuickAccessTab = {
    key: 1,
    show: vi.fn(() => {
      where = answer;
      return where;
    }),
    remove: vi.fn(() => {
      where = "off";
    }),
    state: () => where,
    subscribe(onState) {
      tabListeners.add(onState);
      return () => void tabListeners.delete(onState);
    },
  };
  const places = {
    quickAccessTabs: null as object | null,
    subscribe(listener: () => void) {
      placesListeners.add(listener);
      return () => void placesListeners.delete(listener);
    },
  };
  const settings = {
    get: () => values,
    subscribe(listener: (values: Record<string, boolean>) => void) {
      settingsListeners.add(listener);
      return () => void settingsListeners.delete(listener);
    },
  };
  const tell = vi.fn();
  const own = ownTabOver({
    tab,
    places: places as never,
    settings,
    content: () => ({ icon: "icon", label: "QuickLayer", panel: "panel" }),
    tell,
  });
  const turn = (on: boolean) => {
    values = { [OWN_TAB_SWITCH]: on };
    for (const listener of settingsListeners) listener(values);
  };
  const found = (tabs: object | null) => {
    places.quickAccessTabs = tabs;
    for (const listener of placesListeners) listener();
  };
  const moved = (next: QuickAccessTabState) => {
    where = next;
    for (const listener of tabListeners) listener(next);
  };
  return { own, tab, tell, turn, found, moved, tabListeners };
}

describe("QuickLayer's own tab", () => {
  it("shows the tab while the switch is on and takes it away when it turns off", () => {
    const s = standIn();
    const stop = s.own.follow();
    expect(s.tab.show).not.toHaveBeenCalled();
    s.turn(true);
    expect(s.tab.show).toHaveBeenCalledOnce();
    expect(s.tab.show).toHaveBeenCalledWith(expect.objectContaining({ label: "QuickLayer" }));
    s.turn(true);
    expect(s.tab.show).toHaveBeenCalledOnce();
    s.turn(false);
    expect(s.tab.remove).toHaveBeenCalledOnce();
    stop();
    expect(s.tab.remove).toHaveBeenCalledOnce();
  });

  it("takes the tab away when the plugin stops", () => {
    const s = standIn();
    const stop = s.own.follow();
    s.turn(true);
    stop();
    expect(s.tab.remove).toHaveBeenCalledOnce();
  });

  it("offers the switch once the client's tabs are found, or while the tab is shown", () => {
    const s = standIn();
    s.own.follow();
    expect(s.own.state.get().offered).toBe(false);
    s.found({});
    expect(s.own.state.get().offered).toBe(true);
    s.found(null);
    expect(s.own.state.get().offered).toBe(false);
    s.turn(true);
    expect(s.own.state.get().offered).toBe(true);
  });

  it("says the state the tab is shown in, then each one it reaches, once", () => {
    const s = standIn("not-found");
    s.own.follow();
    s.turn(true);
    s.moved("shown");
    s.moved("not-found");
    s.moved("shown");
    s.moved("key-taken");
    expect(s.tell.mock.calls).toEqual([
      ["the own tab: not-found"],
      ["the own tab: shown"],
      ["the own tab: key-taken"],
    ]);
  });

  it("follows the tab's changes until the plugin stops", () => {
    const s = standIn();
    const stop = s.own.follow();
    expect(s.tabListeners.size).toBe(1);
    s.turn(true);
    s.moved("not-found");
    expect(s.own.state.get().offered).toBe(false);
    s.moved("shown");
    expect(s.own.state.get().offered).toBe(true);
    stop();
    expect(s.tabListeners.size).toBe(0);
  });
});
